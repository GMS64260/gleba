import { useEffect, useState } from "react"
import type { Arbre3D, Culture3D } from "./types"

const dossier = "/dl/plan-3d/modeles/"
type Stade = [fichier: string, diametre: number, hauteur: number]
interface Fiche {
  espece: string
  groupe: string
  base: string | null
  variete: string | null
  partage?: boolean
  recolte?: [semaine: number, duree: number | null]
  stades: Record<string, Stade>
}
interface Famille {
  commune: Fiche
  varietes: Map<string, Fiche>
}
export type Catalogue3D = Map<string, Famille>

function cle(groupe: string, espece: string) {
  if (groupe === "bocage" || groupe === "foret") return groupe + "/" + espece
  return espece
}

/** Le fichier d'index n'envoie aucune donnée de compte au serveur de modèles.
 * Les identifiants des variétés ne sont résolus qu'au sein de leur espèce. */
export function indexer(fiches: Record<string, Fiche>): Catalogue3D {
  const catalogue: Catalogue3D = new Map()
  for (const f of Object.values(fiches)) {
    if (!f?.espece || f.base || !f.stades) continue
    catalogue.set(cle(f.groupe, f.espece), { commune: f, varietes: new Map() })
  }
  for (const f of Object.values(fiches)) {
    if (!f?.base || !f.variete || !f.stades || !Object.hasOwn(fiches, f.base)) continue
    const base = fiches[f.base]
    if (base?.espece === f.espece && !base.base && base.groupe === f.groupe) {
      catalogue.get(cle(f.groupe, f.espece))?.varietes.set(f.variete, f)
    }
  }
  return catalogue
}

export function useCatalogue3D(actif: boolean) {
  const [catalogue, definir] = useState<Catalogue3D>()
  useEffect(() => {
    if (!actif) return
    const ctrl = new AbortController()
    fetch(dossier + "catalogue.json", { signal: ctrl.signal, credentials: "omit" })
      .then(async r => r.ok ? indexer(await r.json()) : undefined)
      .then(c => { if (!ctrl.signal.aborted) definir(c) })
      .catch(() => { /* Le jardin procédural reste utilisable sans le catalogue. */ })
    return () => ctrl.abort()
  }, [actif])
  return actif ? catalogue : undefined
}

export function varietes3D(catalogue: Catalogue3D | undefined, id: string) {
  return [...(catalogue?.get(id)?.varietes.keys() ?? [])].sort((a, b) => a.localeCompare(b, "fr"))
}

export function periodeVariete3D(catalogue: Catalogue3D | undefined, especeId?: string | null, varieteId?: string | null) {
  if (!especeId || !varieteId) return
  const periode = catalogue?.get(especeId)?.varietes.get(varieteId)?.recolte
  if (!periode || !Number.isInteger(periode[0]) || periode[0] < 1 || periode[0] > 53) return
  return { nom: varieteId, semaineRecolte: periode[0], dureeRecolte: periode[1] }
}

function chercher(f: Famille, variete: string | null | undefined, ...stades: string[]) {
  const propre = variete ? f.varietes.get(variete) : undefined
  for (const stade of stades) {
    const ligne = propre?.stades[stade] ?? f.commune.stades[stade]
    if (!Array.isArray(ligne)) continue
    const [fichier, diametre] = ligne
    if (typeof fichier === "string" && /^[0-9a-f]{24}\.glb$/.test(fichier) && Number.isFinite(diametre) && diametre > 0) {
      return { url: dossier + fichier, diametre }
    }
  }
}

export function modeleCulture(catalogue: Catalogue3D | undefined, c: Culture3D, t = c.croissance, variation = 0) {
  const f = catalogue?.get(c.espece.id ?? "")
  if (!f || !Number.isFinite(t) || t < 0.035) return
  // Les mélanges comportent plusieurs couleurs ou ports au même stade.
  const fiche = f.varietes.get(c.varieteId ?? "") ?? f.commune
  const nuances = Object.hasOwn(fiche.stades, "adulte-orange")
    ? ["orange", "rose", "violet"] : ["", "vert", "pourpre"]
  const nuance = nuances[variation % nuances.length]
  const choisir = (...noms: string[]) => chercher(f, c.varieteId,
    ...noms.flatMap(n => nuance ? [n + "-" + nuance, n] : [n]))?.url
  if (t < 0.12) return choisir("levee", "pousse", "reprise", "jeune")
  if (t < 0.28) return choisir("turion", "jeune", "vegetatif")
  if (t < 0.43) return choisir("vegetatif", "feuilles", "jeune")
  if (t < 0.58) return choisir("floraison", "hampe", "vegetatif", "feuilles", "jeune")
  if (t < 0.84) return choisir("fruit-vert", "nouaison", "grossissement", "formation", "vegetatif", "feuilles")
  // Chez l’ail ou le maïs, le plant adulte précède le modèle de récolte.
  return t >= 0.96 ? choisir("maturite", "adulte") : choisir("adulte", "maturite")
}

const cycle = [
  ["repos", "feuillage", "feuilles", "vegetatif"],
  ["bourgeons", "debourrement", "pousse", "repos", "feuillage", "vegetatif"],
  ["floraison", "jeunes_feuilles", "feuillage", "vegetatif"],
  ["jeunes_feuilles", "feuilles", "ete", "feuillage", "vegetatif"],
  ["formation", "nouaison", "fruit-vert"],
  ["maturite", "adulte"],
  ["automne", "feuillage", "feuilles", "vegetatif"],
]

export function modeleArbre(catalogue: Catalogue3D | undefined, a: Arbre3D, saison: number, espece: string) {
  if (!catalogue) return
  const id = a.especeId || a.espece?.trim()
  if (!id) return
  const groupe = a.type === "forestier" ? "foret/" : a.type === "haie" ? "bocage/" : ""
  // Les anciennes essences forestières sont des libellés libres.
  const nom = a.especeId ? id : id.charAt(0).toLocaleUpperCase("fr") + id.slice(1)
  const f = catalogue.get(groupe + nom) ?? catalogue.get(nom)
  if (!f || f.commune.groupe === "legume") return
  const persistant = !f.commune.stades.repos && !f.commune.stades.automne
  const variete = a.variete && f.varietes.has(a.variete) ? a.variete : a.periodeRecolteVariete?.nom
  const choisir = (...noms: string[]) => chercher(f, variete, ...noms)
  const adulte = choisir("maturite", "adulte", "formation", "feuillage", "feuilles", "vegetatif")
  if (!adulte) return
  // Après la récolte et sur les sujets non productifs, ne pas charger de fruits.
  const fruit = saison === 4 || saison === 5
  const apres = !espece && ["fruitier", "petit_fruit", "liane"].includes(a.type)
  const sansFruit = fruit && (apres || a.productif === false) && ["arbre_fruitier", "petit_fruit", "liane"].includes(f.commune.groupe)
  const noms = sansFruit ? ["feuillage", "feuilles", "jeunes_feuilles", "vegetatif"] : cycle[saison]
  if (!noms) return
  // Certains persistants ont un modèle « adulte » sans fruits distinct de « maturite ».
  const adulteSansFruit = f.commune.stades.maturite || !sansFruit ? "adulte" : "jeune"
  const stade = choisir(...noms) ?? (persistant
    ? choisir("feuillage", "feuilles", "vegetatif", adulteSansFruit, "croissance")
    : undefined)
  if (!stade) return
  return { ...stade, diametreAdulte: adulte.diametre }
}
