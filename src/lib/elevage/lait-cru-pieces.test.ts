/**
 * Lait cru livré par bon ou facturé (revue du 2026-12-19) : 10 L collectés,
 * 3 bouteilles d'un litre livrées puis facturées 6 € restaient « non
 * affectées » et ne figuraient pas dans Économie du lait.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  chargerRecettesLaitCruPieces, MOTIF_AVOIR_LAIT, recettesLaitCruPieces, sortiesLaitCruPieces, type FactureLaitCru,
} from './lait-cru-pieces'
import { MOTIF_DEVISE, MOTIF_ORIGINE_ECARTEE } from './economie-lait-ventes'

const annee = { debut: new Date('2026-01-01T00:00:00Z'), fin: new Date('2026-12-31T23:59:59Z') }
const avoir = (totalTTC: number, plus: Partial<FactureLaitCru['avoirs'][number]> = {}) =>
  ({ id: 90, numero: 'AV-2026-001', statut: 'emise', date: new Date('2026-12-10T10:00:00Z'), totalTTC, ...plus })
const facture = (plus: Partial<FactureLaitCru> = {}): FactureLaitCru => ({
  id: 5, numero: 'FA-2026-005', type: 'facture', statut: 'emise', date: new Date('2026-12-05T10:00:00Z'),
  totalTTC: 6, laitTTC: 6, emetteurSnapshot: { devise: 'EUR' }, avoirs: [], ...plus,
})
const recettes = (...factures: FactureLaitCru[]) => recettesLaitCruPieces(factures, 'EUR', annee)

describe('montant du lait cru facturé', () => {
  it('compte la facture à sa date, puis déduit ses avoirs à la leur', () => {
    expect(recettes(facture())).toEqual({ total: 6, ecartees: [] })
    expect(recettes(facture({ avoirs: [avoir(2)] }))).toEqual({ total: 4, ecartees: [] })
    expect(recettes(facture({ date: new Date('2025-12-30T10:00:00Z'), avoirs: [avoir(2)] }))).toEqual({ total: -2, ecartees: [] })
    expect(recettes(facture({ avoirs: [avoir(2, { date: new Date('2027-01-05T10:00:00Z') })] }))).toEqual({ total: 6, ecartees: [] })
  })

  it('ne retient que la part de lait d’une facture mixte', () => {
    expect(recettes(facture({ totalTTC: 16 }))).toEqual({ total: 6, ecartees: [] })
    expect(recettes(facture({ totalTTC: 16, avoirs: [avoir(16)] }))).toEqual({ total: 0, ecartees: [] })
  })

  it('un avoir partiel sur une facture mixte est nommé, jamais réparti', () => {
    expect(recettes(facture({ totalTTC: 16, avoirs: [avoir(2)] }))).toEqual({
      total: 6, ecartees: [{ factureId: 90, numero: 'AV-2026-001', type: 'avoir', motif: MOTIF_AVOIR_LAIT, typesFromage: [] }],
    })
  })

  it('des avoirs qui soldent ensemble une facture mixte rendent tout son lait, à la date du dernier', () => {
    const decembre = avoir(10), janvier = avoir(6, { id: 91, numero: 'AV-2027-001', date: new Date('2027-01-05T10:00:00Z') })
    expect(recettes(facture({ totalTTC: 16, avoirs: [avoir(6, { id: 91 }), decembre] }))).toEqual({ total: 0, ecartees: [] })
    // Le dernier tombe l'année suivante : le lait est encore compté cette année, rendu ensuite.
    expect(recettes(facture({ totalTTC: 16, avoirs: [janvier, decembre] }))).toEqual({ total: 6, ecartees: [] })
    expect(recettesLaitCruPieces([facture({ totalTTC: 16, avoirs: [janvier, decembre] })], 'EUR', { debut: new Date('2027-01-01T00:00:00Z'), fin: new Date('2027-12-31T23:59:59Z') })).toEqual({ total: -6, ecartees: [] })
  })

  it('ignore les brouillons et les pièces annulées', () => {
    expect(recettes(facture({ statut: 'brouillon' }), facture({ statut: 'annulee' }), facture({ avoirs: [avoir(2, { statut: 'brouillon' })] })))
      .toEqual({ total: 6, ecartees: [] })
  })

  it('écarte une pièce dans une autre devise, et son avoir', () => {
    const r = recettes(facture({ emetteurSnapshot: { devise: 'XPF' }, avoirs: [avoir(2)] }))
    expect(r.total).toBe(0)
    expect(r.ecartees.map((p) => [p.factureId, p.motif])).toEqual([[5, MOTIF_DEVISE], [90, MOTIF_ORIGINE_ECARTEE]])
  })

  it('additionne en centimes, sans dérive binaire', () => {
    expect(recettes(facture({ totalTTC: 0.1, laitTTC: 0.1 }), facture({ totalTTC: 0.2, laitTTC: 0.2 })).total).toBe(0.3)
  })
})

describe('lecture des pièces', () => {
  const sortie = (plus: object = {}) => ({ id: 'm1', date: new Date('2026-12-04T09:00:00Z'), quantite: 3, laitCruLitres: 1, retour: null, ...plus })
  const litres = async (...lignes: object[]) => {
    const findMany = vi.fn<(args: { where: object }) => Promise<object[]>>().mockResolvedValue(lignes)
    const plage = { gte: annee.debut, lte: annee.fin }
    return { findMany, sorties: await sortiesLaitCruPieces({ mouvementStockCommercial: { findMany } } as never, 'u1', plage) }
  }

  it('compte au volume figé sur la sortie, retours déduits', async () => {
    expect((await litres(sortie())).sorties).toEqual([{ id: 'm1', date: new Date('2026-12-04T09:00:00Z'), litres: 3 }])
    expect((await litres(sortie({ laitCruLitres: 0.5 }))).sorties[0].litres).toBe(1.5)
    expect((await litres(sortie({ retour: { quantite: -3 } }))).sorties).toEqual([])
  })

  it('ne lit que les sorties d’un bon ou d’une facture, jamais une commande en ligne', async () => {
    const { findMany } = await litres()
    expect(findMany.mock.calls[0][0].where).toEqual({
      userId: 'u1', date: { gte: annee.debut, lte: annee.fin }, laitCruLitres: { not: null }, nature: 'livraison',
      quantite: { gt: 0 }, origineRetourId: null, commandeBoutiqueId: null,
      OR: [{ documentId: { not: null } }, { factureId: { not: null } }],
    })
  })

  it('prend le montant de la ligne du bon, sinon celui de la facture directe', async () => {
    const { avoirs, ...piece } = facture({ totalTTC: 16 })
    const findMany = vi.fn<(args: { where: { userId: string } }) => Promise<object[]>>().mockResolvedValue([{
      ...piece, laitTTC: undefined, avoirsLies: avoirs,
      mouvementsStock: [
        { ligneDocument: { montantTTC: 4 }, ligneFacture: null },
        { ligneDocument: null, ligneFacture: { montantTTC: 1.5 } },
      ],
    }])
    expect(await chargerRecettesLaitCruPieces({ facture: { findMany } } as never, 'u1', annee, 'EUR')).toEqual({ total: 5.5, ecartees: [] })
    expect(findMany.mock.calls[0][0].where.userId).toBe('u1')
  })

  // FB-XC9SF2 : la vente directe porte déjà ses 20 € ; seule la remise est à déduire.
  it('ne déduit que les avoirs de la période pour la facture d’une vente directe', async () => {
    const lire = (avoirs: FactureLaitCru['avoirs']) => {
      const findMany = vi.fn().mockResolvedValue([{ ...facture({ totalTTC: 20 }), mouvementsStock: [], ventesProduits: [{ prixTotal: 20 }], avoirsLies: avoirs }])
      return chargerRecettesLaitCruPieces({ facture: { findMany } } as never, 'u1', annee, 'EUR')
    }
    expect(await lire([avoir(5)])).toEqual({ total: -5, ecartees: [] })
    expect(await lire([avoir(5, { statut: 'brouillon' }), avoir(5, { date: new Date('2027-01-05T10:00:00Z') })])).toEqual({ total: 0, ecartees: [] })
  })
})
