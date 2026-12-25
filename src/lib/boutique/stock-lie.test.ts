import { describe, expect, it } from 'vitest'
import { cleFruits, commandableStockLie, ErreurStockLie, libelleFruits, lireModeStockLie, lireStockLie, quantiteStockLie, repartirFifo, validerModeStockLie, validerStockLie } from './stock-lie'
import { regleDeRattachement } from './reprise-stock-lie'
import { commandableProduitLie, lignesEnRuptureStockLie, type EtatStockLie } from './stock-lie-disponible'

describe('stock lié : validation du lien', () => {
  it('accepte un conditionnement entier pour les œufs, saisi en texte ou en nombre', () => {
    expect(validerStockLie({ type: 'oeufs', conditionnement: '12' })).toEqual({ type: 'oeufs', ref: 'stock', conditionnement: 12 })
    expect(validerStockLie({ type: 'oeufs', ref: 'ignoré', conditionnement: 6 })?.ref).toBe('stock')
    expect(validerStockLie(null)).toBeNull()
  })
  it('refuse une fraction d’œuf, un conditionnement nul ou trop précis, un stock inconnu', () => {
    for (const brut of [{ type: 'oeufs', conditionnement: 0.5 }, { type: 'oeufs', conditionnement: 0 }, { type: 'oeufs', conditionnement: -1 }, { type: 'ruche', ref: 'miel', conditionnement: 0.0005 }, { type: 'ruche', ref: 'confiture', conditionnement: 1 }, { type: 'viande', ref: 'x', conditionnement: 1 }, 'oeufs'])
      expect(() => validerStockLie(brut)).toThrow(ErreurStockLie)
  })
  it('relie un type de fromage de la cave, à la pièce entière', () => {
    expect(validerStockLie({ type: 'fromage', ref: ' Tomme ', conditionnement: 1 })).toEqual({ type: 'fromage', ref: 'Tomme', conditionnement: 1 })
    expect(lireStockLie({ stockLieType: 'fromage', stockLieRef: 'Tomme', stockLieConditionnement: 2 })).toEqual({ type: 'fromage', ref: 'Tomme', conditionnement: 2 })
    for (const brut of [{ type: 'fromage', ref: 'Tomme', conditionnement: 0.5 }, { type: 'fromage', ref: '  ', conditionnement: 1 }, { type: 'fromage', ref: 'x'.repeat(101), conditionnement: 1 }])
      expect(() => validerStockLie(brut)).toThrow(ErreurStockLie)
  })
  it('relie des fruits du verger par espèce et variété, au poids, quelle que soit la casse', () => {
    expect(cleFruits(libelleFruits({ nom: 'Arbre 12', espece: ' Pommier ', variete: 'Golden' }))).toBe('pommier · golden')
    expect(libelleFruits({ nom: 'Arbre 12', espece: 'Pommier', variete: null })).toBe('Pommier')
    expect(libelleFruits({ nom: 'Vieux figuier', espece: null, variete: 'Violette' })).toBe('Vieux figuier')
    expect(validerStockLie({ type: 'fruit', ref: ' Pommier ·  GOLDEN ', conditionnement: '2,5' }, 'kg')).toEqual({ type: 'fruit', ref: 'pommier · golden', conditionnement: 2.5 })
    expect(() => validerStockLie({ type: 'fruit', ref: ' ', conditionnement: 1 }, 'kg')).toThrow(ErreurStockLie)
  })
  it('sert les lots du plus ancien au plus récent, la ligne entière ou rien', () => {
    expect(repartirFifo([{ id: 'A', disponible: 1 }, { id: 'B', disponible: 4 }], 2)).toEqual([{ id: 'A', quantite: 1 }, { id: 'B', quantite: 1 }])
    expect(repartirFifo([{ id: 'A', disponible: 0 }, { id: 'B', disponible: 4 }], 3)).toEqual([{ id: 'B', quantite: 3 }])
    expect(repartirFifo([{ id: 'A', disponible: 1 }, { id: 'B', disponible: 4 }], 6)).toBeNull()
    expect(repartirFifo([], 1)).toBeNull()
    expect(repartirFifo([{ id: 'A', disponible: 5 }], 0)).toBeNull()
  })
  it('accepte la virgule française et le millième pour un stock pesé', () => {
    expect(validerStockLie({ type: 'ruche', ref: 'miel', conditionnement: '0,25' }, 'kg')).toEqual({ type: 'ruche', ref: 'miel', conditionnement: 0.25 })
  })
  it('ne lit pas un lien incomplet ou d’un type que la boutique ne sait pas sortir', () => {
    expect(lireStockLie({ stockLieType: 'oeufs', stockLieRef: 'stock', stockLieConditionnement: null })).toBeNull()
    expect(lireStockLie({ stockLieType: 'lait', stockLieRef: 'x', stockLieConditionnement: 1 })).toBeNull()
    expect(lireStockLie({ stockLieType: null, stockLieRef: null, stockLieConditionnement: null })).toBeNull()
  })
})

describe('stock lié : quantités', () => {
  it('convertit au millième sans dérive binaire', () => {
    expect(quantiteStockLie(3, 0.1)).toBe(0.3)
    expect(quantiteStockLie(2, 12)).toBe(24)
  })
  it('ne propose que des unités entières d’un produit vendu à la pièce', () => {
    expect(commandableStockLie(40, 0, 12, true)).toBe(3)
    expect(commandableStockLie(40, 36, 12, true)).toBe(0)
    expect(commandableStockLie(36, 0, 12, true)).toBe(3)
    expect(commandableStockLie(0.3, 0, 0.1, true)).toBe(3)
    expect(commandableStockLie(1.25, 0.5, 1, false)).toBe(0.75)
    expect(commandableStockLie(5, 9, 1, true)).toBe(0)
  })
  it('cumule la demande des produits qui vendent le même stock', () => {
    const etats = new Map<string, EtatStockLie>([['oeufs:stock', { type: 'oeufs', ref: 'stock', nom: 'Œufs', unite: 'pièce', disponible: 40, retenu: 10, tauxTVA: 5.5 }]])
    const ligne = (nom: string, quantite: number, c: number) => ({ nom, quantite, stockLieType: 'oeufs', stockLieRef: 'stock', stockLieConditionnement: c })
    expect(lignesEnRuptureStockLie(etats, [ligne('Douzaine', 2, 12), ligne('Boîte', 1, 6)])).toEqual([])
    expect(lignesEnRuptureStockLie(etats, [ligne('Douzaine', 2, 12), ligne('Boîte', 2, 6)]).map((l) => l.nom)).toEqual(['Boîte'])
    expect(lignesEnRuptureStockLie(etats, [{ nom: 'Libre', quantite: 99, stockLieType: null, stockLieRef: null, stockLieConditionnement: null }])).toEqual([])
    expect(lignesEnRuptureStockLie(new Map(), [ligne('Douzaine', 1, 12)]).map((l) => l.nom)).toEqual(['Douzaine'])
    // 1,1 demi-douzaine = 6,6 œufs : jamais sortable, donc refusée à la commande.
    expect(lignesEnRuptureStockLie(etats, [ligne('Demi-douzaine', 1.1, 6)]).map((l) => l.nom)).toEqual(['Demi-douzaine'])
  })
})

describe('stock lié : vente à produire', () => {
  const etats = new Map<string, EtatStockLie>([['oeufs:stock', { type: 'oeufs', ref: 'stock', nom: 'Œufs', unite: 'pièce', disponible: 12, retenu: 0, tauxTVA: 5.5 }]])
  const ligne = (quantite: number, mode: string | null) => ({ nom: 'Douzaine', quantite, stockLieType: 'oeufs', stockLieRef: 'stock', stockLieConditionnement: 12, stockLieMode: mode })
  it('ne limite pas la commande au stock présent, mais refuse toujours une fraction d’œuf', () => {
    expect(lignesEnRuptureStockLie(etats, [ligne(5, 'a_produire')])).toEqual([])
    expect(lignesEnRuptureStockLie(new Map(), [ligne(5, 'a_produire')])).toEqual([])
    expect(lignesEnRuptureStockLie(etats, [ligne(1.5, 'a_produire')])).toEqual([])
    expect(lignesEnRuptureStockLie(etats, [{ ...ligne(1.1, 'a_produire'), stockLieConditionnement: 6 }]).length).toBe(1)
    expect(lignesEnRuptureStockLie(etats, [ligne(5, 'stock')]).length).toBe(1)
    expect(lignesEnRuptureStockLie(etats, [ligne(5, null)]).length).toBe(1)
  })
  it('rend un commandable sans limite, et lit prudemment un mode inconnu', () => {
    expect(commandableProduitLie(etats, { type: 'oeufs', ref: 'stock', conditionnement: 12 }, 'douzaine', 'a_produire')).toBeNull()
    expect(commandableProduitLie(etats, { type: 'oeufs', ref: 'stock', conditionnement: 12 }, 'douzaine')).toBe(1)
    expect(lireModeStockLie('n’importe quoi')).toBe('stock')
    expect(() => validerModeStockLie('illimite')).toThrow(ErreurStockLie)
    expect(validerModeStockLie(undefined)).toBe('stock')
  })
})

describe('reprise : règle de rattachement', () => {
  const produit = (categorie: string | null, unite: string, plus: Partial<{ recolteId: number | null; stockDispo: number | null }> = {}) => ({ categorie, unite, recolteId: null, stockDispo: null, ...plus })
  it('relie les conditionnements sans ambiguïté', () => {
    expect(regleDeRattachement(produit('oeufs', 'douzaine'))).toEqual({ lie: { type: 'oeufs', ref: 'stock', conditionnement: 12 } })
    expect(regleDeRattachement(produit('Oeufs', ' Demi-douzaine '))).toEqual({ lie: { type: 'oeufs', ref: 'stock', conditionnement: 6 } })
    expect(regleDeRattachement(produit('miel', 'g'))).toEqual({ lie: { type: 'ruche', ref: 'miel', conditionnement: 0.001 } })
  })
  it('ne devine jamais une contenance, un compteur propre ou une récolte', () => {
    for (const p of [produit('oeufs', 'barquette'), produit('oeufs', 'boîte'), produit('miel', 'pot'), produit('legumes', 'kg'), produit(null, 'douzaine'), produit('oeufs', 'douzaine', { stockDispo: 4 }), produit('oeufs', 'douzaine', { recolteId: 7 })])
      expect(regleDeRattachement(p)).toHaveProperty('raison')
  })
})
