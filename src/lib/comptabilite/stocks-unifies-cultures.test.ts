/**
 * Revue du 2026-12-19 : « Cultures en cours » des stocks
 * unifiés suit la même prévision que Récoltes prévues et le tableau de bord.
 *  - deux cultures simultanées sans longueur se partagent la planche (radis et
 *    tomates sur 10 m² valaient chacun 10 m² : 40 kg et 120 € au lieu de 20 kg
 *    et 60 €) ;
 *  - une première pesée laisse le reste à récolter tant que la fenêtre est
 *    ouverte (la ligne disparaissait avec 19 kg encore attendus).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { delegueMemoire, MOI, type Ligne } from '@/lib/__tests__/fixtures/referentiel-memoire'

const etat = vi.hoisted(() => ({ recolte: null as unknown, culture: null as unknown }))
vi.mock('@/lib/prisma', () => {
  const vide = new Proxy({}, { get: () => vi.fn(async () => []) })
  return { default: new Proxy({}, { get: (_cible, modele) => (modele === 'recolte' ? etat.recolte : modele === 'culture' ? etat.culture : vide) }) }
})
vi.mock('@/lib/elevage/stock-cheptel', () => ({ chargerCheptelEnStock: vi.fn(async () => ({ individuels: [], lots: [] })) }))
vi.mock('@/lib/stocks-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stocks-helpers')>()),
  calculerStockOeufs: vi.fn(async () => ({ stockNet: 0, detail: { produits: 0 } })),
}))

import { computeStocksUnifies } from './stocks-unifies'
import { getRecoltesAnneeAggregat } from '@/lib/kpi/recoltes-annee'

const MAINTENANT = new Date('2026-12-19T10:00:00Z')
const jour = (j: string) => new Date(`${j}T00:00:00Z`)
const espece = (id: string) => ({ id, nom: id, userId: MOI, prixKg: 3, uniteRendement: 'kg_m2', rendement: 2, vivace: false })
const radis = espece('Radis'), tomate = espece('Tomate')

const culture = (id: number, e: Ligne, extra: Ligne = {}): Ligne => ({
  id, userId: MOI, plancheId: 'P1', quantite: null, longueur: null, annee: 2026,
  dateSemis: jour('2026-10-01'), datePlantation: null, dateRecolte: jour('2026-12-15'), finRecolte: jour('2026-12-31'),
  terminee: null, recolteFaite: false, semisFait: true, plantationFaite: false, espece: e, variete: null,
  planche: { surface: 10, largeur: 1, longueur: 10, nom: 'P1' }, ...extra,
})
const pesee = (cultureId: number, e: Ligne, quantite: number): Ligne => ({
  id: cultureId * 100, userId: MOI, especeId: e.id, cultureId, date: jour('2026-12-15'), quantite, unite: 'kg', statut: 'en_stock',
  prixKg: null, prixTotal: null, dateVente: null, stockDisponibleCommercial: null, produitsBoutique: [], espece: e,
})
function poser(cultures: Ligne[], recoltes: Ligne[] = []) {
  etat.culture = delegueMemoire(cultures)
  etat.recolte = {
    ...delegueMemoire(recoltes),
    groupBy: vi.fn(async ({ by }: { by: string[] }) => by.includes('cultureId')
      ? recoltes.map((r) => ({ cultureId: r.cultureId, unite: r.unite, _sum: { quantite: r.quantite } })) : []),
  }
}
const enCours = async (maintenant = MAINTENANT) => (await computeStocksUnifies(MOI, maintenant)).data.filter((s) => s.categorie === 'Cultures en cours')

beforeEach(() => { vi.clearAllMocks() })

describe('planche partagée entre cultures simultanées', () => {
  it('radis et tomates aux mêmes dates : 10 kg chacun et 60 € au total, pas 40 kg et 120 €', async () => {
    poser([culture(1, radis), culture(2, tomate)])
    const lignes = await enCours()
    expect(lignes.map((l) => [l.id, l.stock, l.valeur])).toEqual([['culture-active-Radis', 10, 30], ['culture-active-Tomate', 10, 30]])
  })
  it('deux cultures successives gardent chacune la planche entière', async () => {
    poser([
      culture(1, radis, { dateSemis: jour('2026-09-01'), dateRecolte: jour('2026-10-15'), finRecolte: jour('2026-10-31') }),
      culture(2, tomate, { dateSemis: jour('2026-11-05') }),
    ])
    expect((await enCours()).map((l) => l.stock)).toEqual([20, 20])
  })
  it('une culture à longueur propre garde la sienne, la voisine prend le reste', async () => {
    poser([culture(1, radis, { longueur: 4 }), culture(2, tomate)])
    expect((await enCours()).map((l) => l.stock)).toEqual([8, 12])
  })
  it('seule sur sa planche, la valeur ne change pas', async () => {
    poser([culture(1, radis)])
    expect(await enCours()).toMatchObject([{ stock: 20, unite: 'kg estimés', valeur: 60 }])
  })
})

describe('récolte commencée', () => {
  it('première pesée de 1 kg : 1 kg en stock et 19 kg encore estimés à 57 €', async () => {
    poser([culture(1, radis, { recolteFaite: true })], [pesee(1, radis, 1)])
    const { data } = await computeStocksUnifies(MOI, MAINTENANT)
    expect(data.find((s) => s.id === 'recolte-potager-Radis::kg')).toMatchObject({ categorie: 'Récoltes en stock', stock: 1, valeur: 3 })
    expect(data.find((s) => s.id === 'culture-active-Radis')).toMatchObject({ categorie: 'Cultures en cours', stock: 19, unite: 'kg estimés', valeur: 57 })
  })
  it('une pesée prouve la culture, même sans semis ni plantation cochés', async () => {
    poser([culture(1, radis, { recolteFaite: true, semisFait: false })], [pesee(1, radis, 1)])
    expect(await enCours()).toMatchObject([{ stock: 19, unite: 'kg estimés', valeur: 57 }])
    // Jamais récoltée et rien de coché : elle n'a pas démarré.
    poser([culture(1, radis, { semisFait: false })])
    expect(await enCours()).toHaveLength(0)
  })
  it('un reste que l’écran arrondit à zéro n’est plus attendu', async () => {
    poser([culture(1, radis, { recolteFaite: true })], [pesee(1, radis, 19.96)])
    expect(await enCours()).toHaveLength(0)
  })
  it('sur une planche partagée, chaque culture garde le reste de sa part', async () => {
    poser([culture(1, radis, { recolteFaite: true }), culture(2, tomate)], [pesee(1, radis, 1)])
    expect((await enCours()).map((l) => [l.id, l.stock])).toEqual([['culture-active-Radis', 9], ['culture-active-Tomate', 10]])
  })
  it('même quantité que le tableau de bord et Récoltes prévues, planche partagée et pesée comprises', async () => {
    poser(
      [culture(1, radis, { recolteFaite: true, especeId: 'Radis' }), culture(2, tomate, { especeId: 'Tomate' })],
      [pesee(1, radis, 1)],
    )
    const { parEspece } = await getRecoltesAnneeAggregat(MOI, 2026, MAINTENANT)
    const prevu = new Map(parEspece.map((e) => [`culture-active-${e.especeId}`, e.projectionKg]))
    const lignes = await enCours()
    expect(lignes).toHaveLength(2)
    for (const l of lignes) expect(prevu.get(l.id)).toBe(l.stock)
  })
  it('le dernier jour de la fenêtre compte encore, le lendemain plus rien n’est attendu', async () => {
    poser([culture(1, radis, { recolteFaite: true })], [pesee(1, radis, 1)])
    expect(await enCours(new Date('2026-12-31T21:00:00Z'))).toHaveLength(1)
    expect(await enCours(new Date('2027-01-01T10:00:00Z'))).toHaveLength(0)
  })
  it('sans fin de fenêtre, sans pesée, prévu atteint ou culture terminée : aucune ligne', async () => {
    for (const [c, r] of [
      [{ recolteFaite: true, finRecolte: null }, [pesee(1, radis, 1)]],
      [{ recolteFaite: true }, []],
      [{ recolteFaite: true }, [pesee(1, radis, 22)]],
      [{ recolteFaite: true, terminee: 'x' }, [pesee(1, radis, 1)]],
    ] as Array<[Ligne, Ligne[]]>) {
      poser([culture(1, radis, c)], r)
      expect(await enCours()).toHaveLength(0)
    }
  })
})
