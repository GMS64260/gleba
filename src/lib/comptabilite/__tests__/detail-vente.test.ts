import { describe, expect, it } from 'vitest'
import { creditsParCompte, detailInverse, montantsDepuisTtc, totauxDetail, type LigneDetail } from '../detail-vente'
import { atelierLienStock, detailVenteCommande } from '../ventes-en-ligne'

const produit = (categorie: string | null, recolteId: number | null = null) => ({ categorie, recolteId })
const ligne = (id: number, nom: string, total: number, fiche: ReturnType<typeof produit> | null, extra: object = {}) =>
  ({ id, produitId: fiche ? id * 10 : null, nom, quantite: 2, unite: 'kg', total, stockLieType: null, laitCruLitres: null, produit: fiche, ...extra })
const detail = (categorie: string, montantTTC: number, tauxTVA = 5.5): LigneDetail =>
  ({ ordre: 0, libelle: 'Essai', atelier: 'autre', categorie, recolteId: null, quantite: 1, unite: 'kg', ...montantsDepuisTtc(Math.round(montantTTC * 100), tauxTVA) })

describe('détail d’une vente (FB-D562BL)', () => {
  it('une ligne par produit, au taux et à la catégorie gardés par la commande', () => {
    const lignes = [ligne(1, 'Carottes', 6.33, produit('fruits')), ligne(2, 'Tablier', 12, produit('autre')), ligne(3, 'Offert', 0, produit('legumes'))]
    const figees = [{ produitId: 20, categorie: 'autre', tauxBp: 2000 }, { produitId: 10, categorie: 'legumes', tauxBp: 550 }, { produitId: 30, categorie: 'legumes', tauxBp: 550 }]
    const lu = detailVenteCommande({ montant: 18.33, tauxTVA: 0, categorie: 'autre' }, lignes, figees)
    expect(lu.map((l) => [l.ordre, l.atelier, l.categorie, l.tauxTVA, l.montantHT, l.montantTVA, l.montantTTC])).toEqual([
      [0, 'potager', 'legumes', 5.5, 6, 0.33, 6.33],
      [1, 'autre', 'autre', 20, 10, 2, 12],
    ])
    expect(totauxDetail(lu)).toEqual({ montantHT: 16, montantTVA: 2.33 })
  })

  it('un produit supprimé depuis garde la catégorie de la vente ; des lignes qui ne refont pas la vente ne donnent aucun détail', () => {
    const vente = { montant: 4.22, tauxTVA: 5.5, categorie: 'fruits' }
    expect(detailVenteCommande(vente, [ligne(1, 'Pommes', 4.22, null)])).toMatchObject([{ atelier: 'verger', categorie: 'fruits', recolteId: null }])
    expect(detailVenteCommande(vente, [ligne(1, 'Pommes', 4, produit('fruits'))])).toEqual([])
  })

  it('les taux précisés après coup gardent le classement déjà écrit', () => {
    const vente = { montant: 6.33, tauxTVA: 5.5, categorie: 'legumes' }
    const gardees = detailVenteCommande(vente, [ligne(1, 'Carottes', 6.33, produit('legumes', 7))])
    expect(detailVenteCommande(vente, [ligne(1, 'Carottes', 6.33, produit('fruits'))], [{ ligneId: 1, produitId: 10, categorie: 'fruits', tauxBp: 1000 }], gardees))
      .toMatchObject([{ atelier: 'potager', categorie: 'legumes', recolteId: 7, tauxTVA: 10, montantHT: 5.75, montantTVA: 0.58 }])
  })

  it('le FEC crédite chaque compte de ses lignes, et une annulation les reprend en négatif', () => {
    const lignes = [detail('legumes', 6.33), detail('fruits', 4.22), detail('legumes', 2.11)]
    expect(creditsParCompte({ categorie: 'legumes', lignes }, 12)).toEqual([{ num: '701100', lib: expect.any(String), ht: 8 }, { num: '701200', lib: expect.any(String), ht: 4 }])
    expect(creditsParCompte({ categorie: 'legumes', lignes: detailInverse(lignes) }, -12).map((c) => [c.num, c.ht])).toEqual([['701100', -8], ['701200', -4]])
  })

  it('un HT que les lignes ne refont pas se répartit au prorata du TTC, sans rien perdre, dans les deux sens', () => {
    const lignes = [detail('legumes', 2.11), detail('fruits', 2.11), detail('oeufs', 2.11)]
    // Ferme en franchise de TVA : le HT exporté est tout le montant payé.
    const vente = creditsParCompte({ categorie: 'autre', lignes }, 6.34), annulation = creditsParCompte({ categorie: 'autre', lignes: detailInverse(lignes) }, -6.34)
    expect(vente.reduce((s, c) => s + Math.round(c.ht * 100), 0)).toBe(634)
    expect(annulation.map((c) => [c.num, c.ht])).toEqual(vente.map((c) => [c.num, -c.ht]))
  })

  it('sans détail, ou d’un seul compte, la vente garde un crédit unique', () => {
    expect(creditsParCompte({ categorie: 'legumes' }, 6)).toEqual([{ num: '701100', lib: expect.any(String), ht: 6 }])
    expect(creditsParCompte({ categorie: 'legumes', lignes: [detail('fruits', 4.22)] }, 4)).toEqual([{ num: '701200', lib: expect.any(String), ht: 4 }])
    expect(creditsParCompte({ categorie: 'legumes', lignes: [] }, 0)).toEqual([])
  })
})

describe('atelier d’une ligne prise dans un stock (FB-T6US3I, FB-UT1F3P)', () => {
  const produits = new Map([['12', { categorie: 'fruits' }]])
  it.each([
    ['recolte', 'potager'], ['fruit', 'verger'], ['bois', 'verger'], ['transforme', 'verger'], ['oeufs', 'elevage'], ['ruche', 'elevage'], ['fromage', 'elevage'], ['boutique', 'verger'],
  ])('%s : %s', (articleStockType, atelier) => {
    expect(atelierLienStock({ articleStockType, articleStockId: '12' }, produits)).toBe(atelier)
  })
  it('l’atelier gardé à l’émission passe avant la fiche ; sans stock, rien', () => {
    expect(atelierLienStock({ articleStockType: 'boutique', articleStockId: '12', atelier: 'potager' }, produits)).toBe('potager')
    expect(atelierLienStock({ articleStockType: 'boutique', articleStockId: '99' }, produits)).toBe('autre')
    expect(atelierLienStock({ articleStockType: null, articleStockId: null }, produits)).toBeNull()
  })
})
