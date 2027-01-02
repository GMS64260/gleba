import { describe, expect, it, vi } from 'vitest'
import { peremptionDepassee, questionPeremptionAvantVente, refusVentePeremption } from '../peremption'
import { chargerProduitsPerimes, corpsRefusPeremption, ErreurRecoltePerimee } from '../refus-peremption'

const LE_24 = new Date('2026-12-24T00:00:00.000Z')

describe('péremption d’une récolte', () => {
  it('se vend jusqu’au jour de sa péremption compris, à l’heure de Paris', () => {
    expect(peremptionDepassee(LE_24, new Date('2026-12-24T22:59:59.000Z'))).toBeNull()
    expect(peremptionDepassee(LE_24, new Date('2026-12-24T23:00:00.000Z'))).toBe('2026-12-24')
    // En été, minuit à Paris est 22 h UTC.
    expect(peremptionDepassee('2026-07-10', new Date('2026-07-10T21:59:00.000Z'))).toBeNull()
    expect(peremptionDepassee('2026-07-10', new Date('2026-07-10T22:00:00.000Z'))).toBe('2026-07-10')
  })

  it('sans date de péremption, rien n’est refusé', () => {
    expect(peremptionDepassee(null, new Date())).toBeNull()
    expect(refusVentePeremption(undefined, new Date())).toBeNull()
  })

  it('une vente directe se juge au jour de la vente, pas à celui de la saisie', () => {
    expect(refusVentePeremption(LE_24, '2026-12-24')).toBeNull()
    expect(refusVentePeremption(LE_24, '2026-12-25')).toContain('24/12/2026')
  })
})

describe('produits de boutique périmés', () => {
  it('ne lit que l’exploitation demandée et ne rend que les lots dépassés', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: 1, nom: 'Radis', recolte: { datePeremption: LE_24 } },
      { id: 2, nom: 'Courge', recolte: { datePeremption: new Date('2027-02-01T00:00:00.000Z') } },
    ])
    const perimes = await chargerProduitsPerimes({ produitBoutique: { findMany } } as never, 'u1', [1, 2, 3], new Date('2026-12-26T09:00:00.000Z'))
    expect([...perimes]).toEqual([[1, { produitId: 1, nom: 'Radis', peremption: '2026-12-24' }]])
    expect(findMany.mock.calls[0][0].where).toEqual({ id: { in: [1, 2, 3] }, userId: 'u1', recolte: { userId: 'u1', datePeremption: { not: null } } })
  })

  it('sans produit, aucune lecture', async () => {
    const findMany = vi.fn()
    expect((await chargerProduitsPerimes({ produitBoutique: { findMany } } as never, 'u1', [])).size).toBe(0)
    expect(findMany).not.toHaveBeenCalled()
  })

  it('le refus d’une commande nomme chaque produit et sa date, et reste confirmable', () => {
    const erreur = new ErreurRecoltePerimee([
      { produitId: 1, nom: 'Radis', peremption: '2026-12-24' }, { produitId: 2, nom: 'Mâche', peremption: '2026-12-23' },
    ], { refus: 'Livraison refusée', condition: 'Confirmez.' })
    expect(corpsRefusPeremption(erreur)).toMatchObject({ status: 422, corps: { code: 'RECOLTE_PERIMEE' } })
    expect(erreur.message).toBe('Livraison refusée : date de péremption dépassée pour Radis (24/12/2026), Mâche (23/12/2026). Confirmez.')
    expect(corpsRefusPeremption(new Error('autre'))).toBeNull()
  })
})

// Fiche du 2026-12-31 : péremption d'un lot vendu le 22 ramenée au 21, sans avertissement.
describe('péremption corrigée après la vente', () => {
  const vendueLe22 = new Date('2026-12-22T11:00:00.000Z')
  it('demande une confirmation quand la nouvelle date précède la vente, et rappelle que la vente reste', () => {
    const question = questionPeremptionAvantVente(new Date('2026-12-21T00:00:00.000Z'), vendueLe22)
    expect(question).toMatch(/^Ce lot a été vendu le 22\/12\/2026 : avec une péremption au 21\/12\/2026, cette vente tomberait après la date limite du lot\. La vente reste enregistrée telle quelle\./)
  })
  it('ne demande rien le jour même de la vente, après, sans péremption ou sans vente', () => {
    expect(questionPeremptionAvantVente(new Date('2026-12-22T00:00:00.000Z'), vendueLe22)).toBeNull()
    expect(questionPeremptionAvantVente(new Date('2026-12-28T00:00:00.000Z'), vendueLe22)).toBeNull()
    expect(questionPeremptionAvantVente(null, vendueLe22)).toBeNull()
    expect(questionPeremptionAvantVente(new Date('2026-12-21T00:00:00.000Z'), null)).toBeNull()
  })
})

