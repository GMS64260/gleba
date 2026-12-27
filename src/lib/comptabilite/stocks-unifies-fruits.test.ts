/** FB-EFZIYD : un lot de fruits daté après aujourd'hui n'entre pas dans le stock ni sa valeur. */
import { expect, it, vi } from 'vitest'
import { delegueMemoire, MOI } from '@/lib/__tests__/fixtures/referentiel-memoire'

const etat = vi.hoisted(() => ({ fruits: null as unknown, lots: null as unknown }))
vi.mock('@/lib/prisma', () => {
  const vide = new Proxy({}, { get: () => vi.fn(async () => []) })
  return { default: new Proxy({}, { get: (_cible, modele) => (modele === 'recolteArbre' ? etat.fruits : modele === 'lotArbres' && etat.lots ? etat.lots : vide) }) }
})
vi.mock('@/lib/elevage/stock-cheptel', () => ({ chargerCheptelEnStock: vi.fn(async () => ({ individuels: [], lots: [] })) }))
vi.mock('@/lib/stocks-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stocks-helpers')>()),
  calculerStockOeufs: vi.fn(async () => ({ stockNet: 0, detail: { produits: 0 } })),
}))
import { computeStocksUnifies } from './stocks-unifies'

it('12 kg présents et 9 kg datés de 2027 : 12 kg et 42 €', async () => {
  const lot = (id: number, date: string, quantite: number, prixKg: number) => ({
    id, userId: MOI, arbreId: 1, statut: 'en_stock', date: new Date(`${date}T00:00:00Z`), quantite, prixKg,
    stockDisponibleCommercial: null, dateVente: null, arbre: { id: 1, nom: 'Pommier', type: 'fruitier', espece: 'Pommier' },
  })
  etat.fruits = delegueMemoire([lot(1, '2026-10-01', 12, 3.5), lot(2, '2027-10-11', 9, 3)])
  const { data } = await computeStocksUnifies(MOI, new Date('2026-12-24T10:00:00Z'))
  expect(data.filter((s) => s.categorie === 'Fruits en stock')).toMatchObject([{ stock: 12, valeur: 42 }])
})

it('les arbres suivis en lot comptent dans l’inventaire, ceux d’un autre compte ou d’un lot clos non', async () => {
  etat.fruits = delegueMemoire([])
  etat.lots = delegueMemoire([{ id: 1, userId: MOI, effectif: 20, closLe: null }, { id: 2, userId: MOI, effectif: 5, closLe: null }, { id: 3, userId: 'autre', effectif: 99, closLe: null }, { id: 4, userId: MOI, effectif: 40, closLe: new Date('2026-11-02') }])
  const { data } = await computeStocksUnifies(MOI, new Date('2026-12-24T10:00:00Z'))
  expect(data.filter((s) => s.categorie === 'Arbres')).toMatchObject([{ id: 'arbres-lots', nom: 'Suivis en lot', stock: 25, unite: 'arbres' }])
})
