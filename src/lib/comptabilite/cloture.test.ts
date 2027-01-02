import { describe, expect, it } from 'vitest'
import { anneesAClore, avecANouveaux, bilanAvecReport, compterEcritures, controlesAvantCloture, resumeAvecANouveaux, soldesDuFec, type BilanLu, type FaitsAvantCloture } from './cloture'
import { exerciceClosDans, refusExerciceClos } from './exercice-clos'

const ENTETE = ['JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib', 'CompAuxNum', 'CompAuxLib', 'PieceRef', 'PieceDate', 'EcritureLib', 'Debit', 'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise'].join('\t')
const l = (compte: string, debit: string, credit: string, tiers = '', numero = '000001', journal = 'VE') => [journal, 'Ventes', numero, '20261210', compte, `Compte ${compte}`, tiers, tiers && `Tiers ${tiers}`, 'P1', '20261210', 'Vente', debit, credit, '', '', '20261210', '', ''].join('\t')
/** Une vente de 120 € due par C1, une de 30 € encaissée, un achat payé de 50 €. */
const FEC = [ENTETE, l('411000', '120,00', '0,00', 'C1'), l('701000', '0,00', '120,00'), l('512100', '30,00', '0,00', '', '000002'), l('701000', '0,00', '30,00', '', '000002'), l('606100', '50,00', '0,00', '', '000001', 'AC'), l('512100', '0,00', '50,00', '', '000001', 'AC'), ''].join('\n')

describe('soldes et à-nouveaux', () => {
  it('garde les comptes de bilan par tiers, ramène charges et produits au résultat, et reste à zéro', () => {
    const soldes = soldesDuFec(FEC)
    expect(soldes.map((s) => [s.compte, s.tiers, s.centimes])).toEqual([['120000', '', -10_000], ['411000', 'C1', 12_000], ['512100', '', -2_000]])
    expect(soldes.reduce((s, x) => s + x.centimes, 0)).toBe(0)
  })

  it('ouvre l’année suivante par une seule écriture, en tête, sans charge ni produit', () => {
    const texte = avecANouveaux([ENTETE, l('411000', '0,00', '120,00', 'C1'), l('512100', '120,00', '0,00'), ''].join('\n'), soldesDuFec(FEC), 2027)
    const lignes = texte.split('\n').filter(Boolean).slice(1).map((x) => x.split('\t'))
    expect(lignes.map((x) => x.length)).toEqual([18, 18, 18, 18, 18])
    expect(lignes.slice(0, 3).map((x) => [x[0], x[3], x[4], x[11], x[12]])).toEqual([['AN', '20270101', '120000', '0,00', '100,00'], ['AN', '20270101', '411000', '120,00', '0,00'], ['AN', '20270101', '512100', '0,00', '20,00']])
    expect(compterEcritures(texte)).toBe(2)
    // Un an plus tard, la créance est soldée et le résultat de 2026 est passé en report.
    expect(soldesDuFec(texte).map((s) => [s.compte, s.centimes])).toEqual([['110000', -10_000], ['512100', 10_000]])
  })

  it('une perte s’ouvre au débit', () => {
    expect(soldesDuFec([ENTETE, l('606100', '50,00', '0,00'), l('401000', '0,00', '50,00', 'F1')].join('\n')).map((s) => [s.compte, s.centimes])).toEqual([['129000', 5_000], ['401000', -5_000]])
  })

  it('le contrôle du fichier compte l’écriture d’ouverture', () => {
    expect(resumeAvecANouveaux({ nbEcritures: 3, nbLignes: 7, validation: { equilibre: true, ecart: 0, totalDebit: 200, totalCredit: 200 } }, soldesDuFec(FEC)))
      .toMatchObject({ nbEcritures: 4, nbLignes: 10, sansANouveaux: false, validation: { equilibre: true, ecart: 0, totalDebit: 320, totalCredit: 320 } })
  })
})

describe('bilan après une clôture', () => {
  const bilan = (plus: object = {}): BilanLu => ({ actif: {}, passif: { resultatExercice: 0, reportANouveau: 0, ecartEquilibrage: 100 }, totalActif: 100, totalPassif: 100, diagnostic: { severity: 'warning', ecart: 100, reasons: ['Un écart'] }, ...plus })
  it('le résultat d’avant remplace l’écart qu’il expliquait', () => {
    expect(bilanAvecReport(bilan(), bilan({ passif: { resultatExercice: 60, reportANouveau: 40 } }))).toMatchObject({ passif: { reportANouveau: 100, ecartEquilibrage: 0 }, totalPassif: 100, diagnostic: { severity: 'ok', reasons: [] } })
  })
  // Fiche du 2026-12-31 : équilibré avant le report, le bilan gardait « ok » avec 798,69 € à reclasser.
  it('un écart créé par le report se dit : arrondi sous cent euros, alerte au-delà, rien sous un euro', () => {
    const equilibre = (): BilanLu => ({ actif: {}, passif: { resultatExercice: 2.05, reportANouveau: 0, ecartEquilibrage: 0 }, totalActif: 10.75, totalPassif: 10.75, diagnostic: { severity: 'ok', ecart: 0, reasons: [] } })
    const avec = (resultatAvant: number) => bilanAvecReport(equilibre(), bilan({ passif: { resultatExercice: resultatAvant, reportANouveau: 0 } })).diagnostic
    expect(avec(-798.69)).toMatchObject({ severity: 'error', ecart: 798.69, reasons: [expect.stringContaining('résultat reporté')] })
    expect(avec(-42)).toMatchObject({ severity: 'info', ecart: 42, reasons: ['Écart d\'arrondi tolérable.'] })
    expect(avec(-0.5)).toMatchObject({ severity: 'ok', reasons: [] })
  })
  it('un écart qui reste se dit encore', () => {
    expect(bilanAvecReport(bilan(), bilan({ passif: { resultatExercice: 60 } }))).toMatchObject({ passif: { reportANouveau: 60, ecartEquilibrage: 40 }, diagnostic: { severity: 'warning', ecart: 40, reasons: ['Un écart'] } })
  })
})

describe('années et contrôles', () => {
  it('la première clôture se choisit, les suivantes se suivent, jamais l’année en cours', () => {
    expect([anneesAClore([], 2024, 2027), anneesAClore([2025], 0, 2027), anneesAClore([2026], 0, 2027), anneesAClore([], 2027, 2027)]).toEqual([[2026, 2025, 2024], [2026], [], []])
  })

  const faits = (plus: Partial<FaitsAvantCloture> = {}): FaitsAvantCloture => ({ annee: 2026, bilan: { actif: {}, passif: {}, totalActif: 0, totalPassif: 0, stocks: { date: '2026-12-31', premier: false } }, fec: { lu: true, equilibre: true, pieces: [] }, depensesSupposees: 0, ventesSupposees: 0, brouillons: 0, relevesATraiter: 0, payesSansDate: 0, ...plus })
  it('rien à dire d’un exercice en ordre ; un fichier déséquilibré bloque ; le reste se vérifie', () => {
    expect(controlesAvantCloture(faits())).toEqual([])
    expect(controlesAvantCloture(faits({ fec: { lu: true, equilibre: false, pieces: ['F1'] } }))).toMatchObject([{ cle: 'fec', gravite: 'bloquant' }])
    const c = controlesAvantCloture(faits({ brouillons: 2, relevesATraiter: 1, fec: { lu: false, motif: 'le SIREN manque.' }, bilan: { ...faits().bilan, actif: { creances: 120 }, stocks: { date: null, premier: true } } }))
    expect(c.map((x) => [x.cle, x.gravite])).toEqual([['fec_absent', 'a_verifier'], ['brouillons', 'a_verifier'], ['releves', 'a_verifier'], ['inventaire', 'a_verifier'], ['creances', 'info']])
    expect(c[0].texte).toContain('2027 n’aura pas d’à-nouveaux')
  })
})

describe('refus d’un exercice clos', () => {
  it('se reconnaît où que Prisma le range, et ne prend rien d’autre', async () => {
    expect([new Error('… EXERCICE_CLOS:2026 …'), Object.assign(new Error('Raw query failed'), { meta: { message: 'ERROR: EXERCICE_CLOS:2025' } }), new Error('échec', { cause: new Error('EXERCICE_CLOS:2024') }), new Error('autre'), 'EXERCICE_CLOS:2026', null].map(exerciceClosDans)).toEqual([2026, 2025, 2024].map((annee) => ({ annee, enCours: false })).concat([null, null, null] as never))
    const r = refusExerciceClos(new Error('EXERCICE_CLOS:2026'))!
    expect([r.status, await r.json()]).toMatchObject([409, { code: 'EXERCICE_CLOS', exercice: 2026 }])
    expect((await refusExerciceClos(new Error('CLOTURE_EN_COURS:2026'))!.json()).error).toMatch(/en train d’être clos/)
    expect(refusExerciceClos(new Error('autre'))).toBeNull()
  })
})
