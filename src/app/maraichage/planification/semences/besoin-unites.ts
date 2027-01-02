/**
 * Besoin de semences exprimé en UNITÉS dans les onglets « Graines » et
 * « Plants à produire ».
 *
 * Deux conduites ne se comptent pas en grammes (cf. `calculerBesoin`) :
 *  - semis direct dosé en plants/m² : des plants à acheter ;
 *  - plant repiqué en graines/godet sans graines/gramme connu : des graines.
 * Le calcul rend alors 0 g et un nombre d'unités. Ces onglets n'affichaient que
 * les grammes : « 0 g » nécessaire, « — » à commander, statut « Manquant ».
 */
import type { BesoinSemence, ResteASemer } from "@/lib/planification"
import { formatGrammes } from "@/lib/semences/grammes"

export interface BesoinEnUnites {
  quantite: number
  aCommander: number
  /** Libellé accordé de l'unité comptée (« graines », « plants »). */
  unite: (nombre: number) => string
}

const accord = (singulier: string) => (nombre: number) => (Math.abs(nombre) < 2 ? singulier : `${singulier}s`)

export function besoinEnUnites(b: {
  mode: string
  grainesNecessaires: number
  besoinCaieux: number
  caieuxACommander: number
  besoinCaieuxSansMarge?: number
  caieuxACommanderSansMarge?: number
}, appliquerMarge = true): BesoinEnUnites | null {
  if (b.grainesNecessaires > 0 || b.besoinCaieux <= 0) return null
  if (b.mode !== "graine_directe" && b.mode !== "plant_repique") return null
  return {
    quantite: appliquerMarge ? b.besoinCaieux : b.besoinCaieuxSansMarge ?? b.besoinCaieux,
    aCommander: appliquerMarge ? b.caieuxACommander : b.caieuxACommanderSansMarge ?? b.caieuxACommander,
    unite: accord(b.mode === "plant_repique" ? "graine" : "plant"),
  }
}

/** « 132 graines », « 1 plant » : texte d'une quantité comptée en unités. */
export function formatUnites(nombre: number, besoin: BesoinEnUnites): string {
  return `${nombre.toLocaleString("fr-FR")} ${besoin.unite(nombre)}`
}

export const formatGraines = (nombre: number) => `${nombre.toLocaleString("fr-FR")} ${accord("graine")(nombre)}`
export const formatPlants = (nombre: number) => `${nombre.toLocaleString("fr-FR")} ${accord("plant")(nombre)}`

/** Quantités d'une ligne que le serveur calcule avec et sans la marge de sécurité. */
export interface QuantitesSemences<Statut extends string = string> {
  grainesNecessaires: number
  grainesNecessairesSansMarge: number
  aCommander: number
  aCommanderSansMarge: number
  besoinCaieux: number
  besoinCaieuxSansMarge: number
  caieuxACommander: number
  caieuxACommanderSansMarge: number
  besoinGraines: number | null
  besoinGrainesSansMarge: number | null
  grainesACommander: number | null
  grainesACommanderSansMarge: number | null
  statut: Statut
  statutSansMarge: Statut
  /** Une partie des cultures est semée ou plantée : ce qui reste à faire, seul opposé au stock. */
  reste?: ResteASemer
  /** Part du stock affiché déjà semée ou plantée depuis son comptage. */
  stockDejaSeme?: BesoinSemence["stockDejaSeme"]
}

/**
 * Les quantités à montrer selon le réglage « Marge sécurité » : tableau, cartes
 * et fichier lisent celles-ci. L'écran retirait la marge lui-même, en grammes
 * seulement : un besoin compté en graines gardait ses 15 %.
 */
export function selonMarge<S extends string>(b: QuantitesSemences<S>, appliquerMarge: boolean) {
  return { ...quantitesSelonMarge(b, appliquerMarge), reste: resteSelonMarge(b, appliquerMarge), pris: prisSelonMarge(b, appliquerMarge) ?? { grammes: 0, graines: 0, unites: 0 } }
}

const prisSelonMarge = (b: QuantitesSemences, appliquerMarge: boolean) =>
  appliquerMarge ? b.stockDejaSeme?.avecMarge : b.stockDejaSeme?.sansMarge

/** Ce qui reste à semer : le besoin entier tant que rien n'est fait. */
function resteSelonMarge(b: QuantitesSemences, appliquerMarge: boolean) {
  if (b.reste) return appliquerMarge ? b.reste.avecMarge : b.reste.sansMarge
  const { grammes, graines, unites } = quantitesSelonMarge(b, appliquerMarge)
  return { grammes, graines, unites }
}

/**
 * « déjà en culture », « reste 29 graines à semer » : sous le besoin de la saison,
 * de quoi comprendre pourquoi la commande ne le couvre pas (QA-185).
 */
export function mentionReste(b: QuantitesSemences & { mode: string }, appliquerMarge: boolean): string | null {
  if (!b.reste) return null
  if (b.reste.cultures === 0) return "déjà en culture"
  const { grammes, graines, unites } = resteSelonMarge(b, appliquerMarge)
  if (graines) return `reste ${formatGraines(graines)} à semer`
  if (grammes > 0) return `reste ${formatGrammes(grammes)} à semer`
  if (unites > 0) return b.mode === "bulbe_caieu" ? `reste ${unites.toLocaleString("fr-FR")} à planter` : `reste ${formatPlants(unites)} à planter`
  return "en partie en culture"
}

/** « dont 58 graines déjà semées » : part du stock affiché que les semis faits depuis son comptage ont prise. */
export function mentionStockPris(b: QuantitesSemences & { mode: string }, appliquerMarge: boolean): string | null {
  const pris = prisSelonMarge(b, appliquerMarge)
  if (!pris) return null
  const unites = besoinEnUnites(b, appliquerMarge)
  if (b.mode === "bulbe_caieu") return pris.unites > 0 ? `dont ${pris.unites.toLocaleString("fr-FR")} déjà ${pris.unites < 2 ? "planté" : "plantés"}` : null
  const graines = pris.graines || (unites && b.mode === "plant_repique" ? pris.unites : 0)
  // Ce qui a été semé n'est pas compté : il est déduit du besoin, avec sa marge.
  const marge = appliquerMarge && JSON.stringify(b.stockDejaSeme!.avecMarge) !== JSON.stringify(b.stockDejaSeme!.sansMarge) ? ", marge comprise" : ""
  if (graines) return `dont ${formatGraines(graines)} déjà ${graines < 2 ? "semée" : "semées"}${marge}`
  if (unites) return pris.unites > 0 ? `dont ${formatPlants(pris.unites)} déjà en place` : null
  return pris.grammes > 0 ? `dont ${formatGrammes(pris.grammes)} déjà semés${marge}` : null
}

function quantitesSelonMarge<S extends string>(b: QuantitesSemences<S>, appliquerMarge: boolean) {
  return appliquerMarge
    ? { grammes: b.grainesNecessaires, grammesACommander: b.aCommander, graines: b.besoinGraines, grainesACommander: b.grainesACommander, unites: b.besoinCaieux, unitesACommander: b.caieuxACommander, statut: b.statut }
    : { grammes: b.grainesNecessairesSansMarge, grammesACommander: b.aCommanderSansMarge, graines: b.besoinGrainesSansMarge, grainesACommander: b.grainesACommanderSansMarge, unites: b.besoinCaieuxSansMarge, unitesACommander: b.caieuxACommanderSansMarge, statut: b.statutSansMarge }
}
