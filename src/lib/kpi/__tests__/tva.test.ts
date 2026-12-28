import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  exploitationFindUnique: vi.fn(),
  regimeTvaPeriodeFindMany: vi.fn(),
  venteManuelleFindMany: vi.fn(),
  factureFindMany: vi.fn(),
  venteProduitFindMany: vi.fn(),
  recolteFindMany: vi.fn(),
  recolteArbreFindMany: vi.fn(),
  productionBoisFindMany: vi.fn(),
  abattageFindMany: vi.fn(),
  depenseManuelleFindMany: vi.fn(),
  cibleReglementFindMany: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  default: {
    regimeTvaPeriode: { findMany: mocks.regimeTvaPeriodeFindMany },
    exploitation: { findUnique: mocks.exploitationFindUnique },
    venteManuelle: { findMany: mocks.venteManuelleFindMany },
    facture: { findMany: mocks.factureFindMany },
    venteProduit: { findMany: mocks.venteProduitFindMany },
    recolte: { findMany: mocks.recolteFindMany },
    recolteArbre: { findMany: mocks.recolteArbreFindMany },
    productionBois: { findMany: mocks.productionBoisFindMany },
    abattage: { findMany: mocks.abattageFindMany },
    depenseManuelle: { findMany: mocks.depenseManuelleFindMany },
    cibleReglement: { findMany: mocks.cibleReglementFindMany },
  },
}))

import { computeTvaPeriode } from '../tva'
import { delegueMemoire } from '@/lib/__tests__/fixtures/referentiel-memoire'

describe('TVA élevage réconciliée', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.exploitationFindUnique.mockResolvedValue({ regimeTva: 'reel-normal' })
    mocks.regimeTvaPeriodeFindMany.mockResolvedValue([])
    mocks.venteManuelleFindMany.mockResolvedValue([])
    mocks.factureFindMany.mockResolvedValue([])
    mocks.venteProduitFindMany.mockResolvedValue([])
    mocks.recolteFindMany.mockResolvedValue([])
    mocks.recolteArbreFindMany.mockResolvedValue([])
    mocks.productionBoisFindMany.mockResolvedValue([])
    mocks.abattageFindMany.mockResolvedValue([])
    mocks.depenseManuelleFindMany.mockResolvedValue([])
    mocks.cibleReglementFindMany.mockResolvedValue([])
  })

  it('utilise le taux réel de VenteProduit et exclut les coûts analytiques', async () => {
    mocks.venteProduitFindMany.mockResolvedValue([{ id: 1, prixTotal: 120, tauxTVA: 20, date: new Date('2026-06-15T10:00:00Z') }])

    const result = await computeTvaPeriode(
      'user-1',
      new Date('2026-01-01'),
      new Date('2026-12-31'),
    )

    expect(result.collectee.parTaux['20']).toEqual({ base: 100, tva: 20 })
    expect(mocks.depenseManuelleFindMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ comptable: true }),
    })
  })

  it('inclut les paies lait et réservations via leurs miroirs sans réinjecter les ventes produit', async () => {
    await computeTvaPeriode(
      'user-1',
      new Date('2026-01-01'),
      new Date('2026-12-31'),
    )

    expect(mocks.venteManuelleFindMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: expect.arrayContaining([
          expect.objectContaining({
            auto: true,
            sourceType: {
              in: ['commande_boutique', 'paie_lait', 'reservation_elevage'],
            },
          }),
        ]),
      }),
    })
  })
  it('inclut une récolte ancienne au prix unitaire seul, exclut sa version facturée et les autres comptes', async () => {
    const r = { userId: 'user-1', dateVente: new Date('2026-06-01'), statut: 'vendu', factureId: null,
      quantite: 10, prixKg: 2, prixTotal: null }
    mocks.recolteFindMany.mockImplementation(delegueMemoire([
      r, { ...r, factureId: 2 }, { ...r, userId: 'autre' }, { ...r, dateVente: new Date('2025-06-01') },
    ]).findMany)
    const result = await computeTvaPeriode('user-1', new Date('2026-01-01'), new Date('2026-12-31'))
    expect(result.collectee.parTaux['5.5']).toEqual({ base: 18.96, tva: 1.04 })
  })

  // Revue du 2026-12-19 : l'aide CA3 comptait 5,50 € de TVA sur une
  // vente à un client exonéré, puis 0 € une fois la facture émise.
  it('compte à 0 % les ventes enregistrées pour un client exonéré', async () => {
    const date = new Date('2026-06-15T10:00:00Z')
    const base = { date, dateVente: date, quantite: 10, prixKg: null, produitsBoutique: [] }
    mocks.recolteFindMany.mockResolvedValue([{ ...base, id: 1, prixTotal: 105.5 }, { ...base, id: 2, prixTotal: 105.5 }])
    mocks.recolteArbreFindMany.mockResolvedValue([{ ...base, id: 1, prixTotal: 211 }])
    mocks.productionBoisFindMany.mockResolvedValue([{ id: 9, prixVente: 110, date, dateVente: date }])
    mocks.venteManuelleFindMany.mockImplementation(async ({ where }) => (where.clientExonere
      ? [{ sourceType: 'recolte', sourceId: 1 }, { sourceType: 'production_bois', sourceId: 9 }] : []))
    const r = await computeTvaPeriode('user-1', new Date('2026-01-01'), new Date('2026-12-31'))
    expect(r.collectee.parTaux['0']).toEqual({ base: 215.5, tva: 0 })
    expect(r.collectee.parTaux['5.5']).toEqual({ base: 300, tva: 16.5 })
    expect(r.collectee.parTaux['10']).toEqual({ base: 0, tva: 0 })
    expect(mocks.venteManuelleFindMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', auto: true, clientExonere: true, OR: [
        { sourceType: 'recolte', sourceId: { in: [1, 2] } }, { sourceType: 'recolte_arbre', sourceId: { in: [1] } }, { sourceType: 'production_bois', sourceId: { in: [9] } },
      ] },
      select: { sourceType: true, sourceId: true },
    })
  })

  describe('revue du 2026-12-19 : arrondi du FEC et régime à la date', () => {
    const an2025 = [new Date('2025-01-01T00:00:00+01:00'), new Date('2025-12-31T23:59:59+01:00')] as const
    it('arrondit par écriture comme le FEC : trois ventes de récolte à 1 € donnent 0,15 € de TVA', async () => {
      mocks.recolteFindMany.mockResolvedValue([1, 2, 3].map((id) => ({ id, prixTotal: 1, prixKg: null, quantite: 1, date: new Date('2025-06-15T10:00:00Z'), dateVente: new Date('2025-06-15T10:00:00Z'), produitsBoutique: [] })))
      const r = await computeTvaPeriode('user-1', ...an2025)
      expect(r.collectee.parTaux['5.5']).toEqual({ base: 2.85, tva: 0.15 })
    })
    it('arrondit de même le bois, l’élevage et les dépenses, et ignore une vente d’élevage à 0 €', async () => {
      const date = new Date('2025-06-15T10:00:00Z')
      mocks.productionBoisFindMany.mockResolvedValue([1, 2, 3].map(() => ({ prixVente: 2, date, dateVente: null })))
      mocks.venteProduitFindMany.mockResolvedValue([...[1, 2, 3].map(() => ({ prixTotal: 1, tauxTVA: 20, date })), { prixTotal: 0, tauxTVA: 20, date }])
      mocks.depenseManuelleFindMany.mockResolvedValue([1, 2, 3].map(() => ({ montant: 10, montantHT: 8.333333, montantTVA: 1.666667, tauxTVA: 20, categorie: 'materiel', date })))
      const r = await computeTvaPeriode('user-1', ...an2025)
      expect(r.collectee.parTaux['10']).toEqual({ base: 5.46, tva: 0.54 })
      expect(r.collectee.parTaux['20']).toEqual({ base: 2.49, tva: 0.51 })
      expect(r.deductible.parTaux['20']).toEqual({ base: 24.99, tva: 5.01 })
      expect(r.deductible.immobilisations).toBe(5.01)
    })
    it('garde la TVA d’une vente de 2025 au réel après un passage en franchise daté de 2026', async () => {
      mocks.exploitationFindUnique.mockResolvedValue({ regimeTva: 'franchise-293b' })
      mocks.regimeTvaPeriodeFindMany.mockResolvedValue([{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: new Date('2026-12-19T00:00:00Z') }])
      mocks.recolteFindMany.mockResolvedValue([{ id: 1, prixTotal: 105.5, prixKg: null, quantite: 10, date: new Date('2025-06-15T10:00:00Z'), dateVente: new Date('2025-06-15T10:00:00Z'), produitsBoutique: [] }])
      const r = await computeTvaPeriode('user-1', ...an2025)
      expect(r.franchise).toBe(false)
      expect(r.collectee.parTaux['5.5']).toEqual({ base: 100, tva: 5.5 })
    })
    it('sans historique, la franchise du jour vaut pour toutes les dates (comportement d’avant)', async () => {
      mocks.exploitationFindUnique.mockResolvedValue({ regimeTva: 'franchise-293b' })
      mocks.recolteFindMany.mockResolvedValue([{ id: 1, prixTotal: 105.5, prixKg: null, quantite: 10, date: new Date('2025-06-15T10:00:00Z'), dateVente: new Date('2025-06-15T10:00:00Z'), produitsBoutique: [] }])
      const r = await computeTvaPeriode('user-1', ...an2025)
      expect(r.franchise).toBe(true)
      expect(r.collectee.total).toBe(0)
    })
    it('dans un exercice à deux régimes, seule la période au réel déduit et collecte', async () => {
      mocks.regimeTvaPeriodeFindMany.mockResolvedValue([{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: new Date('2025-07-01T00:00:00Z') }])
      mocks.exploitationFindUnique.mockResolvedValue({ regimeTva: 'franchise-293b' })
      mocks.depenseManuelleFindMany.mockResolvedValue([new Date('2025-03-10T10:00:00Z'), new Date('2025-09-10T10:00:00Z')].map((date) => ({ montant: 120, montantHT: 100, montantTVA: 20, tauxTVA: 20, categorie: 'autre', date })))
      const r = await computeTvaPeriode('user-1', ...an2025)
      expect(r.franchise).toBe(false)
      expect(r.deductible.total).toBe(20)
    })
  })
})
