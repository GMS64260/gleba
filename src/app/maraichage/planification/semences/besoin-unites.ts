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
}

/**
 * Les quantités à montrer selon le réglage « Marge sécurité » : tableau, cartes
 * et fichier lisent celles-ci. L'écran retirait la marge lui-même, en grammes
 * seulement : un besoin compté en graines gardait ses 15 %.
 */
export function selonMarge<S extends string>(b: QuantitesSemences<S>, appliquerMarge: boolean) {
  return appliquerMarge
    ? { grammes: b.grainesNecessaires, grammesACommander: b.aCommander, graines: b.besoinGraines, grainesACommander: b.grainesACommander, unites: b.besoinCaieux, unitesACommander: b.caieuxACommander, statut: b.statut }
    : { grammes: b.grainesNecessairesSansMarge, grammesACommander: b.aCommanderSansMarge, graines: b.besoinGrainesSansMarge, grainesACommander: b.grainesACommanderSansMarge, unites: b.besoinCaieuxSansMarge, unitesACommander: b.caieuxACommanderSansMarge, statut: b.statutSansMarge }
}

/**
 * Grammes d'une colonne du CSV (D352). Une petite série (0,02 g de poireau)
 * s'écrivait « 0.0 » à une décimale : le fichier annonçait un besoin nul
 * pour une ligne pourtant « à commander ». Sous 0,1 g, la valeur garde ses
 * milligrammes, arrondie au-dessus pour ne jamais retomber à zéro.
 */
export function grammesCsv(v: number): number {
  if (v > 0 && v < 0.1) return Math.ceil(v * 1000) / 1000
  return Number(v.toFixed(1))
}
