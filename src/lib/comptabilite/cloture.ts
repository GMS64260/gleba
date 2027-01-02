/**
 * Clôture d'un exercice (évolution E63) : soldes repris du FEC, à-nouveaux de l'année
 * suivante et contrôles d'avant clôture. Calcul pur ; lecture et écriture : `cloture.server.ts`.
 */

/** Solde d'un compte à la clôture, en centimes, positif au débit. */
export interface SoldeCompte { compte: string; libelle: string; tiers: string; tiersLibelle: string; centimes: number }

export type Gravite = 'bloquant' | 'a_verifier' | 'info'
export interface Controle { cle: string; gravite: Gravite; texte: string; lien?: string }

export type StatutCloture = 'en_cours' | 'close' | 'rouverte'
export interface ResumeCloture {
  id: number; annee: number; edition: number; statut: StatutCloture; premiere: boolean
  closLe: string; auteur: string | null; note: string | null
  rouverteLe: string | null; rouvertePar: string | null; rouverteMotif: string | null
  resultat: number | null; totalBilan: number | null; fec: boolean
}

/** Colonnes du FEC, dans l'ordre de l'arrêté du 29/07/2013 (`fec.ts`). */
const COLONNES = 18, JOURNAL = 0, NUMERO = 2, COMPTE = 4, LIBELLE = 5, TIERS = 6, TIERS_LIBELLE = 7, DEBIT = 11, CREDIT = 12
const lignesFec = (texte: string) => texte.split('\n').slice(1).filter((l) => l.trim()).map((l) => l.split('\t'))
const centimes = (montant: string) => Math.round(Number((montant || '0').replace(',', '.')) * 100)
const montant = (c: number) => (c / 100).toFixed(2).replace('.', ',')

/** Résultat d'un exercice et résultats d'avant : au crédit quand la ferme gagne, au débit quand elle perd. */
const RESULTAT = { gain: ['120000', 'Résultat de l\'exercice (bénéfice)'], perte: ['129000', 'Résultat de l\'exercice (perte)'] } as const
const REPORT = { gain: ['110000', 'Report à nouveau (solde créditeur)'], perte: ['119000', 'Report à nouveau (solde débiteur)'] } as const

/**
 * Soldes à reprendre au premier jour de l'exercice suivant : les comptes de bilan tels
 * quels, charges et produits ramenés à leur résultat, et le résultat repris de l'année
 * d'avant passé en report à nouveau. Leur somme est nulle, comme celle du fichier.
 */
export function soldesDuFec(texte: string): SoldeCompte[] {
  const soldes = new Map<string, SoldeCompte>()
  let resultat = 0, report = 0
  for (const l of lignesFec(texte)) {
    if (l.length < COLONNES) throw new Error('Ligne du FEC illisible')
    const c = centimes(l[DEBIT]) - centimes(l[CREDIT]), compte = l[COMPTE]
    if (/^[67]/.test(compte)) resultat += c
    else if (/^(11|12)/.test(compte)) report += c
    else {
      const cle = `${compte}|${l[TIERS]}`, deja = soldes.get(cle)
      if (deja) deja.centimes += c
      else soldes.set(cle, { compte, libelle: l[LIBELLE], tiers: l[TIERS], tiersLibelle: l[TIERS_LIBELLE], centimes: c })
    }
  }
  const synthese = (c: number, comptes: typeof RESULTAT | typeof REPORT): SoldeCompte => ({ compte: (c > 0 ? comptes.perte : comptes.gain)[0], libelle: (c > 0 ? comptes.perte : comptes.gain)[1], tiers: '', tiersLibelle: '', centimes: c })
  return [...soldes.values(), synthese(report, REPORT), synthese(resultat, RESULTAT)]
    .filter((s) => s.centimes !== 0)
    .sort((a, b) => a.compte.localeCompare(b.compte) || a.tiers.localeCompare(b.tiers))
}

/** Écriture d'ouverture, une ligne par compte : à placer en tête du FEC de l'exercice. */
export function lignesANouveaux(soldes: SoldeCompte[], annee: number): string[] {
  const jour = `${annee}0101`
  return soldes.filter((s) => s.centimes !== 0).map((s) => [
    'AN', 'À-nouveaux', '000001', jour, s.compte, s.libelle, s.tiers, s.tiersLibelle, `AN${annee}`, jour, `À-nouveau au 01/01/${annee}`,
    montant(Math.max(0, s.centimes)), montant(Math.max(0, -s.centimes)), '', '', jour, '', '',
  ].join('\t'))
}
export function avecANouveaux(texte: string, soldes: SoldeCompte[], annee: number): string {
  const [entete, ...reste] = texte.split('\n')
  return [entete, ...lignesANouveaux(soldes, annee), ...reste].join('\n')
}

/** Résumé du contrôle d'un FEC (`?check=1`), à-nouveaux compris. */
export interface ResumeFec { sansANouveaux?: boolean; nbEcritures: number; nbLignes: number; validation: { equilibre: boolean; ecart: number; totalDebit: number; totalCredit: number } }
export function resumeAvecANouveaux<T extends ResumeFec>(resume: T, soldes: SoldeCompte[]): T {
  const debit = soldes.reduce((s, x) => s + Math.max(0, x.centimes), 0), credit = soldes.reduce((s, x) => s + Math.max(0, -x.centimes), 0)
  const euros = (deja: number, c: number) => (Math.round(deja * 100) + c) / 100
  return { ...resume, sansANouveaux: false, nbEcritures: resume.nbEcritures + (soldes.length ? 1 : 0), nbLignes: resume.nbLignes + soldes.length,
    validation: { ...resume.validation, equilibre: resume.validation.equilibre && debit === credit, ecart: euros(resume.validation.ecart, debit - credit), totalDebit: euros(resume.validation.totalDebit, debit), totalCredit: euros(resume.validation.totalCredit, credit) } }
}
/** Journaux et écritures d'un FEC, pour en dire la taille. */
export const compterEcritures = (texte: string) => new Set(lignesFec(texte).map((l) => `${l[JOURNAL]}-${l[NUMERO]}`)).size

export interface BilanLu {
  arreteAu?: string
  actif: Record<string, number>; passif: Record<string, number>; totalActif: number; totalPassif: number
  biens?: { sansFiche: number; pretsEnRetard: number }; stocks?: { date: string | null; premier: boolean }
  diagnostic?: { severity: string; ecart: number; reasons: string[] }
}
/** Postes du bilan, dans l'ordre de l'écran Rapports. */
export const POSTES_ACTIF: [string, string][] = [['immobilisations', 'Biens durables'], ['stocks', 'Stocks'], ['creances', 'Créances clients'], ['avancesFournisseurs', 'Trop versé aux fournisseurs'], ['creditTVA', 'Crédit de TVA'], ['disponibilites', 'Banque et caisse']]
export const POSTES_PASSIF: [string, string][] = [['capital', 'Capital'], ['reportANouveau', 'Report des années d’avant'], ['resultatExercice', 'Résultat de l’exercice'], ['emprunts', 'Emprunts'], ['decouvert', 'Découvert'], ['dettesFournisseurs', 'Dettes fournisseurs'], ['clientsARembourser', 'À rembourser aux clients'], ['avancesClients', 'Avances des clients'], ['tvaAPayer', 'TVA à payer'], ['tvaEnAttente', 'TVA en attente de paiement'], ['ecartEquilibrage', 'Écart non affecté']]
/** Bilan d'un exercice dont le précédent est clos : le résultat d'avant y revient en report à nouveau. */
export function bilanAvecReport<T extends BilanLu>(bilan: T, precedent: BilanLu): T {
  const c = (n: number | undefined) => Math.round((n ?? 0) * 100)
  const report = c(precedent.passif.reportANouveau) + c(precedent.passif.resultatExercice)
  if (!report) return bilan
  // L'écart d'équilibrage absorbait ce résultat sans le nommer.
  const ecart = c(bilan.passif.ecartEquilibrage) - report
  return { ...bilan, passif: { ...bilan.passif, reportANouveau: report / 100, ecartEquilibrage: ecart / 100 },
    ...(bilan.diagnostic ? { diagnostic: { ...bilan.diagnostic, ecart: ecart / 100, ecartAbs: Math.abs(ecart) / 100, ...alerteApresReport(bilan.diagnostic, Math.abs(ecart)) } } : {}) }
}

export const RAISON_REPORT_SANS_CONTREPARTIE = 'Le résultat reporté de l’exercice précédent n’a pas sa contrepartie au bilan : vérifiez les soldes d’ouverture (banque, caisse, créances, dettes, stocks).'
const RAISON_ARRONDI = 'Écart d\'arrondi tolérable.'
/**
 * Niveau et raisons de l'alerte, rejugés sur l'écart APRÈS report, dans les deux sens : un bilan équilibré
 * avant le report gardait « ok » et aucun bandeau avec 798,69 € à reclasser (fiche du 2026-12-31). Mêmes
 * seuils que la route du bilan : moins d'un euro, rien ; moins de cent, un arrondi ; au-delà, une alerte.
 * Une alerte déjà motivée (capital ou soldes non saisis) garde son niveau et ses raisons.
 */
function alerteApresReport(avant: { severity: string; reasons: string[] }, ecartAbsCentimes: number): { severity: string; reasons: string[] } {
  if (ecartAbsCentimes < 100) return { severity: 'ok', reasons: [] }
  const raisons = avant.reasons.filter((r) => r !== RAISON_ARRONDI)
  if (ecartAbsCentimes < 10_000) return avant.severity === 'ok' || avant.severity === 'info' ? { severity: 'info', reasons: [RAISON_ARRONDI] } : { severity: avant.severity, reasons: avant.reasons }
  if (avant.severity === 'warning' || avant.severity === 'error') return { severity: avant.severity, reasons: avant.reasons }
  return { severity: 'error', reasons: [...raisons, RAISON_REPORT_SANS_CONTREPARTIE] }
}

/** Année à clore : la suivante de la dernière close, ou une année finie au choix pour la première clôture. */
export function anneesAClore(closes: number[], premiereAnnee: number, anneeCourante: number): number[] {
  const derniere = closes.length ? Math.max(...closes) : null
  if (derniere !== null) return derniere + 1 < anneeCourante ? [derniere + 1] : []
  return Array.from({ length: Math.max(0, anneeCourante - premiereAnnee) }, (_, i) => anneeCourante - 1 - i)
}

export interface FaitsAvantCloture {
  annee: number
  bilan: BilanLu
  fec: { lu: true; equilibre: boolean; pieces: string[] } | { lu: false; motif: string }
  /** Dépenses et ventes dont la TVA est calculée d'après un taux supposé. */
  depensesSupposees: number; ventesSupposees: number; brouillons: number; relevesATraiter: number; payesSansDate: number
}
const plusieurs = (n: number, un: string, des: string) => `${n} ${n > 1 ? des : un}`
/** Ce qui empêche de clore, ce qui mérite un regard, ce qu'il faut savoir. */
export function controlesAvantCloture(f: FaitsAvantCloture): Controle[] {
  const out: Controle[] = [], { annee, bilan } = f
  const ajouter = (cle: string, gravite: Gravite, texte: string, lien?: string) => out.push({ cle, gravite, texte, ...(lien ? { lien } : {}) })
  if (f.fec.lu && !f.fec.equilibre) ajouter('fec', 'bloquant', `Le fichier des écritures n’est pas équilibré. Pièces à revoir : ${f.fec.pieces.slice(0, 5).join(', ')}.`, '/comptabilite/export')
  if (!f.fec.lu) ajouter('fec_absent', 'a_verifier', `Aucun fichier des écritures ne sera gardé avec cette clôture : ${f.fec.motif} Sans lui, ${annee + 1} n’aura pas d’à-nouveaux.`, '/parametres/exploitation')
  if (f.brouillons) ajouter('brouillons', 'a_verifier', `${plusieurs(f.brouillons, 'facture en brouillon datée', 'factures en brouillon datées')} de ${annee} : ${f.brouillons > 1 ? 'elles ne comptent' : 'elle ne compte'} pas.`, '/comptabilite/documents')
  if (f.relevesATraiter) ajouter('releves', 'a_verifier', `${plusieurs(f.relevesATraiter, 'ligne de relevé reste', 'lignes de relevé restent')} à rapprocher.`, '/comptabilite/banque')
  if (f.payesSansDate) ajouter('sans_date', 'a_verifier', `${plusieurs(f.payesSansDate, 'vente pointée payée', 'ventes pointées payées')} sans date ni mode de paiement.`, '/comptabilite/encaissements')
  if (f.ventesSupposees) ajouter('ventes_taux', 'a_verifier', `${plusieurs(f.ventesSupposees, 'vente a', 'ventes ont')} une TVA calculée d’après un taux supposé.`, '/comptabilite/transactions?tab=revenus&taux=suppose')
  if (f.depensesSupposees) ajouter('depenses_taux', 'a_verifier', `${plusieurs(f.depensesSupposees, 'dépense a', 'dépenses ont')} une TVA calculée d’après un taux supposé.`, '/comptabilite/transactions?tab=depenses&taux=suppose')
  if (bilan.stocks && bilan.stocks.date !== `${annee}-12-31`) ajouter('inventaire', 'a_verifier', bilan.stocks.date ? `Le stock du bilan vient de l’inventaire du ${bilan.stocks.date.split('-').reverse().join('/')}, pas du 31/12/${annee}.` : `Aucun inventaire validé au 31/12/${annee} : le stock compte pour zéro.`, '/comptabilite/inventaires')
  if ((bilan.biens?.sansFiche ?? 0) > 0) ajouter('biens', 'a_verifier', 'Des achats de matériel n’ont pas de durée d’usage : ils restent au bilan en entier, sans usure.', `/comptabilite/investissements?annee=${annee}`)
  if ((bilan.biens?.pretsEnRetard ?? 0) > 0) ajouter('prets', 'a_verifier', 'Des échéances de prêt passées ne sont pas pointées payées.', '/comptabilite/emprunts')
  if (bilan.diagnostic && ['warning', 'error'].includes(bilan.diagnostic.severity)) ajouter('ecart', 'a_verifier', ['L’actif et le passif du bilan ne se rejoignent pas.', ...bilan.diagnostic.reasons].join(' '), '/comptabilite/rapports')
  if ((bilan.actif.creances ?? 0) > 0) ajouter('creances', 'info', `Ce que vos clients doivent encore au 31/12/${annee} passe à ${annee + 1}.`)
  if ((bilan.passif.dettesFournisseurs ?? 0) > 0) ajouter('dettes', 'info', `Ce que vous devez encore à vos fournisseurs passe à ${annee + 1}.`)
  return out
}
