/**
 * Registre de culture lu sur PostgreSQL : un apport noté sur la planche, sans
 * culture nommée, revient à la culture en place ce jour-là, ou à la suivante
 * si la planche est nue. Et une ancienne ligne qui désigne la planche par son
 * nom y figure comme dans l'historique de la planche.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, email: 'qa@example.invalid' } } }),
  getUserId: (session: { user: { id: string } }) => session.user.id,
}))

import { GET } from '@/app/api/tracabilite/registre-culture/route'
import { chargerApports } from '@/lib/fertilisation/charger-apports'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const propre = (texte?: string) => texte?.replace(/[\u00a0\u202f]/g, ' ')

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('registre de culture : apports de la planche, PostgreSQL', () => {
  const ferme = randomUUID()
  const compost = `Compost fictif ${ferme}`
  const ids = { planche: '', radis: 0, tomate: 0 }
  type Entree = { id: number; chronologie: { date: string; type: string; precision?: string }[] }

  const lire = async () => {
    const res = await GET(new NextRequest('http://localhost/api/tracabilite/registre-culture?annee=2026'))
    expect(res.status).toBe(200)
    const corps = (await res.json()) as { registre: Entree[]; stats: { totalInterventions: number } }
    const fertilisations = (id: number) => corps.registre.find((c) => c.id === id)!.chronologie
      .filter((e) => e.type.toLowerCase() === 'fertilisation').map((e) => `${e.date} ${propre(e.precision) ?? ''}`.trim())
    return { fertilisations, stats: corps.stats }
  }
  const noter = (data: Record<string, unknown>) =>
    prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, intrantUnite: 'kg', fertilisantId: compost, intrantNom: compost, dureeMinutes: 30, ...data } as never })

  beforeAll(async () => {
    identite.userId = ferme
    await prisma.user.create({ data: { id: ferme, email: `${ferme}@example.invalid` } })
    await prisma.fertilisant.create({ data: { ...ficheNommee(compost), type: 'Organique', n: 1.5, p: 0.8, k: 1.2 } })
    const espece = await prisma.espece.create({ data: { userId: ferme, nom: `Légume fictif ${ferme}` } })
    ids.planche = (await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 1', largeur: 1, longueur: 10 } })).id
    const culture = (dates: Record<string, Date>) =>
      prisma.culture.create({ data: { userId: ferme, especeId: espece.id, plancheId: ids.planche, annee: 2026, ...dates } })
    ids.radis = (await culture({ dateSemis: jour('2026-03-01'), dateRecolte: jour('2026-04-15'), finRecolte: jour('2026-04-30') })).id
    ids.tomate = (await culture({ dateSemis: jour('2026-06-01'), dateRecolte: jour('2026-09-01'), finRecolte: jour('2026-09-30') })).id
  })

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: ferme } })
    await prisma.fertilisant.deleteMany({ where: { id: compost } })
    await prisma.$disconnect()
  })

  it('le compost épandu au pied des radis en mars reste au cahier des radis', async () => {
    const apport = await noter({ date: jour('2026-03-20'), plancheId: ids.planche, intrantQuantite: 20 })
    const importe = await prisma.fertilisation.create({ data: { userId: ferme, plancheId: ids.planche, fertilisantId: compost, quantite: 100, date: jour('2026-03-21') } })
    const { fertilisations, stats } = await lire()
    expect(fertilisations(ids.radis)).toEqual([
      `2026-03-20 ${compost}, 20 kg, soit N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg`,
      '2026-03-21 N 1,5 kg · P₂O₅ 0,8 kg · K₂O 1,2 kg',
    ])
    expect(fertilisations(ids.tomate)).toEqual([])
    // Chaque apport est compté une fois, pas une fois par culture de la planche.
    expect(stats.totalInterventions).toBe(2)
    await prisma.intervention.delete({ where: { id: apport.id } })
    await prisma.fertilisation.delete({ where: { id: importe.id } })
  })

  it('la fumure de fond épandue sur planche nue revient à la culture qu’elle prépare', async () => {
    const apport = await noter({ date: jour('2026-05-15'), plancheId: ids.planche, intrantQuantite: 30 })
    const { fertilisations } = await lire()
    expect(fertilisations(ids.radis)).toEqual([])
    expect(fertilisations(ids.tomate)).toEqual([`2026-05-15 ${compost}, 30 kg, soit N 0,45 kg · P₂O₅ 0,24 kg · K₂O 0,36 kg`])
    await prisma.intervention.delete({ where: { id: apport.id } })
  })

  it('une ancienne ligne qui désigne la planche par son nom figure au cahier comme à l’historique', async () => {
    const apport = await noter({ date: jour('2026-06-20'), plancheId: 'Nord 1', intrantQuantite: 5 })
    const historique = await chargerApports(prisma, ferme, { annee: 2026, plancheIds: [ids.planche] })
    const { fertilisations } = await lire()
    expect(historique.map((a) => a.cle)).toEqual([`intervention:${apport.id}`])
    expect(fertilisations(ids.tomate)).toEqual([`2026-06-20 ${compost}, 5 kg, soit N 75 g · P₂O₅ 40 g · K₂O 60 g`])
    await prisma.intervention.delete({ where: { id: apport.id } })
  })
})
