/**
 * Arrosage noté depuis un écran resté ouvert pendant que la culture changeait
 * de planche (fiche du 2027-01-01). Par les routes, sur PostgreSQL.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => ({
  ...(await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive,
  getUserId: (s: { user: { id: string } }) => s.user.id,
}))

import prisma from '@/lib/prisma'
import { PUT as modifierCulture } from '@/app/api/cultures/[id]/route'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { POST as noter } from './route'

describe.skipIf(!BASE_JETABLE)('arrosage d’une culture déplacée depuis l’affichage', () => {
  let userId: string, especeId: string
  beforeEach(async () => {
    userId = await creerFerme()
    especeId = (await prisma.espece.create({ data: { id: `Radis-${randomUUID().slice(0, 8)}`, nom: 'Radis', userId } as never })).id
  })
  afterAll(async () => { await prisma.$disconnect() })

  const planche = (nom: string) => prisma.planche.create({ data: { nom, userId, largeur: 1, longueur: 10, surface: 10, type: 'Serre' } as never })
  const semer = (plancheId: string | null) => {
    const ilYA = (n: number) => new Date(Date.now() - n * 86_400_000)
    return prisma.culture.create({ data: { userId, plancheId, especeId, annee: new Date().getFullYear(), dateSemis: ilYA(20), semisFait: true, dateRecolte: ilYA(-40), finRecolte: ilYA(-50), aIrriguer: true } as never })
  }
  const arroser = async (corps: object, statut: number) => {
    const r = await noter(new NextRequest('http://localhost/api/cultures/irriguer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ marquerArrosage: true, litres: 35, ...corps }) }))
    const c = await r.json()
    expect(r.status, JSON.stringify(c)).toBe(statut)
    return c
  }
  const arrosages = async () => (await prisma.intervention.findMany({ where: { userId, type: 'arrosage' }, orderBy: { id: 'asc' } })).map((i) => [i.plancheId, i.intrantQuantite])

  it('35 L saisis sur la serre du levant ne s’inscrivent pas au couchant sans le dire', async () => {
    const [levant, couchant] = [await planche('levant'), await planche('couchant')]
    const radis = await semer(levant.id)
    await appeler(modifierCulture, 'cultures/x', 'PUT', { plancheId: couchant.id, versionLue: radis.version }, String(radis.id))
    const vue = { cultureIds: [radis.id], planchesVues: { [radis.id]: levant.id } }

    const refus = await arroser(vue, 409)
    expect(refus).toMatchObject({ code: 'CULTURE_DEPLACEE', deplacees: [{ id: radis.id, nom: 'Radis', de: 'levant', vers: 'couchant' }], planchesActuelles: { [radis.id]: couchant.id } })
    expect(refus.error).toBe('« Radis » n’est plus sur levant mais sur couchant : la culture a été déplacée depuis l’affichage. L’arrosage n’a pas été noté.')
    expect([await arrosages(), (await prisma.culture.findUniqueOrThrow({ where: { id: radis.id } })).derniereIrrigation]).toEqual([[], null])
    // Sans litres, la même garde.
    await arroser({ ...vue, litres: null }, 409)

    // La personne dit que l'eau est bien allée au couchant : l'écran renvoie les planches du moment.
    await arroser({ cultureIds: [radis.id], planchesVues: refus.planchesActuelles }, 200)
    expect(await arrosages()).toEqual([[couchant.id, 35]])
  })

  it('une culture restée sur la planche affichée porte l’arrosage ; celle qui est partie n’est pas mouillée', async () => {
    const [levant, couchant] = [await planche('levant'), await planche('couchant')]
    const [restee, partie] = [await semer(levant.id), await semer(levant.id)]
    await prisma.culture.update({ where: { id: partie.id }, data: { plancheId: couchant.id } })
    await arroser({ cultureIds: [restee.id, partie.id], planchesVues: { [restee.id]: levant.id, [partie.id]: levant.id } }, 200)
    expect(await arrosages()).toEqual([[levant.id, 35]])
    expect((await prisma.culture.findUniqueOrThrow({ where: { id: partie.id } })).derniereIrrigation).toBeNull()
  })

  it('planche retirée, planche donnée depuis, écran d’avant la mise à jour, valeur illisible', async () => {
    const levant = await planche('levant')
    const [sansPlanche, posee] = [await semer(null), await semer(levant.id)]
    expect((await arroser({ cultureIds: [sansPlanche.id], planchesVues: { [sansPlanche.id]: levant.id } }, 409)).error).toContain('« Radis » n’est plus sur levant, ni sur aucune autre planche')
    expect((await arroser({ cultureIds: [posee.id], planchesVues: { [posee.id]: null } }, 409)).error).toContain('« Radis » est maintenant sur levant : la culture a été déplacée')
    await arroser({ cultureIds: [posee.id], planchesVues: ['levant'] }, 400)
    expect(await arrosages()).toEqual([])
    await arroser({ cultureIds: [posee.id] }, 200)
    expect(await arrosages()).toEqual([[levant.id, 35]])
  })
})
