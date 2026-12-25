import { beforeEach, expect, it, vi } from 'vitest'
import type { Ligne } from '@/lib/__tests__/fixtures/referentiel-memoire'

const etat = vi.hoisted(() => ({ recoltes: [] as Ligne[], factures: [] as Ligne[] }))
vi.mock('@/lib/prisma', async () => {
  const { delegueMemoire } = await import('@/lib/__tests__/fixtures/referentiel-memoire')
  return { default: {
    recolte: { findMany: (args: never) => delegueMemoire(etat.recoltes).findMany(args) },
    facture: { findMany: (args: never) => delegueMemoire(etat.factures).findMany(args) },
    // Ventes en ligne : rejouées sur base réelle (`ventes-en-ligne.integration.test.ts`).
    venteManuelle: { findMany: async () => [] },
  } }
})
import { chargerRevenusCultures } from '../revenus-cultures'

const debut = new Date('2026-01-01'), fin = new Date('2026-12-31')
const date = new Date('2026-06-01')
const lot = (extra: Ligne = {}) => ({ id: 1, userId: 'moi', cultureId: 7, factureId: null,
  quantite: 10, unite: 'kg', prixKg: 2, prixTotal: null, statut: 'en_stock', dateVente: date, ...extra })
const ligne = (extra: Ligne = {}) => ({ articleStockType: 'recolte', articleStockId: '1',
  quantite: 4, unite: 'kg', montantTTC: 12, tauxTVA: 5.5, ...extra })
const facture = (extra: Ligne = {}) => ({ id: 10, userId: 'moi', type: 'facture', date,
  statut: 'envoyee', totalTTC: 12, factureOrigineId: null, lignes: [ligne()], ...extra })
const calcul = () => chargerRevenusCultures('moi', debut, fin)
beforeEach(() => { etat.recoltes = []; etat.factures = [] })

it('vente directe au PU seul : 10 kg × 2 € = 20 €', async () => {
  etat.recoltes = [lot({ statut: 'vendu' })]
  expect((await calcul()).get(7)).toEqual({ revenus: 20, quantiteVendueParUnite: { kg: 10 } })
})
it('une facture de BL retrouve sa culture par le lot technique, sans sortie native', async () => {
  etat.recoltes = [lot()]; etat.factures = [facture()]
  expect((await calcul()).get(7)).toEqual({ revenus: 12, quantiteVendueParUnite: { kg: 4 } })
})
it('la vente native facturée ne compte pas une deuxième fois', async () => {
  etat.recoltes = [lot({ statut: 'vendu', factureId: 10, prixTotal: 20 })]
  etat.factures = [facture({ totalTTC: 20, lignes: [ligne({ articleStockType: null, articleStockId: null, montantTTC: 20 })] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 20, quantiteVendueParUnite: { kg: 10 } })
})
it('un avoir avec lot déduit seulement ses lignes affectées', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture(), facture({ id: 11, type: 'avoir', factureOrigineId: 10,
    totalTTC: 3, lignes: [ligne({ quantite: 1, montantTTC: 3 })] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 9, quantiteVendueParUnite: { kg: 3 } })
})
it('un avoir legacy corrige le revenu sans inventer une quantité retournée', async () => {
  etat.recoltes = [lot({ statut: 'vendu', factureId: 10, prixTotal: 20 })]
  etat.factures = [facture({ totalTTC: 20, lignes: [] }),
    facture({ id: 11, type: 'avoir', factureOrigineId: 10, totalTTC: 5, lignes: [] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 15, quantiteVendueParUnite: { kg: 10 } })
})
it('un avoir de l’année retrouve une facture d’une année précédente', async () => {
  etat.recoltes = [lot({ factureId: 10 })]
  etat.factures = [facture({ date: new Date('2025-12-31'), lignes: [] }),
    facture({ id: 11, type: 'avoir', factureOrigineId: 10, totalTTC: 5, lignes: [] })]
  expect((await calcul()).get(7)).toEqual({ revenus: -5, quantiteVendueParUnite: {} })
})
it.each(['brouillon', 'annulee'])('ignore la facture %s', async statut => {
  etat.recoltes = [lot()]; etat.factures = [facture({ statut })]
  expect((await calcul()).size).toBe(0)
})
it('ignore un lot privé d’un autre compte, même cité par une facture', async () => {
  etat.recoltes = [lot({ userId: 'autre' })]; etat.factures = [facture()]
  expect((await calcul()).size).toBe(0)
})
it('ignore ventes et factures hors du compte ou de la période', async () => {
  etat.recoltes = [lot({ userId: 'autre', statut: 'vendu' }),
    lot({ id: 2, statut: 'vendu', dateVente: new Date('2027-01-01') })]
  etat.factures = [facture({ userId: 'autre' }), facture({ id: 11, date: new Date('2027-01-01') })]
  expect((await calcul()).size).toBe(0)
})
it('une description libre semblable au nom d’une culture reste non affectée', async () => {
  etat.recoltes = [lot()]; etat.factures = [facture({ lignes: [ligne({ articleStockType: null, articleStockId: null })] })]
  expect((await calcul()).size).toBe(0)
})
it('préserve les tiges sans les additionner aux kilos', async () => {
  etat.recoltes = [lot({ unite: 'tige' })]; etat.factures = [facture({ lignes: [ligne({ unite: 'tige' })] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 12, quantiteVendueParUnite: { tige: 4 } })
})
it('une unité libre différente ne crée pas une fausse quantité vendue', async () => {
  etat.recoltes = [lot({ unite: 'tige' })]; etat.factures = [facture()]
  expect((await calcul()).get(7)).toEqual({ revenus: 12, quantiteVendueParUnite: {} })
})

// Revue du 2026-12-19 : un avoir n'a jamais de ligne de stock ; sur la facture
// d'un bon de livraison (lien de stock sur les lignes, pas de
// `Recolte.factureId`), il était ignoré et la culture gardait son revenu.
const libre = (ttc: number, tauxTVA = 5.5) => ligne({ articleStockType: null, articleStockId: null, quantite: 1, unite: 'lot', montantTTC: ttc, tauxTVA })
const avoir = (extra: Ligne = {}) => facture({ id: 11, type: 'avoir', factureOrigineId: 10, ...extra })

it('un avoir total sur la facture d’un bon ramène la culture à zéro, sans retirer la quantité', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture({ lignes: [ligne({ tauxTVA: 5.5 })] }), avoir({ totalTTC: 12, lignes: [libre(12)] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 0, quantiteVendueParUnite: { kg: 4 } })
})

it('un avoir partiel se répartit au prorata des lignes d’origine du même taux, la ligne libre reste non affectée', async () => {
  etat.recoltes = [lot(), lot({ id: 2, cultureId: 8 })]
  const origine = facture({ totalTTC: 23.5, lignes: [
    ligne({ montantTTC: 12.66, tauxTVA: 5.5 }), ligne({ articleStockId: '2', quantite: 2, montantTTC: 8.44, tauxTVA: 5.5 }), libre(2.4, 20),
  ] })
  etat.factures = [origine, avoir({ totalTTC: 10.55, lignes: [libre(10.55)] })]
  const r = await calcul()
  expect(r.get(7)?.revenus).toBeCloseTo(6.33, 6)
  expect(r.get(8)?.revenus).toBeCloseTo(4.22, 6)
  expect(r.get(7)?.quantiteVendueParUnite).toEqual({ kg: 4 })
  // Avoir au taux de la seule ligne libre : aucune culture ne baisse.
  etat.factures = [origine, avoir({ totalTTC: 2.4, lignes: [libre(2.4, 20)] })]
  const s = await calcul()
  expect([s.get(7)?.revenus, s.get(8)?.revenus]).toEqual([12.66, 8.44])
})

it('un avoir ancien sans ligne, ou à un taux absent de l’origine, se répartit sur toute la facture', async () => {
  etat.recoltes = [lot(), lot({ id: 2, cultureId: 8 })]
  const origine = facture({ totalTTC: 20, lignes: [ligne({ montantTTC: 12, tauxTVA: 5.5 }), ligne({ articleStockId: '2', quantite: 2, montantTTC: 8, tauxTVA: 20 })] })
  etat.factures = [origine, avoir({ totalTTC: 10, lignes: [] })]
  const r = await calcul()
  expect([r.get(7)?.revenus, r.get(8)?.revenus]).toEqual([6, 4])
  etat.factures = [origine, avoir({ totalTTC: 10, lignes: [libre(10, 10)] })]
  const s = await calcul()
  expect([s.get(7)?.revenus, s.get(8)?.revenus]).toEqual([6, 4])
})

it('l’avoir suit son origine : une origine de fruits ne débite pas une récolte qui la désigne', async () => {
  etat.recoltes = [lot({ statut: 'vendu', factureId: 10, prixTotal: 20 })]
  etat.factures = [facture({ totalTTC: 20, lignes: [ligne({ articleStockType: 'fruit', articleStockId: '3', montantTTC: 20 })] }),
    avoir({ totalTTC: 5, lignes: [libre(5)] })]
  // Ni débit par `Recolte.factureId` (l'ancien -5), ni crédit inventé.
  expect((await calcul()).has(7)).toBe(false)
})

it('un avoir sur la facture d’un autre compte n’est jamais réparti', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture({ userId: 'autre', date: new Date('2025-12-01') }), avoir({ totalTTC: 12, lignes: [libre(12)] })]
  expect((await calcul()).size).toBe(0)
})
