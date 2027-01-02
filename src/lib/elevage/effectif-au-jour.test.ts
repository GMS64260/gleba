import { describe, expect, it } from 'vitest'
import { ecartComptage, effectifAuJour as calculer, estAjoutee, inventaireSchema, journalEffectif, mouvementEffectifSchema, sansDateApresComptage, soldeImpossible, tetesPresentes, tetesRetirables, type FaitsLot } from './effectif-au-jour'

const lot = (champs: Partial<FaitsLot> = {}): FaitsLot => ({
  arrivee: '2026-03-01', arriveeConnue: true, fermeture: null, initiale: 20, presentes: 20,
  naissances: [], abattages: [], fiches: [], mouvements: [], ...champs,
})
const mouvement = (jour: string, quantite: number, nature = 'mort') => ({ jour, nature, quantite, motif: null })
const comptage = (jour: string, compte: number, sansDate = 0) => ({ id: `c-${jour}`, jour, nature: 'comptage', quantite: 0, motif: null, compte, sansDate })

/** Le jour de la lecture, après tous les faits de ces essais. */
const AUJOURDHUI = '2027-02-01'
const effectifAuJour = (f: FaitsLot, jour: string) => calculer(f, jour, AUJOURDHUI)

describe('effectif d’un lot à une date', () => {
  it('garde vingt têtes au 31 décembre quand une sortie tombe en janvier', () => {
    const f = lot({ presentes: 19, mouvements: [mouvement('2027-01-10', -1)] })
    expect(effectifAuJour(f, '2026-12-31')).toMatchObject({ effectif: 20, maximum: 20, avertissements: [] })
    expect(effectifAuJour(f, '2027-01-10')).toMatchObject({ effectif: 19 })
  })

  it('rejoue naissances, abattages et sorties de fiches à leur date', () => {
    const f = lot({
      presentes: 21,
      naissances: [{ jour: '2026-05-01', tetes: 4 }],
      abattages: [{ jour: '2026-09-01', tetes: 2 }],
      fiches: [
        { nom: 'A', entree: '2026-03-01', sortie: '2026-07-01', presente: false, comptee: true, raison: 'mort' },
        { nom: 'B', entree: '2026-03-01', sortie: '2026-09-01', presente: false, comptee: false, raison: 'abattage' },
        { nom: 'C', entree: '2026-06-01', sortie: null, presente: true, comptee: true, raison: 'sortie' },
      ],
    })
    expect(['2026-04-30', '2026-05-01', '2026-07-01', '2026-09-01'].map((j) => effectifAuJour(f, j)?.effectif)).toEqual([20, 24, 23, 21])
    expect(effectifAuJour(f, '2026-06-15')).toMatchObject({ nominatifs: 3, collectif: 21 })
  })

  it('n’invente pas la date des têtes disparues : une fourchette', () => {
    const e = effectifAuJour(lot({ presentes: 17 }), '2026-12-31')!
    expect(e).toMatchObject({ effectif: 17, maximum: 20, sansDate: 3 })
    expect(e.avertissements).toEqual(['3 têtes sont sorties sans date notée : l’effectif était compris entre 17 et 20.'])
  })

  it('aujourd’hui, l’effectif est connu : pas de fourchette', () => {
    const e = effectifAuJour(lot({ presentes: 19 }), AUJOURDHUI)!
    expect(e).toMatchObject({ effectif: 19, maximum: 19, sansDate: 1, avertissements: ['1 tête est sortie sans date notée, déjà retirée de l’effectif.'] })
  })

  it('un comptage tranche le passé, et le doute ne porte plus que sur la suite', () => {
    const f = lot({ presentes: 15, mouvements: [comptage('2026-10-01', 17, 2)] })
    expect(effectifAuJour(f, '2026-10-01')).toMatchObject({ effectif: 17, maximum: 17 })
    expect(effectifAuJour(f, '2026-11-01')).toMatchObject({ effectif: 15, maximum: 17 })
  })

  it('ne compte ni avant l’arrivée, ni après la fin du lot', () => {
    const f = lot({ fermeture: '2026-11-01' })
    expect(effectifAuJour(f, '2026-02-28')).toBeNull()
    expect(effectifAuJour(f, '2026-10-31')?.effectif).toBe(20)
    expect(effectifAuJour(f, '2026-11-01')).toBeNull()
  })

  it('signale un lot qui a plus de fiches que de têtes, et une arrivée inconnue', () => {
    const fiche = { entree: '2026-03-01', sortie: null, presente: true, comptee: true, raison: 'sortie' }
    const e = effectifAuJour(lot({ initiale: 1, presentes: 2, arriveeConnue: false, fiches: [{ nom: 'A', ...fiche }, { nom: 'B', ...fiche }] }), '2026-12-31')!
    expect(e).toMatchObject({ effectif: 2, collectif: 0 })
    expect(e.avertissements).toHaveLength(2)
  })
})

describe('têtes que l’on peut retirer', () => {
  it('compte celles qui restent tous les jours d’après, jusqu’au premier comptage', () => {
    const f = lot({ presentes: 22, mouvements: [mouvement('2026-05-01', -18, 'vente'), mouvement('2026-08-01', 20, 'achat')] })
    expect(['2026-04-01', '2026-06-01', '2026-08-01'].map((j) => tetesRetirables(f, j, AUJOURDHUI))).toEqual([2, 2, 22])
    expect(tetesRetirables({ ...f, mouvements: [comptage('2026-04-15', 20), ...f.mouvements] }, '2026-04-01', AUJOURDHUI)).toBe(20)
  })
  it('le jour d’un comptage, avant lui, compte les têtes d’avant', () => {
    const f = lot({ mouvements: [{ ...mouvement('2026-05-01', -2), avantComptage: true }, comptage('2026-05-01', 0)] })
    expect(tetesRetirables(f, '2026-05-01', AUJOURDHUI)).toBe(0)
    expect(tetesRetirables(f, '2026-05-01', AUJOURDHUI, true)).toBe(18)
  })
  it('un animal vendu pour demain ne compte déjà plus aujourd’hui, comme sur les écrans', () => {
    const f = lot({ presentes: 19, fiches: [{ nom: 'A', entree: '2026-03-01', sortie: '2027-02-02', presente: false, comptee: true, raison: 'vente' }] })
    expect(effectifAuJour(f, AUJOURDHUI)).toMatchObject({ effectif: 19, nominatifs: 0 })
    expect(effectifAuJour(f, '2027-01-31')).toMatchObject({ effectif: 20, nominatifs: 1 })
  })
})

describe('comptage', () => {
  it('l’écart se mesure depuis la borne dépassée, et il est nul dans la fourchette', () => {
    expect([16, 17, 18, 20, 22].map((n) => ecartComptage({ effectif: 17, maximum: 20 }, n))).toEqual([-1, 0, 0, 0, 2])
  })
  const compter = (presentes: number, compte: number, plus: Partial<FaitsLot> = {}) => {
    const f = lot({ presentes, ...plus }), avant = effectifAuJour(f, '2026-12-31')!
    return { ...f, mouvements: [...f.mouvements, comptage('2026-12-31', compte, sansDateApresComptage(avant, compte, true))] }
  }
  it('dans la fourchette, date une partie des sorties sans changer l’effectif du jour', () => {
    const f = compter(17, 18)
    expect(effectifAuJour(f, '2026-12-31')).toMatchObject({ effectif: 18, maximum: 18 })
    expect(effectifAuJour(f, '2027-01-15')).toMatchObject({ effectif: 17, maximum: 18 })
    expect(tetesPresentes(f)).toBe(17)
  })
  it('hors de la fourchette, l’effectif d’après part du nombre compté', () => {
    expect([compter(20, 18), compter(20, 22), compter(17, 15), compter(17, 22)].map(tetesPresentes)).toEqual([18, 22, 15, 19])
  })
  it('compté aujourd’hui, il ne laisse aucun doute', () => {
    const e = effectifAuJour(lot({ presentes: 19 }), AUJOURDHUI)!
    expect(sansDateApresComptage(e, 20, false)).toBe(0)
  })
  it('ce qui se note ensuite à une date d’avant change son écart, jamais le nombre compté', () => {
    const f = lot({ mouvements: [comptage('2026-06-01', 18)] })
    const plusTard = { ...f, presentes: 12, abattages: [{ jour: '2026-05-01', tetes: 9 }], naissances: [{ jour: '2026-04-01', tetes: 1 }], fiches: [{ nom: 'A', entree: '2026-03-01', sortie: '2026-05-15', presente: false, comptee: true, raison: 'mort' }] }
    expect([f, plusTard].map((x) => [tetesPresentes(x), effectifAuJour(x, '2026-06-01')?.effectif, journalEffectif(x).at(-1)?.tetes])).toEqual([[18, 18, -2], [18, 18, 7]])
  })
  it('une sortie datée après lui parmi celles en doute ne se retire pas deux fois', () => {
    const f = lot({ mouvements: [comptage('2026-06-01', 18, 2), { ...mouvement('2026-07-01', -1), dejaRetiree: true }] })
    expect(tetesPresentes(f)).toBe(16)
    expect(effectifAuJour(f, '2026-07-01')).toMatchObject({ effectif: 16, maximum: 17 })
  })
})

describe('le jour même d’un comptage', () => {
  const fiche = { nom: 'A', entree: '2026-03-01', sortie: '2026-06-01', presente: false, comptee: true, raison: 'mort' }
  it('ce qui était déjà noté est compris dedans, le reste vient après', () => {
    const f = (avantComptage: boolean) => lot({
      naissances: [{ jour: '2026-06-01', tetes: 4, avantComptage }], abattages: [{ jour: '2026-06-01', tetes: 2, avantComptage }],
      fiches: [{ ...fiche, sortieAvantComptage: avantComptage }], mouvements: [comptage('2026-06-01', 21)],
    })
    expect([true, false].map((x) => tetesPresentes(f(x)))).toEqual([21, 22])
  })
  it('corriger la date ou le nombre de ce qu’il comprend ne le change pas', () => {
    const f = (abattages: FaitsLot['abattages']) => tetesPresentes(lot({ abattages, mouvements: [comptage('2026-06-01', 17)] }))
    expect([f([{ jour: '2026-06-01', tetes: 3, avantComptage: true }]), f([{ jour: '2026-06-01', tetes: 2, avantComptage: true }]), f([{ jour: '2026-05-31', tetes: 3 }]), f([])]).toEqual([17, 17, 17, 17])
  })
  it('plus de fiches que de têtes comptées : les fiches l’emportent, et ce qui suit s’y ajoute', () => {
    const presentes = ['A', 'B', 'C'].map((nom) => ({ ...fiche, nom, sortie: null, presente: true }))
    const f = lot({ initiale: 0, fiches: presentes, naissances: [{ jour: '2026-07-01', tetes: 2 }], mouvements: [comptage('2026-06-01', 0)] })
    expect([tetesPresentes(f), effectifAuJour(f, '2026-06-01')?.effectif]).toEqual([5, 3])
    expect(effectifAuJour(f, '2026-06-01')?.avertissements).toEqual(['Comptage du 01/06/2026 : 0 tête pour 3 animaux qui avaient leur fiche dans ce lot. Gleba retient les fiches.'])
  })
  it('le comptage annulé, un achat qu’il comprenait redevient annulable', () => {
    const f = lot({ presentes: 25, mouvements: [{ ...mouvement('2026-06-01', 5, 'achat'), avantComptage: true }] })
    expect(tetesRetirables(f, '2026-06-01', AUJOURDHUI, true)).toBe(25)
  })
})

describe('passages d’une fiche', () => {
  const passage = (entree: string, sortie: string | null, plus = {}) => ({ nom: 'A', entree, sortie, presente: sortie === null, comptee: true, raison: 'a quitté le lot', ...plus })
  it('nomme une tête la première fois, rend la sienne au retour, sauf réponse contraire', () => {
    expect([estAjoutee({ enPlus: null }, 0), estAjoutee({ enPlus: null }, 1), estAjoutee({ enPlus: true }, 0), estAjoutee({ enPlus: false }, 1)]).toEqual([false, true, true, false])
  })
  it('partie puis revenue, elle ne compte ni double, ni pendant son absence', () => {
    const f = lot({ fiches: [passage('2026-03-01', '2026-06-01'), passage('2026-08-01', null, { ajoutee: true })] })
    expect(['2026-05-31', '2026-06-01', '2026-07-31', '2026-08-01'].map((j) => effectifAuJour(f, j)).map((e) => [e?.effectif, e?.nominatifs])).toEqual([[20, 1], [19, 0], [19, 0], [20, 1]])
  })
})

describe('saisie', () => {
  it('refuse un nombre décimal, nul, une date impossible et un comptage sans explication', () => {
    const ok = { nature: 'mort', date: '2026-12-01', quantite: 1 }
    expect(mouvementEffectifSchema.safeParse(ok).success).toBe(true)
    for (const ecart of [{ quantite: 1.5 }, { quantite: 0 }, { date: '2026-02-30' }, { nature: 'evasion' }]) expect(mouvementEffectifSchema.safeParse({ ...ok, ...ecart }).success).toBe(false)
    expect(mouvementEffectifSchema.safeParse({ nature: 'comptage', date: '2026-12-01', compte: 0, motif: '' }).success).toBe(false)
    expect(mouvementEffectifSchema.safeParse({ nature: 'comptage', date: '2026-12-01', compte: 0, motif: 'renard' }).success).toBe(true)
    expect(inventaireSchema.safeParse({ date: '2026-12-31', comptages: [{ lotId: 1, compte: -1 }] }).success).toBe(false)
  })
})

describe('solde d’un lot, jour après jour', () => {
  it('ne dit rien d’un lot qui se vide juste, ni de l’ordre des faits d’un même jour', () => {
    expect(soldeImpossible(lot({ initiale: 8, presentes: 0, mouvements: [mouvement('2026-05-01', -8)] }))).toBeNull()
    expect(soldeImpossible(lot({ initiale: 2, mouvements: [mouvement('2026-05-01', -5), mouvement('2026-05-01', 4, 'achat')] }))).toBeNull()
    expect(soldeImpossible(lot())).toBeNull()
  })

  it('nomme la première sortie de trop et le plus bas solde, même si le lot se remplit ensuite', () => {
    const f = lot({ initiale: 6, presentes: 0, mouvements: [mouvement('2026-05-01', -5), mouvement('2026-06-01', -3), mouvement('2026-07-01', -2, 'vente'), mouvement('2026-08-01', 10, 'achat')] })
    expect(soldeImpossible(f)).toMatchObject({ jour: '2026-06-01', minimum: -4, sortie: { tetes: -3 } })
  })

  it('un comptage tranche : ce qui le suit repart de lui', () => {
    const f = lot({ initiale: 6, presentes: 9, mouvements: [mouvement('2026-05-01', -5), comptage('2026-06-01', 10), mouvement('2026-07-01', -1)] })
    expect(soldeImpossible(f)).toBeNull()
  })
})
