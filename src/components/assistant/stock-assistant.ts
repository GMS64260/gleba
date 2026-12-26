/**
 * Stock de la variété dans l'assistant de création de culture : badge, tri de
 * la liste et vérification du récapitulatif. Stock de l'utilisateur seulement
 * (ticket cmv29j6q7).
 */

import { grainesParGrammeRetenues } from "@/lib/semences/calcul"
import { stockSemencesEffectifG } from "@/lib/semences/stock-effectif"
import { estEnStockSemences } from "@/lib/stocks/affichage-stock-variete"
import type { VarieteData } from "./AssistantDialog"

export function aDuStock(v: VarieteData): boolean {
  return (
    estEnStockSemences({ stockGraines: v.userStockGraines, stockNbGraines: v.userStockNbGraines }) ||
    (v.userStockPlants ?? 0) > 0
  )
}

function totalStock(v: VarieteData): number {
  return (v.userStockGraines ?? 0) + (v.userStockPlants ?? 0)
}

/** Variétés en stock d'abord, puis par quantité décroissante. */
export function trierVarietesParStock(varietes: VarieteData[]): VarieteData[] {
  return [...varietes].sort((a, b) => {
    const enStock = Number(aDuStock(b)) - Number(aDuStock(a))
    return enStock !== 0 ? enStock : totalStock(b) - totalStock(a)
  })
}

export interface VerificationStock {
  suffisant: boolean
  stockActuel: number
  besoin: number
  /** `graines-non-converti` : poids en stock, besoin en graines. `poids-non-converti` : l'inverse. */
  unite: "g" | "graines" | "plants" | "graines-non-converti" | "poids-non-converti"
  /** Renseigné quand le stock en g est estimé depuis le nombre de graines. */
  nbGrainesEstime?: number
}

interface EntreeVerificationStock {
  variete: VarieteData
  grainesParPlant: number
  /** Besoin en grammes d'un semis direct dosé à la surface, sinon null. */
  besoinDirectG: number | null
  quantitePlants: number | null
  /** Clé du repli graines/g quand la variété n'en a pas. */
  especeNom?: string | null
}

export function verifierStock({
  variete,
  grainesParPlant,
  besoinDirectG,
  quantitePlants,
  especeNom,
}: EntreeVerificationStock): VerificationStock | null {
  const stockGraines = variete.userStockGraines ?? 0
  const stockPlants = variete.userStockPlants ?? 0
  const nbGraines = variete.userStockNbGraines ?? 0
  const compteSansPoids = stockGraines <= 0 && nbGraines > 0

  if (besoinDirectG !== null && compteSansPoids) {
    const { grammes, source } = stockSemencesEffectifG({
      stockNbGraines: nbGraines,
      nbGrainesG: grainesParGrammeRetenues(variete.nbGrainesG, especeNom ?? variete.especeId),
    })
    return source === "estime"
      ? {
          suffisant: grammes + 1e-9 >= besoinDirectG,
          stockActuel: grammes,
          besoin: besoinDirectG,
          unite: "g",
          nbGrainesEstime: nbGraines,
        }
      : { suffisant: false, stockActuel: nbGraines, besoin: besoinDirectG, unite: "poids-non-converti" }
  }

  if (besoinDirectG !== null) {
    return {
      suffisant: stockGraines + 1e-9 >= besoinDirectG,
      stockActuel: stockGraines,
      besoin: besoinDirectG,
      unite: "g",
    }
  }

  // Sans rangs ni espacement, le besoin en plants n'est pas connu : rien à comparer.
  if (quantitePlants == null) return null

  // Sans poids, le besoin en graines (une par plant à défaut de dose connue) se
  // compare au nombre de graines, sauf si des plants couvrent la conduite.
  if (compteSansPoids && (grainesParPlant > 0 || stockPlants <= 0)) {
    const besoin = quantitePlants * (grainesParPlant > 0 ? grainesParPlant : 1)
    return { suffisant: nbGraines >= besoin, stockActuel: nbGraines, besoin, unite: "graines" }
  }

  // Mode plants: pas de graines/g defini, ou stock plants > 0 et pas de graines
  const modeGraines = grainesParPlant > 0 && stockGraines > 0

  if (modeGraines) {
    // Le stock est en GRAMMES, le besoin en NOMBRE DE GRAINES : les comparer
    // directement annonçait « Stock actuel: 40g - Besoin estime: 1600g » pour
    // 800 plants à 2 graines, soit un manque imaginaire (1 600 graines de chou
    // à 300 graines/g pèsent 5,3 g). On convertit quand la variété donne son
    // nombre de graines par gramme ; sinon on compte en graines et on le dit,
    // plutôt que d'afficher une unité fausse.
    const grainesNecessaires = quantitePlants * grainesParPlant
    const grainesParGramme = variete.nbGrainesG ?? null
    if (grainesParGramme && grainesParGramme > 0) {
      const besoin = grainesNecessaires / grainesParGramme
      return { suffisant: stockGraines >= besoin, stockActuel: stockGraines, besoin, unite: "g" }
    }
    return {
      suffisant: false,
      stockActuel: stockGraines,
      besoin: grainesNecessaires,
      unite: "graines-non-converti",
    }
  }

  if (stockPlants > 0 || stockGraines === 0) {
    // Verif en nombre de plants/caieux/bulbes
    return {
      suffisant: stockPlants >= quantitePlants,
      stockActuel: stockPlants,
      besoin: quantitePlants,
      unite: "plants",
    }
  }

  // Repli sans graines/plant connu : une graine par plant, donc un NOMBRE de
  // graines — pas des grammes.
  const grainesParGramme = variete.nbGrainesG ?? null
  return grainesParGramme && grainesParGramme > 0
    ? {
        suffisant: stockGraines >= quantitePlants / grainesParGramme,
        stockActuel: stockGraines,
        besoin: quantitePlants / grainesParGramme,
        unite: "g",
      }
    : {
        suffisant: false,
        stockActuel: stockGraines,
        besoin: quantitePlants,
        unite: "graines-non-converti",
      }
}
