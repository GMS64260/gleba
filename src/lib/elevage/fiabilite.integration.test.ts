/**
 * Fiches d'élevage du 2026-12-27 par leurs routes, sur PostgreSQL. Base jetable
 * uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import * as abattages from '@/app/api/elevage/abattages/route'
import * as aliments from '@/app/api/elevage/aliments/route'
import * as animal from '@/app/api/elevage/animaux/[id]/route'
import * as animaux from '@/app/api/elevage/animaux/route'
import * as lots from '@/app/api/elevage/lots/route'
import * as rations from '@/app/api/elevage/rations/route'
import * as soins from '@/app/api/elevage/soins/route'
import * as ventes from '@/app/api/elevage/ventes/route'
import { composerLot } from '@/lib/elevage/composition-lot'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const routes = { abattages, aliments, animaux, lots, rations, soins, ventes }
const appel = async <R extends keyof typeof routes>(
  route: R, method: keyof (typeof routes)[R] & ('GET' | 'POST' | 'PATCH'), corps?: object, recherche = '',
) => {
  const traiter = routes[route][method] as (r: NextRequest) => Promise<Response>
  const r = await traiter(new NextRequest(`http://localhost/api/elevage/${route}${recherche}`, {
    method, ...(corps && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }),
  }))
  return { status: r.status, json: await r.json() }
}
const jour = (s: string) => new Date(`${s}T12:00:00Z`)

describe.skipIf(!active)('fiabilité de l’élevage', () => {
  let userId: string
  const lot = async (id: string, nom: string, quantite = 6) => {
    const especeAnimaleId = `${id}_${userId}`
    await prisma.especeAnimale.create({ data: { id: especeAnimaleId, nom, type: 'autre', production: 'mixte', userId } })
    return prisma.lotAnimaux.create({ data: { userId, especeAnimaleId, nom, quantiteInitiale: quantite, quantiteActuelle: quantite, statut: 'actif', dateArrivee: jour('2026-01-10') } })
  }
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  // Lot payé 1 000 €, poule valorisée 200 € à l'intérieur : la retirer portait les achats à 1 200 €.
  it('changer un animal de groupe ne crée pas un second achat', async () => {
    const [paye, autre] = [await lot('poule', 'Lot acheté'), await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: `poule_${userId}`, nom: 'Sans prix', quantiteInitiale: 1, quantiteActuelle: 1, statut: 'actif' } })]
    expect((await appel('lots', 'PATCH', { id: paye.id, prixAchatTotal: 1000 })).status).toBe(200)
    const cree = await appel('animaux', 'POST', { especeAnimaleId: `poule_${userId}`, identifiant: 'P1', sexe: 'femelle', lotId: paye.id, prixAchat: 200, prixAchatInclusDansLot: true, dateArrivee: '2026-01-10' })
    expect(cree.status, JSON.stringify(cree.json)).toBe(201)
    const id = cree.json.data.id as number
    const achats = async () => (await prisma.depenseManuelle.findMany({ where: { userId } })).reduce((n, d) => n + d.montant, 0)
    expect(await achats()).toBe(1000)

    expect(await composerLot(userId, paye.id, { ajouter: [], retirer: [id] })).toMatchObject({ ok: true })
    expect(await prisma.animal.findUnique({ where: { id } })).toMatchObject({ lotId: null, prixAchat: 200, prixAchatInclusDansLot: true })
    expect(await achats()).toBe(1000)
    // Par la fiche, vers un lot sans prix, puis hors de tout lot.
    const fiche = (corps: object) => animal.PUT(new NextRequest('http://localhost/api', { method: 'PUT', body: JSON.stringify(corps) }), { params: Promise.resolve({ id: String(id) }) } as never)
    for (const lotId of [autre.id, null]) {
      const r = await fiche({ lotId })
      expect(r.status, await r.clone().text()).toBe(200)
      expect(await achats()).toBe(1000)
    }
    // Le lot ne porte plus d'achat : celui de la poule redevient le sien.
    expect((await appel('lots', 'PATCH', { id: paye.id, prixAchatTotal: null })).status).toBe(200)
    expect(await achats()).toBe(200)
  })

  it('un rucher ne s’abat pas et garde son effectif', async () => {
    const rucher = await lot('abeille', 'Rucher du verger')
    const r = await appel('abattages', 'POST', { lotId: rucher.id, date: '2026-10-01', quantite: 1, destination: 'auto_consommation' })
    expect(r).toMatchObject({ status: 422, json: { code: 'RUCHE_NON_ABATTABLE' } })
    expect(await prisma.lotAnimaux.findUnique({ where: { id: rucher.id } })).toMatchObject({ quantiteActuelle: 6 })
    expect(await prisma.abattage.count({ where: { userId } })).toBe(0)
  })

  it('refuse une carcasse plus lourde que le vif, à la création et à la correction', async () => {
    const brebis = await lot('brebis', 'Brebis')
    const corps = { lotId: brebis.id, date: '2026-10-01', quantite: 1, destination: 'auto_consommation' }
    expect(await appel('abattages', 'POST', { ...corps, poidsVif: 12, poidsCarcasse: 30 })).toMatchObject({ status: 422, json: { champ: 'poidsCarcasse' } })
    const { json } = await appel('abattages', 'POST', { ...corps, poidsVif: 30, poidsCarcasse: 12 })
    expect(await appel('abattages', 'PATCH', { id: json.data.id, poidsVif: 10 })).toMatchObject({ status: 422 })
    // Ligne d'avant ce refus : ses autres champs restent corrigeables.
    await prisma.abattage.update({ where: { id: json.data.id }, data: { poidsVif: 10 } })
    expect(await appel('abattages', 'PATCH', { id: json.data.id, poidsVif: 10, poidsCarcasse: 12, notes: 'Vu' })).toMatchObject({ status: 200 })
  })

  it('annonce toutes les ventes et rend les plus anciennes à la demande', async () => {
    await prisma.venteProduit.createMany({ data: Array.from({ length: 1003 }, (_, i) => ({ userId, date: new Date(Date.UTC(2026, 11, 20) - i * 6 * 3_600_000), type: 'autre', description: `V${i}`, quantite: 1, unite: 'piece', prixUnitaire: 1, prixTotal: 1 })) })
    const premiere = await appel('ventes', 'GET', undefined, '?annee=2026&limit=500')
    expect(premiere.json.meta).toMatchObject({ total: 1003, affiches: 500 })
    const suite = await appel('ventes', 'GET', undefined, '?annee=2026&limit=1500')
    expect(suite.json.data).toHaveLength(1003)
    expect(suite.json.data.at(-1).description).toBe('V1002')
  })

  it('un soin planifié se lit dans l’année de son échéance', async () => {
    const brebis = await lot('brebis', 'Brebis')
    await prisma.soinAnimal.create({ data: { userId, lotId: brebis.id, type: 'parage', date: jour('2026-12-27'), datePrevue: jour('2027-01-03'), fait: false } })
    expect((await appel('soins', 'GET', undefined, '?annee=2026')).json.meta.total).toBe(0)
    expect((await appel('soins', 'GET', undefined, '?annee=2027')).json.meta.total).toBe(1)
    await prisma.soinAnimal.updateMany({ where: { userId }, data: { fait: true } })
    expect((await appel('soins', 'GET', undefined, '?annee=2026')).json.meta.total).toBe(1)
  })

  it('une ration de chèvres ne va pas au rucher ; un plan ancien reste modifiable', async () => {
    const rucher = await lot('abeille', 'Rucher'), chevres = await lot('chevre', 'Chèvres')
    const plan = { nom: 'Lactation', profilEspece: 'caprin', poidsVif: 65, composition: [] }
    expect(await appel('rations', 'POST', { ...plan, lotId: rucher.id })).toMatchObject({ status: 400, json: { error: expect.stringContaining('Sans lot') } })
    expect((await appel('rations', 'POST', plan)).status).toBe(201)
    const { json, status } = await appel('rations', 'POST', { ...plan, lotId: chevres.id })
    expect(status).toBe(201)
    await prisma.planRation.update({ where: { id: json.data.id }, data: { lotId: rucher.id } })
    expect((await appel('rations', 'PATCH', { ...plan, id: json.data.id, lotId: rucher.id, poidsVif: 70 })).status).toBe(200)
    expect((await appel('rations', 'PATCH', { ...plan, id: json.data.id, lotId: rucher.id, profilEspece: 'ovin' })).status).toBe(400)
  })

  it('une correction de stock ouverte avant une distribution ne l’annule pas', async () => {
    const id = `foin-${userId}`
    await prisma.aliment.create({ data: { id, nom: 'Foin', type: 'fourrage', ownerUserId: userId } })
    await prisma.userStockAliment.create({ data: { userId, alimentId: id, stock: 1 } })
    expect(await appel('aliments', 'PATCH', { id, stock: 6, stockLu: 5 })).toMatchObject({ status: 409, json: { stockActuel: 1 } })
    expect(await prisma.userStockAliment.findFirst({ where: { userId } })).toMatchObject({ stock: 1 })
    expect((await appel('aliments', 'PATCH', { id, stock: 2, stockLu: 1 })).status).toBe(200)
  })
})
