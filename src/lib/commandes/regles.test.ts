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
  const commande = [{ quantite: 30, unite: 'kg' }, { quantite: 12, unite: 'piece' }]
  it('nomme ce que le bon ne livre pas, unité par unité', () => {
    expect(resteAServir(commande, [{ quantite: 3, unite: 'kg' }, { quantite: 12, unite: 'pièces' }])).toEqual([{ unite: 'kg', quantite: 27 }])
    expect(resteAServir(commande, [{ quantite: 20, unite: 'kg' }, { quantite: 10, unite: 'kg' }])).toEqual([{ unite: 'piece', quantite: 12 }])
  })
  it('un bon complet, plus généreux ou d’une unité inconnue ne laisse rien', () => {
    expect(resteAServir(commande, [{ quantite: 30.5, unite: 'kg' }, { quantite: 12, unite: 'pièce' }])).toEqual([])
    expect(resteAServir(commande, [{ quantite: 2, unite: 'cagette' }])).toEqual([])
    expect(resteAServir([{ quantite: 0.3, unite: 'kg' }], [{ quantite: 0.1, unite: 'kg' }, { quantite: 0.2, unite: 'kg' }])).toEqual([])
  })
})
