/**
 * Lait d'un fromage déjà fait, écarté après coup (revue du 2026-12-19) : chaque
 * écriture qui l'écarte nomme le lot dans sa réponse. Vraies routes sur
 * PostgreSQL, seule l'identité est simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({
    error: null,
    session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } },
  }),
}))

import prisma from '@/lib/prisma'
import * as animaux from '@/app/api/elevage/animaux/route'
import * as animalParId from '@/app/api/elevage/animaux/[id]/route'
import * as collectes from '@/app/api/elevage/collectes-lait/route'
import * as composition from '@/app/api/elevage/lots/[id]/animaux/route'
import * as fromages from '@/app/api/elevage/lots-fromage/route'
import * as injections from '@/app/api/elevage/soins/[id]/injections/route'
import * as soins from '@/app/api/elevage/soins/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const jour = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const req = (chemin: string, method: string, corps?: object) => new NextRequest(`http://localhost/api/elevage/${chemin}`, {
  method, ...(corps ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) } : {}),
})
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
async function donnees(reponse: Response) {
  const corps = await reponse.json()
  expect(reponse.status, JSON.stringify(corps)).toBe(201)
  return corps.data
}

const DELAIS = { tempsAttenteLaitJ: 5, tempsAttenteViandeJ: 5 }
const TRAITE = { date: jour(0), traite: 'Matin', quantiteLitres: 2 }
const FAIT = { date: jour(-1), type: 'Traitement', produit: 'Produit fictif', fait: true, ...DELAIS }
const PLANIFIE = { date: jour(-1), type: 'Traitement', produit: 'Produit fictif', fait: false, datePrevue: jour(-1) }

type Ferme = { lotId: number; animalId: number; collecteId: string; fromageId: string }

describe.skipIf(!active)('lait écarté après la fabrication', () => {
  // Heure figée à midi : la suite garde le même jour civil si minuit passe entre deux cas.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${jour(0)}T11:00:00Z`) }) })
  afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect() })

  const soigner = async (animalId: number, soin: object) => (await donnees(await soins.POST(req('soins', 'POST', { animalId, ...soin })))).id as number

  /** Fromage fait avec la traite de l'animal, ou avec celle du lot qu'il va rejoindre sous traitement. */
  async function ferme(traite: 'animal' | 'lot'): Promise<Ferme> {
    const userId = randomUUID()
    identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    const espece = await prisma.especeAnimale.create({ data: { id: `chevre_test_${userId.slice(0, 8)}`, userId, nom: 'Chèvre de test', type: 'mammifere_petit', production: 'lait' } })
    const { id: lotId } = await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Lot fictif', quantiteInitiale: 6, quantiteActuelle: 6 } })
    const { id: animalId } = await prisma.animal.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Chèvre fictive', sexe: 'femelle' } })
    if (traite === 'lot') await soigner(animalId, FAIT)
    const collecte = await donnees(await collectes.POST(req('collectes-lait', 'POST', { ...TRAITE, ...(traite === 'lot' ? { lotId } : { animalId }) })))
    const fromage = await donnees(await fromages.POST(req('lots-fromage', 'POST', { dateFabrication: jour(0), typeFromage: 'Frais', volumeLaitUtiliseL: 2, nbPieces: 4, poidsTotalKg: 0.3, collecteIds: [collecte.id] })))
    expect(await prisma.collecteLait.findUniqueOrThrow({ where: { id: collecte.id } })).toMatchObject({ ecarteAttente: false, lotFromageId: fromage.id })
    return { lotId, animalId, collecteId: collecte.id, fromageId: fromage.id }
  }

  it.each<[string, 'animal' | 'lot', (f: Ferme) => Promise<Response>]>([
    ['un soin saisi après coup', 'animal', async ({ animalId }) => soins.POST(req('soins', 'POST', { animalId, ...FAIT }))],
    ['un soin planifié marqué fait', 'animal', async ({ animalId }) =>
      soins.PATCH(req('soins', 'PATCH', { id: await soigner(animalId, PLANIFIE), fait: true, date: jour(-1), ...DELAIS }))],
    ['une injection réalisée', 'animal', async ({ animalId }) => {
      const id = await soigner(animalId, { ...PLANIFIE, nbInjections: 2, intervalleInjectionsHeures: 24 })
      const injection = await prisma.injectionSoin.findFirstOrThrow({ where: { soinId: id }, orderBy: { numero: 'asc' } })
      return injections.PATCH(req(`soins/${id}/injections`, 'PATCH', { injectionId: injection.id, statut: 'realisee', dateRealisee: jour(-1), ...DELAIS }), params(id))
    }],
    ['un soin supprimé, la traite restant couverte par un autre', 'animal', async ({ animalId, collecteId }) => {
      const efface = await soigner(animalId, FAIT)
      await soigner(animalId, FAIT)
      // Traite revenue dans le lait utilisable : le recalcul de la suppression l'écarte.
      await prisma.collecteLait.update({ where: { id: collecteId }, data: { ecarteAttente: false } })
      return soins.DELETE(req(`soins?id=${efface}`, 'DELETE', { annulation: { nature: 'erreur_saisie', motif: 'Soin saisi deux fois' } }))
    }],
    ['un animal ajouté au lot', 'lot', ({ animalId, lotId }) => composition.POST(req(`lots/${lotId}/animaux`, 'POST', { ajouter: [animalId], retirer: [] }), params(lotId))],
    ['une fiche changée de lot', 'lot', ({ animalId, lotId }) => animaux.PATCH(req('animaux', 'PATCH', { id: animalId, lotId }))],
    ['une fiche réécrite', 'lot', ({ animalId, lotId }) => animalParId.PUT(req(`animaux/${animalId}`, 'PUT', { lotId }), params(animalId))],
    ['une traite écartée à la main', 'animal', ({ collecteId }) => collectes.PATCH(req('collectes-lait', 'PATCH', { id: collecteId, ecarteAttente: true }))],
    ['une traite saisie de nouveau, écartée', 'animal', ({ animalId, fromageId }) =>
      collectes.POST(req('collectes-lait', 'POST', { ...TRAITE, animalId, lotFromageId: fromageId, ecarteAttente: true }))],
  ])('%s nomme le fromage déjà fait', async (_cas, traite, ecrire) => {
    const f = await ferme(traite)
    const reponse = await ecrire(f)
    const corps = await reponse.json()
    expect(reponse.ok, JSON.stringify(corps)).toBe(true)
    expect(corps.fromagesEcartes?.lots).toEqual([expect.objectContaining({ lotFromageId: f.fromageId, laitEcarte: { collectes: 1, litres: 2 } })])
    expect((await prisma.collecteLait.findUniqueOrThrow({ where: { id: f.collecteId } })).ecarteAttente).toBe(true)
  })
})
