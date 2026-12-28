import { describe, expect, it } from 'vitest'
import { partAtelier, repartirCentimes, repartirMouvements, totaliser, type MouvementRecette, type PieceReglee } from './journal-encaissements'
import { lignesDetail, lignesSousTotaux } from './journal-encaissements-export'
import { periodesJournal } from './periodes-journal'

const piece = (p: Partial<PieceReglee> = {}): PieceReglee => ({ ttc: 12000, taxe: 626, etatTaxe: 'connue', ateliers: [{ module: 'potager', montant: 8000 }, { module: 'verger', montant: 4000 }], ...p })
const mouvement = (m: Partial<MouvementRecette> = {}): MouvementRecette => ({
  id: 'x', jour: '2026-12-30', nature: 'encaissement', certitude: 'detaille', motif: null, piece: 'F-1', jourPiece: '2026-12-15', origine: 'Facture', libelle: 'Panier', client: 'Client', mode: 'Virement',
  monnaie: 'EUR', ttc: 3000, taxe: 156, etatTaxe: 'connue', ateliers: [{ module: 'potager', ttc: 3000, taxe: 156 }], rapprochement: 'a_rapprocher', banque: null, ...m,
})
const somme = (l: Array<number | null>) => l.reduce<number>((n, x) => n + (x ?? 0), 0)

describe('répartition au centime', () => {
  it('ne perd ni n’invente un centime, dans un sens comme dans l’autre', () => {
    expect(repartirCentimes(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(repartirCentimes(-100, [1, 1, 1])).toEqual([-34, -33, -33])
    expect(repartirCentimes(5, [0, 0])).toEqual([5, 0])
    for (let t = -50; t <= 50; t++) expect(somme(repartirCentimes(t, [3, 7, 11, 2]))).toBe(t)
  })

  it('une pièce réglée en plusieurs fois rend exactement sa taxe et la part de chaque atelier', () => {
    for (const montants of [[3000, 9000], [4000, 4000, 4000], [1, 11999], [12000], [5000, 7000, -2000, 2000]]) {
      const parts = repartirMouvements(piece(), montants)
      expect(somme(parts.map((p) => p.taxe))).toBe(626)
      for (const [module, attendu] of [['potager', 8000], ['verger', 4000]] as const) expect(somme(parts.map((p) => p.ateliers.find((a) => a.module === module)?.ttc ?? 0))).toBe(attendu)
      parts.forEach((p, i) => { expect(somme(p.ateliers.map((a) => a.ttc))).toBe(montants[i]); expect(somme(p.ateliers.map((a) => a.taxe))).toBe(p.taxe) })
    }
  })

  it('un remboursement complet remet tout à zéro, et une taxe inconnue le reste', () => {
    const [recu, rendu] = repartirMouvements(piece(), [12000, -12000])
    expect(rendu).toEqual({ taxe: -recu.taxe!, ateliers: recu.ateliers.map((a) => ({ ...a, ttc: -a.ttc, taxe: -a.taxe! })) })
    expect(repartirMouvements(piece({ taxe: null, etatTaxe: 'inconnue' }), [3000])[0].taxe).toBeNull()
  })

  it('chaque atelier garde la taxe de ses lignes : 5,5 % au maraîchage, 20 % à l’élevage', () => {
    const mixte = piece({ ttc: 22550, taxe: 2550, ateliers: [{ module: 'potager', montant: 10550, taxe: 550 }, { module: 'elevage', montant: 12000, taxe: 2000 }] })
    expect(repartirMouvements(mixte, [22550])[0].ateliers).toEqual([{ module: 'potager', ttc: 10550, taxe: 550 }, { module: 'elevage', ttc: 12000, taxe: 2000 }])
    const parts = repartirMouvements(mixte, [7777, 1, 14772, -22550, 22550])
    expect(somme(parts.flatMap((p) => p.ateliers.filter((a) => a.module === 'potager').map((a) => a.taxe)))).toBe(550)
    parts.forEach((p) => expect(somme(p.ateliers.map((a) => a.taxe))).toBe(p.taxe))
  })

  it('ne coupe pas un franc CFP', () => {
    const francs = piece({ ttc: 10000, taxe: 500, unite: 100, ateliers: [{ module: 'potager', montant: 5000 }, { module: 'verger', montant: 5000 }] })
    for (const p of repartirMouvements(francs, [3300, 6700]).flatMap((m) => [m.taxe!, ...m.ateliers.flatMap((a) => [a.ttc, a.taxe!])])) expect(p % 100).toBe(0)
  })
})

describe('sous-totaux', () => {
  const lignes = [
    mouvement(), mouvement({ id: 'y', jour: '2027-01-12', ttc: 9000, taxe: null, etatTaxe: 'inconnue', mode: 'Chèque', ateliers: [{ module: 'potager', ttc: 5000, taxe: null }, { module: 'verger', ttc: 4000, taxe: null }] }),
    mouvement({ id: 'z', nature: 'remboursement', ttc: -1000, taxe: -52, ateliers: [{ module: 'potager', ttc: -1000, taxe: -52 }] }),
    mouvement({ id: 'q', certitude: 'a_qualifier', motif: 'Pointée payée, sans mode de règlement.', mode: null, ttc: 700, taxe: 37, ateliers: [{ module: 'autre', ttc: 700, taxe: 37 }] }),
  ]
  it('écarte ce qui reste à qualifier et n’invente pas de HT', () => {
    const [t] = totaliser(lignes)
    expect(t).toMatchObject({ monnaie: 'EUR', encaisse: 12000, rendu: 1000, recu: { nombre: 3, ttc: 11000, taxe: 104, ht: 1896, ttcSansTaxe: 9000 }, aQualifier: { nombre: 1, ttc: 700 } })
    for (const groupe of ['parAtelier', 'parMode', 'parMois', 'parNature'] as const) expect(somme(t[groupe].map((s) => s.ttc))).toBe(11000)
    expect(t.parMois.map((s) => [s.cle, s.ttc])).toEqual([['2026-12', 2000], ['2027-01', 9000]])
  })
  it('n’additionne pas deux monnaies', () => {
    expect(totaliser([...lignes, mouvement({ id: 'f', monnaie: 'XPF' })]).map((t) => [t.monnaie, t.recu.ttc])).toEqual([['EUR', 11000], ['XPF', 3000]])
  })
  it('un seul atelier ne garde que sa part', () => {
    expect(lignes.flatMap((m) => partAtelier(m, 'verger') ?? []).map((m) => [m.id, m.ttc])).toEqual([['y', 4000]])
  })
  it('le tableur détaille par atelier, et garde les transferts hors des montants', () => {
    const detail = lignesDetail({ mouvements: lignes, transferts: [{ id: 't', jour: '2026-12-31', libelle: 'Dépôt', montant: 10000, monnaie: 'EUR', de: 'Caisse', vers: 'Compte' }], annulees: [], creditsSansPiece: [] })
    const ttc = detail[0].indexOf('TTC'), atelier = detail[0].indexOf('Atelier')
    expect(somme(detail.slice(1).filter((l) => l[atelier] === 'Maraîchage').map((l) => l[ttc] as number))).toBe(70)
    // La colonne TTC redonne le total de l'écran ; ce qui reste à qualifier est à part.
    expect(somme(detail.slice(1).map((l) => (l[ttc] as number) ?? 0))).toBe(110)
    expect(somme(detail.slice(1).map((l) => (l[detail[0].indexOf('TTC à qualifier')] as number) ?? 0))).toBe(7)
    expect(detail.at(-1)).toEqual(expect.arrayContaining(['Transfert interne', 'Dépôt (100,00 EUR)']))
    expect(detail.at(-1)![ttc]).toBeNull()
    expect(new Set(detail.map((l) => l.length))).toEqual(new Set([detail[0].length]))
    const totaux = lignesSousTotaux(lignes)
    expect(totaux[1]).toEqual(['EUR', 'Total', 'Reçu', 3, 18.96, 1.04, 110, 90])
    expect(totaux.at(-1)).toEqual(['EUR', 'Non compté', 'À qualifier', 1, 6.63, 0.37, 7, 0])
  })
})

it('les raccourcis de période passent l’année et février', () => {
  expect(periodesJournal('2027-01-15').map((p) => [p.libelle, p.debut, p.fin])).toEqual([
    ['Ce mois', '2027-01-01', '2027-01-31'], ['Mois dernier', '2026-12-01', '2026-12-31'], ['2027', '2027-01-01', '2027-12-31'], ['2026', '2026-01-01', '2026-12-31'],
  ])
  expect(periodesJournal('2028-03-31')[1]).toMatchObject({ debut: '2028-02-01', fin: '2028-02-29' })
})
