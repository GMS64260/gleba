import { createHash } from 'node:crypto'
import { nomDevise } from '../devise-reglement'
import { ErreurReglement, lireMontant } from '../monnaie'
export interface LigneReleve {
  date: Date
  libelle: string
  montantCentimes: number
  reference: string
  /** Numéro de la ligne, tel que le citent les messages d'erreur. */
  numero: number
  /** Devises écrites dans le fichier pour ce montant ; vide si aucune ne l'est. */
  devises: string[]
  /** Le signe vient d'une colonne Sens (ou Type) du fichier, pas du montant lui-même. */
  sensLu?: boolean
}
// Les exports bancaires commencent souvent par quelques lignes d'information
// (titulaire, compte, solde) avant la ligne d'en-tête.
const LIGNES_AVANT_ENTETE = 40
const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
function normaliser(s: string) {
  return sansAccent(s)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}
// Une devise se lit dans l'en-tête du montant, dans la colonne Devise ou à côté
// du montant (FB-QWHXIC) : 29,52 USD ne deviennent pas 29,52 € en silence.
const CODES_DEVISE = new Set(Intl.supportedValuesOf('currency'))
const SIGNES_DEVISE: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY', '978': 'EUR', '953': 'XPF' }
// Une colonne Devise remplie de ces mentions ne dit rien ; toute autre inconnue est une autre devise.
const SANS_DEVISE = /^(?:[-–—./]*|n\/?a|nc|neant|aucune?|sans(?: objet)?)$/i
/** « € », « Euros », « XPF », « F CFP », « Francs Pacifique », « USD »… : le code de la devise, sinon `null`. */
function codeDevise(mot: string): string | null {
  const m = mot.replace(/[\s.]/g, '').toUpperCase()
  if (/^EUROS?$/.test(m)) return 'EUR'
  if (/^(?:F|FRS?|FRANCS?)?(?:CFP|PACIFIQUES?)$|^FR(?:S|ANCS?)$/.test(m)) return 'XPF'
  return SIGNES_DEVISE[m] ?? (CODES_DEVISE.has(m) ? m : null)
}
function devisesEcrites(texte: string): string[] {
  const mots = sansAccent(texte).match(/\p{Sc}|(?<![a-z])(?:francs? suisses?|dollars?|livres?|yens?|yuans?|dirhams?|dinars?|roupies?)(?![a-z])|(?<![a-z])(?:euros?|(?:(?:f|francs?)[\s.]{0,3})?(?:cfp|pacifiques?)|[a-z]{3})(?![a-z])/giu)
  // Un signe ou un nom de devise sans code connu (« ₹ », « dollars ») reste une devise écrite.
  return (mots ?? []).flatMap((m) => codeDevise(m) ?? (/^[a-z]{3}$/i.test(m) ? [] : [m]))
}
function cellules(texte: string, separateur: string) {
  const lignes: string[][] = []
  let ligne: string[] = [],
    cellule = '',
    guillemets = false
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i]
    if (c === '"') {
      if (guillemets && texte[i + 1] === '"') {
        cellule += '"'
        i++
      } else guillemets = !guillemets
    } else if (!guillemets && c === separateur) {
      ligne.push(cellule)
      cellule = ''
    } else if (!guillemets && (c === '\n' || c === '\r')) {
      if (c === '\r' && texte[i + 1] === '\n') i++
      ligne.push(cellule)
      if (ligne.some((v) => v.trim())) lignes.push(ligne)
      ligne = []
      cellule = ''
    } else cellule += c
    if (cellule.length > 10000 || lignes.length > 5000)
      throw new ErreurReglement('Relevé trop volumineux : 5 000 lignes maximum.', 400)
  }
  if (guillemets) throw new ErreurReglement('Guillemets non fermés dans le relevé.', 400)
  ligne.push(cellule)
  if (ligne.some((v) => v.trim())) lignes.push(ligne)
  return lignes
}
function lireDate(s: string) {
  // Une heure éventuelle (export horodaté) est ignorée : seule la date compte.
  const texte = s
    .trim()
    .replace(/[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/, '')
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(texte)
  const f = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(texte)
  if (!m && !f) throw new ErreurReglement('Date attendue au format AAAA-MM-JJ ou JJ/MM/AAAA.', 400)
  const an = m ? Number(m[1]) : f![4].length === 2 ? 2000 + Number(f![4]) : Number(f![4]),
    mois = Number(m ? m[2] : f![3]),
    jour = Number(m ? m[3] : f![1])
  const date = new Date(Date.UTC(an, mois - 1, jour, 12))
  if (
    an < 1990 ||
    an > 2200 ||
    date.getUTCFullYear() !== an ||
    date.getUTCMonth() + 1 !== mois ||
    date.getUTCDate() !== jour
  )
    throw new ErreurReglement('Date bancaire invalide.', 400)
  return date
}
// Montant tel que l'écrivent les banques et Excel : « +320,00 », « 45,60 € »,
// « 1.234,56 » ou « 1,234.56 ». Un séparateur de milliers n'est retiré que
// devant deux décimales explicites : « 1,234 » reste refusé (trois décimales).
function lireMontantReleve(valeur: string) {
  let texte = valeur
    .replace(/[\s  ]/g, '')
    .replace(/^(?:[€$£]|[a-z]{1,9})|(?:[€$£]|[a-z]{1,9})$/gi, (unite) => (codeDevise(unite) ? '' : unite))
  if (/^\+\d/.test(texte)) texte = texte.slice(1)
  if (/^-?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(texte)) texte = texte.replace(/\./g, '')
  else if (/^-?\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(texte)) texte = texte.replace(/,/g, '')
  return lireMontant(texte)
}
interface Colonnes {
  date: number
  libelle: number
  montant: number
  debit: number
  credit: number
  ref: number
  sens: number
  /** « Type » ou « Nature » : ne dit débit ou crédit que dans certains fichiers. */
  type: number
  devises: number[]
}
function reperer(noms: string[]): Colonnes | null {
  const exact = (...aliases: string[]) => noms.findIndex((v) => aliases.includes(v))
  const motif = (...motifs: RegExp[]) => {
    for (const m of motifs) {
      const i = noms.findIndex((v) => m.test(v))
      if (i >= 0) return i
    }
    return -1
  }
  // « Débit euros », « Crédit XPF » : le nom de la colonne, suivi ou non d'une devise.
  const avecDevise = (nom: string) => (v: string) => {
    const m = new RegExp('^' + nom + 's?(?:(?:en)?([a-z]+))?$').exec(v)
    return !!m && (!m[1] || codeDevise(m[1]) !== null)
  }
  // Les noms historiques passent d'abord : un relevé déjà accepté garde les
  // mêmes colonnes, donc les mêmes références d'import (aucun doublon au rejeu).
  let date = exact('date', 'dateoperation', 'datecomptable')
  if (date < 0)
    date = motif(/^date(?:de)?l?operation/, /^date(?:de)?compta/, /^date(?!(?:de)?valeur)/)
  let libelle = exact('libelle', 'description', 'libelleoperation')
  if (libelle < 0) libelle = motif(/^libelle/, /^intitule/, /^detail/, /contrepartie/)
  let montant = exact('montant', 'amount'),
    debit = exact('debit'),
    credit = exact('credit')
  if (montant < 0 && (debit < 0 || credit < 0)) {
    // « Débit euros », « Crédit euros » (Crédit Agricole)…
    const d = noms.findIndex(avecDevise('debit'))
    const c = noms.findIndex(avecDevise('credit'))
    if (d >= 0 && c >= 0) {
      debit = d
      credit = c
    } else {
      // « Montant(EUROS) » plutôt que « Montant(FRANCS) » (La Banque Postale),
      // « Montant de l'opération » (Société Générale), « Montant operation » (BNP).
      const candidats = noms
        .map((v, i) => ({ v, i }))
        .filter(
          ({ v }) =>
            /^(?:montant|amount)/.test(v) && !/franc(?!s?(?:cfp|pacifique))|frf|tva|vat|solde|devise|^montantht$/.test(v),
        )
      montant = (candidats.find(({ v }) => v.includes('eur')) ?? candidats[0])?.i ?? -1
    }
  }
  // « Montant ; Débit ; Crédit » ou « Montant ; Sens » : le montant y est souvent
  // écrit sans signe, et un achat devenait une entrée d'argent (revue du 2026-12-27).
  if (montant >= 0) {
    if (debit < 0) debit = noms.findIndex(avecDevise('debit'))
    if (credit < 0) credit = noms.findIndex(avecDevise('credit'))
  }
  const sens = exact('sens', 'sensoperation', 'sensdeloperation', 'sensdumouvement', 'debitcredit', 'debitoucredit', 'dc')
  const type = exact('type', 'typeoperation', 'typedoperation', 'nature')
  const ref = exact('reference', 'id', 'identifiant', 'referenceoperation')
  if (date < 0 || libelle < 0 || (montant < 0 && (debit < 0 || credit < 0))) return null
  const devises = noms.flatMap((v, i) =>
    /^(?:devise|monnaie|currency|currencycode|(?:code|sigle)(?:de(?:la)?)?(?:devise|monnaie)|devise(?:du|de)?(?:compte|montant)|codeiso)$/.test(v) ? [i] : [])
  return { date, libelle, montant, debit, credit, ref, sens, type, devises }
}
/** « Débit », « D », « DBIT » (ISO 20022), « - » : sortie ; « Crédit », « C », « CRDT », « + » : entrée ; toute autre valeur ne dit rien du sens. */
function lireSens(cellule: string): -1 | 1 | 0 {
  const brut = cellule.trim()
  const mot = normaliser(brut)
  if (/^[-−–]$/.test(brut) || /^(?:d|db|dr|dbit|debit|debiteur|sortie|depense|paiementemis|retrait)$/.test(mot)) return -1
  if (brut === '+' || /^(?:c|cr|crdt|credit|crediteur|entree|recette|depot)$/.test(mot)) return 1
  return 0
}
const estMontant = (cellule: string) => {
  try { lireMontantReleve(cellule); return true } catch { return false }
}
function trouverEntete(texte: string) {
  const premiere = texte.split(/\r?\n/, 1)[0] ?? ''
  const prefere = premiere.includes(';') ? ';' : premiere.includes('\t') ? '\t' : ','
  let erreurPreferee: unknown = null
  for (const sep of [prefere, ...[';', '\t', ','].filter((s) => s !== prefere)]) {
    let rows: string[][]
    try {
      rows = cellules(texte, sep)
    } catch (e) {
      if (sep === prefere) erreurPreferee = e
      continue
    }
    for (let i = 0; i < Math.min(rows.length, LIGNES_AVANT_ENTETE); i++) {
      const colonnes = reperer(rows[i].map(normaliser))
      if (colonnes) return { rows, entete: i, colonnes }
    }
  }
  if (erreurPreferee) throw erreurPreferee
  // Montrer ce qui a été lu aide l'utilisateur et le support à voir le défaut.
  const lignes = texte.split(/\r?\n/).filter((l) => l.trim())
  const apercu = (
    lignes.slice(0, LIGNES_AVANT_ENTETE).find((l) => /date/i.test(l)) ??
    lignes[0] ??
    ''
  )
    .trim()
    .slice(0, 120)
  throw new ErreurReglement(
    'Colonnes requises : Date, Libellé, Montant (ou Débit et Crédit). Référence est facultative.' +
      (texte.includes('�')
        ? ' Le fichier semble mal encodé : réenregistrez-le au format « CSV UTF-8 ».'
        : '') +
      (apercu ? ' En-tête lu : « ' + apercu + ' ».' : ''),
    400,
  )
}
export function lireReleveCsv(texte: string): LigneReleve[] {
  if (Buffer.byteLength(texte, 'utf8') > 1_000_000)
    throw new ErreurReglement('Le relevé doit faire moins de 1 Mo.', 413)
  texte = texte.replace(/^﻿/, '')
  const { rows, entete, colonnes } = trouverEntete(texte)
  const { date, libelle, ref, devises: colonnesDevise } = colonnes
  let { montant, debit, credit } = colonnes
  const largeur = rows[entete].length
  const vide = (row: string[], i: number) => !(row[i] ?? '').trim()
  // Une colonne Montant laissée vide partout ne dit rien : le relevé se lit comme sans elle. Elle écartait
  // « Débit (USD) » et « Crédit (USD) » du contrôle de la devise, et leurs dollars entraient sur un compte
  // en euros (fiche du 2027-01-01).
  if (montant >= 0 && debit >= 0 && credit >= 0 && rows.slice(entete + 1).every((row) => vide(row, montant))) montant = -1
  const montants = montant >= 0 ? [montant] : [debit, credit]
  // Une ligne sans date ni montant (titre, total, ligne de séparation) n'est
  // pas une opération ; toute autre ligne illisible arrête l'import.
  const operations = rows
    .slice(entete + 1)
    .map((row, index) => ({ row, numero: entete + index + 2 }))
    .filter(({ row }) => !(vide(row, date) && montants.every((i) => vide(row, i))))
  if (!operations.length || operations.length > 5000)
    throw new ErreurReglement('Le relevé doit contenir de 1 à 5 000 opérations.', 400)
  // « Débiteur ; Créditeur » s'écrit comme « Débit EUR ; Crédit EUR » : des noms
  // de personnes n'y sont pas des montants.
  const nommeUnePersonne = (i: number) => montant >= 0 && i >= 0 && /^(?:debit|credit)eurs?$/.test(normaliser(rows[entete][i]))
    && operations.some(({ row }) => !vide(row, i) && !estMontant(row[i]))
  if (nommeUnePersonne(debit) || nommeUnePersonne(credit)) debit = credit = -1
  // Des montants déjà signés font foi. « Carte », « Retrait » ou « Crédit » (un
  // prêt) dans une colonne Type retournaient sinon leur signe : elle n'est lue
  // que si toutes ses cellules disent débit ou crédit, et qu'aucun montant n'est négatif.
  const montantsSignes = montant >= 0 && operations.some(({ row }) => /^\s*[-−]/.test(row[montant] ?? ''))
  const typeDitLeSens = colonnes.sens < 0 && colonnes.type >= 0 && montant >= 0 && !montantsSignes
    && operations.every(({ row }) => /^(?:d|db|dr|dbit|debit|c|cr|crdt|credit)$/.test(normaliser(row[colonnes.type] ?? '')))
  const sens = colonnes.sens >= 0 ? colonnes.sens : typeDitLeSens ? colonnes.type : -1
  const repetitions = new Map<string, number>()
  const references = new Map<string, string>()
  return operations.map(({ row: brute, numero }) => {
    try {
      // Cellules vides en fin de ligne (Excel) tolérées ; une cellule remplie
      // au-delà de l'en-tête signale un libellé non cité qui décale les colonnes.
      if (brute.length > largeur && brute.slice(largeur).some((v) => v.trim()))
        throw new ErreurReglement('Nombre de colonnes incorrect.', 400)
      const row = Array.from({ length: largeur }, (_, i) => brute[i] ?? '')
      const d = lireDate(row[date])
      const label = row[libelle].trim()
      if (!label || label.length > 500)
        throw new ErreurReglement('Libellé requis, 500 caractères maximum.', 400)
      // Un débit peut être écrit négatif (Caisse d'Épargne, Banque Populaire).
      const deb = debit >= 0 && row[debit].trim() ? Math.abs(lireMontantReleve(row[debit])) : 0,
        cred = credit >= 0 && row[credit].trim() ? lireMontantReleve(row[credit]) : 0
      if (cred < 0 || (deb > 0 && cred > 0))
        throw new ErreurReglement('Une seule colonne Débit ou Crédit positive est attendue.', 400)
      let cents = cred - deb
      // Un sens reconnu qui contredit la colonne remplie : rien ne dit lequel des deux est faux. La colonne
      // l'emportait, et un retour de +18,75 € entrait en achat sans avertir (fiche du 2027-01-01).
      const sensEcrit = sens >= 0 ? lireSens(row[sens]) : 0
      if (cents && sensEcrit && sensEcrit !== Math.sign(cents))
        throw new ErreurReglement('Le sens « ' + row[sens].trim().slice(0, 40) + ' » contredit la colonne ' + (cents < 0 ? 'Débit' : 'Crédit') + ', où le montant est écrit. Corrigez l’un des deux.', 400)
      if (montant >= 0 && row[montant].trim()) {
        const lu = lireMontantReleve(row[montant])
        const signe = Math.sign(cents) || sensEcrit
        // Un sens écrit et illisible ne se devine pas : « 45,60 ; XDT » entrait en recette. Un montant négatif
        // ailleurs dans le fichier n'y change rien (fiche du 2027-01-01) ; négatif sur sa ligne, il dit son sens.
        if (!signe && sens >= 0 && (!montantsSignes || (lu > 0 && !vide(row, sens))))
          throw new ErreurReglement(vide(row, sens) ? 'Le sens manque : Débit ou Crédit est attendu.' : 'Le sens « ' + row[sens].trim().slice(0, 40) + ' » n’est pas reconnu : Débit ou Crédit est attendu.', 400)
        // Un montant signé dans l'autre sens, ou différent du débit ou du crédit
        // de sa ligne, ne se devine pas : rien n'est importé.
        if ((cents && Math.abs(cents) !== Math.abs(lu)) || (signe > 0 && lu < 0))
          throw new ErreurReglement('Le montant contredit le sens ou la colonne Débit ou Crédit de sa ligne.', 400)
        cents = signe ? signe * Math.abs(lu) : lu
      }
      if (!cents) throw new ErreurReglement('Montant nul.', 400)
      // La devise d'une ligne est celle des colonnes qui donnent son montant : « Montant(FRANCS) » à côté de
      // « Montant(EUROS) » ne gêne pas ; « Débit (USD) » compte dès que la ligne y lit son montant ou son sens.
      const lues = [...(montant >= 0 && !vide(row, montant) ? [montant] : []), ...(deb > 0 ? [debit] : []), ...(cred > 0 ? [credit] : [])]
      const empreinte = createHash('sha256')
        .update(JSON.stringify([d.toISOString(), label, cents]))
        .digest('hex')
      const occurrence = (repetitions.get(empreinte) ?? 0) + 1
      repetitions.set(empreinte, occurrence)
      const reference =
        ref >= 0 && row[ref].trim() ? row[ref].trim() : 'csv:' + empreinte + ':' + occurrence
      if (reference.length > 200) throw new ErreurReglement('Référence trop longue.', 400)
      if (references.has(reference))
        throw new ErreurReglement('Référence répétée dans ce fichier.', 400)
      references.set(reference, empreinte)
      // Une devise que Gleba ne sait pas nommer (« Dollar US ») reste une autre devise.
      const devisesColonnes = colonnesDevise.flatMap((i) => {
        const ecrite = row[i].trim()
        const entiere = /^fr?\.?$/i.test(ecrite) ? 'XPF' : codeDevise(sansAccent(ecrite))
        const ecrites = entiere ? [entiere] : devisesEcrites(ecrite).filter((d) => CODES_DEVISE.has(d))
        return ecrites.length || SANS_DEVISE.test(sansAccent(ecrite)) ? ecrites : [ecrite.slice(0, 20)]
      })
      const devises = [
        ...lues.flatMap((i) => devisesEcrites(rows[entete][i])),
        ...devisesColonnes,
        ...lues.flatMap((i) => devisesEcrites(row[i])),
      ]
      return { date: d, libelle: label, montantCentimes: cents, reference, numero, devises, sensLu: sens >= 0 }
    } catch (e) {
      if (e instanceof ErreurReglement)
        throw new ErreurReglement('Ligne ' + numero + ' : ' + e.message, e.status)
      throw e
    }
  })
}
/** Refuse le relevé, avant toute création, si une ligne est dans une autre devise que son compte. */
export function verifierDeviseReleve(lignes: LigneReleve[], deviseCompte: string) {
  const attendue = codeDevise(deviseCompte) ?? deviseCompte
  const autres = lignes.flatMap(({ numero, devises }) => {
    const autre = devises.find((d) => d !== attendue)
    return autre ? [numero + ' (' + nomDevise(autre) + ')'] : []
  })
  if (!autres.length) return
  const reste = autres.length - 5
  throw new ErreurReglement(
    'Ce compte est en ' + nomDevise(attendue) + ' et le relevé porte une autre devise. ' +
      (autres.length > 1 ? 'Lignes concernées : ' : 'Ligne concernée : ') +
      autres.slice(0, 5).join(', ') +
      (reste > 0 ? ' et ' + reste.toLocaleString('fr-FR') + (reste > 1 ? ' autres' : ' autre') : '') +
      '. Rien n’a été importé. Utilisez un compte de relevés par devise.',
    400,
  )
}
