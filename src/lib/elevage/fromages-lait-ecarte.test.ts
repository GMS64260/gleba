import { beforeEach, describe, expect, it, vi } from 'vitest'
import { champFromagesEcartes, fromagesTouchesParEcartement, sortiesDesLotsFromage } from './fromages-lait-ecarte'

// Revue du 2026-12-19 : une traite de 10 L sert à quatre tommes le 5 janvier ;
// un soin saisi ensuite l'écarte.
type Mouvement = {
  date: Date; type: string; nbPieces: number; poidsKg: number; venteProduitId: number | null
  mouvementsCommerciaux: Array<{ document?: object | null; facture?: object | null; commandeBoutique?: object | null }>
}
const jour = (j: string) => new Date(`${j}T00:00:00Z`)
const sortie = (plus: Partial<Mouvement> = {}): Mouvement => ({
  date: jour('2026-01-05'), type: 'sortie_vente', nbPieces: 1, poidsKg: 0, venteProduitId: null, mouvementsCommerciaux: [], ...plus,
})
const lot = (mouvements: Mouvement[], plus: object = {}) => ({
  id: 'l1', typeFromage: 'Tomme', numeroLot: 'L-2026-W02-01', nbPieces: 4, poidsTotalKg: 4,
  collectes: [{ quantiteLitres: 10 }], mouvements, ...plus,
})

const db = {
  collecteLait: { findMany: vi.fn() },
  lotFromage: { findMany: vi.fn() },
}
const signaler = (lots: object[], ids = ['c1']) => {
  db.collecteLait.findMany.mockResolvedValue(lots.length ? [{ lotFromageId: 'l1' }] : [])
  db.lotFromage.findMany.mockResolvedValue(lots)
  return fromagesTouchesParEcartement(db as never, 'u1', ids)
}

beforeEach(() => vi.clearAllMocks())

describe('fromages déjà faits avec une traite écartée', () => {
  it('sans traite nouvellement écartée : rien, et aucune lecture', async () => {
    expect(await signaler([lot([])], [])).toBeNull()
    expect(db.collecteLait.findMany).not.toHaveBeenCalled()
  })

  it('une traite jamais transformée ne signale rien', async () => {
    expect(await signaler([])).toBeNull()
    expect(db.lotFromage.findMany).not.toHaveBeenCalled()
  })

  it('nomme le lot, ce qui reste et ce qui est déjà sorti, dans le compte seulement', async () => {
    const s = await signaler([lot([sortie({ venteProduitId: 12 })])])
    expect(s!.message).toBe([
      'Ce lait avait déjà servi à faire du fromage.',
      'Tomme · L-2026-W02-01 : une traite écartée (10 L), 3 pièces encore en stock. Déjà sorti de la cave : 1 pièce (vente du 05/01/2026).',
      'Vérifiez ce fromage avant toute nouvelle vente : Gleba demandera une confirmation à chaque vente.',
      'Pour les pièces déjà sorties, c’est à vous de juger s’il faut prévenir les acheteurs.',
      'La liste reste consultable dans Élevage > Production > Lait > Cave, lots écoulés inclus.',
    ].join('\n'))
    expect(s!.lots[0]).toMatchObject({ lotFromageId: 'l1', piecesRestantes: 3, laitEcarte: { collectes: 1, litres: 10 } })
    expect(db.collecteLait.findMany.mock.calls[0][0].where).toEqual({ userId: 'u1', id: { in: ['c1'] }, lotFromageId: { not: null } })
    expect(db.lotFromage.findMany.mock.calls[0][0].where).toEqual({ userId: 'u1', id: { in: ['l1'] } })
  })

  it('un bon entièrement rendu n’est plus une sortie', async () => {
    const lien = [{ document: { id: 'd1', numero: 'BL-2026-001' } }]
    const s = await signaler([lot([
      sortie({ nbPieces: 2, poidsKg: 2, mouvementsCommerciaux: lien }),
      sortie({ type: 'retour_commercial', nbPieces: -2, poidsKg: -2, date: jour('2026-01-06'), mouvementsCommerciaux: lien }),
    ])])
    expect(s!.lots[0]).toMatchObject({ piecesRestantes: 4, sorties: [] })
    expect(s!.message).not.toContain('acheteurs')
  })

  it.each([
    ['confirmee', 'commande CMD-2026-0001 de la boutique, pas encore remise'],
    ['livree', 'commande CMD-2026-0001 de la boutique'],
  ])('commande de la boutique %s', async (statut, libelle) => {
    const s = await signaler([lot([sortie({ mouvementsCommerciaux: [{ commandeBoutique: { id: 7, numero: 'CMD-2026-0001', statut } }] })])])
    expect(s!.lots[0].sorties).toEqual([{ origine: 'boutique:7', libelle, pieces: 1, kg: 0 }])
  })

  it('cumule les ventes au marché, retours déduits', async () => {
    const s = await signaler([lot([
      sortie({ mouvementsCommerciaux: [{}] }),
      sortie({ date: jour('2026-01-06'), mouvementsCommerciaux: [{}] }),
      sortie({ type: 'retour_commercial', nbPieces: -1, date: jour('2026-01-07'), mouvementsCommerciaux: [{}] }),
    ])])
    expect(s!.lots[0].sorties).toEqual([{ origine: 'marche', libelle: 'ventes au marché, la dernière le 06/01/2026', pieces: 1, kg: 0 }])
  })

  it('une perte n’a servi personne ; une coupe se dit en kilos ; un don reste un don', async () => {
    const s = await signaler([lot([
      sortie({ type: 'sortie_perte' }),
      sortie({ nbPieces: 0, poidsKg: 0.35, venteProduitId: 13 }),
      sortie({ type: 'sortie_don', date: jour('2026-01-08') }),
    ])])
    expect(s!.message).toContain('Déjà sorti de la cave : 0,35 kg (vente du 05/01/2026) ; 1 pièce (don du 08/01/2026).')
  })

  it('beaucoup de ventes : le message résume, la liste reste complète', async () => {
    const ventes = Array.from({ length: 9 }, (_, i) => sortie({ venteProduitId: 100 + i }))
    const s = await signaler([lot(ventes, { nbPieces: 9, poidsTotalKg: 9 })])
    expect(s!.lots[0].sorties).toHaveLength(9)
    expect(s!.message).toContain('; et 3 autres sorties.')
    expect(s!.message).toContain('plus aucune pièce en stock')
    expect(s!.message).not.toContain('nouvelle vente')
  })

  it('la cave relit les sorties de chaque lot demandé, dans le compte seulement', async () => {
    const commande = (id: number) => ({ ...sortie({ mouvementsCommerciaux: [{ commandeBoutique: { id, numero: `CMD-${id}`, statut: 'livree' } }] }), lotFromageId: 'l1' })
    const lire = vi.fn<(demande: object) => Promise<object[]>>().mockResolvedValue([...Array.from({ length: 7 }, (_, i) => commande(i + 1)), { ...sortie(), lotFromageId: 'l2' }])
    const parLot = await sortiesDesLotsFromage({ mouvementFromage: { findMany: lire } } as never, 'u1', ['l1', 'l2', 'l3'])
    expect(parLot.get('l1')!.map((s) => s.libelle)).toEqual(Array.from({ length: 7 }, (_, i) => `commande CMD-${i + 1} de la boutique`))
    expect([parLot.get('l2')!.length, parLot.get('l3')]).toEqual([1, []])
    expect(lire.mock.calls[0][0]).toMatchObject({ where: { userId: 'u1', lotFromageId: { in: ['l1', 'l2', 'l3'] } } })
    lire.mockClear()
    expect((await sortiesDesLotsFromage({ mouvementFromage: { findMany: lire } } as never, 'u1', [])).size).toBe(0)
    expect(lire).not.toHaveBeenCalled()
  })

  it('plusieurs lots : une ligne chacun, au pluriel', async () => {
    const s = await signaler([lot([]), lot([], { id: 'l2', numeroLot: 'L-2026-W02-02' })])
    expect(s!.message.split('\n')).toHaveLength(4)
    expect(s!.message).toContain('Vérifiez ces fromages')
  })

  it('le champ de réponse est absent quand rien n’est à signaler', () => {
    expect(champFromagesEcartes(null)).toEqual({})
    expect(champFromagesEcartes({ message: 'm', lots: [] })).toEqual({ fromagesEcartes: { message: 'm', lots: [] } })
  })
})
