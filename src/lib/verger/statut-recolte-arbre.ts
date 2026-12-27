/**
 * Libellés du statut d'une récolte d'arbre (`RecolteArbre.statut`).
 *
 * Ticket cmv292iae (QA 2026-10-10) — l'onglet Récoltes de la fiche arbre
 * affichait le code brut « en_stock ». Une seule table de libellés pour la
 * fiche arbre et l'onglet Productions du verger.
 */

import { formatNombre } from "@/lib/format-utils"
import { indisponibiliteLotVerger } from "./disponibilite-lot"

export const STATUT_RECOLTE_ARBRE_LABELS: Record<string, string> = {
  en_stock: "En stock",
  vendu: "Vendu",
  consomme: "Usage interne",
  perte: "Perte",
  transforme: "Transformé",
  caisse_don: "Don en clôture de marché",
  caisse_perte: "Perte en clôture de marché",
  caisse_personnel: "Usage personnel en clôture de marché",
  caisse_transformation: "Transformation en clôture de marché",
}

/** Don, perte, usage ou transformation notés à la clôture d'un marché : ils suivent le journal de caisse. */
export const estSortieDeCloture = (nature: string | null | undefined) => (nature ?? "").startsWith("caisse_")

/** Libellé lisible ; un statut absent vaut « En stock » (défaut du schéma). */
export function labelStatutRecolteArbre(statut: string | null | undefined): string {
  const code = (statut ?? "").trim() || "en_stock"
  return STATUT_RECOLTE_ARBRE_LABELS[code] ?? code.replace(/_/g, " ")
}

export interface LotRecolteArbre {
  date: Date | string
  quantite: number
  statut?: string | null
  stockDisponibleCommercial?: number | null
  /** Sorties physiques (perte, usage interne, transformation), hors livraisons. */
  mouvementsCommerciaux?: ReadonlyArray<{ nature: string; quantite: number }>
  ventesCommerciales?: ReadonlyArray<{ quantiteNette: number }>
}

/** Reste d'un lot, en kg : la même règle pour Productions et la fiche de l'arbre (FB-3VOHGC). */
export function resteLotRecolteArbre(lot: Pick<LotRecolteArbre, "quantite" | "statut" | "stockDisponibleCommercial">): number {
  return !lot.statut || lot.statut === "en_stock" ? Math.max(0, lot.stockDisponibleCommercial ?? lot.quantite) : 0
}

/** Lot daté après aujourd'hui (ancienne saisie) : pas encore disponible (FB-EFZIYD). */
export function recolteArbreAVenir(lot: Pick<LotRecolteArbre, "date">, maintenant: Date = new Date()): boolean {
  return indisponibiliteLotVerger({ date: lot.date }, maintenant) === "avant_production"
}

/** Statut effectif et sorties d'un lot, d'après son reste et son journal. */
export function etatLotRecolteArbre(lot: LotRecolteArbre, maintenant: Date = new Date()) {
  const reste = resteLotRecolteArbre(lot)
  const parNature = new Map<string, number>()
  for (const m of lot.mouvementsCommerciaux ?? []) {
    const libelle = labelStatutRecolteArbre(m.nature)
    parNature.set(libelle, (parNature.get(libelle) ?? 0) + m.quantite)
  }
  const livre = (lot.ventesCommerciales ?? []).reduce((n, v) => n + v.quantiteNette, 0)
  if (livre > 0) parNature.set("Vendu / livré", livre)
  const sorties = [...parNature].map(([libelle, kg]) => `${libelle} : ${formatNombre(kg, 3)} kg`)
  const enStock = !lot.statut || lot.statut === "en_stock"
  const libelle = !enStock
    ? labelStatutRecolteArbre(lot.statut)
    : reste <= 0
      ? parNature.size === 1 ? [...parNature.keys()][0] : "Épuisé"
      : recolteArbreAVenir(lot, maintenant) ? "Date à venir" : "En stock"
  return { libelle, reste, sorties }
}
