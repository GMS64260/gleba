import { describe, expect, it, vi } from 'vitest'
import { commandesARevoirDesLots, fromagesARevoirParCommande, lotsServisParLigne } from './fromages-a-revoir'

/**
 * Revue du 2026-12-19 : une commande payée dont le fromage est passé de date,
 * ou dont le lait a été écarté ensuite, n'était signalée qu'à la livraison.
 */
const LE_19 = new Date('2026-12-19T10:00:00Z')
const sortie = (fromageId: string, commandeBoutiqueId: number, statut = 'confirmee') => ({ fromageId, commandeBoutiqueId, commandeBoutique: { numero: `CMD-${commandeBoutiqueId}`, statut } })
const lot = (id: string, dlc: string | null = null) => ({ id, typeFromage: 'Tomme', numeroLot: id, dlc: dlc && new Date(`${dlc}T00:00:00Z`) })

function base(sorties: object[], lots: object[], ecartees: Array<{ lotFromageId: string; quantiteLitres: string }> = []) {
  const lire = vi.fn<(args: object) => Promise<object[]>>().mockResolvedValue(sorties)
  const db = {
    mouvementStockCommercial: { findMany: lire },
    lotFromage: { findMany: vi.fn(async () => lots) },
    // Sert le lait écarté ; aucune traite bloquée.
    collecteLait: { findMany: vi.fn(async ({ where }: { where: object }) => ('blocages' in where ? [] : ecartees)) },
    blocageLot: { findMany: vi.fn(async () => []) },
  }
  return { db: db as never, lire }
}

describe('fromages à revoir des commandes en cours', () => {
  it('dit le motif par commande : date passée bloque, lait écarté se confirme, lot sain absent', async () => {
    const { db, lire } = base(
      [sortie('perime', 1), sortie('perime', 1), sortie('ecarte', 1), sortie('sain', 1), sortie('sain', 2)],
      [lot('perime', '2026-12-18'), lot('ecarte'), lot('sain', '2026-12-19')],
      [{ lotFromageId: 'ecarte', quantiteLitres: '10' }],
    )
    const resultat = await fromagesARevoirParCommande(db, 'u1', [1, 2], LE_19)
    expect([...resultat]).toEqual([[1, [
      { lotFromageId: 'perime', nom: 'Tomme · perime', bloque: true, motif: 'date limite de consommation dépassée (18/12/2026)' },
      { lotFromageId: 'ecarte', nom: 'Tomme · ecarte', bloque: false, motif: 'fabriqué avec une traite écartée (10 L)' },
    ]]])
    // Commandes non annulées, sorties non rendues.
    expect(lire.mock.calls[0][0]).toMatchObject({ where: {
      userId: 'u1', fromageId: { not: null }, origineRetourId: null, retour: null,
      commandeBoutique: { statut: { notIn: ['annulee'] } }, commandeBoutiqueId: { in: [1, 2] },
    } })
  })

  it('un lot périmé et au lait écarté se dit périmé : aucune confirmation ne le livre', async () => {
    const { db } = base([sortie('a', 1)], [lot('a', '2026-12-18')], [{ lotFromageId: 'a', quantiteLitres: '10' }])
    expect((await fromagesARevoirParCommande(db, 'u1', [1], LE_19)).get(1)).toMatchObject([{ bloque: true }])
  })

  it('une commande remise signale le lait écarté ensuite, jamais la date passée depuis (FB-2IIGEK)', async () => {
    const { db } = base(
      [sortie('perime', 1, 'livree'), sortie('ecarte', 1, 'livree'), sortie('perime', 2, 'livree')],
      [lot('perime', '2026-12-18'), lot('ecarte', '2026-12-18')],
      [{ lotFromageId: 'ecarte', quantiteLitres: '10' }],
    )
    expect([...await fromagesARevoirParCommande(db, 'u1', [1, 2], LE_19)]).toEqual([[1, [
      { lotFromageId: 'ecarte', nom: 'Tomme · ecarte', bloque: false, motif: 'fabriqué avec une traite écartée (10 L)', remis: true },
    ]]])
  })

  it('donne les lots de chaque ligne et leurs pièces (FB-E10SZ7)', async () => {
    const part = (ligneCommandeBoutiqueId: number, id: string, quantite: number) => ({ ligneCommandeBoutiqueId, quantite, fromage: { id, numeroLot: `L-${id}` } })
    const { db, lire } = base([part(41, 'a', 1), part(41, 'b', 1), part(41, 'b', 2), part(42, 'b', 1)], [])
    expect([...await lotsServisParLigne(db, 'u1', [7])]).toEqual([
      [41, [{ lotFromageId: 'a', numeroLot: 'L-a', quantite: 1 }, { lotFromageId: 'b', numeroLot: 'L-b', quantite: 3 }]],
      [42, [{ lotFromageId: 'b', numeroLot: 'L-b', quantite: 1 }]],
    ])
    expect(lire.mock.calls[0][0]).toMatchObject({ where: { userId: 'u1', commandeBoutiqueId: { in: [7] }, origineRetourId: null, retour: null } })
  })

  it('cite une fois chaque commande servie avec les lots corrigés', async () => {
    const { db, lire } = base([sortie('a', 3), sortie('a', 1), sortie('a', 3), sortie('b', 2)], [lot('a', '2026-12-18'), lot('b')])
    expect(await commandesARevoirDesLots(db, 'u1', ['a', 'b'], LE_19)).toEqual(['CMD-3', 'CMD-1'])
    expect(lire.mock.calls[0][0]).toMatchObject({ where: { commandeBoutique: { statut: { notIn: ['annulee', 'livree'] } } } })
  })

  it('sans commande ni lot, aucune lecture', async () => {
    const { db, lire } = base([], [])
    expect((await fromagesARevoirParCommande(db, 'u1', [])).size).toBe(0)
    expect((await lotsServisParLigne(db, 'u1', [])).size).toBe(0)
    expect(await commandesARevoirDesLots(db, 'u1', [])).toEqual([])
    expect(lire).not.toHaveBeenCalled()
  })
})
