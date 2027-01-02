/**
 * Colonnes du fichier des semences nécessaires. Une colonne ne porte qu'une
 * unité, nommée dans son titre : les graines d'un plant à repiquer se lisaient
 * sous « Caïeux nec. », avec zéro dans les colonnes en grammes. Une case vide
 * dit que la ligne ne se compte pas dans cette unité.
 */
import type { SourceStockSemences } from "@/lib/semences/stock-effectif"
import { uneDecimale } from "../export-csv"
import { selonMarge, type QuantitesSemences } from "./besoin-unites"
import { arrondirGrammes } from "@/lib/semences/grammes"

export type OngletSemences = "graines" | "plants" | "bulbilles"

export interface LigneSemences extends QuantitesSemences {
  especeId: string
  especeNom?: string
  varieteId: string | null
  varieteNom?: string | null
  mode: string
  surfaceTotale: number
  nbPlants: number
  stockActuel: number
  stockSource?: SourceStockSemences
  stockNbGraines?: number | null
  stockPlants: number
}

type Colonne<L> = [titre: string, valeur: (ligne: L) => string | number | null | undefined]

const ORIGINE_POIDS: Record<SourceStockSemences, string> = {
  mesure: "mesuré",
  estime: "estimé d'après les graines comptées",
  non_convertible: "inconnu, graines par gramme manquantes",
  aucune: "",
}

export function lignesCsvSemences<L extends LigneSemences>(
  onglet: OngletSemences,
  lignes: readonly L[],
  appliquerMarge: boolean,
  libelles: { mode: (ligne: L) => string; statut: (ligne: L) => string },
) {
  const besoin = (unite: string) => `Besoin (${unite}), ${appliquerMarge ? "marge comprise" : "sans marge"}`
  // Ce que les semis déjà faits laissent à semer, et ce qu'ils ont pris au stock depuis son comptage :
  // « À commander » est ce reste, moins ce qu'il y a encore en stock.
  const reste = (unite: string, geste = "semer") => `Reste à ${geste} (${unite})`
  const q = (ligne: L) => selonMarge(ligne, appliquerMarge)
  const enGrammes = (ligne: L) => ligne.grainesNecessaires > 0
  /** Compté à la pièce, faute de grammes : plants d'un semis direct dosé en plants/m². */
  const aLaPiece = (ligne: L) => !enGrammes(ligne) && ligne.besoinCaieux > 0
  const poids: Colonne<L>[] = [
    [besoin("g"), (b) => (enGrammes(b) ? arrondirGrammes(q(b).grammes, "dessus") : "")],
    [reste("g"), (b) => (enGrammes(b) ? arrondirGrammes(q(b).reste.grammes, "dessus") : "")],
    ["Stock (g)", (b) => (b.stockActuel > 0 ? arrondirGrammes(b.stockActuel, "proche") : b.stockSource === "non_convertible" ? "" : 0)],
    ["Stock déjà semé (g)", (b) => arrondirGrammes(q(b).pris.grammes, "proche")],
    ["Origine du poids en stock", (b) => ORIGINE_POIDS[b.stockSource ?? "aucune"]],
    ["À commander (g)", (b) => (enGrammes(b) ? arrondirGrammes(q(b).grammesACommander, "dessus") : "")],
  ]
  const parOnglet: Record<OngletSemences, Colonne<L>[]> = {
    graines: [
      ...poids,
      ["Graines comptées en stock", (b) => b.stockNbGraines],
      [besoin("plants"), (b) => (aLaPiece(b) ? q(b).unites : "")],
      [reste("plants", "planter"), (b) => (aLaPiece(b) ? q(b).reste.unites : "")],
      ["Plants en stock", (b) => b.stockPlants],
      ["Stock déjà planté (plants)", (b) => (aLaPiece(b) ? q(b).pris.unites : "")],
      ["À commander (plants)", (b) => (aLaPiece(b) ? q(b).unitesACommander : "")],
    ],
    plants: [
      [besoin("graines"), (b) => q(b).graines],
      [reste("graines"), (b) => q(b).reste.graines],
      ["Graines comptées en stock", (b) => b.stockNbGraines],
      ["Stock déjà semé (graines)", (b) => (enGrammes(b) ? q(b).pris.graines : q(b).pris.unites)],
      ["À commander (graines)", (b) => q(b).grainesACommander],
      ...poids,
      ["Plants en stock", (b) => b.stockPlants],
    ],
    bulbilles: [
      [besoin("bulbilles, caïeux ou tubercules"), (b) => q(b).unites],
      [reste("bulbilles, caïeux ou tubercules", "planter"), (b) => q(b).reste.unites],
      ["Stock (bulbilles, caïeux ou tubercules)", (b) => b.stockPlants],
      ["Stock déjà planté (bulbilles, caïeux ou tubercules)", (b) => q(b).pris.unites],
      ["À commander (bulbilles, caïeux ou tubercules)", (b) => q(b).unitesACommander],
    ],
  }
  const colonnes: Colonne<L>[] = [
    ["Espèce", (b) => b.especeNom ?? b.especeId],
    ["Variété", (b) => b.varieteNom ?? b.varieteId],
    ["Mode", libelles.mode],
    ["Surface (m²)", (b) => uneDecimale(b.surfaceTotale)],
    ["Nb plants", (b) => b.nbPlants],
    ...parOnglet[onglet],
    ["Statut", libelles.statut],
  ]
  return [colonnes.map(([titre]) => titre), ...lignes.map((ligne) => colonnes.map(([, valeur]) => valeur(ligne) ?? ""))]
}
