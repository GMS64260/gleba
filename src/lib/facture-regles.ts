import type { EmetteurSnapshot } from "@/lib/facture-utils"
import { symboleDevise } from "@/lib/format-utils"
import { CATEGORIES_OPERATION, type CategorieOperation } from "@/lib/validations/facture"

/**
 * Règles de la facturation électronique partagées par le PDF, le Factur-X
 * (CII) et l'UBL : catégorie d'opération et cadre de facturation (BT-23),
 * traitement attendu de la plateforme (note BAR), mentions codifiées
 * obligatoires (BR-FR-05 : PMT, PMD, AAB), option TVA d'après les débits
 * (BT-8) et jour calendaire des dates. Source : norme XP Z12-012 v1.3
 * (schematron BR-FR du 2026-02-16) et table DGFiP des données de facture
 * (août 2026). Chantier facturation électronique, lot 1 (2026-10-13).
 */
export { CATEGORIES_OPERATION }
export type { CategorieOperation }

export const LABELS_CATEGORIE_OPERATION: Record<CategorieOperation, string> = {
  biens: "Livraison de biens",
  services: "Prestation de services",
  mixte: "Livraison de biens et prestation de services",
}

/** Cadres de facturation (BT-23) que Gleba sait produire : dépôt d'une facture (x1) ou d'une facture déjà payée (x2). */
export const CADRES_FACTURATION_GLEBA = ["B1", "S1", "M1", "B2", "S2", "M2"] as const

/**
 * Cadre de facturation BT-23 : première lettre = catégorie (B biens, S
 * services, M mixte), chiffre 1 = dépôt d'une facture, 2 = facture déjà payée
 * au dépôt (BR-FR-CO-09 : montant payé = TTC, net à payer 0, échéance = date
 * de paiement).
 */
export function cadreFacturation(categorie: CategorieOperation, dejaPayee: boolean): string {
  const lettre = categorie === "services" ? "S" : categorie === "mixte" ? "M" : "B"
  return `${lettre}${dejaPayee ? 2 : 1}`
}

/**
 * Traitement attendu de la plateforme (note BAR, BR-FR-20) : B2B quand
 * l'acheteur est identifié par un SIREN ou déclaré professionnel dans sa fiche
 * (facture électronique obligatoire ; sans SIREN l'export est alors refusé,
 * BR-FR-11, au lieu d'être dégradé en e-reporting), B2C sinon (particulier,
 * association ou AMAP sans SIREN : e-reporting, pas de dépôt).
 */
export function traitementFacture(clientSiren?: string | null, clientType?: string | null): "B2B" | "B2C" {
  if (/^\d{9}$/.test((clientSiren || "").replace(/\D/g, ""))) return "B2B"
  return (clientType || "").trim().toLowerCase() === "professionnel" ? "B2B" : "B2C"
}

/** Codes sujet des mentions que Gleba émet. (TXD désigne le membre d'un assujetti unique, BR-FR-CO-14, hors périmètre.) */
export type CodeMentionCodifiee = "PMT" | "PMD" | "AAB"

export interface MentionCodifiee {
  /** Code sujet UNTDID 4451 (BT-21). */
  code: CodeMentionCodifiee
  /** Texte imprimé et transmis (BT-22). */
  texte: string
}

function montantMention(n: number, devise: string): string {
  const decimales = devise === "XPF" ? 0 : 2
  return `${n.toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales })} ${symboleDevise(devise as "EUR" | "XPF")}`
}

/**
 * Les trois mentions codifiées exigées sur toute facture française (art.
 * L441-10 C. com., BR-FR-05) : escompte ou son absence (AAB), pénalités de
 * retard (PMD), indemnité forfaitaire de recouvrement (PMT). Mêmes textes dans
 * le PDF et dans le XML.
 */
export function mentionsCodifiees(
  emetteur: Pick<EmetteurSnapshot, "tauxEscompte" | "tauxPenalitesRetard" | "indemniteRecouvrement"> | null,
  devise = "EUR",
): MentionCodifiee[] {
  const escompte = emetteur?.tauxEscompte?.trim() || "néant"
  const penalites = emetteur?.tauxPenalitesRetard?.trim() || "3 × taux légal"
  const indemnite = emetteur?.indemniteRecouvrement ?? 40
  return [
    { code: "AAB", texte: `Escompte pour règlement anticipé : ${escompte}.` },
    { code: "PMD", texte: `Pénalités de retard : ${penalites} en cas de paiement après échéance (art. L441-10 C. com.).` },
    { code: "PMT", texte: `Indemnité forfaitaire pour frais de recouvrement : ${montantMention(indemnite, devise)} (art. L441-10 C. com.).` },
  ]
}

/** Mention obligatoire quand l'émetteur a opté pour la TVA d'après les débits (BT-8 = 5 en CII, 3 en UBL). */
export const MENTION_OPTION_DEBITS = "Option pour le paiement de la TVA d'après les débits (art. 269-2-c du CGI)."

/**
 * Jour calendaire d'une date, en heure de Paris : c'est le jour imprimé sur le
 * PDF et celui des bornes d'exercice (`TZ=Europe/Paris` du conteneur). Le jour
 * UTC décalait d'un jour toute facture émise entre minuit et 2 h en été
 * (constaté le 2026-10-13 sur les exports CII et UBL).
 */
export function jourFacture(d: Date | string): { annee: string; mois: string; jour: string } {
  const parties = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(d))
  const lire = (type: string) => parties.find((p) => p.type === type)?.value || ""
  return { annee: lire("year"), mois: lire("month"), jour: lire("day") }
}

/** AAAA-MM-JJ (UBL). */
export function dateIsoFacture(d: Date | string): string {
  const j = jourFacture(d)
  return `${j.annee}-${j.mois}-${j.jour}`
}

/**
 * Jour d'une pièce comptable à l'écran et dans les exports, « JJ/MM/AAAA », en
 * heure de Paris quel que soit le fuseau de l'appareil : le même jour que sur
 * le PDF et que dans les bornes d'exercice. `toLocaleDateString` du navigateur
 * montrait une facture du 1er janvier au 31 décembre en Guadeloupe (D311).
 * Chaîne vide pour une date absente ou illisible.
 */
export function formatJourPiece(d: Date | string | null | undefined): string {
  if (d == null || d === "") return ""
  const date = new Date(d)
  if (Number.isNaN(date.getTime())) return ""
  const j = jourFacture(date)
  return `${j.jour}/${j.mois}/${j.annee}`
}

/** Aujourd'hui « AAAA-MM-JJ » à Paris : le jour que le serveur compare aux pièces (D312). */
export function aujourdhuiPiece(maintenant: Date = new Date()): string {
  return dateIsoFacture(maintenant)
}

/**
 * Refus d'un avoir daté d'un jour antérieur à sa facture, ou `null`
 * (FB-0L823C) : il diminuerait les recettes d'un exercice où elle n'existe pas.
 * Même texte à l'écran et au serveur.
 */
export function refusDateAvoir(origine: { numero: string; date: Date | string }, date: Date | string): string | null {
  // « 26 » saisi pour 2026 donne l'an 26 : complété à quatre chiffres, il se compare.
  const jour = (d: Date | string) => dateIsoFacture(d).padStart(10, "0")
  // Une date illisible (année trop longue en cours de frappe) est refusée à l'envoi.
  return formatJourPiece(date) && jour(date) < jour(origine.date)
    ? `La facture ${origine.numero} est datée du ${formatJourPiece(origine.date)} : son avoir ne peut pas porter une date antérieure.`
    : null
}

/**
 * Refus d'une échéance antérieure à la facture, ou `null`. Émise ainsi, la
 * facture ne s'exportait plus (BR-FR : échéance après émission). Le même jour
 * passe ; une pièce payée à l'émission, un avoir ou un acompte n'en dépendent
 * pas, comme dans `validerFactureStructuree` (revue du 2026-12-27).
 */
export function refusEcheance(f: { type?: string | null; statut?: string | null; date: Date | string; dateEcheance?: Date | string | null }): string | null {
  if (!f.dateEcheance || ["avoir", "acompte"].includes(f.type ?? "") || ["payee", "annulee"].includes(f.statut ?? "")) return null
  return formatJourPiece(f.dateEcheance) && formatJourPiece(f.date) && dateIsoFacture(f.dateEcheance).padStart(10, "0") < dateIsoFacture(f.date).padStart(10, "0")
    ? `L’échéance (${formatJourPiece(f.dateEcheance)}) précède la date de la facture (${formatJourPiece(f.date)}). Choisissez le même jour ou plus tard.`
    : null
}

/** AAAAMMJJ (CII, format 102). */
export function date102Facture(d: Date | string): string {
  const j = jourFacture(d)
  return `${j.annee}${j.mois}${j.jour}`
}
