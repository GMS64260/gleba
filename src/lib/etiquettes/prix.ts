import { formatPrixUnitaire } from "@/lib/comptabilite/prix-unitaire"
import { symboleDevise } from "@/lib/format-utils"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"

/** « 2,50 € / kg », « 1,20 € / botte ». */
export function prixUnitaireAvecDevise(prix: number, devise: "EUR" | "XPF", unite: UniteQuantite): string {
  return `${formatPrixUnitaire(prix, devise)} ${symboleDevise(devise)} / ${libelleUniteQuantite(unite, 1)}`
}
