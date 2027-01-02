// Régressions de la revue : routes réelles, stockage entièrement en mémoire.
// Aucun chargement d'environnement, client SQL, compte ou service externe.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  auth: vi.fn(), transaction: vi.fn(), execute: vi.fn(), query: vi.fn(),
  animalAvant: vi.fn(), animalTx: vi.fn(), animalUpdate: vi.fn(), animalUpdateMany: vi.fn(),
  venteAvant: vi.fn(), venteTx: vi.fn(), venteCreate: vi.fn(), venteUpdate: vi.fn(),
  miroir: vi.fn(), deleteMiroir: vi.fn(), creerFacture: vi.fn(), annulerFacture: vi.fn(),
  oeufsSync: vi.fn(), oeufsDelete: vi.fn(), rucheSync: vi.fn(), rucheDelete: vi.fn(),
  mouvementFromage: vi.fn(), mouvementFromageUpdate: vi.fn(), lotFromage: vi.fn(), pointage: vi.fn(),
  promesses: vi.fn(),
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: m.auth }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createVenteFromVenteProduit: m.miroir, deleteAutoEntry: m.deleteMiroir }))
vi.mock('@/lib/facture-utils', () => ({ creerFacture: m.creerFacture, annulerFactureLiee: m.annulerFacture }))
vi.mock('@/lib/comptabilite/projection-reglements', () => ({ enrichirVentesElevageReglements: vi.fn() }))
vi.mock('@/lib/comptabilite/suivi-ecriture', () => ({ chargerSuiviDesSources: vi.fn(), cleSource: vi.fn() }))
vi.mock('@/lib/comptabilite/suivi-reglement-source', () => ({
  suiviReglementActif: async () => null, verifierPointageDetaille: m.pointage }))
// Stock promis en ligne : rejoué sur base réelle par `boutique-stock-promis.integration.test.ts`.
vi.mock('@/lib/boutique/stock-promis', () => ({
  lirePromessesBoutique: m.promesses, controlerPromessesBoutique: vi.fn(), corpsRefusStockPromis: () => null,
}))
vi.mock('@/lib/elevage/stock-oeufs-vente', () => ({
  StockOeufsVenteError: class extends Error {}, synchroniserStockOeufsVente: m.oeufsSync,
  supprimerStockOeufsVente: m.oeufsDelete,
}))
vi.mock('@/lib/elevage/stock-ruche', () => ({
  StockRucheError: class extends Error {}, synchroniserStockRucheVente: m.rucheSync,
  supprimerStockRucheVente: m.rucheDelete,
}))
vi.mock('@/lib/prisma', () => ({ default: {
  animal: { findFirst: m.animalAvant }, venteProduit: { findFirst: m.venteAvant },
  lotFromage: { findFirst: m.lotFromage }, exploitation: { findUnique: async () => ({ devise: 'EUR' }) },
  venteManuelle: { findMany: async () => [] }, cibleReglement: { findMany: async () => [] },
  $transaction: m.transaction,
} }))

import { POST, PATCH, DELETE } from '@/app/api/elevage/ventes/route'
import { vueVersion } from '@/lib/api/etat-vu'

const tx = {
  $executeRaw: m.execute, $queryRaw: m.query,
  animal: { findFirst: m.animalTx, update: m.animalUpdate, updateMany: m.animalUpdateMany },
  venteProduit: { findFirst: m.venteTx, create: m.venteCreate, update: m.venteUpdate },
  mouvementFromage: { create: m.mouvementFromage, deleteMany: vi.fn(), updateMany: m.mouvementFromageUpdate },
  lotFromage: { findFirst: m.lotFromage },
  venteManuelle: { findFirst: vi.fn() },
}
const request = (method: string, body?: object, query = '') => new NextRequest(
  `http://local.test/api/elevage/ventes${query}`, {
    method,
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  },
)
const venteInitiale = () => ({
  id: 11, version: 0, userId: 'review', date: new Date('2026-10-28T10:00:00Z'), type: 'oeufs',
  quantite: 12, unite: 'unite', prixUnitaire: 1, prixTotal: 12, client: 'Client test',
  paye: false, annule: false, factureId: null, animalId: null, lotFromageId: null,
  tauxTVA: 5.5, notes: null, description: null, destinationId: null,
})
let courante: ReturnType<typeof venteInitiale>
let autreVenteActive: { id: number } | null
let animal: { id: number; statut: string; dateSortie?: Date | null; causeSortie?: string | null; dateNaissance?: Date | null; dateArrivee?: Date | null }
let creees: Record<string, unknown>[]
let tail: Promise<unknown>

beforeEach(() => {
  vi.resetAllMocks()
  courante = venteInitiale()
  autreVenteActive = null
  animal = { id: 501, statut: 'actif' }
  creees = []
  tail = Promise.resolve()
  m.auth.mockResolvedValue({ error: null, session: { user: { id: 'review' } } })
  m.pointage.mockResolvedValue({})
  m.query.mockResolvedValue([])
  m.execute.mockResolvedValue(1)
  m.annulerFacture.mockResolvedValue({ ok: true })
  m.venteAvant.mockImplementation(async () => structuredClone(courante))
  // Recherche d'une AUTRE vente active du même animal (annulation) : aucune par défaut.
  m.venteTx.mockImplementation(async (args?: { where?: { id?: unknown } }) =>
    typeof args?.where?.id === 'object' && args.where.id !== null ? autreVenteActive : structuredClone(courante))
  m.venteUpdate.mockImplementation(async ({ data }) => {
    // Comme la base : l'incrément de version s'applique, il ne se stocke pas tel quel.
    const { version, ...champs } = data as { version?: { increment: number } } & Record<string, unknown>
    Object.assign(courante, champs, version ? { version: (courante as { version: number }).version + version.increment } : {})
    return structuredClone(courante)
  })
  m.venteCreate.mockImplementation(async ({ data }) => {
    const ligne = { id: 100 + creees.length, ...data }
    creees.push(ligne)
    return structuredClone(ligne)
  })
  m.animalAvant.mockImplementation(async () => structuredClone(animal))
  m.animalTx.mockImplementation(async () => structuredClone(animal))
  m.animalUpdate.mockImplementation(async ({ data }) => { Object.assign(animal, data); return structuredClone(animal) })
  m.animalUpdateMany.mockImplementation(async ({ where, data }) => {
    if (!where.statut || where.statut === animal.statut) Object.assign(animal, data)
    return { count: 1 }
  })
  // Sérialisation plus forte que PostgreSQL : les transactions entières sont
  // séquentielles. Une anomalie persistante ne dépend donc pas d'un faux mutex.
  m.transaction.mockImplementation((fn) => {
    const run = tail.then(() => fn(tx))
    tail = run.then(() => undefined, () => undefined)
    return run
  })
})

describe('Fiabilité des ventes élevage', () => {
  // Une ferme saisit le soir les ventes du lendemain ; au-delà, le stock baisserait des jours trop tôt.
  it('une vente se date de demain au plus tard, à la saisie comme à la correction', async ({ onTestFinished }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 0, 30) })
    onTestFinished(() => { vi.useRealTimers() })
    // Demain, plus un jour de marge pour l'Outre-mer.
    const limite = '2027-01-03'
    const tropTot = '2027-01-04'
    const vente = (date: string) => POST(request('POST', { date, type: 'oeufs', quantite: 1, unite: 'douzaine', prixUnitaire: 4 }))
    const refus = await vente(tropTot)
    expect(refus.status).toBe(422)
    expect(await refus.json()).toMatchObject({ champ: 'date', error: expect.stringContaining('de demain au plus tard') })
    expect((await PATCH(request('PATCH', { id: 11, date: tropTot }))).status).toBe(422)
    expect(m.transaction).not.toHaveBeenCalled()
    expect((await vente('2027-01-02')).status).toBe(201)
    expect((await vente(limite)).status).toBe(201)
    expect((await PATCH(request('PATCH', { id: 11, date: limite }))).status).toBe(200)

    // Déjà enregistrée plus loin : ses autres champs restent modifiables.
    courante.date = new Date('2027-01-10T00:00:00.000Z')
    expect((await PATCH(request('PATCH', { id: 11, date: '2027-01-10', client: 'Autre client' }))).status).toBe(200)
  })

  it('P1 : refuse de convertir une vente d’œufs en fromage sans modifier le stock', async () => {
    const res = await PATCH(request('PATCH', { id: 11, type: 'fromage', unite: 'piece' }))
    expect(res.status).toBe(409)
    expect(courante.type).toBe('oeufs')
    expect(m.oeufsDelete).not.toHaveBeenCalled()
    expect(m.mouvementFromage).not.toHaveBeenCalled()
    expect(m.miroir).not.toHaveBeenCalled()
  })

  it('P1 : refuse la conversion d’un animal et le réintègre à l’annulation', async () => {
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, animalId: 501 })
    animal.statut = 'vendu'
    expect((await PATCH(request('PATCH', { id: 11, type: 'autre' }))).status).toBe(409)
    expect((await DELETE(request('DELETE', undefined, '?id=11'))).status).toBe(200)
    expect(courante.annule).toBe(true)
    expect(animal.statut).toBe('actif')
  })

  it('corriger la date de vente d’un animal corrige sa date de sortie au registre (revue du 2026-11-04)', async () => {
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, animalId: 501, date: new Date('2026-10-03T00:00:00.000Z') })
    // La cause est un texte libre de la fiche : réécrite, elle ne détache pas la sortie de sa vente.
    Object.assign(animal, { statut: 'vendu', causeSortie: 'Cédée à un voisin', dateSortie: new Date('2026-10-03T00:00:00.000Z') })
    const res = await PATCH(request('PATCH', { id: 11, date: '2026-09-30' }))
    expect(res.status).toBe(200)
    expect(m.animalUpdateMany).toHaveBeenCalledWith({
      where: { id: 501, userId: 'review', statut: 'vendu' },
      data: { dateSortie: new Date('2026-09-30') },
    })
    expect(animal.dateSortie).toEqual(new Date('2026-09-30'))
  })

  it('le PATCH porte les gardes du POST : un seul animal, plafond, pas de « payée » à crédit', async () => {
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, prixUnitaire: 150, prixTotal: 150, animalId: 501 })
    expect((await PATCH(request('PATCH', { id: 11, quantite: 2 }))).status).toBe(400)
    expect(courante.prixTotal).toBe(150)
    expect((await PATCH(request('PATCH', { id: 11, prixUnitaire: 100_001 }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 11, paye: true, modeReglement: 'À crédit' }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 11, unite: '' }))).status).toBe(400)
    expect(m.venteUpdate).not.toHaveBeenCalled()
    expect(m.miroir).not.toHaveBeenCalled()
  })

  it('ne refait les sorties d’œufs que si la quantité, l’unité ou le jour changent', async () => {
    expect((await PATCH(request('PATCH', { id: 11, client: 'Autre client', paye: true, modeReglement: 'Espèces' }))).status).toBe(200)
    expect((await PATCH(request('PATCH', { id: 11, prixUnitaire: 1.5 }))).status).toBe(200)
    expect(m.oeufsSync).not.toHaveBeenCalled()
    expect(m.promesses).not.toHaveBeenCalled()
    expect((await PATCH(request('PATCH', { id: 11, quantite: 18 }))).status).toBe(200)
    expect(m.oeufsSync).toHaveBeenCalledTimes(1)
    expect(m.promesses).toHaveBeenCalledWith(expect.anything(), 'review', ['oeufs'])
    expect((await PATCH(request('PATCH', { id: 11, date: '2026-10-29' }))).status).toBe(200)
    expect(m.oeufsSync).toHaveBeenCalledTimes(2)
  })

  it('la sortie de cave suit la date corrigée d’une vente de fromage', async () => {
    Object.assign(courante, { type: 'fromage', unite: 'piece', quantite: 2, lotFromageId: 'lot-1' })
    expect((await PATCH(request('PATCH', { id: 11, client: 'Épicerie' }))).status).toBe(200)
    expect(m.mouvementFromageUpdate).not.toHaveBeenCalled()
    expect((await PATCH(request('PATCH', { id: 11, date: '2026-10-25' }))).status).toBe(200)
    expect(m.mouvementFromageUpdate).toHaveBeenCalledWith({
      where: { userId: 'review', venteProduitId: 11 },
      data: { date: new Date('2026-10-25') },
    })
  })

  it.each([
    ['après la date limite de consommation', '2026-10-31', 'date limite de consommation'],
    ['avant la fabrication du lot', '2026-09-30', 'fabriqué le 01/10/2026'],
  ])('refuse de redater une vente de fromage %s, sans toucher la vente ni la cave (FOOD-01)', async (_cas, jour, extrait) => {
    Object.assign(courante, { type: 'fromage', unite: 'piece', quantite: 2, lotFromageId: 'lot-1' })
    m.lotFromage.mockResolvedValue({ dateFabrication: new Date('2026-10-01'), dlc: new Date('2026-10-30'), nbPieces: 4, poidsTotalKg: 2, mouvements: [] })
    const res = await PATCH(request('PATCH', { id: 11, date: jour }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain(extrait)
    expect(m.lotFromage).toHaveBeenCalledWith({
      where: { id: 'lot-1', userId: 'review' },
      select: expect.objectContaining({ dateFabrication: true, dlc: true }),
    })
    expect(m.venteUpdate).not.toHaveBeenCalled()
    expect(m.mouvementFromageUpdate).not.toHaveBeenCalled()
    expect(courante.date).toEqual(new Date('2026-10-28T10:00:00Z'))
  })

  it('redate une vente de fromage le jour même de la DLC', async () => {
    Object.assign(courante, { type: 'fromage', unite: 'piece', quantite: 2, lotFromageId: 'lot-1' })
    m.lotFromage.mockResolvedValue({ dateFabrication: new Date('2026-10-01'), dlc: new Date('2026-10-30'), nbPieces: 4, poidsTotalKg: 2, mouvements: [] })
    expect((await PATCH(request('PATCH', { id: 11, date: '2026-10-30' }))).status).toBe(200)
    expect(m.mouvementFromageUpdate).toHaveBeenCalledTimes(1)
  })

  it('arrondit le total au centime, à la correction comme à la saisie', async () => {
    Object.assign(courante, { type: 'viande', unite: 'kg' })
    expect((await PATCH(request('PATCH', { id: 11, quantite: 0.347, prixUnitaire: 24.9 }))).status).toBe(200)
    expect(courante.prixTotal).toBe(8.64)
    const res = await POST(request('POST', { type: 'viande', quantite: 0.347, unite: 'kg', prixUnitaire: 24.9, paye: false }))
    expect(res.status).toBe(201)
    expect(creees[0].prixTotal).toBe(8.64)
  })

  it('FB-5WCAQ8 : facture au même centime, et garde le total enregistré si quantité et prix reviennent inchangés', async () => {
    m.creerFacture.mockResolvedValue({ id: 77 })
    Object.assign(courante, { type: 'viande', unite: 'kg' })
    expect((await PATCH(request('PATCH', { id: 11, quantite: 0.25, prixUnitaire: 19.9, creerFacture: true }))).status).toBe(200)
    expect(m.creerFacture).toHaveBeenLastCalledWith(tx, expect.objectContaining({ totalTTC: 4.98 }))

    // Ancienne vente facturée 4,97 € : ses notes restent modifiables.
    Object.assign(courante, { prixTotal: 4.97, factureId: 77 })
    expect((await PATCH(request('PATCH', { id: 11, quantite: 0.25, prixUnitaire: 19.9, notes: 'Marché' }))).status).toBe(200)
    expect(courante.prixTotal).toBe(4.97)
  })

  it('annuler une vente ne réactive pas l’animal qu’une autre vente active vise encore', async () => {
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, animalId: 501 })
    animal.statut = 'vendu'
    autreVenteActive = { id: 12 }
    expect((await DELETE(request('DELETE', undefined, '?id=11'))).status).toBe(200)
    expect(courante.annule).toBe(true)
    expect(animal.statut).toBe('vendu')
  })

  it.each([
    ['née et arrivée ce jour-là', { dateNaissance: new Date('2026-10-20T00:00:00Z'), dateArrivee: new Date('2026-10-20T00:00:00Z') }, "l'arrivée"],
    ['née avant, arrivée ce jour-là', { dateNaissance: new Date('2026-08-01T00:00:00Z'), dateArrivee: new Date('2026-10-20T00:00:00Z') }, "l'arrivée"],
    ['née ici, sans arrivée', { dateNaissance: new Date('2026-10-20T00:00:00Z'), dateArrivee: null }, 'la naissance'],
  ])('un animal ne se vend pas avant d’être là, à la saisie comme à la correction : %s (QA-159)', async (_, dates, origine) => {
    Object.assign(animal, dates)
    const vendre = (date: string) => POST(request('POST', { date, type: 'animal_vivant', animalId: 501, quantite: 1, unite: 'unite', prixUnitaire: 42.75, paye: false, client: 'Client test', validationVente: true }))
    const refus = await vendre('2026-10-19')
    expect(refus.status).toBe(422)
    expect((await refus.json()).error).toBe(`Vente du 19/10/2026 : cette date précède ${origine} de l'animal (20/10/2026). Corrigez l'une des deux dates.`)
    expect([creees.length, animal.statut, m.miroir.mock.calls.length]).toEqual([0, 'actif', 0])
    // Le jour même est permis.
    expect((await vendre('2026-10-20')).status).toBe(201)
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, animalId: 501, date: new Date('2026-10-20T00:00:00Z') })
    const correction = await PATCH(request('PATCH', { id: 11, date: '2026-10-19' }))
    expect(correction.status).toBe(422)
    expect((await correction.json()).error).toContain('Vente du 19/10/2026')
    expect(courante.date).toEqual(new Date('2026-10-20T00:00:00Z'))
    expect((await PATCH(request('PATCH', { id: 11, date: '2026-10-21' }))).status).toBe(200)
  })

  it('une vente ancienne déjà datée avant l’arrivée reste modifiable sur le reste', async () => {
    Object.assign(animal, { statut: 'vendu', causeSortie: 'Vente', dateArrivee: new Date('2026-10-20T00:00:00Z') })
    Object.assign(courante, { type: 'animal_vivant', quantite: 1, animalId: 501, date: new Date('2026-10-03T00:00:00Z') })
    expect((await PATCH(request('PATCH', { id: 11, date: '2026-10-03', client: 'Nom corrigé' }))).status).toBe(200)
    expect(courante.client).toBe('Nom corrigé')
  })

  it('P1 : une seule de deux ventes du même animal réussit', async () => {
    let lus = 0
    let liberer!: () => void
    const porte = new Promise<void>((resolve) => { liberer = resolve })
    m.animalAvant.mockImplementation(async () => {
      const snapshot = structuredClone(animal)
      if (++lus === 2) liberer()
      await porte
      return snapshot
    })
    const body = { type: 'animal_vivant', animalId: 501, quantite: 1, unite: 'unite',
      prixUnitaire: 100, paye: false, client: 'Client test', validationVente: true }
    const reponses = await Promise.all([POST(request('POST', body)), POST(request('POST', body))])
    expect(reponses.map((r) => r.status).sort()).toEqual([201, 409])
    expect(creees).toHaveLength(1)
    expect(creees.reduce((s, v) => s + Number(v.prixTotal), 0)).toBe(100)
    expect(m.miroir).toHaveBeenCalledTimes(1)
    expect(animal.statut).toBe('vendu')
  })

  // Revue du 2026-12-19 : le FEC lit l'encaissement sur la facture, à cette date.
  it('facturer une vente déjà payée garde le jour de la vente comme date de paiement', async () => {
    m.creerFacture.mockResolvedValue({ id: 77 })
    courante.paye = true
    expect((await PATCH(request('PATCH', { id: 11, creerFacture: true, modePaiement: 'especes' }))).status).toBe(200)
    expect(m.creerFacture).toHaveBeenLastCalledWith(tx, expect.objectContaining({ neeDUneVente: true, statut: 'payee', datePaiement: venteInitiale().date, modePaiement: 'especes' }))

    courante = venteInitiale()
    expect((await PATCH(request('PATCH', { id: 11, creerFacture: true }))).status).toBe(200)
    expect(m.creerFacture).toHaveBeenLastCalledWith(tx, expect.objectContaining({ statut: 'emise', datePaiement: null }))
  })

  // Fiche du 2026-12-31 : la suppression demandée pour 12 œufs annulait la vente corrigée depuis à 18.
  it('la suppression vaut pour la vente affichée : corrigée depuis, elle reste ; sans empreinte, comme avant', async () => {
    Object.assign(courante, { version: 3 })
    const perimee = await DELETE(request('DELETE', undefined, `?id=11&vu=${encodeURIComponent(vueVersion({ version: 2 }))}`))
    expect(perimee.status).toBe(409)
    expect(await perimee.json()).toMatchObject({ code: 'FICHE_CHANGEE', error: expect.stringContaining('Cette vente a changé') })
    expect(courante.annule).toBe(false)
    expect(m.oeufsDelete).not.toHaveBeenCalled()
    expect((await DELETE(request('DELETE', undefined, `?id=11&vu=${encodeURIComponent(vueVersion({ version: 3 }))}`))).status).toBe(200)
    expect(courante.annule).toBe(true)
  })

  it('P1 : annulation attendant le mutex relit une facture créée entretemps', async () => {
    let lu!: () => void
    const lecture = new Promise<void>((resolve) => { lu = resolve })
    let liberer!: () => void
    tail = new Promise<void>((resolve) => { liberer = resolve })
    m.venteAvant.mockImplementation(async () => {
      const snapshot = structuredClone(courante)
      lu()
      return snapshot
    })
    const annulation = DELETE(request('DELETE', undefined, '?id=11'))
    await lecture
    // Une facturation détient le même mutex et commit avant DELETE.
    Object.assign(courante, { factureId: 77 })
    liberer()
    expect((await annulation).status).toBe(200)
    expect(courante.annule).toBe(true)
    expect(courante.factureId).toBe(77)
    expect(m.annulerFacture).toHaveBeenCalledWith(tx, 'review', 77, false)
    expect(m.oeufsDelete).toHaveBeenCalled()
  })
})
