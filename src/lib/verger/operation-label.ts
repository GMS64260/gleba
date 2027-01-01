import { dateReferenceOperationArbre, type OperationArbreDatee } from "./annee-operation"
import { jourAffiche } from "@/lib/jour-civil"
import { cibleDe, type LigneCiblee } from "./cible"

const OPERATION_LABELS: Record<string, string> = {
  taille: "Taille",
  traitement: "Traitement",
  fertilisation: "Fertilisation",
  recolte: "Récolte",
  greffe: "Greffe",
  autre: "Autre",
}

/** Types enregistrés d'une opération du verger, récolte comprise. */
export const TYPES_OPERATION_ARBRE = Object.keys(OPERATION_LABELS)

/**
 * Type d'une opération à l'écriture : espaces, casse et accents retirés, puis
 * liste fermée. Registre phytosanitaire, délai avant récolte et ventilation de
 * la dépense comparent tous à la chaîne exacte : « traitement » suivi d'un
 * espace s'affichait « Traitement » mais sortait du registre, levait le refus
 * de vente et passait des intrants à la main-d'œuvre (revue du 2026-12-31).
 * Un ancien type hors liste renvoyé tel quel (`enPlace`) reste accepté : la
 * fiche se corrige sur le reste. Un ancien type seulement mal écrit se répare.
 */
export function lireTypeOperation(valeur: unknown, enPlace?: string): { type: string } | { refus: string; champ: "type" } {
  const code = typeof valeur === "string" ? valeur.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLocaleLowerCase("fr-FR") : ""
  if (Object.hasOwn(OPERATION_LABELS, code)) return { type: code }
  if (typeof valeur === "string" && enPlace !== undefined && valeur === enPlace) return { type: valeur }
  if (!code) return { refus: "Le type d'opération est requis", champ: "type" }
  return { refus: `Type d’opération inconnu : choisissez ${Object.values(OPERATION_LABELS).join(", ")}.`, champ: "type" }
}

export function libelleOperationArbre(type: string): string {
  const code = type.trim().toLocaleLowerCase("fr-FR")
  return OPERATION_LABELS[code] ?? type
}

/**
 * Nom complet d'une opération, pour un bouton qui n'affiche qu'une coche :
 * « Taille, Pommier du fond, 12/02/2026 ». La date distingue deux opérations du
 * même type sur le même arbre.
 */
export function nomOperationArbre(op: OperationArbreDatee & LigneCiblee & { type: string }): string {
  const jour = dateReferenceOperationArbre(op)
  return [libelleOperationArbre(op.type), cibleDe(op).libelle, jour ? jourAffiche(jour) : null].filter(Boolean).join(", ")
}
