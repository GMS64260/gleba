/**
 * Graines manquantes pour le semis en cours de saisie. Aucun calcul propre :
 * `calculerBesoin`, sans la marge (besoin brut) puis avec celle de l'espèce.
 */
import { calculerBesoin, doseDeSemis, grainesParGrammeRetenues, modeDeSemisRetenu, type BesoinSemenceInput } from "./calcul"
import { stockSemencesEffectifG } from "./stock-effectif"

export interface EntreeManqueSemis {
  espece: {
    nom?: string | null
    modeSemis?: string | null
    doseSemis?: number | null
    uniteDose?: string | null
    margeSecuritePct?: number | null
    tauxGermination?: number | null
  }
  itp?: { doseSemis?: number | null; nbGrainesPlant?: number | null } | null
  variete: {
    userStockGraines?: number | null
    userStockNbGraines?: number | null
    userStockPlants?: number | null
    nbGrainesG?: number | null
  }
  surfaceM2: number
  nbPlants: number | null
  semisPrevu: boolean
  plantationPrevue: boolean
}

export interface StockSaisi {
  graines?: number
  grammes?: number
}

export type ManqueSemis =
  | { niveau: "couvert" }
  | { niveau: "non_verifiable"; stock: StockSaisi }
  | {
      niveau: "rouge" | "ambre"
      unite: "graines" | "g"
      manque: number
      besoinBrut: number
      /** Besoin avec la marge de germination. */
      besoin: number
      stock: StockSaisi
      /** Comparaison passée par les graines par gramme. */
      estime: boolean
      margePct: number
      tauxGermination: number | null
      /** Semis direct : de quoi dire les grammes en graines à l'affichage. */
      grainesParGramme?: number | null
    }

/** `null` : le besoin ne se compte ni en graines ni en grammes de semences. */
export function manqueSemis(e: EntreeManqueSemis): ManqueSemis | null {
  const { espece, variete } = e
  const { mode } = modeDeSemisRetenu(espece.modeSemis, e.plantationPrevue)
  if (mode !== "graine_directe" && mode !== "plant_repique") return null
  const repique = mode === "plant_repique"
  const nb = variete.userStockNbGraines ?? 0
  const poids = variete.userStockGraines ?? 0
  if (repique) {
    if (!e.semisPrevu || e.nbPlants == null) return null
    // Des plants prêts et aucune graine : rien à semer.
    if ((variete.userStockPlants ?? 0) > 0 && nb <= 0 && poids <= 0) return null
  }

  const gpg = grainesParGrammeRetenues(variete.nbGrainesG, espece.nom)
  const effectif = stockSemencesEffectifG({ stockGraines: poids, stockNbGraines: nb, nbGrainesG: gpg })
  const { dose, uniteDose } = doseDeSemis({ ...espece, modeSemis: mode }, e.itp)
  const entree: BesoinSemenceInput = {
    mode,
    surfaceM2: e.surfaceM2,
    nbPlants: e.nbPlants ?? 0,
    doseGParM2: dose,
    uniteDose,
    grainesParGramme: gpg,
    stockGrammes: effectif.grammes,
    grainesComptees: effectif.source === "mesure" ? null : nb,
    stockUnites: repique ? nb : 0,
  }
  const brut = calculerBesoin({ ...entree, margeSecuritePct: 0 })
  const avecMarge = calculerBesoin({ ...entree, margeSecuritePct: espece.margeSecuritePct })

  const unite = repique ? "graines" : "g"
  const besoinBrut = repique ? brut.besoinGraines : brut.besoinGrammes
  if (!besoinBrut) return null

  // Sans graines par gramme, un plant à repiquer se compare aux graines comptées.
  const poidsCompare = effectif.source === "mesure" && (!repique || !!gpg || nb <= 0)
  const stock: StockSaisi =
    poidsCompare ? { grammes: effectif.grammes }
    : repique ? { graines: nb }
    : effectif.source === "estime" ? { grammes: effectif.grammes, graines: nb }
    : effectif.source === "non_convertible" ? { graines: nb }
    : { grammes: 0 }
  const nonVerifiable = repique
    ? !gpg && effectif.source === "mesure" && nb <= 0
    : effectif.source === "non_convertible"
  if (nonVerifiable) return { niveau: "non_verifiable", stock }

  const manqueDe = (b: typeof brut) => (repique ? b.manqueGraines ?? 0 : b.manqueGrammes)
  const niveau = manqueDe(brut) > 0 ? "rouge" : manqueDe(avecMarge) > 0 ? "ambre" : null
  if (!niveau) return { niveau: "couvert" }
  return {
    niveau,
    unite,
    manque: manqueDe(niveau === "rouge" ? brut : avecMarge),
    besoinBrut,
    besoin: (repique ? avecMarge.besoinGraines : avecMarge.besoinGrammes) ?? besoinBrut,
    stock,
    estime: effectif.source === (repique ? "mesure" : "estime"),
    margePct: avecMarge.margeSecuritePct,
    tauxGermination: espece.tauxGermination ?? null,
    grainesParGramme: repique ? null : gpg,
  }
}
