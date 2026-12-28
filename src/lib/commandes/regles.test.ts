import { describe, expect, it } from 'vitest'
import { contenuCommandeSchema, resteAServir } from './regles'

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

describe('reste à servir après un bon', () => {
  const ligne = (produit: string, quantite: number, unite: string) => ({ produit, quantite, unite })
  const commande = [ligne('Carotte', 30, 'kg'), ligne('Laitue', 12, 'piece')]
  const rien = { reste: [], nonComparees: [] }
  it('nomme ce que le bon ne livre pas, produit par produit', () => {
    expect(resteAServir(commande, [ligne('Carotte', 3, 'kg'), ligne('Laitue', 12, 'pièces')])).toEqual({ reste: [ligne('Carotte', 27, 'kg')], nonComparees: [] })
    expect(resteAServir(commande, [ligne('Carotte', 20, 'kg'), ligne('Carotte', 10, 'kg')])).toEqual({ reste: [ligne('Laitue', 12, 'piece')], nonComparees: [] })
  })
  it('ne laisse rien après un bon complet ou plus généreux', () => {
    expect(resteAServir(commande, [ligne('Carotte', 30.5, 'kg'), ligne('Laitue', 12, 'pièce')])).toEqual(rien)
    expect(resteAServir([ligne('Carotte', 0.3, 'kg')], [ligne('Carotte', 0.1, 'kg'), ligne('Carotte', 0.2, 'kg')])).toEqual(rien)
  })
  // Revue du 2026-12-28 : 30 kg de carottes et 12 kg de tomates commandés, 42 kg de
  // carottes livrés, la commande se soldait sans un mot.
  it('un produit livré en trop n’en remplace pas un autre dans la même unité', () => {
    const deux = [ligne('Carotte', 30, 'kg'), ligne('Tomate', 12, 'kg')]
    expect(resteAServir(deux, [ligne('Carotte', 42, 'kg')]).reste).toEqual([ligne('Tomate', 12, 'kg')])
    // Libellé que Gleba ne rapproche d'aucun produit : il sert ce qui manque dans son unité.
    expect(resteAServir(deux, [ligne('Carotte', 30, 'kg'), ligne('Panier de saison', 12, 'kg')]).reste).toEqual([])
  })
  it('une unité inconnue se dit, au lieu de tout déclarer servi', () => {
    expect(resteAServir(commande, [ligne('Carotte', 2, 'cagette')])).toEqual({ reste: commande, nonComparees: [ligne('Carotte', 2, 'cagette')] })
  })
})
