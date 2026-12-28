import { describe, expect, it } from 'vitest'
import { contenuCommandeSchema, suivreLivraison, toutLivre } from './regles'

const lire = (quantite: number, unite: string) => contenuCommandeSchema.safeParse({
  clientId: 1, dateLivraison: '2027-05-03', lignes: [{ especeId: 'Laitue', produit: '', quantite, unite }],
})

describe('quantité commandée', () => {
  // Fiche du 2026-12-27 : 0,4 laitue s'enregistrait et s'affichait « 0 pièce ».
  it.each(['piece', 'botte', 'tige'])('refuse une fraction de %s', (unite) => {
    for (const q of [0.4, 1.5]) expect(lire(q, unite).error?.issues[0].message).toMatch(/nombre entier/)
    expect(lire(12, unite).success).toBe(true)
  })
  it('garde les décimales d’un poids, au gramme', () => {
    for (const q of [0.4, 1.154, 12.35, 0.001, 1000.123]) expect(lire(q, 'kg').success).toBe(true)
    expect(lire(0.0004, 'kg').error?.issues[0].message).toMatch(/gramme/)
  })
})

describe('où en est une commande', () => {
  const ligne = (produit: string, quantite: number, unite: string) => ({ produit, quantite, unite })
  const commande = [ligne('Carotte', 30, 'kg'), ligne('Laitue', 12, 'piece')]
  const restes = (...bons: Parameters<typeof suivreLivraison>) => suivreLivraison(...bons).produits.map((p) => p.reste)
  it('compte ce qui est livré, produit par produit', () => {
    expect(restes(commande, [ligne('Carotte', 3, 'kg'), ligne('Laitue', 12, 'pièces')])).toEqual([27, 0])
    expect(restes(commande, [ligne('Carotte', 20, 'kg'), ligne('Carotte', 10, 'kg')])).toEqual([0, 12])
  })
  // Évolution du 2026-12-27 : 30 kg commandés, 3 livrés, 5 sur un bon qui attend.
  it('distingue ce qui est parti de ce qu’un bon attend', () => {
    const suivi = suivreLivraison([ligne('Carotte', 30, 'kg')], [ligne('Carotte', 3, 'kg')], [ligne('Carotte', 5, 'kg')])
    expect(suivi.produits).toMatchObject([{ commande: 30, livre: 3, enBon: 5, reste: 27, aPreparer: 22 }])
    expect(toutLivre(suivi)).toBe(false)
  })
  it('se clôt sur un bon complet ou plus généreux, pas avant d’avoir livré', () => {
    expect(toutLivre(suivreLivraison(commande, [ligne('Carotte', 30.5, 'kg'), ligne('Laitue', 12, 'pièce')]))).toBe(true)
    expect(toutLivre(suivreLivraison([ligne('Carotte', 0.3, 'kg')], [ligne('Carotte', 0.1, 'kg'), ligne('Carotte', 0.2, 'kg')]))).toBe(true)
    expect(toutLivre(suivreLivraison([], []))).toBe(false)
    expect(toutLivre(suivreLivraison(commande, []))).toBe(false)
  })
  // Revue du 2026-12-28 : 30 kg de carottes et 12 kg de tomates commandés, 42 kg de
  // carottes livrés, la commande se soldait sans un mot.
  it('un produit livré en trop n’en remplace pas un autre dans la même unité', () => {
    const deux = [ligne('Carotte', 30, 'kg'), ligne('Tomate', 12, 'kg')]
    expect(restes(deux, [ligne('Carotte', 42, 'kg')])).toEqual([0, 12])
    // Libellé que Gleba ne rapproche d'aucun produit : il sert ce qui manque dans son unité.
    expect(restes(deux, [ligne('Carotte', 30, 'kg'), ligne('Panier de saison', 12, 'kg')])).toEqual([0, 0])
  })
  it('une unité inconnue se dit, au lieu de tout déclarer servi', () => {
    const suivi = suivreLivraison(commande, [ligne('Carotte', 2, 'cagette')])
    expect(suivi.nonComparees).toEqual([ligne('Carotte', 2, 'cagette')])
    expect(suivi.produits.map((p) => p.reste)).toEqual([30, 12])
  })
  it('un lot d’une autre espèce ou une autre unité ne ferme rien et se dit', () => {
    const navets = [{ ...ligne('Navet', 30, 'kg'), especeId: 'navet' }]
    const pommes = suivreLivraison(navets, [{ ...ligne('Pomme de terre', 27, 'kg'), especeId: 'pomme-de-terre' }])
    expect(pommes).toMatchObject({ produits: [{ livre: 0, reste: 30 }], nonComparees: [{ produit: 'Pomme de terre', unite: 'kg', quantite: 27 }] })
    // Même produit sous une autre fiche : son nom suffit.
    expect(suivreLivraison(navets, [{ ...ligne('Navet blanc', 30, 'kg'), especeId: 'navet-blanc' }])).toMatchObject({ produits: [{ reste: 0 }], nonComparees: [] })
    expect(suivreLivraison([{ ...ligne('Navet', 10, 'botte'), especeId: 'navet' }], [ligne('Navet', 5, 'kg')])).toMatchObject({ produits: [{ reste: 10 }], nonComparees: [{ produit: 'Navet', quantite: 5 }] })
  })
})
