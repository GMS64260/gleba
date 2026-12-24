import { describe, expect, it, vi } from 'vitest'
import type { ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { piecesFromageEnLigne } from './fromages-en-ligne'

/**
 * Revue du 2026-12-19 : la boutique vendait à la pièce le reste d'une tomme
 * coupée. Elle ne sert que les pièces encore entières, jamais un lot au lait
 * écarté ; la livraison confirmée lit le compte.
 */
const article = (id: string, champs: Partial<ArticleStockCommercial> = {}): ArticleStockCommercial => ({
  type: 'fromage', id, nom: `Tomme · ${id}`, categorie: 'Fromages prêts', disponible: 3, unite: 'pièce', prixTTC: null, tauxTVA: 5.5, statutBio: null, href: '/', groupe: 'Tomme', ...champs,
})
const base = (ecartes: string[] = []) => {
  const findMany = vi.fn(async () => ecartes.map((lotFromageId) => ({ lotFromageId })))
  return { db: { collecteLait: { findMany } } as never, findMany }
}

describe('pièces de fromage servies en ligne', () => {
  it('lot intact : le compte ; lot sorti en partie au poids : ses pièces entières', async () => {
    const lots = [article('A'), article('B', { piecesEntieres: 1 }), article('C', { piecesEntieres: 0 })]
    expect([...(await piecesFromageEnLigne(base().db, 'u1', lots))]).toEqual([['A', 3], ['B', 1], ['C', 0]])
  })

  it('au compte, un lot sorti en partie au poids garde toutes ses pièces', async () => {
    const lots = [article('B', { piecesEntieres: 1 }), article('C', { piecesEntieres: 0 })]
    expect([...(await piecesFromageEnLigne(base().db, 'u1', lots, true))]).toEqual([['B', 3], ['C', 3]])
  })

  it('un lot au lait écarté n’est jamais servi, même au compte', async () => {
    const { db } = base(['A'])
    expect([...(await piecesFromageEnLigne(db, 'u1', [article('A'), article('B')], true))]).toEqual([['B', 3]])
  })

  it('sans fromage en stock, aucune lecture', async () => {
    const { db, findMany } = base()
    expect((await piecesFromageEnLigne(db, 'u1', [article('A', { disponible: 0 }), article('x', { type: 'oeufs', groupe: undefined })])).size).toBe(0)
    expect(findMany).not.toHaveBeenCalled()
  })
})
