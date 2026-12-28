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
