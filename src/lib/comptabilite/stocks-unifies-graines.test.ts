/**
 * FB-X7RLIX : le stock de graines se valorise dans l'unité du prix de la
 * variété, avec la même aide que le coût de semis (`valeurGraines`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const etat = vi.hoisted(() => ({ varietes: [] as unknown[] }))
vi.mock('@/lib/prisma', () => {
  const vide = new Proxy({}, { get: () => vi.fn(async () => []) })
  return { default: new Proxy({}, { get: (_cible, modele) => (modele === 'userStockVariete' ? { findMany: vi.fn(async () => etat.varietes) } : vide) }) }
})
vi.mock('@/lib/elevage/stock-cheptel', () => ({ chargerCheptelEnStock: vi.fn(async () => ({ individuels: [], lots: [] })) }))
vi.mock('@/lib/stocks-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stocks-helpers')>()),
  calculerStockOeufs: vi.fn(async () => ({ stockNet: 0, detail: { produits: 0 } })),
}))

import { computeStocksUnifies } from './stocks-unifies'

async function ligneGraines(variete: { prixGraine: number | null; unitePrixGraine: string | null; nbGrainesG: number | null }) {
  etat.varietes = [{ varieteId: 'v1', stockGraines: 250, stockPlants: 0, variete: { nom: 'Nantaise', especeId: 'Carotte', espece: { nom: null }, ...variete } }]
  const { data, stats } = await computeStocksUnifies('ferme-fictive', new Date('2026-12-19T10:00:00Z'))
  const ligne = data.find((s) => s.id === 'variete-graines-v1')!
  return { valeur: ligne.valeur, valeurMethode: ligne.valeurMethode, total: stats.valeurTotale }
}

beforeEach(() => { vi.clearAllMocks() })

describe('valeur du stock de graines, dans l’unité du prix', () => {
  it.each([
    ['au kilo', { prixGraine: 100, unitePrixGraine: 'kg', nbGrainesG: null }, { valeur: 25, valeurMethode: null, total: 25 }],
    // Lu au kilo, 3 € les 1 000 graines ne valait que 0,75 € pour 25 000 graines.
    ['les 1 000 graines', { prixGraine: 3, unitePrixGraine: 'mille_graines', nbGrainesG: 100 }, { valeur: 75, valeurMethode: null, total: 75 }],
    ['sans unité : au kilo, et dit estimé', { prixGraine: 100, unitePrixGraine: null, nbGrainesG: 100 }, { valeur: 25, valeurMethode: 'estimation (unité du prix non précisée)', total: 25 }],
    ['les 1 000 graines sans graines par gramme : valeur inconnue', { prixGraine: 3, unitePrixGraine: 'mille_graines', nbGrainesG: null }, { valeur: null, valeurMethode: 'valeur inconnue (graines par gramme manquantes)', total: 0 }],
    ['sans prix : rien à dire', { prixGraine: null, unitePrixGraine: null, nbGrainesG: 100 }, { valeur: null, valeurMethode: null, total: 0 }],
  ])('250 g, prix %s', async (_cas, variete, attendu) => {
    expect(await ligneGraines(variete)).toEqual(attendu)
  })
})

describe('graines comptées à l’unité', () => {
  const lignes = async (stock: object) => {
    etat.varietes = [{ varieteId: 'v1', stockGraines: null, stockNbGraines: null, stockMinNbGraines: null, stockPlants: 0, ...stock,
      variete: { nom: 'Nantaise', especeId: 'Carotte', espece: { nom: null }, prixGraine: 20, unitePrixGraine: 'mille_graines', nbGrainesG: null } }]
    const { data, stats } = await computeStocksUnifies('ferme-fictive', new Date('2026-12-19T10:00:00Z'))
    return { nombre: data.find((s) => s.id === 'variete-nbgraines-v1'), total: stats.valeurTotale }
  }
  it('35 graines à 20 € les 1 000 valent 0,70 €, dans la ligne et dans le total', async () => {
    expect(await lignes({ stockNbGraines: 35 })).toMatchObject({ nombre: { valeur: 0.7, stockMin: null, alerteBas: false }, total: 0.7 })
    expect((await lignes({ stockNbGraines: 35, stockGraines: 2 })).total).toBe(0.7)
  })
  it('le seuil choisi par variété alerte sous lui, pas à égalité, et garde la ligne d’une variété épuisée', async () => {
    expect((await lignes({ stockNbGraines: 35, stockMinNbGraines: 40 })).nombre).toMatchObject({ stock: 35, stockMin: 40, alerteBas: true })
    expect((await lignes({ stockNbGraines: 40, stockMinNbGraines: 40 })).nombre).toMatchObject({ alerteBas: false })
    expect((await lignes({ stockNbGraines: 0, stockMinNbGraines: 40 })).nombre).toMatchObject({ stock: 0, alerteBas: true })
    expect((await lignes({ stockNbGraines: 0 })).nombre).toBeUndefined()
  })
})
