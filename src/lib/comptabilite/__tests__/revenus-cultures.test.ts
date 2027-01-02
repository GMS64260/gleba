import { beforeEach, expect, it, vi } from 'vitest'
import type { Ligne } from '@/lib/__tests__/fixtures/referentiel-memoire'

const etat = vi.hoisted(() => ({ recoltes: [] as Ligne[], factures: [] as Ligne[], retours: [] as Ligne[] }))
vi.mock('@/lib/prisma', async () => {
  const { delegueMemoire } = await import('@/lib/__tests__/fixtures/referentiel-memoire')
  return { default: {
    recolte: { findMany: (args: never) => delegueMemoire(etat.recoltes).findMany(args) },
    facture: { findMany: (args: never) => delegueMemoire(etat.factures).findMany(args) },
    mouvementStockCommercial: { findMany: async () => etat.retours },
    // Ventes en ligne : rejouées sur base réelle (`ventes-en-ligne.integration.test.ts`).
    venteManuelle: { findMany: async () => [] },
  } }
})
import { chargerRevenusCultures, chargerVentesCultures, ventesParUnite } from '../revenus-cultures'

const debut = new Date('2026-01-01'), fin = new Date('2026-12-31')
const date = new Date('2026-06-01')
const lot = (extra: Ligne = {}) => ({ id: 1, userId: 'moi', cultureId: 7, factureId: null,
  quantite: 10, unite: 'kg', prixKg: 2, prixTotal: null, statut: 'en_stock', dateVente: date, ...extra })
const ligne = (extra: Ligne = {}) => ({ articleStockType: 'recolte', articleStockId: '1',
  quantite: 4, unite: 'kg', montantTTC: 12, tauxTVA: 5.5, ...extra })
const facture = (extra: Ligne = {}) => ({ id: 10, userId: 'moi', type: 'facture', date,
  statut: 'envoyee', totalTTC: 12, factureOrigineId: null, lignes: [ligne()], ...extra })
const calcul = () => chargerRevenusCultures('moi', debut, fin)
/** Ventes de la culture 7, unité par unité. */
const parUnite = async () => ventesParUnite((await chargerVentesCultures('moi', debut, fin)).filter((v) => v.cultureId === 7))
beforeEach(() => { etat.recoltes = []; etat.factures = []; etat.retours = [] })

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
it('une ligne dans une autre unité que son lot compte dans la sienne, jamais en fausses tiges (FB-YBJ1JF)', async () => {
  etat.recoltes = [lot({ unite: 'tige' })]; etat.factures = [facture()]
  expect((await calcul()).get(7)).toEqual({ revenus: 12, quantiteVendueParUnite: { kg: 4 } })
  // Une unité que les récoltes ne connaissent pas garde son nom, et son prix.
  etat.factures = [facture({ lignes: [ligne({ unite: 'barquettes' })] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 12, quantiteVendueParUnite: {} })
  expect(await parUnite()).toEqual([{ unite: 'barquette', revenus: 12, quantite: 4, prixMoyen: 3 }])
})

// FB-YBJ1JF : le prix moyen d'une unité ne lit que les ventes de cette unité.
it('un avoir sans quantité baisse le revenu de l’unité qu’il corrige, pas celui des autres', async () => {
  etat.recoltes = [lot({ statut: 'vendu' }), lot({ id: 2, unite: 'piece' })]
  etat.factures = [facture({ lignes: [ligne({ articleStockId: '2', unite: 'pièce' })] }), avoir({ totalTTC: 4, lignes: [libre(4)] })]
  expect(await parUnite()).toEqual([
    { unite: 'kg', revenus: 20, quantite: 10, prixMoyen: 2 },
    { unite: 'piece', revenus: 8, quantite: 4, prixMoyen: 2 },
  ])
})
it('sans quantité vendue, le prix moyen est indisponible', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture({ date: new Date('2025-12-31') }), avoir({ totalTTC: 5, lignes: [libre(5)] })]
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: -5, quantite: 0, prixMoyen: null }])
})
it('des quantités entièrement reprises ne laissent pas un prix fait d’un reste de calcul', () => {
  // 0,1 + 0,2 - 0,3 vaut 0,00000000000000006 en machine : 5 centimes gardés donnaient un prix de 900 000 milliards le kilo.
  const ventes = [[0.45, 0.1], [0.9, 0.2], [-1.3, -0.3]].map(([revenus, quantite]) => ({ unite: 'kg', revenus, quantite }))
  expect(ventesParUnite(ventes)).toEqual([{ unite: 'kg', revenus: 0.05, quantite: 0, prixMoyen: null }])
})

// Revue du 2026-12-19 : un avoir n'a jamais de ligne de stock ; sur la facture
// d'un bon de livraison (lien de stock sur les lignes, pas de
// `Recolte.factureId`), il était ignoré et la culture gardait son revenu.
const libre = (ttc: number, tauxTVA = 5.5) => ligne({ articleStockType: null, articleStockId: null, quantite: 1, unite: 'lot', montantTTC: ttc, tauxTVA })
const avoir = (extra: Ligne = {}) => facture({ id: 11, type: 'avoir', factureOrigineId: 10, ...extra })

// Lot remis en stock puis revendu : ses kilos comptaient deux fois (revue du 2026-12-28).
it('un avoir total sur la facture d’un bon ramène la culture à zéro, quantité comprise', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture({ lignes: [ligne({ tauxTVA: 5.5 })] }), avoir({ totalTTC: 12, lignes: [libre(12)] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 0, quantiteVendueParUnite: { kg: 0 } })
})

it('deux avoirs qui soldent la facture ne rendent la quantité qu’une fois', async () => {
  etat.recoltes = [lot()]
  etat.factures = [facture({ lignes: [ligne({ tauxTVA: 5.5 })] }), avoir({ totalTTC: 5, lignes: [libre(5)] }), avoir({ id: 12, date: new Date('2026-06-02'), totalTTC: 7, lignes: [libre(7)] })]
  expect((await calcul()).get(7)).toEqual({ revenus: 0, quantiteVendueParUnite: { kg: 0 } })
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

it('un avoir de 0,10 € sur vingt lignes de la culture lui retire 0,10 €, pas 0,19 € (FB-VSHR71)', async () => {
  etat.recoltes = Array.from({ length: 20 }, (_, i) => lot({ id: i + 1, quantite: 1 }))
  etat.factures = [facture({ totalTTC: 42.2, lignes: etat.recoltes.map((r) => ligne({ articleStockId: String(r.id), quantite: 1, montantTTC: 2.11 })) }),
    avoir({ totalTTC: 0.1, lignes: [libre(0.1)] })]
  expect((await calcul()).get(7)?.revenus).toBeCloseTo(42.1, 6)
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

// Fiche du 2027-01-01 : deux bons sur une facture, le premier rendu et crédité. Ses 0,875 kg restaient vendus, et le
// kilo tombait à 1,96 € au lieu de 3,48 €.
const bleue = (extra: Ligne = {}) => ligne({ quantite: 0.875, montantTTC: 2.14, ...extra })
const verte = (extra: Ligne = {}) => ligne({ quantite: 1.125, montantTTC: 3.92, ...extra })
/** Retour au stock de ces lignes de bon, le 1er juin sauf mention. */
const retour = (lignes: Ligne[], extra: Ligne = {}) => lignes.map((l) => ({ factureId: 10, documentId: 'bon-1', date, quantite: -Number(l.quantite),
  articleStockType: l.articleStockType, articleStockId: l.articleStockId, ligneDocument: { quantite: l.quantite, montantTTC: l.montantTTC }, ligneFacture: null, ...extra }))
const groupee = (lignes: Ligne[]) => facture({ totalTTC: lignes.reduce((s, l) => s + Number(l.montantTTC), 0), lignes })

it('un avoir partiel retire la marchandise du bon rendu, pas celle du bon gardé', async () => {
  etat.recoltes = [lot()]
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 2.14, lignes: [libre(2.14)] })]
  // Remise sans retour : les quantités restent.
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 3.92, quantite: 2, prixMoyen: 1.96 }])
  etat.retours = retour([bleue()])
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 3.92, quantite: 1.125, prixMoyen: 3.48 }])
})

it('un retour sans avoir ne change rien : le client doit toujours la facture', async () => {
  etat.recoltes = [lot()]
  etat.factures = [groupee([bleue(), verte()])]
  etat.retours = retour([bleue()])
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 6.06, quantite: 2, prixMoyen: 3.03 }])
})

it('deux cultures et un port sur la facture : l’avoir du bon rendu ne prend rien au bon gardé', async () => {
  etat.recoltes = [lot(), lot({ id: 2, cultureId: 8 })]
  etat.factures = [groupee([bleue(), verte({ articleStockId: '2' }), libre(4)]), avoir({ totalTTC: 2.14, lignes: [libre(2.14)] })]
  etat.retours = retour([bleue()])
  const r = await calcul()
  expect(r.get(7)).toEqual({ revenus: 0, quantiteVendueParUnite: { kg: 0 } })
  expect(r.get(8)).toEqual({ revenus: 3.92, quantiteVendueParUnite: { kg: 1.125 } })
  // Sans retour enregistré, l'avoir reste une remise répartie entre les trois lignes.
  etat.retours = []
  expect((await calcul()).get(8)?.revenus).toBeCloseTo(3.09, 6)
})

it('remise puis avoir du retour : chaque quantité ne part qu’une fois, et le solde les rend toutes', async () => {
  etat.recoltes = [lot()]
  const remise = avoir({ totalTTC: 0.5, lignes: [libre(0.5)] })
  const duRetour = avoir({ id: 12, date: new Date('2026-06-02'), totalTTC: 2.14, lignes: [libre(2.14)] })
  etat.factures = [groupee([bleue(), verte()]), remise, duRetour]
  etat.retours = retour([bleue()])
  // La remise ne couvre pas le prix du bon rendu : c'est le second avoir qui en porte les kilos.
  const ventes = await chargerVentesCultures('moi', debut, fin)
  expect(ventes.filter((v) => v.quantite < 0).map((v) => v.quantite)).toEqual([-0.875])
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 3.42, quantite: 1.125, prixMoyen: 3.04 }])
  etat.factures.push(avoir({ id: 13, date: new Date('2026-06-03'), totalTTC: 3.42, lignes: [libre(3.42)] }))
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 0, quantite: 0, prixMoyen: null }])
})

it('deux bons rendus, un seul crédité : seul le bon de même montant sort des ventes', async () => {
  etat.recoltes = [lot()]
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 3.92, lignes: [libre(3.92)] })]
  etat.retours = [...retour([bleue()]), ...retour([verte()], { documentId: 'bon-2' })]
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 2.14, quantite: 0.875, prixMoyen: 2.45 }])
})

it('une reprise avec décote rend la quantité, et un avoir d’avant le retour aussi s’il en couvre le prix', async () => {
  etat.recoltes = [lot()]
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 2, lignes: [libre(2)] })]
  etat.retours = retour([bleue()])
  expect(await parUnite()).toEqual([{ unite: 'kg', revenus: 4.06, quantite: 1.125, prixMoyen: 3.61 }])
  // Rendue le lendemain de l'avoir : 2 € ne couvrent pas ses 2,14 €, c'était une remise ; 2,14 € les couvrent.
  etat.retours = retour([bleue()], { date: new Date('2026-06-02') })
  expect((await parUnite())[0]).toMatchObject({ quantite: 2 })
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 2.14, lignes: [libre(2.14)] })]
  expect((await parUnite())[0]).toMatchObject({ quantite: 1.125, prixMoyen: 3.48 })
})

it('une remise de l’année suivante ne réécrit pas l’avoir de cette année, et une petite remise ne rend pas un bon', async () => {
  etat.recoltes = [lot()]
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 2, lignes: [libre(2)] })]
  etat.retours = retour([bleue()])
  const avant = await parUnite()
  expect(avant).toEqual([{ unite: 'kg', revenus: 4.06, quantite: 1.125, prixMoyen: 3.61 }])
  etat.factures.push(avoir({ id: 12, date: new Date('2027-02-01'), totalTTC: 0.5, lignes: [libre(0.5)] }))
  expect(await parUnite()).toEqual(avant)
  // Bon repris, pas encore crédité ; 0,10 € de remise sur l'autre ne le crédite pas.
  etat.factures = [groupee([bleue(), verte()]), avoir({ totalTTC: 0.1, lignes: [libre(0.1)] })]
  expect((await parUnite())[0]).toMatchObject({ quantite: 2, revenus: 5.96 })
})

it('une ligne rendue en trois mouvements garde son prix exact : l’avoir du bon la reconnaît', async () => {
  etat.recoltes = [lot()]
  const oeufs = ligne({ articleStockType: 'oeuf', articleStockId: '12', quantite: 12, unite: 'pièce', montantTTC: 5 })
  etat.factures = [groupee([bleue(), oeufs, verte()]), avoir({ totalTTC: 7.14, lignes: [libre(7.14)] }), avoir({ id: 12, date: new Date('2026-06-02'), totalTTC: 0.5, lignes: [libre(0.5)] })]
  etat.retours = [...retour([bleue()]), ...[4, 4, 4].flatMap((q) => retour([oeufs], { quantite: -q }))]
  const ventes = await chargerVentesCultures('moi', debut, fin)
  expect(ventes.filter((v) => v.quantite < 0)).toEqual([{ cultureId: 7, unite: 'kg', revenus: -2.14, quantite: -0.875 }])
})
