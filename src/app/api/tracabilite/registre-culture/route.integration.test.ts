/**
 * Cahier de culture sur PostgreSQL (revue du 2026-12-19) : une vivace binée
 * dans l'année sans jalon ni pesée de l'année y figure avec son binage ; une
 * perte saisie sur un lot déjà livré en partie par un bon (sortie par le
 * journal, le lot garde son statut) y figure à son jour.
 *
 * Base jetable du banc uniquement :
 *   TEST_DATABASE_URL=… node scripts/tests-integration.mjs src/app/api/tracabilite/registre-culture/route.integration.test.ts
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, email: 'qa@example.invalid' } } }),
  getUserId: (s: { user: { id: string } }) => s.user.id,
}))

import prisma from '@/lib/prisma'
import { GET as cahier } from './route'
import { GET as listerSorties, POST as sortir } from '@/app/api/consommations/route'
import { DELETE as annulerSortie } from '@/app/api/consommations/[id]/route'
import { agirSurDocument, creerDocument } from '@/lib/commercial/service'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { estBaseTestJetable } from '@/lib/__tests__/helpers/base-test-jetable'

const active = estBaseTestJetable(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL)
const suffixe = randomUUID().slice(0, 8)
const U = `cahier-${suffixe}`
const AUTRE = `cahier-autre-${suffixe}`
const j = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

type Culture = { id: number; chronologie: Array<{ date: string; type: string; description: string }>; interventions: Array<{ date: string }>; traitementsPhyto: Array<{ date: string }> }
async function lireCahier(userId: string, query = 'annee=2026'): Promise<{ registre: Culture[] }> {
  identite.userId = userId
  const res = await cahier(new NextRequest(`http://localhost/api/tracabilite/registre-culture?${query}`))
  expect(res.status).toBe(200)
  return res.json()
}

describe.skipIf(!active)('cahier de culture sur PostgreSQL', () => {
  let asperges: number, radis: number, lot: number, especeRadis: string, vivaceAutre: number

  beforeAll(async () => {
    for (const id of [U, AUTRE]) {
      await prisma.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } })
      await prisma.exploitation.create({ data: {
        userId: id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal',
        adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid',
      } })
    }
    await prisma.destination.upsert({ where: { id: 'Pertes' }, create: { id: 'Pertes' }, update: {} })
    const asperge = await prisma.espece.create({ data: { userId: U, nom: `Asperge ${suffixe}`, vivace: true } })
    const radisEspece = await prisma.espece.create({ data: { userId: U, nom: `Radis ${suffixe}`, rendement: 2, uniteRendement: 'kg_m2' } })
    especeRadis = radisEspece.id
    const planche = await prisma.planche.create({ data: { userId: U, nom: `P1 ${suffixe}`, largeur: 1, longueur: 10 } })
    asperges = (await prisma.culture.create({ data: { userId: U, especeId: asperge.id, plancheId: planche.id, annee: 2025, datePlantation: j('2025-04-10'), plantationFaite: true } })).id
    // Binage réalisé en 2026 sur l'aspergeraie, sans jalon ni pesée de 2026 ; un traitement prévu, non fait.
    await prisma.intervention.create({ data: { userId: U, type: 'binage', date: j('2026-04-15'), fait: true, cultureId: asperges, plancheId: planche.id } })
    await prisma.intervention.create({ data: { userId: U, type: 'binage', date: j('2026-07-01'), fait: false, cultureId: asperges, plancheId: planche.id } })

    radis = (await prisma.culture.create({ data: { userId: U, especeId: radisEspece.id, annee: 2026 } })).id
    lot = (await prisma.recolte.create({ data: { userId: U, especeId: radisEspece.id, cultureId: radis, quantite: 10, unite: 'kg', date: j('2026-09-01') } })).id

    const especeAutre = await prisma.espece.create({ data: { userId: AUTRE, nom: `Rhubarbe ${suffixe}`, vivace: true } })
    vivaceAutre = (await prisma.culture.create({ data: { userId: AUTRE, especeId: especeAutre.id, annee: 2024 } })).id
    await prisma.intervention.create({ data: { userId: AUTRE, type: 'paillage', date: j('2026-03-03'), fait: true, cultureId: vivaceAutre } })
  })

  afterAll(async () => {
    if (!active) return
    for (const id of [U, AUTRE]) {
      await prisma.mouvementStockCommercial.deleteMany({ where: { userId: id } })
      await prisma.consommation.deleteMany({ where: { userId: id } })
      await prisma.documentCommercial.deleteMany({ where: { userId: id } })
      await prisma.recolte.deleteMany({ where: { userId: id } })
      await prisma.intervention.deleteMany({ where: { userId: id } })
      await prisma.culture.deleteMany({ where: { userId: id } })
      await prisma.planche.deleteMany({ where: { userId: id } })
      await prisma.client.deleteMany({ where: { userId: id } })
      await prisma.espece.deleteMany({ where: { userId: id } })
      await prisma.exploitation.deleteMany({ where: { userId: id } })
      await prisma.user.deleteMany({ where: { id } })
    }
  })

  it('une vivace binée dans l’année figure au cahier avec son binage réalisé, même filtrée par son identifiant', async () => {
    const { registre } = await lireCahier(U)
    const a = registre.find((c) => c.id === asperges)
    expect(a).toBeDefined()
    expect(a!.interventions.map((i) => i.date)).toEqual(['2026-04-15'])
    const seule = await lireCahier(U, `annee=2026&cultureId=${asperges}`)
    expect(seule.registre.map((c) => c.id)).toEqual([asperges])
    // L'autre exploitation ne voit que sa propre vivace.
    expect((await lireCahier(AUTRE)).registre.map((c) => c.id)).toEqual([vivaceAutre])
  })

  it('un traitement saisi sur la planche seule revient à la culture en place ce jour-là', async () => {
    const tomate = await prisma.espece.create({ data: { userId: U, nom: `Tomate ${suffixe}` } })
    const planche = await prisma.planche.create({ data: { userId: U, nom: `P2 ${suffixe}`, largeur: 1, longueur: 10 } })
    const culture = await prisma.culture.create({ data: {
      userId: U, especeId: tomate.id, plancheId: planche.id, annee: 2026,
      dateSemis: j('2026-02-15'), datePlantation: j('2026-05-10'), dateRecolte: j('2026-07-15'),
    } })
    await prisma.recolte.create({ data: { userId: U, especeId: tomate.id, cultureId: culture.id, quantite: 12, unite: 'kg', date: j('2026-09-12') } })
    await prisma.intervention.createMany({ data: [
      { type: 'traitement_phyto', date: j('2026-04-10') },
      { type: 'travail_sol', date: j('2026-05-05') },
      { type: 'traitement_phyto', date: j('2026-08-20') },
      { type: 'traitement_phyto', date: j('2026-10-05') },
    ].map((i) => ({ ...i, userId: U, fait: true, plancheId: planche.id })) })

    const { registre } = await lireCahier(U, `annee=2026&cultureId=${culture.id}`)
    expect(registre[0].traitementsPhyto.map((i) => i.date)).toEqual(['2026-08-20'])
    expect(registre[0].interventions.map((i) => i.date)).toEqual(['2026-05-05'])
  })

  it('une perte sur un lot livré en partie par un bon figure au cahier, le lot restant en stock', async () => {
    identite.userId = U
    const client = await prisma.client.create({ data: { userId: U, nom: 'Client fictif' } })
    const contenu = contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: '2026-09-05', dateValidite: null, dateLivraison: null, objet: 'BL fictif',
      lignes: [{ description: 'Radis fictif', quantite: 4, unite: 'kg', prixUnitaire: 3, tauxTVA: 5.5, articleStockType: 'recolte', articleStockId: String(lot) }] })
    const bl = await creerDocument(U, randomUUID(), contenu)
    await agirSurDocument(U, bl.id, 'emettre')
    await agirSurDocument(U, bl.id, 'livrer', '2026-09-05')

    const res = await sortir(new NextRequest('http://localhost/api/consommations', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ especeId: especeRadis, quantite: 2, unite: 'kg', destinationId: 'Pertes', date: '2026-09-10' }),
    }))
    expect(res.status).toBe(201)
    expect((await prisma.recolte.findUniqueOrThrow({ where: { id: lot } })).statut).toBe('en_stock')

    const r = (await lireCahier(U)).registre.find((c) => c.id === radis)
    expect(r!.chronologie.map((e) => [e.date, e.type, e.description])).toContainEqual(['2026-09-10', 'sortie', 'Perte : 2 kg'])

    // Revue du 2026-12-19 : la même perte se retrouve dans Consommations avec son lot,
    // et son annulation rend les 2 kg au lot du bon.
    const lister = async () => (await (await listerSorties(new NextRequest('http://localhost/api/consommations'))).json()) as
      { consommations: Array<{ id: number; quantite: number; _count: { lots: number } }>; stocksNet: Record<string, { stockNet: number }> }
    const liste = await lister()
    expect(liste.consommations.map((c) => [c.quantite, c._count.lots])).toEqual([[2, 1]])
    expect(liste.stocksNet[especeRadis].stockNet).toBe(4)
    const id = String(liste.consommations[0].id)
    expect((await annulerSortie(new NextRequest(`http://localhost/api/consommations/${id}`), { params: Promise.resolve({ id }) })).status).toBe(200)
    expect((await lister()).stocksNet[especeRadis].stockNet).toBe(6)
  })
})
