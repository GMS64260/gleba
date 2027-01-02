import { useEffect, useState } from "react"
import { portCulture } from "./gltf-map"
import { saisonArbre } from "./saisons"
import type { Arbre3D, Culture3D } from "./types"

/** Dossier servi des modèles de plantes ; ceux des animaux ont le leur (`animaux/catalogue.ts`). */
const PLANTES = "/dl/plan-3d/modeles/"
type Stade = [fichier: string, diametre: number, hauteur: number, loin?: string]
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

/** Sans aucune fiche, tout le jardin se dessine en formes locales. */
const VIDE: Catalogue3D = new Map()
/** Une coupure passagère ne doit pas priver la visite de ses modèles (ms avant chaque nouvel essai). */
const REPRISES = [1500, 4000]

/**
 * L'index d'un dossier de modèles, lu par `lire` : `undefined` tant qu'il est attendu,
 * `vide` s'il n'est pas demandé ou ne vient pas. `lire` et `vide` ne changent jamais.
 */
export function useIndex3D<T>(dossier: string, actif: boolean, lire: (json: never) => T, vide: T): T | undefined {
  const [index, definir] = useState<T>()
  useEffect(() => {
    if (!actif) return
    const ctrl = new AbortController()
    let minuterie: ReturnType<typeof setTimeout> | undefined
    const charger = (essai: number) => {
      fetch(dossier + "catalogue.json", { signal: ctrl.signal, credentials: "omit" })
        .then(async r => {
          if (!r.ok) throw new Error("Catalogue 3D indisponible")
          return lire(await r.json() as never)
        })
        .then(c => { if (!ctrl.signal.aborted) definir(() => c) }, () => {
          if (ctrl.signal.aborted) return
          if (essai < REPRISES.length) minuterie = setTimeout(charger, REPRISES[essai], essai + 1)
          else definir(() => vide)
        })
    }
    charger(0)
    return () => {
      ctrl.abort()
      clearTimeout(minuterie)
    }
  }, [actif, dossier, lire, vide])
  return actif ? index : vide
}

export const useCatalogue3D = (actif: boolean) => useIndex3D(PLANTES, actif, indexer, VIDE)

export function varietes3D(catalogue: Catalogue3D | undefined, id: string) {
  return [...(catalogue?.get(id)?.varietes.keys() ?? [])].sort((a, b) => a.localeCompare(b, "fr"))
}

export function periodeVariete3D(catalogue: Catalogue3D | undefined, especeId?: string | null, varieteId?: string | null) {
  if (!especeId || !varieteId) return
  const periode = catalogue?.get(especeId)?.varietes.get(varieteId)?.recolte
  if (!periode || !Number.isInteger(periode[0]) || periode[0] < 1 || periode[0] > 53) return
  return { nom: varieteId, semaineRecolte: periode[0], dureeRecolte: periode[1] }
}

/** Ce qu'il faut pour dessiner une plante du catalogue. */
export interface Modele3D {
  /** Fichier détaillé. */
  url: string
  /** Version légère de la même plante, vue de loin. Les premiers catalogues n'en ont pas. */
  loin?: string
  /** Diamètre et hauteur (m) de la plante à ce stade, les mêmes dans les deux fichiers. */
  diametre: number
  hauteur: number
  /**
   * Diamètre (m) du modèle auquel se rapporte la taille demandée : celui du
   * stade pour une culture, celui de la pleine feuille pour un arbre, dont la
   * charpente garde ainsi son échelle en hiver.
   */
  reference: number
}

/** Un GLB essayé hors catalogue : ses dimensions se lisent dans le fichier. */
export const fichierLibre = (url: string): Modele3D => ({ url, diametre: 0, hauteur: 0, reference: 0 })

const nomFichier = /^[0-9a-f]{24}\.glb$/
export const adresse = (fichier: unknown, dossier = PLANTES) => typeof fichier === "string" && nomFichier.test(fichier) ? dossier + fichier : undefined

function chercher(f: Famille, variete: string | null | undefined, ...stades: string[]): Modele3D | undefined {
  const propre = variete ? f.varietes.get(variete) : undefined
  for (const stade of stades) {
    const ligne = propre?.stades[stade] ?? f.commune.stades[stade]
    if (!Array.isArray(ligne)) continue
    const [fichier, diametre, hauteur, loin] = ligne
    const url = adresse(fichier)
    if (url && Number.isFinite(diametre) && diametre > 0) {
      return { url, loin: adresse(loin), diametre, hauteur: hauteur > 0 ? hauteur : diametre, reference: diametre }
    }
  }
}

// ---- Espèces sans fiche ----------------------------------------------------

const motsDe = (texte: string) => texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter(m => m)
const singulier = (mot: string) => mot.length > 3 ? mot.replace(/[sx]$/, "") : mot
/** Un nom sans casse, ni accents, ni pluriel : « Orangers » et « Oranger » se confondent. */
const replier = (nom: string | null | undefined) => motsDe(nom ?? "").map(singulier).join(" ")

/** Où chercher un ligneux, après le groupe de son type : un chêne d'ornement n'a de fiche qu'en forêt. */
const GROUPES = ["", "foret/", "bocage/"]

interface Repertoire {
  /** Clé du catalogue pour chaque nom replié, précédé de son groupe. */
  noms: Map<string, string>
  /** La même, pour le seul premier mot : « foret/pin » mène au premier pin. */
  genres: Map<string, string>
}
const repertoires = new WeakMap<Catalogue3D, Repertoire>()

function repertoire(catalogue: Catalogue3D): Repertoire {
  let r = repertoires.get(catalogue)
  if (!r) {
    repertoires.set(catalogue, r = { noms: new Map(), genres: new Map() })
    for (const [id, { commune }] of catalogue) {
      const groupe = id.slice(0, id.length - commune.espece.length), nom = replier(commune.espece), genre = nom.split(" ")[0]
      if (!r.noms.has(groupe + nom)) r.noms.set(groupe + nom, id)
      if (commune.groupe !== "legume" && !r.genres.has(groupe + genre)) r.genres.set(groupe + genre, id)
    }
  }
  return r
}

/** Du nom entier à son seul premier mot : « tomate cerise jaune », « tomate cerise », « tomate ». */
function debuts(nom: string) {
  const mots = nom.split(" ")
  return mots.map((_, i) => mots.slice(0, mots.length - i).join(" ")).filter(d => d && !TROMPEURS.has(d))
}

/** Un nom saisi à la main et la plante du catalogue qui a le même port. */
const parents: Record<string, string> = {
  kiwai: "Kiwi", raisin: "Vigne", cassi: "Cassissier", groseille: "Groseillier", casseille: "Groseillier", framboise: "Framboisier",
  aronia: "Cassissier", myrtille: "Cassissier", myrtillier: "Cassissier", fraise: "Fraisier",
  mirabellier: "Prunier", quetschier: "Prunier", nectarinier: "Pêcher", brugnonier: "Pêcher", griottier: "Cerisier", bigarreautier: "Cerisier",
  kaki: "Plaqueminier", clementinier: "Mandarinier",
  palmier: "Cocotier", dattier: "Cocotier",
  cedre: "foret/Douglas", sapin: "foret/Douglas", epicea: "foret/Douglas", sequoia: "foret/Douglas", cypre: "foret/Douglas", thuya: "foret/Douglas",
}
/** Ces premiers mots ne disent rien du port : un arbre à kaki n'est pas un arbre à pain, un pois chiche ne grimpe pas. */
const TROMPEURS = new Set(["arbre", "fruit", "pois"].map(singulier))
/** Port neutre d'un ligneux dont le nom n'apprend rien. */
const parType: Record<string, string> = {
  fruitier: "Pommier", petit_fruit: "Cassissier", ornement: "Tilleul", forestier: "foret/Charme", haie: "bocage/Charme commun", liane: "Kiwi",
}
/** Port neutre d'une culture, d'après le port de sa famille botanique (`gltf-map.ts`). Le crosne est une menthe des jardins. */
const parPort: Record<string, string> = {
  poivron: "Poivron", courgette: "Courgette", carotte: "Carotte", poireau: "Poireau", haricot: "Haricot vert",
  basilic: "Crosne", chou: "Chou", laitue: "Laitue", feuilles: "Épinard", fraise: "Fraisier",
}

interface Trouvaille {
  f: Famille
  /** Une autre espèce au port voisin : ni ses fleurs ni ses fruits ne se montrent. */
  neutre: boolean
}

function ficheArbre(catalogue: Catalogue3D, a: Arbre3D): Trouvaille | undefined {
  const groupes = [...new Set([a.type === "forestier" ? "foret/" : a.type === "haie" ? "bocage/" : "", ...GROUPES])]
  const ligneux = (cles: (string | undefined)[]) => cles.map(c => c === undefined ? undefined : catalogue.get(c)).find(f => f && f.commune.groupe !== "legume")
  const exacte = (nom: string) => ligneux(groupes.map(g => g + nom))
  // Un identifiant du référentiel se lit tel quel ; seul un nom saisi à la main se devine.
  const parId = a.especeId ? exacte(a.especeId) : undefined
  if (parId) return { f: parId, neutre: false }
  const saisi = a.espece?.trim()
  if (saisi && saisi !== a.especeId) {
    const { noms, genres } = repertoire(catalogue), nom = replier(saisi), genre = nom.split(" ")[0]
    const meme = exacte(saisi) ?? ligneux(groupes.map(g => noms.get(g + nom)))
    if (meme) return { f: meme, neutre: false }
    const proche = ligneux([
      Object.hasOwn(parents, genre) ? parents[genre] : undefined,
      ...debuts(nom).flatMap(d => groupes.map(g => noms.get(g + d))),
      ...(TROMPEURS.has(genre) ? [] : groupes.map(g => genres.get(g + genre))),
    ])
    if (proche) return { f: proche, neutre: true }
  }
  const neutre = Object.hasOwn(parType, a.type) ? catalogue.get(parType[a.type]) : undefined
  return neutre && { f: neutre, neutre: true }
}

/** L'arbre sous le nom de sa fiche, pour que sa saison et ses variétés se retrouvent aussi. */
export function nommerArbre(catalogue: Catalogue3D | undefined, a: Arbre3D): Arbre3D {
  const trouvee = catalogue && ficheArbre(catalogue, a)
  if (!trouvee || trouvee.neutre) return a
  const { espece } = trouvee.f.commune
  return espece === (a.especeId || a.espece) ? a : { ...a, especeId: null, espece }
}

function ficheCulture(catalogue: Catalogue3D, c: Culture3D): Trouvaille | undefined {
  const { id = "", nom } = c.espece
  const exacte = catalogue.get(id)
  if (exacte) return { f: exacte, neutre: false }
  const { noms } = repertoire(catalogue)
  if (nom && nom !== id) {
    // Espèce créée par un membre : son identifiant est un code, son nom est saisi à la main.
    const replie = replier(nom), meme = catalogue.get(noms.get(replie) ?? "")
    if (meme) return { f: meme, neutre: false }
    const proche = debuts(replie).map(d => catalogue.get(noms.get(d) ?? "")).find(f => f?.commune.groupe === "legume")
    if (proche) return { f: proche, neutre: true }
  }
  const { modele } = portCulture(c)
  const neutre = Object.hasOwn(parPort, modele) ? catalogue.get(parPort[modele]) : undefined
  return neutre && { f: neutre, neutre: true }
}

// ---- Stades ----------------------------------------------------------------

/** Étapes d'une culture : fin de l'étape, puis ses noms du plus particulier au plus général. */
const etapes: [fin: number, ...noms: string[]][] = [
  [0.08, "levee", "pousse", "reprise"],
  [0.17, "plantule"],
  [0.28, "turion", "jeune"],
  [0.36, "vegetatif", "feuilles"],
  [0.43, "croissance"],
  [0.58, "floraison", "hampe"],
  [0.71, "nouaison"],
  [0.84, "fruit-vert", "grossissement", "formation"],
  [0.96, "adulte"],
  [Infinity, "maturite"],
]

/**
 * Noms de stades du plus proche au plus lointain de `t`. Une plante peut garder
 * un moment son allure passée : un stade à venir, qui montrerait des fleurs ou
 * des fruits avant l'heure, compte double.
 */
function parProximite(t: number): string[] {
  return etapes.map(([fin, ...noms], i) => {
    const debut = i ? etapes[i - 1][0] : 0
    // Le jour où une étape finit, la suivante a commencé.
    return { noms, ecart: t >= fin ? t - fin + 1e-6 : Math.max(0, 2 * (debut - t)) }
  }).sort((a, b) => a.ecart - b.ecart).flatMap(e => e.noms)
}

/** Avant les fleurs, toutes les plantes d'une famille se ressemblent. */
const sansFleur = new Set(etapes.filter(([fin]) => fin <= 0.43).flatMap(([, ...noms]) => noms))

export function modeleCulture(catalogue: Catalogue3D | undefined, c: Culture3D, t = c.croissance, variation = 0): Modele3D | undefined {
  if (!catalogue || !Number.isFinite(t) || t < 0.035) return
  const trouvee = ficheCulture(catalogue, c)
  if (!trouvee) return
  const { f, neutre } = trouvee
  if (neutre) return chercher(f, null, ...parProximite(Math.min(t, 0.42)).filter(n => sansFleur.has(n)))
  // Les mélanges comportent plusieurs couleurs ou ports au même stade.
  const fiche = f.varietes.get(c.varieteId ?? "") ?? f.commune
  const nuances = Object.hasOwn(fiche.stades, "adulte-orange")
    ? ["orange", "rose", "violet"] : ["", "vert", "pourpre"]
  const nuance = nuances[variation % nuances.length]
  return chercher(f, c.varieteId, ...parProximite(t).flatMap(n => nuance ? [n + "-" + nuance, n] : [n]))
}

/** Le milieu de chaque étape : la plante y a exactement la taille du modèle. */
const milieux = etapes.map(([fin], i) => ((i ? etapes[i - 1][0] : 0.035) + Math.min(fin, 1)) / 2)

const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * Diamètre (m) auquel dessiner une culture, d'après les tailles réelles du
 * catalogue. `empreinte` est l'étalement du plan : il dit la place d'un pied
 * sur le rang, pas la longueur de ses feuilles. Une carotte semée tous les cinq
 * centimètres garde ses fanes de quarante. D'une étape à l'autre, tiges,
 * feuilles et tuteurs gardent leur taille ; seul le passage est adouci.
 */
export function diametreCulture(catalogue: Catalogue3D | undefined, c: Culture3D, t: number, empreinte: number, variation = 0): number | undefined {
  // Avant la première étape et après la dernière, il n'y a pas de voisin : l'instant manque.
  const a = (instant?: number) => instant === undefined ? undefined : modeleCulture(catalogue, c, instant, variation)?.diametre
  const ici = a(t), adulte = a(0.9)
  if (!ici || !adulte) return
  // Le port d'une autre espèce n'a pas de taille à lui : la place prévue au plan compte davantage.
  const [petit, grand] = catalogue && ficheCulture(catalogue, c)?.neutre ? [0.6, 1.8] : [0.85, 1.25]
  const i = milieux.findIndex(m => m >= t)
  const avant = a(milieux[i - 1]), apres = a(milieux[i])
  const voulu = avant && apres ? avant * (apres / avant) ** ((t - milieux[i - 1]) / (milieux[i] - milieux[i - 1])) : ici
  return ici * borner(voulu / ici, 0.85, 1.18) * borner(empreinte / adulte, petit, grand)
}

/** Versions légères des stades qui encadrent `t`, à charger d'avance pour la frise. */
export function stadesVoisins(catalogue: Catalogue3D | undefined, c: Culture3D, t = c.croissance, variation = 0): string[] {
  const ici = modeleCulture(catalogue, c, t, variation)
  if (!ici) return []
  const autre = (instants: number[]) => instants.map(i => modeleCulture(catalogue, c, i, variation)?.loin).find(loin => loin && loin !== ici.loin)
  return [autre(milieux.filter(m => m > t)), autre(milieux.filter(m => m < t).reverse())].filter(loin => loin !== undefined)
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
/** L'année d'une espèce sans fiche, sous un port voisin : ni fleurs ni fruits, on ne sait rien d'elle. */
const cycleNeutre = [["repos"], ["bourgeons", "repos"], ["jeunes_feuilles"], ["jeunes_feuilles"], [], [], ["automne"]]
/** Faute du stade voulu, un arbre en feuilles vaut mieux qu'une forme locale. */
const enFeuilles = ["feuillage", "feuilles", "ete", "jeunes_feuilles", "vegetatif", "croissance"]
const enFruits = ["maturite", "fruit-vert", "formation", "nouaison", "adulte"]
const jeunes = ["jeune-repos", "jeune-repos", "jeune", "jeune", "jeune", "jeune", "jeune-automne"]
/** En dessous de cette part du diamètre adulte, l'arbre a encore le port d'un jeune plant. */
const JEUNE_SUJET = 0.3

/** Stades où l'arbre a son envergure de pleine feuille, repère de toutes ses tailles. */
const ADULTE = ["maturite", "adulte", "formation", "feuillage", "feuilles", "vegetatif"]

/** Vrai pour un plant qui n'a pas encore le port de son espèce, quelle que soit la saison. */
export function estJeune(catalogue: Catalogue3D | undefined, a: Arbre3D): boolean {
  const f = catalogue && ficheArbre(catalogue, a)?.f
  return a.envergure < JEUNE_SUJET * (f && chercher(f, a.variete, ...ADULTE)?.diametre || 0)
}

export function modeleArbre(catalogue: Catalogue3D | undefined, a: Arbre3D, saison: number, espece: string): Modele3D | undefined {
  const trouvee = catalogue && ficheArbre(catalogue, a)
  if (!trouvee) return
  const { f, neutre } = trouvee
  const persistant = !f.commune.stades.repos && !f.commune.stades.automne
  const variete = neutre ? null : a.variete && f.varietes.has(a.variete) ? a.variete : a.periodeRecolteVariete?.nom
  const choisir = (...noms: string[]) => chercher(f, variete, ...noms)
  const adulte = choisir(...ADULTE)
  if (!adulte) return
  const fruitier = ["arbre_fruitier", "petit_fruit", "liane"].includes(f.commune.groupe)
  const fruit = saison === 4 || saison === 5
  // Après la récolte et sur les sujets non productifs, ne pas charger de fruits.
  const apres = !espece && ["fruitier", "petit_fruit", "liane"].includes(a.type)
  const sansFruit = fruit && (neutre || (apres || a.productif === false) && fruitier)
  if (a.envergure < JEUNE_SUJET * adulte.diametre && (sansFruit || !fruit || !fruitier)) {
    const jeune = choisir("jeune"), sujet = choisir(persistant ? "jeune" : jeunes[saison])
    if (jeune && sujet) return { ...sujet, reference: jeune.diametre }
  }
  if (neutre) {
    // En hiver, un port qui n'a pas de charpente nue laisse la place à la forme locale.
    const port = choisir(...(cycleNeutre[saison] ?? []), ...(persistant || saison > 1 ? ["feuillage", "feuilles", "jeunes_feuilles"] : []))
    return port && { ...port, reference: adulte.diametre }
  }
  const noms = sansFruit ? ["feuillage", "feuilles", "jeunes_feuilles", "vegetatif"] : cycle[saison]
  if (!noms) return
  // Certains persistants ont un modèle « adulte » sans fruits distinct de « maturite ».
  const adulteSansFruit = f.commune.stades.maturite || !sansFruit ? "adulte" : "jeune"
  const stade = choisir(...noms) ?? (persistant
    ? choisir("feuillage", "feuilles", "vegetatif", adulteSansFruit, "croissance")
    : undefined) ?? (saison > 1
    // En hiver, la charpente nue de la forme locale reste plus juste.
    ? choisir(...(saison === 5 && !sansFruit ? enFruits : []), ...enFeuilles, ...(sansFruit ? [] : enFruits))
    : undefined)
  return stade && { ...stade, reference: adulte.diametre }
}

/** Feuillage d'une haie taillée à la date affichée. */
export interface ModeleHaie extends Modele3D {
  /** Part des rameaux encore garnis, de 0 à 1. */
  garniture: number
  /** Feuilles sèches gardées sur les rameaux jusqu'au printemps, comme sur un charme taillé. */
  marcescent: boolean
}

/** Haies de jardin toujours vertes, dont aucune n'a encore sa fiche. */
const TOUJOURS_VERTES = new Set(["laurier", "thuya", "cypres", "photinia", "eleagnus", "buis", "if", "bambou"])

/** L'essence nommée par l'objet (« Haie de troènes »), sinon du charme ou du troène. */
export function modeleHaie(catalogue: Catalogue3D | undefined, semaine: number, nom?: string | null): ModeleHaie | undefined {
  if (!catalogue) return
  const mots = motsDe(nom ?? "").filter(m => m.length > 1).flatMap(m => [m, m.replace(/s$/, "")])
  const essences = [...catalogue.keys()].filter(c => c.startsWith("bocage/")).map(c => c.slice(7))
  const nommee = essences.find(e => mots.includes(motsDe(e)[0]))
  const espece = nommee ?? ["Charme commun", "Troène commun"].find(e => essences.includes(e))
  if (!espece) return
  const { saison } = saisonArbre(semaine)
  const plant: Arbre3D = { id: 0, nom: "", type: "haie", espece, variete: null, posX: 0, posY: 0, envergure: 100, couleur: null, productif: false }
  // Taillée deux fois l'an, une haie ne fleurit ni ne fructifie guère.
  const en = (...saisons: number[]) => saisons.map(s => modeleArbre(catalogue, plant, s, "")).find(m => m)
  const { stades } = catalogue.get("bocage/" + espece)!.commune
  const persistant = !stades.repos && !stades.automne
  // Un laurier garde ses feuilles : le charme lui prête les siennes, toute l'année.
  if (mots.some(m => TOUJOURS_VERTES.has(m)) && !nommee) {
    const vert = feuillageHaie(catalogue, espece) ?? en(4, 5, 3)
    return vert && { ...vert, garniture: 1, marcescent: false }
  }
  if (saison < 2 && !persistant) {
    const sec = en(6)
    return sec && { ...sec, garniture: saison ? 0.6 : 0.9, marcescent: true }
  }
  const vert = saison === 6 ? en(6) : saison === 2 || saison === 3 ? en(3) : feuillageHaie(catalogue, espece) ?? en(4, 5, 3)
  return vert && { ...vert, garniture: saison === 2 ? 0.9 : 1, marcescent: false }
}

function feuillageHaie(catalogue: Catalogue3D, espece: string) {
  return chercher(catalogue.get("bocage/" + espece)!, null, "feuillage", "formation")
}

/** Versions légères des saisons d'avant et d'après, à charger d'avance pour la frise. */
export function stadesVoisinsArbre(catalogue: Catalogue3D | undefined, a: Arbre3D, saison: number, espece: string): string[] {
  const id = a.especeId || a.espece?.trim() || ""
  const ici = modeleArbre(catalogue, a, saison, espece)?.loin
  // Les fruits partent en fin de récolte et reviennent l'année suivante.
  const autour = [[(saison + 1) % 7, saison === 5 ? "" : id], [saison, ""], [(saison + 6) % 7, id]] as const
  const legers = autour.map(([s, e]) => modeleArbre(catalogue, a, s, e)?.loin).filter(loin => loin !== undefined && loin !== ici)
  return ici ? [...new Set(legers)] as string[] : []
}
