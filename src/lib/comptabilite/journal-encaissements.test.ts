import { describe, expect, it } from 'vitest'
import { deroulerPiece, partAtelier, repartirCentimes, repartirMouvements, totaliser, type AvoirDePiece, type MouvementRecette, type PieceReglee } from './journal-encaissements'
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

describe('avoirs d’une pièce', () => {
  const avoir = (jour: string, ttc: number, taxe: number, parts: Array<[string, number, number?]> = [['autre', ttc]]): AvoirDePiece => ({ jour, ttc, taxe, ateliers: parts.map(([module, montant, t]) => ({ module: module as 'potager', montant, taxe: t })) })
  const recu = (jour: string, montant: number, rejet = false) => ({ jour, montant, rejet })
  /** Une ligne par règlement, et par avoir qui change quelque chose. */
  const suivre = (fiche: PieceReglee, avoirs: AvoirDePiece[], faits: Array<ReturnType<typeof recu>>) => {
    const etapes = deroulerPiece(avoirs, faits), parts = repartirMouvements(fiche, etapes.map((e) => e.montant), etapes.map((e) => e.deduits))
    return parts.map((p, i) => ({ ...p, ttc: etapes[i].montant, avoir: !!etapes[i].avoir })).filter((p) => !p.avoir || p.taxe || p.ateliers.some((a) => a.ttc))
  }
  const par = (parts: ReturnType<typeof suivre>, module: string) => somme(parts.map((p) => p.ateliers.find((a) => a.module === module)?.ttc ?? 0))
  const taxes = (parts: ReturnType<typeof suivre>) => parts.map((p) => [p.ttc, p.taxe])
  // 21,10 € de légumes à 5,5 % et 24 € de matériel à 20 %.
  const unSeulAtelier = piece({ ttc: 4510, taxe: 510, ateliers: [{ module: 'autre', montant: 4510 }] })
  const deuxAteliers = piece({ ttc: 4510, taxe: 510, ateliers: [{ module: 'potager', montant: 2110, taxe: 110 }, { module: 'elevage', montant: 2400, taxe: 400 }] })
  const materiel = (jour: string) => avoir(jour, 2400, 400, [['elevage', 2400, 400]])

  it('rendre les 24 € d’un avoir à 20 % enlève ses 4 € de taxe, pas le prorata de la facture (QA-158)', () => {
    for (const jour of ['2027-01-01', '2027-01-05']) expect(taxes(suivre(unSeulAtelier, [avoir(jour, 2400, 400)], [recu('2027-01-01', 4510), recu(jour, -2400)]))).toEqual([[4510, 510], [-2400, -400]])
    // Payée après l'avoir : seuls les légumes restaient dus.
    expect(taxes(suivre(unSeulAtelier, [avoir('2027-01-01', 2400, 400)], [recu('2027-01-02', 2110)]))).toEqual([[2110, 110]])
  })

  it('deux avoirs remboursés rendent à chaque atelier les centimes de leurs pièces (QA-157)', () => {
    const facture = piece({ ttc: 3285, taxe: 0, ateliers: [{ module: 'potager', montant: 360 }, { module: 'verger', montant: 2925 }] }), jour = '2027-01-01'
    const remise = avoir(jour, 150, 0, [['potager', 16], ['verger', 134]])
    const parts = suivre(facture, [remise, { ...remise }], [822, 825, 825, 813, -150, -150].map((m) => recu(jour, m)))
    expect(parts.slice(4).map((p) => p.ateliers.map((a) => a.ttc))).toEqual([[-16, -134], [-16, -134]])
    expect([par(parts, 'potager'), par(parts, 'verger')]).toEqual([328, 2657])
  })

  it('payée en partie puis soldée par un avoir, la facture se corrige au jour de l’avoir, sans toucher au versement', () => {
    const [versement, correction] = suivre(deuxAteliers, [materiel('2027-02-01')], [recu('2027-01-10', 2110)])
    expect(versement).toMatchObject(repartirMouvements(deuxAteliers, [2110])[0])
    expect(correction).toMatchObject({ ttc: 0, avoir: true })
    expect([versement.taxe! + correction.taxe!, par([versement, correction], 'potager'), par([versement, correction], 'elevage')]).toEqual([110, 2110, 0])
  })

  it('un remboursement noté avant son avoir se corrige à la date de l’avoir, même l’année suivante', () => {
    const parts = suivre(deuxAteliers, [materiel('2027-01-02')], [recu('2026-12-01', 4510), recu('2026-12-31', -2400)])
    expect(parts.map((p) => p.ttc)).toEqual([4510, -2400, 0])
    expect([somme(parts.map((p) => p.taxe)), par(parts, 'potager'), par(parts, 'elevage')]).toEqual([110, 2110, 0])
  })

  it('le remboursement du montant exact d’un avoir est le sien, même émis en second', () => {
    const avoirs = [avoir('2027-01-01', 1055, 55), avoir('2027-01-01', 2400, 400)], jour = '2027-01-02'
    expect(taxes(suivre(unSeulAtelier, avoirs, [recu(jour, 4510), recu(jour, -2400), recu(jour, -1055)]))).toEqual([[4510, 510], [-2400, -400], [-1055, -55]])
  })

  it('un chèque rejeté après le remboursement ne laisse que l’avoir rendu', () => {
    const parts = suivre(deuxAteliers, [materiel('2027-01-02')], [recu('2027-01-01', 4510), recu('2027-01-03', -2400), recu('2027-01-10', -4510, true)])
    expect(taxes(parts)).toEqual([[4510, 510], [-2400, -400], [-4510, -510]])
    expect([par(parts, 'potager'), par(parts, 'elevage')]).toEqual([0, -2400])
  })

  it('un centime d’arrondi attend le versement suivant au lieu de faire une ligne', () => {
    const facture = piece({ ttc: 3508, taxe: 183, ateliers: [{ module: 'potager', montant: 3508 }] }), remise = avoir('2027-01-10', 1002, 52, [['potager', 1002]])
    expect(taxes(suivre(facture, [remise], [recu('2027-01-01', 2000)]))).toEqual([[2000, 104]])
    const soldee = suivre(facture, [remise], [recu('2027-01-01', 2000), recu('2027-01-20', 506)])
    expect([soldee.length, somme(soldee.map((p) => p.taxe))]).toEqual([2, 131])
  })

  it('en francs CFP, l’avoir ne coupe pas un franc', () => {
    const francs = piece({ ttc: 10000, taxe: 500, unite: 100, ateliers: [{ module: 'potager', montant: 5000 }, { module: 'verger', montant: 5000 }] })
    const parts = suivre(francs, [avoir('2027-01-02', 3300, 200, [['potager', 1650], ['verger', 1650]])], [recu('2027-01-01', 5000), recu('2027-01-03', 1700)])
    for (const v of parts.flatMap((p) => [p.taxe!, ...p.ateliers.flatMap((a) => [a.ttc, a.taxe!])])) expect(Math.abs(v % 100)).toBe(0)
    expect(somme(parts.map((p) => p.taxe))).toBe(300)
  })

  it('dans n’importe quel ordre, une pièce soldée retrouve ses pièces au centime', () => {
    let graine = 157
    const hasard = (max: number) => { graine = (graine * 48271) % 2147483647; return graine % max }
    const jour = () => `2027-01-0${1 + hasard(9)}`
    for (let essai = 0; essai < 500; essai++) {
      const ttcs = [1 + hasard(5000), 1 + hasard(5000), 1 + hasard(5000)], modules = ['potager', 'verger', 'elevage'], restes = [...ttcs]
      const total = somme(ttcs), dixieme = (v: number) => Math.round(v / 11), taxe = somme(ttcs.map(dixieme))
      const avoirs = [1, 2, 3].slice(0, 1 + hasard(3)).map(() => {
        const rendus = restes.map((r, i) => { const v = hasard(r + 1); restes[i] -= v; return v })
        return avoir(jour(), somme(rendus), somme(rendus.map(dixieme)), modules.map((m, i) => [m, rendus[i], dixieme(rendus[i])]))
      }).sort((a, b) => a.jour.localeCompare(b.jour))
      // Payée en entier puis remboursée, ou réglée de ce qu'il reste dû, en deux fois.
      const du = somme(restes), paye = hasard(2) ? total : du, premier = hasard(paye + 1)
      const faits = [recu(jour(), premier), recu(jour(), paye - premier)].sort((a, b) => a.jour.localeCompare(b.jour))
      if (paye > du) faits.push(recu('2027-01-09', du - paye))
      const fiche = piece({ ttc: total, taxe, ateliers: modules.map((m, i) => ({ module: m as 'potager', montant: ttcs[i], taxe: dixieme(ttcs[i]) })) })
      const parts = suivre(fiche, avoirs, faits)
      for (const p of parts) { expect(somme(p.ateliers.map((a) => a.ttc))).toBe(p.ttc); expect(somme(p.ateliers.map((a) => a.taxe))).toBe(p.taxe) }
      expect(modules.map((m) => par(parts, m))).toEqual(restes)
      if (du > 0) expect(somme(parts.map((p) => p.taxe))).toBe(taxe - somme(avoirs.map((a) => a.taxe)))
    }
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
