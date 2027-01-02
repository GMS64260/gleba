/** Caisse emportée par un bon de livraison (fiche du 2027-01-01) : par son nom, puis son poids, puis l'ordre. */
import { describe, expect, it } from 'vitest'
import { resteDesCaisses } from './livraisons'

const bon = (...lignes: Array<[lot: number, quantite: number, caisse?: string]>) => [{
  id: 'b', numero: 'BL', statut: 'livre', dateLivraison: null,
  lignes: lignes.map(([lot, quantite, caisse]) => ({ description: 'Poireau', quantite, unite: 'kg', articleStockType: 'recolte', articleStockId: String(lot), caisse: caisse ?? null })),
}]
const caisses = (...c: Array<[lot: number, quantite: number, caisse?: string]>) => c.map(([recolteId, quantite, caisse]) => ({ recolteId, quantite, caisse: caisse ?? null }))

describe('resteDesCaisses', () => {
  it.each([
    ['la caisse nommée part, même seconde', caisses([1, 1.375, 'A'], [1, 4.625, 'B']), bon([1, 4.625, 'B']), [1.375, 0]],
    ['de même poids, le nom décide', caisses([1, 2, 'A'], [1, 2, 'B']), bon([1, 2, 'B']), [2, 0]],
    ['entamée, elle garde son reste', caisses([1, 2, 'A'], [1, 5, 'B']), bon([1, 1.5, 'B']), [2, 3.5]],
    ['sans nom sur le bon, celle de ce poids', caisses([1, 1.375, 'A'], [1, 4.625, 'B']), bon([1, 4.625]), [1.375, 0]],
    ['sans nom ni poids, la caisse sans nom avant les autres', caisses([1, 2, 'A'], [1, 3]), bon([1, 1]), [2, 2]],
    ['sinon dans l’ordre', caisses([1, 2, 'A'], [1, 3, 'B']), bon([1, 4]), [0, 1]],
    ['au-delà de sa caisse, le reste vient des autres', caisses([1, 2, 'A'], [1, 3, 'B']), bon([1, 4, 'B']), [1, 0]],
    ['le nom passe avant le poids d’une autre ligne', caisses([1, 2, 'A'], [1, 2, 'B']), bon([1, 2], [1, 2, 'A']), [0, 0]],
    ['un autre lot du même nom ne bouge pas', caisses([1, 2, 'A'], [2, 2, 'A']), bon([2, 2, 'A']), [2, 0]],
    ['dix fois 0,1 kg vident la caisse', caisses([1, 1, 'A']), bon(...Array.from({ length: 10 }, (): [number, number, string] => [1, 0.1, 'A'])), [0]],
  ])('%s', (_, avant, bons, attendu) => {
    expect(resteDesCaisses(avant, bons)).toEqual(attendu)
  })
})
