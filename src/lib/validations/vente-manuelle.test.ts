import { describe, expect, it } from 'vitest'
import { createVenteManuelleSchema } from './vente-manuelle'

const vente = (extra: object) => createVenteManuelleSchema.safeParse({ categorie: 'legumes', description: 'Carottes', montant: 100, ...extra })

describe('total d’une vente notée à la main', () => {
  it('refuse un total qui n’est pas quantité × prix, en les nommant', () => {
    const lu = vente({ quantite: 10, prixUnitaire: 10.55, montant: 220 })
    expect(lu.error?.issues[0].message).toMatch(/^Le total ne correspond pas : 10 × 10,55 font 105,50?, pas 220/)
  })
  it('admet un prix unitaire arrondi au centime', () => {
    // 1 005 € pour 3 : 335 € ; 10 € pour 3 kg : 3,33 €.
    expect(vente({ quantite: 3, prixUnitaire: 335, montant: 1005 }).success).toBe(true)
    expect(vente({ quantite: 3, prixUnitaire: 3.33, montant: 10 }).success).toBe(true)
    expect(vente({ quantite: 700, prixUnitaire: 0.14, montant: 100 }).success).toBe(true)
  })
  it('sans quantité ou sans prix, le total fait foi', () => {
    expect(vente({ quantite: 12 }).success).toBe(true)
    expect(vente({ prixUnitaire: 4 }).success).toBe(true)
  })
})
