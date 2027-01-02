/**
 * Génération du Fichier des Écritures Comptables (FEC).
 *
 * Format normalisé : arrêté du 29/07/2013 (art. L47 A-I LPF).
 *   - 18 colonnes obligatoires
 *   - Séparateur : tabulation
 *   - Encoding : UTF-8 (autorisé depuis 2017 ; ASCII historiquement)
 *   - Dates : AAAAMMJJ
 *   - Décimales : virgule
 *   - Nom du fichier : <SIREN>FECAAAAMMJJ.txt
 *
 * Chaque transaction métier est traduite en écriture en partie double :
 *   - Vente TTC en espèces : Débit Caisse / Crédit Vente HT + Crédit TVA collectée
 *   - Achat TTC à crédit  : Débit Achat HT + Débit TVA déductible / Crédit Fournisseur
 */

import {
  COMPTES_BILAN,
  COMPTES_VENTES,
  JOURNAUX,
  compteTresorerie,
  compteVente,
  compteAchat,
  estMaterielImmobilise,
} from './plan-comptable-agricole'
import { creditsParCompte, type LigneDetail } from './detail-vente'
import { debitsAchat, type ComptesAchat, type EcritureBien } from './ecritures-biens'
import { ventilerTTC } from './ventilation-ttc'

const COLS = [
  'JournalCode',
  'JournalLib',
  'EcritureNum',
  'EcritureDate',
  'CompteNum',
  'CompteLib',
  'CompAuxNum',
  'CompAuxLib',
  'PieceRef',
  'PieceDate',
  'EcritureLib',
  'Debit',
  'Credit',
  'EcritureLet',
  'DateLet',
  'ValidDate',
  'Montantdevise',
  'Idevise',
] as const

export interface FecLine {
  JournalCode: string
  JournalLib: string
  EcritureNum: string
  EcritureDate: string // AAAAMMJJ
  CompteNum: string
  CompteLib: string
  CompAuxNum: string
  CompAuxLib: string
  PieceRef: string
  PieceDate: string // AAAAMMJJ
  EcritureLib: string
  Debit: string
  Credit: string
  EcritureLet: string
  DateLet: string
  ValidDate: string
  Montantdevise: string
  Idevise: string
}

export interface FecInputVente {
  id: number
  date: Date
  description: string
  categorie: string
  modeReglement: string | null
  numeroPiece: string | null
  tauxTVA: number
  montant: number   // TTC
  montantHT: number | null
  montantTVA: number | null
  clientNom: string | null
  paye: boolean
  reglementDetaille?: boolean
  /** Détail gardé d'une vente de plusieurs produits : le HT se répartit sur leurs comptes. */
  lignes?: readonly LigneDetail[]
}

export interface FecInputDepense {
  id: number
  date: Date
  description: string
  categorie: string
  modeReglement: string | null
  numeroPiece: string | null
  tauxTVA: number
  montant: number  // TTC
  montantHT: number | null
  montantTVA: number | null
  fournisseurNom: string | null
  paye: boolean
  reglementDetaille?: boolean
  /** Achat relié à ses biens durables : le compte de chacun, au lieu de celui de la catégorie. */
  comptesAchat?: ComptesAchat
}

/**
 * Contrepartie d'une vente ou d'une dépense : trésorerie (512 banque, 531
 * caisse) seulement si elle est RÉGLÉE, sinon le tiers (411 client, 401
 * fournisseur). Revue du 2026-10-20 (ticket cmvgdzsf7) : le compte suivait le
 * seul mode de règlement, si bien que choisir « Virement » sur un solde de
 * réservation impayé déplaçait la créance en banque. Le journal suit le compte :
 * une écriture sans mouvement de trésorerie part au journal des ventes ou des
 * achats, pas en banque.
 */
export function contrepartieReglement(
  paye: boolean,
  modeReglement: string | null,
  sens: 'vente' | 'depense',
): { compteNum: string; compteLib: string; journal: string } {
  const tresorerie = paye ? compteTresorerie(modeReglement) : null
  if (tresorerie === COMPTES_BILAN.caisse) return { compteNum: tresorerie, compteLib: 'Caisse', journal: 'CA' }
  if (tresorerie === COMPTES_BILAN.banque) return { compteNum: tresorerie, compteLib: 'Banque', journal: 'BQ' }
  const tiers =
    sens === 'vente'
      ? { compteNum: COMPTES_BILAN.clients, compteLib: 'Créances clients', journal: 'VE' }
      : { compteNum: COMPTES_BILAN.fournisseurs, compteLib: 'Dettes fournisseurs', journal: 'AC' }
  // Réglée sans mode connu : contrepartie tiers, journal historique (banque)
  // conservé tant que le mode n'est pas « À crédit ».
  if (paye && modeReglement !== 'À crédit') return { ...tiers, journal: 'BQ' }
  return tiers
}

function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}${m}${day}`
}

/**
 * Montant en centimes entiers, arrondi au plus proche (demi-centime vers le
 * haut sur la valeur décimale voulue : 20,825 € donne 2083 et non 2082, que
 * donnerait la représentation binaire 20,82499…).
 */
export function versCentimes(n: number): number {
  return Math.round(Number((n * 100).toFixed(6)))
}

function fmtCentimes(centimes: number): string {
  // FEC : virgule décimale, pas de séparateur de milliers
  return (centimes / 100).toFixed(2).replace('.', ',')
}

function ecritureBase(
  journalCode: string,
  num: number,
  date: Date,
  pieceRef: string,
  libelle: string
): Partial<FecLine> {
  return {
    JournalCode: journalCode,
    JournalLib: JOURNAUX[journalCode] || journalCode,
    EcritureNum: String(num).padStart(6, '0'),
    EcritureDate: ymd(date),
    PieceRef: pieceRef,
    PieceDate: ymd(date),
    EcritureLib: libelle.slice(0, 200),
    EcritureLet: '',
    DateLet: '',
    // Gleba n'enregistre pas la validation des écritures : la date de l'écriture, la même à chaque
    // téléchargement, et l'écran dit que le fichier reste à valider (`AVERTISSEMENT_FEC_A_VALIDER`).
    ValidDate: ymd(date),
    Montantdevise: '',
    Idevise: '',
  }
}

function line(base: Partial<FecLine>, compteNum: string, compteLib: string, debitCentimes: number, creditCentimes: number, tiers?: { num: string; lib: string }): FecLine {
  return {
    JournalCode: base.JournalCode!,
    JournalLib: base.JournalLib!,
    EcritureNum: base.EcritureNum!,
    EcritureDate: base.EcritureDate!,
    CompteNum: compteNum,
    CompteLib: compteLib.slice(0, 200),
    CompAuxNum: tiers?.num || '',
    CompAuxLib: tiers?.lib.slice(0, 200) || '',
    PieceRef: base.PieceRef!,
    PieceDate: base.PieceDate!,
    EcritureLib: base.EcritureLib!,
    Debit: fmtCentimes(debitCentimes),
    Credit: fmtCentimes(creditCentimes),
    EcritureLet: base.EcritureLet || '',
    DateLet: base.DateLet || '',
    ValidDate: base.ValidDate!,
    Montantdevise: '',
    Idevise: '',
  }
}

/**
 * Construit les écritures FEC pour la période donnée.
 *
 * Stratégie :
 *  1. Une écriture par VenteManuelle / DepenseManuelle (non auto pour éviter double comptage)
 *  2. Une écriture par Facture émise (statut != annulee, hors avoirs)
 *  3. Une écriture par avoir
 *
 * Les sources brutes auto (élevage, récoltes…) sont déjà répliquées en
 * VenteManuelle auto=true → on les exclut pour ne pas doubler.
 */
export interface FecInputFacture {
  id: number
  numero: string
  type: string // facture | avoir | acompte
  date: Date
  statut: string
  clientId: number | null
  clientNom: string
  totalHT: number
  totalTVA: number
  totalTTC: number
  totauxParTauxTva: Record<string, { ht: number; tva: number; ttc?: number }> | null
  modePaiement: string | null
  // POSTREVIEW — Lignes pour ventiler le compte de produits par catégorie
  // (sinon fallback compte 708000 "autres produits", pas 701100 légumes)
  lignes?: Array<{
    description: string
    categorie?: string | null // 'legumes'|'fruits'|'oeufs'|'viande'|... depuis VenteManuelle ou heuristique
    montantHT: number
    montantTVA: number
    tauxTVA: number
  }>
}

export interface FecInputReglement {
  id: string; date: Date; montant: number; sens: string; modeReglement: string
  piece: string; libelle: string; tiers?: { num: string; lib: string }
  compteTresorerie?: { num: string; lib: string }
  /** Contrepartie qui n'est ni un client ni un fournisseur : la dette d'un prêt. */
  compteTiers?: { num: string; lib: string }
  annuleLe: Date | null
  /** « rejet » : le paiement a bien existé, la banque l'a rejeté. Sinon l'extourne corrige une erreur de saisie. */
  natureAnnulation?: string | null
}
export interface FecInputMouvementInterne {
  id: string; date: Date; montant: number; sens: 'sortie' | 'entree'; piece: string
  compteTresorerie: { num: string; lib: string }
}
export function auxiliaireClient(clientId: number | null, nom: string) {
  return clientId ? '411' + String(clientId).padStart(6, '0').slice(-6) : '411A' + (nom || 'ANONYME').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, 'X')
}
export function genererFec(input: {
  ventes: FecInputVente[]
  depenses: FecInputDepense[]
  factures: FecInputFacture[]
  reglements?: FecInputReglement[]
  mouvementsInternes?: FecInputMouvementInterne[]
  /** Amortissements et sorties des biens durables, variation des stocks entre deux inventaires. */
  ecrituresBiens?: EcritureBien[]
  exercice?: number
  // Exploitation hors champ TVA française (franchise 293B, non-assujetti,
  // TGC) : aucune ligne de TVA ne doit apparaître au FEC et le HT = TTC.
  // Sans ce gate, les écritures auto/manuelles (tauxTVA 5,5/20 par défaut)
  // injectaient une TVA fantôme contredisant le régime (audit 2026-07 #10).
  sansTva?: boolean
  // Régime à la date de chaque écriture sans contexte figé : un changement de
  // régime ne requalifie pas les ventes et dépenses datées d'avant (revue du
  // 2026-12-19). Absent : `sansTva` vaut pour toutes les dates.
  sansTvaAu?: (date: Date) => boolean
}): FecLine[] {
  const sansTva = input.sansTva === true
  const sansTvaAu = input.sansTvaAu ?? (() => sansTva)
  // Audit compta 2026-06 (lot 5) — deux exigences de la norme FEC :
  //   1. Montants POSITIFS uniquement : un avoir (ou une remise négative)
  //      inverse les colonnes débit/crédit au lieu de porter un montant < 0.
  //   2. Chronologie : EcritureNum séquentiel PAR JOURNAL, croissant avec
  //      EcritureDate. On collecte donc toutes les écritures, on trie par
  //      date, puis on numérote par journal à l'émission.
  type LigneTmp = {
    compteNum: string
    compteLib: string
    debit: number
    credit: number
    tiers?: { num: string; lib: string }
  }
  type EcritureTmp = {
    journal: string
    date: Date
    pieceRef: string
    libelle: string
    lignes: LigneTmp[]
  }
  const ecritures: EcritureTmp[] = []

  // ============ FACTURES ÉMISES ============
  for (const f of input.factures) {
    // Brouillon = numéro provisoire BR-, pas une pièce comptable.
    if (f.statut === 'annulee' || f.statut === 'brouillon') continue
    const isAvoir = f.type === 'avoir'

    const libelle = `${isAvoir ? 'Avoir' : 'Facture'} ${f.numero}${f.clientNom ? ' — ' + f.clientNom : ''}`
    const lignes: LigneTmp[] = []
    // Montants positifs : l'avoir inverse le sens, un montant négatif aussi.
    const push = (
      compteNum: string,
      compteLib: string,
      montant: number,
      sens: 'D' | 'C',
      tiers?: LigneTmp['tiers']
    ) => {
      if (!montant) return
      let m = montant
      let s: 'D' | 'C' = isAvoir ? (sens === 'D' ? 'C' : 'D') : sens
      if (m < 0) {
        m = -m
        s = s === 'D' ? 'C' : 'D'
      }
      lignes.push({
        compteNum,
        compteLib,
        debit: s === 'D' ? m : 0,
        credit: s === 'C' ? m : 0,
        tiers,
      })
    }

    // POSTREVIEW — Compte auxiliaire client basé sur clientId (et non factureId)
    // pour permettre le lettrage et le suivi de balance âgée.
    // Si clientId est null (client anonyme), on utilise un hash stable du nom
    // pour préserver le regroupement par nom.
    const tiersNum = auxiliaireClient(f.clientId, f.clientNom)
    const tiers = { num: tiersNum, lib: f.clientNom || 'Client anonyme' }

    // Débit client (créance) = TTC
    push(COMPTES_BILAN.clients, 'Créances clients', f.totalTTC, 'D', tiers)

    // POSTREVIEW — Compte de produits selon les lignes de facture si disponibles
    // (fallback : 708000 "autres produits" plutôt que 701100 légumes par défaut)
    const lignesCateg = f.lignes || []
    // Map des HT par compte de produit (somme par catégorie sur toutes les lignes)
    const htParCompte = new Map<string, { num: string; lib: string; ht: number; tva: number }>()
    if (lignesCateg.length > 0) {
      for (const l of lignesCateg) {
        const compte = compteVente(l.categorie)
        const key = compte.num
        // La TVA des lignes négatives (remises) suit son HT — le sens est
        // géré par push(), plus besoin de l'écraser à 0.
        const tva = l.montantTVA || 0
        const ex = htParCompte.get(key)
        if (ex) {
          ex.ht += l.montantHT
          ex.tva += tva
        } else {
          htParCompte.set(key, { num: compte.num, lib: compte.lib, ht: l.montantHT, tva })
        }
      }
      // Émission ligne par compte
      for (const c of htParCompte.values()) {
        push(c.num, c.lib, c.ht, 'C')
        push(COMPTES_BILAN.tvaCollectee, 'TVA collectée', c.tva, 'C')
      }
    } else {
      // Fallback (pas de lignes : facture historique pré-14C) → 708000 + ventilation TVA par taux
      const compteFallback = COMPTES_VENTES.autre
      const ventilation = f.totauxParTauxTva && Object.keys(f.totauxParTauxTva).length > 0
        ? Object.entries(f.totauxParTauxTva)
        : ([[String(5.5), { ht: f.totalHT, tva: f.totalTVA }]] as Array<[string, { ht: number; tva: number }]>)
      for (const [, t] of ventilation) {
        push(compteFallback.num, compteFallback.lib, t.ht, 'C')
        push(COMPTES_BILAN.tvaCollectee, 'TVA collectée', t.tva, 'C')
      }
    }

    ecritures.push({ journal: 'VE', date: f.date, pieceRef: f.numero, libelle, lignes })
  }

  // ============ VENTES MANUELLES (non auto) ============
  for (const v of input.ventes) {
    const { compteNum: compteTreso, compteLib: libTreso, journal } = contrepartieReglement(v.reglementDetaille ? false : v.paye, v.reglementDetaille ? 'À crédit' : v.modeReglement, 'vente')
    const pieceRef = v.numeroPiece || `VM-${v.id}`
    const libelle = `${v.description}${v.clientNom ? ' — ' + v.clientNom : ''}`

    const sansTvaVente = sansTvaAu(v.date)
    const ht = sansTvaVente ? v.montant : (v.montantHT ?? (v.montant / (1 + v.tauxTVA / 100)))
    const tva = sansTvaVente ? 0 : (v.montantTVA ?? (v.montant - ht))

    const lignes: LigneTmp[] = []
    // Débit trésorerie (ou client si à crédit) = TTC
    lignes.push({ compteNum: compteTreso, compteLib: libTreso, debit: v.montant, credit: 0 })
    // Crédit vente HT, sur le compte de chaque produit vendu (FB-D562BL)
    for (const c of creditsParCompte(v, ht)) lignes.push({ compteNum: c.num, compteLib: c.lib, debit: 0, credit: c.ht })
    // Crédit TVA collectée
    if (tva !== 0) lignes.push({ compteNum: COMPTES_BILAN.tvaCollectee, compteLib: 'TVA collectée', debit: 0, credit: tva })

    // Montant négatif (paie du lait) : le FEC change de colonne, jamais de signe.
    for (const l of lignes) {
      if (l.debit < 0) { l.credit -= l.debit; l.debit = 0 }
      if (l.credit < 0) { l.debit -= l.credit; l.credit = 0 }
    }
    ecritures.push({ journal, date: v.date, pieceRef, libelle, lignes })
  }

  // ============ DÉPENSES MANUELLES (auto incluses — SSOT dépenses) ============
  for (const d of input.depenses) {
    const { compteNum: compteTreso, compteLib: libTreso, journal } = contrepartieReglement(d.reglementDetaille ? false : d.paye, d.reglementDetaille ? 'À crédit' : d.modeReglement, 'depense')
    const pieceRef = d.numeroPiece || `DM-${d.id}`
    const libelle = `${d.description}${d.fournisseurNom ? ' — ' + d.fournisseurNom : ''}`

    const compteA = compteAchat(d.categorie)
    const sansTvaDepense = sansTvaAu(d.date)
    const ht = sansTvaDepense ? d.montant : (d.montantHT ?? (d.montant / (1 + d.tauxTVA / 100)))
    const tva = sansTvaDepense ? 0 : (d.montantTVA ?? (d.montant - ht))

    const lignes: LigneTmp[] = []
    // Débit achat HT
    if (d.comptesAchat?.length) for (const c of debitsAchat(ht, d.comptesAchat)) lignes.push({ compteNum: c.num, compteLib: c.lib, debit: c.montant, credit: 0 })
    else if (ht !== 0) lignes.push({ compteNum: compteA.num, compteLib: compteA.lib, debit: ht, credit: 0 })
    // Débit TVA déductible, à part pour un matériel immobilisé (FB-ALWWYE)
    const [compteTva, libTva] = estMaterielImmobilise(d.categorie)
      ? [COMPTES_BILAN.tvaDeductibleImmo, 'TVA déductible sur immobilisations'] : [COMPTES_BILAN.tvaDeductibleBiens, 'TVA déductible']
    if (tva !== 0) lignes.push({ compteNum: compteTva, compteLib: libTva, debit: tva, credit: 0 })
    // Crédit trésorerie (ou fournisseur si à crédit)
    lignes.push({ compteNum: compteTreso, compteLib: libTreso, debit: 0, credit: d.montant })

    ecritures.push({ journal, date: d.date, pieceRef, libelle, lignes })
  }

  // Les règlements soldent le tiers : ils ne recréent ni produit ni TVA.
  for (const r of input.reglements ?? []) {
    const encaissement = r.sens === 'encaissement'
    const contrepartie = contrepartieReglement(true, r.modeReglement, encaissement ? 'vente' : 'depense')
    const tresorerie = r.compteTresorerie ?? { num: contrepartie.compteNum, lib: contrepartie.compteLib }
    const journal = r.modeReglement === 'Espèces' && !r.compteTresorerie ? 'CA' : 'BQ'
    const tiersCompte = r.compteTiers?.num ?? (encaissement ? COMPTES_BILAN.clients : COMPTES_BILAN.fournisseurs)
    const ajouter = (date: Date, montant: number, annulation: boolean) => {
      if (input.exercice && date.getFullYear() !== input.exercice) return
      const entre = encaissement ? montant > 0 : montant < 0
      const somme = Math.abs(montant)
      ecritures.push({ journal, date, pieceRef: r.piece || 'REG-' + r.id,
        // Un chèque rejeté n'est pas une erreur de saisie : le libellé de l'extourne le dit (fiche du 2026-12-31).
        libelle: (annulation ? (r.natureAnnulation === 'rejet' ? 'Rejet du paiement · ' : 'Annulation de saisie · ') : '') + 'Règlement · ' + r.libelle,
        lignes: [
          { compteNum: tresorerie.num, compteLib: tresorerie.lib, debit: entre ? somme : 0, credit: entre ? 0 : somme },
          { compteNum: tiersCompte, compteLib: r.compteTiers?.lib ?? (encaissement ? 'Créances clients' : 'Dettes fournisseurs'), debit: entre ? 0 : somme, credit: entre ? somme : 0, tiers: r.tiers },
        ] })
    }
    ajouter(r.date, r.montant, false)
    if (r.annuleLe) ajouter(r.annuleLe, -r.montant, true)
  }
  for (const m of input.mouvementsInternes ?? []) {
    if (input.exercice && m.date.getFullYear() !== input.exercice) continue
    const sortie = m.sens === 'sortie', montant = Math.abs(m.montant)
    ecritures.push({ journal: m.compteTresorerie.num === COMPTES_BILAN.caisse ? 'CA' : 'BQ', date: m.date, pieceRef: m.piece, libelle: 'Virement entre comptes · ' + m.compteTresorerie.lib,
      lignes: [
        { compteNum: m.compteTresorerie.num, compteLib: m.compteTresorerie.lib, debit: sortie ? 0 : montant, credit: sortie ? montant : 0 },
        { compteNum: '580000', compteLib: 'Virements internes', debit: sortie ? montant : 0, credit: sortie ? 0 : montant },
      ] })
  }

  for (const b of input.ecrituresBiens ?? [])
    ecritures.push({ journal: 'OD', date: b.date, pieceRef: b.pieceRef, libelle: b.libelle, lignes: b.lignes.map((l) => ({ compteNum: l.compteNum, compteLib: l.compteLib, debit: l.debitCentimes / 100, credit: l.creditCentimes / 100 })) })

  // ============ TRI CHRONOLOGIQUE + NUMÉROTATION PAR JOURNAL ============
  const out: FecLine[] = []
  const triees = [...ecritures].sort((a, b) => a.date.getTime() - b.date.getTime())
  const numParJournal: Record<string, number> = {}
  for (const e of triees) {
    numParJournal[e.journal] = (numParJournal[e.journal] ?? 0) + 1
    const base = ecritureBase(e.journal, numParJournal[e.journal], e.date, e.pieceRef, e.libelle)
    for (const l of equilibrerArrondis(e.lignes)) {
      out.push(line(base, l.compteNum, l.compteLib, l.debitCentimes, l.creditCentimes, l.tiers))
    }
  }
  return out
}

/**
 * Comptes qui portent un montant calculé (HT en charge, produit ou
 * immobilisation, TVA), par opposition aux flux réels : tiers (40x, 41x) et
 * trésorerie ou virements internes (5x).
 */
const estCompteCalcule = (compteNum: string) => !/^(40|41|5)/.test(compteNum)

/**
 * Revue du 2026-11-01 — chaque ligne était arrondie séparément : une dépense de
 * 24,99 € TTC à 20 % donnait 20,82 € HT + 4,16 € de TVA au débit contre 24,99 €
 * au crédit, et le contrôle tolérait ce centime. Les lignes passent en
 * centimes ; quand les montants d'origine s'équilibrent aux arrondis près
 * (un demi-centime par ligne calculée), l'écart est porté par la TVA (sinon la
 * plus grosse charge ou le plus gros produit), comme on calcule TVA = TTC − HT.
 * Les comptes de trésorerie et de tiers gardent le montant réellement payé. Un
 * déséquilibre plus large des montants d'origine n'est jamais absorbé :
 * `validerEquilibre` le refuse.
 */
function equilibrerArrondis<T extends { compteNum: string; debit: number; credit: number }>(
  lignes: T[],
): Array<T & { debitCentimes: number; creditCentimes: number }> {
  const out = lignes.map((l) => ({ ...l, debitCentimes: versCentimes(l.debit), creditCentimes: versCentimes(l.credit) }))
  // Écart des montants d'origine toléré comme arrondi : un demi-centime par
  // ligne calculée (HT 20,82 + TVA 4,16 déjà arrondis séparément pour 24,99 TTC).
  const nbCalculees = lignes.filter((l) => estCompteCalcule(l.compteNum)).length
  const brut = lignes.reduce((ecart, l) => ecart + l.debit - l.credit, 0)
  if (Math.abs(brut) > 0.005 * Math.max(1, nbCalculees) + 1e-9) return out
  const ecart = out.reduce((total, l) => total + l.debitCentimes - l.creditCentimes, 0)
  if (ecart === 0) return out
  const montant = (l: (typeof out)[number]) => l.debitCentimes + l.creditCentimes
  const candidates = out
    .filter((l) => estCompteCalcule(l.compteNum) && montant(l) > Math.abs(ecart))
    .sort((a, b) => Number(b.compteNum.startsWith('445')) - Number(a.compteNum.startsWith('445')) || montant(b) - montant(a))
  const cible = candidates[0]
  if (!cible) return out
  if (cible.debitCentimes > 0) cible.debitCentimes -= ecart
  else cible.creditCentimes += ecart
  return out
}

/** Ventilation d'une source réinjectée (récolte, fruit, bois, élevage, abattage) : la même que son écriture et sa facture (FB-E1G6DS). */
export function ventilationSourceBruteFec(ttc: number, tauxTVA: number): { ht: number; tva: number } {
  const { montantHT, montantTVA } = ventilerTTC(ttc, tauxTVA)
  return { ht: montantHT, tva: montantTVA }
}

/**
 * HT et TVA en centimes signés tels que le FEC les écrit pour une vente ou une
 * dépense simple (une ligne de produit ou de charge, une ligne de TVA, une
 * contrepartie) : chaque ligne au centime, puis l'écart d'arrondi reporté sur
 * la TVA. L'aide CA3 somme ces montants : elle se rapproche ainsi des comptes
 * 4457 et 4456 du FEC au centime (revue du 2026-12-19).
 */
export function ventilationEcritureFec(e: { montant: number; ht: number; tva: number }, sens: 'vente' | 'depense'): { htCentimes: number; tvaCentimes: number } {
  const vente = sens === 'vente'
  const lignes = [
    { compteNum: '512000', role: 'treso', debit: vente ? e.montant : 0, credit: vente ? 0 : e.montant },
    ...(e.ht !== 0 ? [{ compteNum: vente ? '701000' : '601000', role: 'ht', debit: vente ? 0 : e.ht, credit: vente ? e.ht : 0 }] : []),
    ...(e.tva !== 0 ? [{ compteNum: vente ? COMPTES_BILAN.tvaCollectee : COMPTES_BILAN.tvaDeductibleBiens, role: 'tva', debit: vente ? 0 : e.tva, credit: vente ? e.tva : 0 }] : []),
  ]
  // Comme les ventes du FEC : un montant négatif change de colonne.
  if (vente) for (const l of lignes) { if (l.debit < 0) { l.credit -= l.debit; l.debit = 0 } if (l.credit < 0) { l.debit -= l.credit; l.credit = 0 } }
  const equilibrees = equilibrerArrondis(lignes)
  const solde = (role: string) => equilibrees.filter((l) => l.role === role).reduce((n, l) => n + (vente ? l.creditCentimes - l.debitCentimes : l.debitCentimes - l.creditCentimes), 0)
  return { htCentimes: solde('ht'), tvaCentimes: solde('tva') }
}

/** Sérialise les écritures en TSV FEC (tabulation, UTF-8). */
export function serialiserFec(lines: FecLine[]): string {
  const header = COLS.join('\t')
  const rows = lines.map((l) => COLS.map((c) => l[c]).join('\t'))
  return [header, ...rows].join('\n') + '\n'
}

/**
 * Valide l'équilibre Débit = Crédit par écriture et au global, au centime
 * exact (revue du 2026-11-01 : la tolérance d'un centime laissait télécharger
 * un FEC déséquilibré annoncé « équilibré »).
 */
export function validerEquilibre(lines: FecLine[]): {
  equilibre: boolean
  ecart: number
  totalDebit: number
  totalCredit: number
  /** `piece` : numéro de la pièce, pour la retrouver dans Gleba (FB-P2ZHOB). */
  erreursParEcriture: Array<{ ecriture: string; piece: string; debit: number; credit: number; ecart: number }>
} {
  const centimes = (montant: string) => versCentimes(parseFloat(montant.replace(',', '.')) || 0)
  const parEcr: Record<string, { piece: string; debit: number; credit: number }> = {}
  let totalD = 0
  let totalC = 0
  for (const l of lines) {
    const d = centimes(l.Debit)
    const c = centimes(l.Credit)
    totalD += d
    totalC += c
    // EcritureNum est séquentiel PAR JOURNAL : la clé d'écriture inclut le journal.
    const key = `${l.JournalCode}-${l.EcritureNum}`
    if (!parEcr[key]) parEcr[key] = { piece: l.PieceRef, debit: 0, credit: 0 }
    parEcr[key].debit += d
    parEcr[key].credit += c
  }
  const erreurs: Array<{ ecriture: string; piece: string; debit: number; credit: number; ecart: number }> = []
  for (const [num, t] of Object.entries(parEcr)) {
    if (t.debit !== t.credit) {
      erreurs.push({ ecriture: num, piece: t.piece, debit: t.debit / 100, credit: t.credit / 100, ecart: (t.debit - t.credit) / 100 })
    }
  }
  return {
    equilibre: erreurs.length === 0 && totalD === totalC,
    ecart: (totalD - totalC) / 100,
    totalDebit: totalD / 100,
    totalCredit: totalC / 100,
    erreursParEcriture: erreurs,
  }
}
