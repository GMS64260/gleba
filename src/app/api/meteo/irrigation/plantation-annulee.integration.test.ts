/**
 * Conseils d'arrosage après l'annulation d'une plantation (FB-BM5XD9), par les
 * routes sur PostgreSQL, météo simulée. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => ({
  ...(await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive,
  getUserId: (s: { user: { id: string } }) => s.user.id,
}))

import prisma from '@/lib/prisma'
import { PATCH as noter } from '@/app/api/cultures/irriguer/route'
import { PATCH as modifierCulture } from '@/app/api/cultures/[id]/route'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET } from './route'

describe.skipIf(!BASE_JETABLE)('conseils d’arrosage et état de la plantation', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('la culture quitte la liste dès l’annulation, y revient dès la plantation, et ne se note pas entre les deux', async () => {
    const userId = await creerFerme()
    const suffixe = randomUUID().slice(0, 8)
    const annee = new Date().getFullYear()
    const especeId = (await prisma.espece.create({ data: { id: `Laitue-${suffixe}`, nom: 'Laitue', userId, besoinEau: 3 } as never })).id
    const ilYA = (jours: number) => new Date(Date.now() - jours * 86_400_000)
    const planter = async (nom: string) => {
      const planche = await prisma.planche.create({ data: { nom, userId, largeur: 1.2, longueur: 10, surface: 12, type: 'Serre' } as never })
      return prisma.culture.create({ data: { userId, plancheId: planche.id, especeId, annee, datePlantation: ilYA(10), plantationFaite: true, dateRecolte: ilYA(-40), finRecolte: ilYA(-50) } as never })
    }
    const [laitue] = [await planter('A3'), await planter('A4')]
    const lire = async () => {
      const r = await appeler(GET, 'meteo/irrigation')
      return { planches: r.recommandations.map((x: { plancheName: string }) => x.plancheName).sort(), cached: r.cached }
    }
    expect(await lire()).toEqual({ planches: ['A3', 'A4'], cached: false })
    expect(await lire()).toEqual({ planches: ['A3', 'A4'], cached: true })

    await appeler(modifierCulture, 'cultures/x', 'PATCH', { plantationFaite: false }, String(laitue.id))
    // La liste restée affichée propose encore A3 : rien ne s'enregistre, avec ou sans litres.
    for (const litres of [13.2, null]) {
      const refus = await noter(new NextRequest('http://localhost/api/cultures/irriguer', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cultureIds: [laitue.id], marquerArrosage: true, litres }),
      }))
      expect([refus.status, (await refus.json()).code]).toEqual([409, 'CULTURE_PLUS_EN_PLACE'])
    }
    expect(await prisma.intervention.count({ where: { userId, type: 'arrosage' } })).toBe(0)
    expect((await lire()).planches).toEqual(['A4'])

    await appeler(modifierCulture, 'cultures/x', 'PATCH', { plantationFaite: true }, String(laitue.id))
    expect((await lire()).planches).toEqual(['A3', 'A4'])
    await appeler(noter, 'cultures/irriguer', 'PATCH', { cultureIds: [laitue.id], marquerArrosage: true, litres: 13.2 })
    expect(await prisma.intervention.count({ where: { userId, type: 'arrosage' } })).toBe(1)
  })
})
