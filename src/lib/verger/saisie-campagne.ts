import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import { lireNombreSaisi, motifRefusNombre } from "@/lib/saisie/nombre"
import { ErreurVerger } from "./erreur"

/**
 * Nombres d'une campagne de plantation (FB-3MFE88) : la même règle pour
 * l'assistant, la création et la correction. Zéro reste une valeur (0 ha =
 * 0 plant, D184 et D267) ; seul le négatif est refusé.
 */
export const CHAMPS_NOMBRE_CAMPAGNE = {
  ageAvantCoupe: { libelle: "Âge au moment de la coupe", entier: true },
  surfacePrecedenteHa: { libelle: "Surface initiale", entier: false },
  surfaceHa: { libelle: "Surface à replanter", entier: false },
  nombrePlants: { libelle: "Nombre total de plants", entier: true },
  densitePlantsParHa: { libelle: "Densité", entier: false },
  ecartementRang: { libelle: "Espacement rang", entier: false },
  ecartementPlant: { libelle: "Espacement plant", entier: false },
  prixUnitaire: { libelle: "Prix unitaire", entier: false },
  budgetPrevu: { libelle: "Budget total prévu", entier: false },
  coutReel: { libelle: "Coût réel", entier: false },
  montantAides: { libelle: "Montant des aides", entier: false },
} as const

export type ChampNombreCampagne = keyof typeof CHAMPS_NOMBRE_CAMPAGNE

// Borne d'un Int PostgreSQL.
const ENTIER_MAX = 2_147_483_647

/** Motif de refus d'une saisie, ou `""` si elle est vide ou acceptable. */
export function motifRefusCampagne(champ: ChampNombreCampagne, saisie: string): string {
  const { entier } = CHAMPS_NOMBRE_CAMPAGNE[champ]
  return motifRefusNombre(saisie, { min: 0, max: entier ? ENTIER_MAX : Number.MAX_VALUE, entier })
}

/**
 * Lit les nombres présents dans une requête. Un champ absent reste absent, un
 * champ vide devient `null`. Une ancienne valeur fautive renvoyée telle quelle
 * passe : elle ne doit pas empêcher de corriger le reste de la fiche.
 */
export function lireNombresCampagne(
  saisie: Record<string, unknown>,
  existante?: Partial<Record<ChampNombreCampagne, number | null>>,
): Partial<Record<ChampNombreCampagne, number | null>> {
  const lus: Partial<Record<ChampNombreCampagne, number | null>> = {}
  for (const champ of Object.keys(CHAMPS_NOMBRE_CAMPAGNE) as ChampNombreCampagne[]) {
    const brute = saisie[champ]
    if (brute === undefined) continue
    if (brute === null) { lus[champ] = null; continue }
    const lisible = typeof brute === "string" || typeof brute === "number"
    const nombre = lisible ? lireNombreSaisi(brute) : NaN
    if (nombre !== null && existante && nombre === existante[champ]) { lus[champ] = nombre; continue }
    const motif = lisible ? motifRefusCampagne(champ, String(brute)) : "Indiquez un nombre."
    if (motif) throw new ErreurVerger(`${CHAMPS_NOMBRE_CAMPAGNE[champ].libelle} : ${motif}`, 400, champ)
    lus[champ] = nombre
  }
  return lus
}

/**
 * Budget calculé (plants × prix) : 0 € pour un prix nul, vide quand le prix ou
 * le nombre de plants est inconnu (FB-MKZW7G).
 */
export function budgetAutomatique(nombrePlants: string, prixUnitaire: string): string {
  const n = lireNombreSaisi(nombrePlants)
  const p = lireNombreSaisi(prixUnitaire)
  if (n === null || p === null || !(n >= 0 && p >= 0)) return ""
  return arrondiEuros(n * p).toFixed(2)
}
