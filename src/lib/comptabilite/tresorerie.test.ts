import { describe, expect, it } from 'vitest'
import { appliquerHypothese, joursPrevus, mois, previsionSchema, projeter, reporterOccurrences, SANS_HYPOTHESE, semaines, type Flux } from './tresorerie'

const flux = (jour: string, montant: number, nature: Flux['nature'] = 'autre_sortie'): Flux => ({ cle: `${jour}:${montant}`, jour, montant, statut: 'prevu', libelle: 'x', nature, atelier: 'autre', enRetardDepuis: null, lien: null, prevision: null, piece: null })
/** Recette de la fiche : 2 000 € en janvier, 2 600 € de plants et d'aliment en février, 4 000 € au verger en septembre. */
const FEVRIER = [flux('2027-02-10', -160_000, 'plants'), flux('2027-02-15', -100_000, 'aliments')], SEPTEMBRE = flux('2027-09-20', 400_000, 'recolte')

describe('projection de trésorerie', () => {
  it('alerte sur 600 € dès février, même si le verger rapporte 4 000 € en septembre', () => {
    const p = projeter(200_000, [...FEVRIER, SEPTEMBRE], mois('2027-01-05'))
    expect(p.premierDecouvert).toEqual({ jour: '2027-02-15', manque: 60_000 })
    expect(p.besoinMaximal).toEqual({ jour: '2027-02-15', montant: 60_000 })
    expect(p.periodes.map((x) => x.solde).slice(0, 9)).toEqual([200_000, -60_000, -60_000, -60_000, -60_000, -60_000, -60_000, -60_000, 340_000])
    expect(projeter(200_000, [...FEVRIER, SEPTEMBRE], semaines('2027-01-05')).premierDecouvert).toEqual({ jour: '2027-02-15', manque: 60_000 })
  })
  it('payer février ne change pas septembre : la sortie passe du prévu au solde', () => {
    const avant = projeter(200_000, [...FEVRIER, SEPTEMBRE], mois('2027-01-05')), apres = projeter(-60_000, [SEPTEMBRE], mois('2027-02-16'))
    const septembre = (p: typeof avant) => p.periodes.find((x) => x.au === '2027-09-30')!
    expect(septembre(apres)).toEqual(septembre(avant))
  })
  it('décaler la récolte déplace son argent, pas les dépenses', () => {
    const decale = appliquerHypothese([...FEVRIER, SEPTEMBRE], { decalageJours: 28, ventesRecolte: 50 }, '2027-01-05')
    expect(decale.map((f) => [f.jour, f.montant])).toEqual([['2027-02-10', -160_000], ['2027-02-15', -100_000], ['2027-10-18', 200_000]])
    expect(appliquerHypothese([SEPTEMBRE], SANS_HYPOTHESE, '2027-01-05')).toEqual([SEPTEMBRE])
    // Avancée avant aujourd'hui, elle ne se perd pas.
    expect(appliquerHypothese([SEPTEMBRE], { decalageJours: -400, ventesRecolte: 100 }, '2027-01-05')[0].jour).toBe('2027-01-05')
  })
  it('le même jour, l’argent sort avant d’entrer', () => {
    const p = projeter(10_000, [flux('2027-03-01', 50_000), flux('2027-03-01', -30_000)], mois('2027-03-01', 1))
    expect(p.premierDecouvert).toEqual({ jour: '2027-03-01', manque: 20_000 })
    expect(p.periodes[0]).toMatchObject({ entrees: 50_000, sorties: 30_000, solde: 30_000, plusBas: -20_000 })
  })
  it('un solde déjà négatif alerte dès le premier jour', () => {
    expect(projeter(-5_000, [], mois('2027-03-10', 2)).premierDecouvert).toEqual({ jour: '2027-03-10', manque: 5_000 })
  })
  it('sans découvert, rien n’est annoncé', () => {
    expect(projeter(100, [flux('2027-03-11', -100)], mois('2027-03-10', 1))).toMatchObject({ premierDecouvert: null, besoinMaximal: null, soldeFinal: 0 })
  })
})

describe('échéances traitées, quand la prévision change', () => {
  const reports = (jours: string[], p: Parameters<typeof reporterOccurrences>[1]) => [...reporterOccurrences(jours, p)]
  it('du 5 au 10, du 5 au 28 : chacune reste dans son mois', () => {
    expect(reports(['2027-02-05', '2027-03-05'], { jour: '2027-01-10', rythme: 'mois', jusquAu: null })).toEqual([['2027-02-05', '2027-02-10'], ['2027-03-05', '2027-03-10']])
    expect(reports(['2027-02-05'], { jour: '2027-01-28', rythme: 'mois', jusquAu: null })).toEqual([['2027-02-05', '2027-02-28']])
  })
  it('sans jour voisin dans la nouvelle série, l’échéance n’a plus d’objet', () => {
    expect(reports(['2027-02-05'], { jour: '2027-05-05', rythme: 'mois', jusquAu: null })).toEqual([['2027-02-05', null]])
    expect(reports(['2027-02-05'], { jour: '2027-01-05', rythme: 'mois', jusquAu: '2027-01-31' })).toEqual([['2027-02-05', null]])
  })
  it('une prévision unique garde sa pièce où qu’elle aille ; deux échéances ne prennent pas le même jour', () => {
    expect(reports(['2027-02-10'], { jour: '2027-09-01', rythme: 'unique', jusquAu: null })).toEqual([['2027-02-10', '2027-09-01']])
    expect(reports(['2027-02-01', '2027-02-08'], { jour: '2027-02-08', rythme: 'mois', jusquAu: null })).toEqual([['2027-02-01', null], ['2027-02-08', '2027-02-08']])
    expect(reports(['2027-02-01', '2027-02-08'], { jour: '2027-02-03', rythme: 'semaine', jusquAu: null })).toEqual([['2027-02-01', '2027-02-03'], ['2027-02-08', '2027-02-10']])
  })
})

describe('périodes et rythmes', () => {
  it('treize semaines pleines puis douze mois, le premier depuis aujourd’hui', () => {
    expect(semaines('2027-01-05').at(-1)).toEqual({ du: '2027-03-30', au: '2027-04-05' })
    expect(mois('2027-01-31', 3)).toEqual([{ du: '2027-01-31', au: '2027-01-31' }, { du: '2027-02-01', au: '2027-02-28' }, { du: '2027-03-01', au: '2027-03-31' }])
  })
  it('une charge du 31 tombe le dernier jour des mois courts et revient au 31', () => {
    expect(joursPrevus({ jour: '2027-01-31', rythme: 'mois', jusquAu: '2027-04-30' }, '2027-01-01', '2027-12-31')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  })
  it('chaque rythme avance de son pas, sans rien rendre avant le début demandé', () => {
    expect(joursPrevus({ jour: '2027-01-04', rythme: 'semaine', jusquAu: null }, '2027-01-10', '2027-01-26')).toEqual(['2027-01-11', '2027-01-18', '2027-01-25'])
    expect(joursPrevus({ jour: '2026-06-15', rythme: 'an', jusquAu: null }, '2027-01-01', '2028-12-31')).toEqual(['2027-06-15', '2028-06-15'])
    expect(joursPrevus({ jour: '2027-05-01', rythme: 'unique', jusquAu: null }, '2027-01-01', '2027-04-30')).toEqual([])
  })
  it('refuse une fin avant le début et une fin sur une prévision unique', () => {
    const base = { libelle: 'Plants', nature: 'plants', montant: 1600, jour: '2027-02-10', rythme: 'mois', jusquAu: null, engagee: false, atelier: 'potager', notes: null }
    expect(previsionSchema.safeParse(base).success).toBe(true)
    expect(previsionSchema.safeParse({ ...base, jusquAu: '2027-02-09' }).error?.issues[0].message).toBe('La fin vient avant la première date.')
    expect(previsionSchema.safeParse({ ...base, rythme: 'unique', jusquAu: '2027-03-01' }).success).toBe(false)
    expect(previsionSchema.safeParse({ ...base, montant: 0 }).success).toBe(false)
  })
})

// Fiche du 2026-12-31 : un report resté ouvert remplaçait « reliée à la facture » par « déplacée », et la
// prévision détachée comptait de nouveau à côté de sa pièce.
describe('traitement d’une échéance, tel que l’écran le montrait', () => {
  it('change dès que l’échéance est reliée, déplacée, abandonnée, ou que son jour, son montant ou sa pièce changent', async () => {
    const { vueOccurrence } = await import('./tresorerie')
    const deplacee = { etat: 'deplacee' as const, nouveauJour: '2027-01-03', montant: 16_835, piece: null }
    const vues = [
      vueOccurrence(null),
      vueOccurrence(deplacee),
      vueOccurrence({ ...deplacee, nouveauJour: '2027-01-04' }),
      vueOccurrence({ ...deplacee, montant: 16_900 }),
      vueOccurrence({ etat: 'reliee', nouveauJour: null, montant: null, piece: 'depense:12' }),
      vueOccurrence({ etat: 'reliee', nouveauJour: null, montant: null, piece: 'depense:13' }),
      vueOccurrence({ etat: 'abandonnee', nouveauJour: null, montant: null, piece: null }),
    ]
    expect(new Set(vues).size).toBe(vues.length)
    expect(vueOccurrence(undefined)).toBe(vueOccurrence(null))
    expect(vueOccurrence({ ...deplacee })).toBe(vues[1])
  })

  it('le refus dit le traitement du moment', async () => {
    const { ditOccurrence } = await import('./tresorerie')
    expect(ditOccurrence({ etat: 'reliee', nouveauJour: null })).toBe('reliée à une pièce')
    expect(ditOccurrence({ etat: 'deplacee', nouveauJour: '2027-01-03' })).toBe('déplacée au 03/01/2027')
    expect(ditOccurrence({ etat: 'abandonnee', nouveauJour: null })).toBe('abandonnée')
    expect(ditOccurrence(null)).toBe('de nouveau prévue à son jour d’origine')
  })
})

