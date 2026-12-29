import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Revue du 2026-10-29 : pour corriger le montant d'une vente directe déclarée
 * payée, la garde se contentait d'un dossier de règlement, même vide, alors
 * que celle des dépenses exige des versements actifs. Un dossier dont tous
 * les versements sont annulés ne prouve plus le paiement historique.
 */

const mocks = vi.hoisted(() => ({
  lot: null as Record<string, unknown> | null,
  historique: null as Record<string, unknown> | null,
  dossier: null as { dossierId: string; regle: number; actifs: number } | null,
  mouvements: [] as Array<Record<string, unknown>>,
  update: vi.fn(),
}))

vi.mock('@/lib/stocks/verrou-commercial', () => ({ verrouillerStockCommercial: vi.fn() }))
vi.mock('@/lib/kpi/cache', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createVenteFromRecolteArbre: vi.fn(), createVenteFromProductionBois: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock('@/lib/facture-utils', () => ({ annulerFactureLiee: vi.fn(), creerFacture: vi.fn() }))
vi.mock('@/lib/comptabilite/reglements', () => ({ ajouterReglementTx: vi.fn() }))
vi.mock('@/lib/comptabilite/suivi-reglement-source', () => ({
  suiviReglementParCle: vi.fn(async () => mocks.dossier),
  suiviReglementActif: vi.fn(async () => (mocks.dossier?.actifs ? mocks.dossier : null)),
}))
vi.mock('@/lib/boutique/stock-promis', () => ({ lirePromessesBoutique: vi.fn(async () => null), controlerPromessesBoutique: vi.fn() }))
vi.mock('@/lib/verger/dar', () => ({ verdictDarFruit: vi.fn(async () => ({ niveau: 'rien', avertissements: [], blocages: [], rappels: [], traitements: [] })) }))
vi.mock('@/lib/prisma', () => {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    recolteArbre: { findUnique: vi.fn(async () => mocks.lot), update: mocks.update },
    productionBois: { findUnique: vi.fn(async () => null) },
    venteManuelle: { findFirst: vi.fn(async () => mocks.historique) },
    mouvementStockCommercial: { findMany: vi.fn(async () => mocks.mouvements) },
    blocageLot: { findMany: vi.fn(async () => []) },
  }
  return { default: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } }
})

vi.mock('@/lib/comptabilite/montant-exigible', () => ({ deviseDeLaVente: vi.fn(async () => 'EUR') }))

import { modifierVenteVerger } from '../vente'

const SUITE = new Error('garde franchie')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.lot = {
    id: 3, userId: 'u1', arbreId: 1, parcelleId: null, quantite: 10, statut: 'vendu', factureId: null, stockDisponibleCommercial: null,
    date: new Date('2026-10-01T12:00:00Z'), dateVente: new Date('2026-10-02T12:00:00Z'), clientId: null, clientNom: null,
    datePeremption: null, arbre: { nom: 'Pommier', espece: 'Pommier' },
  }
  mocks.historique = { paye: true, modeReglement: 'Espèces', montant: 40 }
  mocks.dossier = null
  mocks.mouvements = []
  mocks.update.mockRejectedValue(SUITE)
})

describe('correction du montant d’une vente directe déclarée payée', () => {
  const corriger = () => modifierVenteVerger('fruit', 'u1', 'u1', 3, { prixTotal: 50 })

  it('refuse sans dossier de règlement', async () => {
    await expect(corriger()).rejects.toMatchObject({ status: 409, message: expect.stringContaining('versements historiques') })
  })

  it('refuse un dossier dont aucun versement n’est actif', async () => {
    mocks.dossier = { dossierId: 'dossier-1', regle: 0, actifs: 0 }
    await expect(corriger()).rejects.toMatchObject({ status: 409, message: expect.stringContaining('versements historiques') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('laisse corriger quand des versements actifs détaillent le paiement', async () => {
    mocks.dossier = { dossierId: 'dossier-1', regle: 4000, actifs: 1 }
    await expect(corriger()).rejects.toBe(SUITE)
  })
})

describe('vente directe d’un lot entamé par une perte', () => {
  it('oriente vers un BL ou l’annulation des sorties, sans parler de document commercial', async () => {
    mocks.lot = { ...mocks.lot!, statut: 'en_stock', stockDisponibleCommercial: 8 }
    mocks.mouvements = [{ id: 'perte-1', nature: 'perte', quantite: 2, unite: 'kg', date: new Date('2026-10-02T12:00:00Z') }]
    const vente = modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', prixTotal: 30 })
    await expect(vente).rejects.toMatchObject({ status: 409, message: expect.stringContaining('annulez ces sorties') })
  })
})

describe('vente annulée par une application', () => {
  it.each([[undefined, false], [true, true], ['oui', false]])('prudent %s : la facture émise entre-temps est traitée en conséquence', async (prudent, attendu) => {
    mocks.lot = { ...mocks.lot!, statut: 'vendu', factureId: 77 }
    const { annulerFactureLiee } = await import('@/lib/facture-utils')
    vi.mocked(annulerFactureLiee).mockResolvedValueOnce({ ok: false, raison: 'Facturée depuis.' })
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'en_stock', prudent })).rejects.toMatchObject({ status: 409, message: 'Facturée depuis.' })
    expect(annulerFactureLiee).toHaveBeenLastCalledWith(expect.anything(), 'u1', 77, attendu)
  })
})

describe('péremption d’une récolte de fruits corrigée par le PATCH', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock' } })

  it('refuse une péremption antérieure à la récolte', async () => {
    const correction = modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-09-30' })
    await expect(correction).rejects.toMatchObject({ status: 400, champ: 'datePeremption' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('accepte une péremption le jour de la récolte', async () => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-10-01' })).rejects.toBe(SUITE)
  })
})

describe('prix d’une vente de fruits (FB-3G3DKR)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock', quantite: 2.5, prixKg: 1.51 }; mocks.historique = null })
  const ecrit = async (saisie: Record<string, unknown>) => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', ...saisie })).rejects.toBe(SUITE)
    return mocks.update.mock.calls[0][0].data
  }

  it('2,5 kg à 1,51 €/kg : 3,78 € et le tarif saisi est gardé', async () => {
    expect(await ecrit({ prixKg: 1.51, prixTotal: 3.78 })).toMatchObject({ prixTotal: 3.78, prixKg: 1.51 })
  })

  it('un total saisi différent fait foi et donne son tarif', async () => {
    expect(await ecrit({ prixKg: 1.51, prixTotal: 5 })).toMatchObject({ prixTotal: 5, prixKg: 2 })
  })
})
