"use client"

import * as THREE from "three"
import { GLTFLoader, type GLTFLoaderPlugin, type GLTFParser } from "three/examples/jsm/loaders/GLTFLoader.js"
import { preparerMateriau } from "./feuillage"
import { fanerMateriau, fletrirPiece } from "./fletrissement"

export interface GltfInstance {
  /** Position dans le repère du parent, en mètres. */
  x: number
  z: number
  /** Hauteur au-dessus du sol du lot : une poule sur son perchoir. */
  y?: number
  /** Diamètre de la plante, ou envergure en pleine feuille de l'arbre. */
  size: number
  rotY: number
}

export interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material | THREE.Material[]
  /** Place de la pièce dans la plante ; absente quand elle est déjà à sa place. */
  matrix?: THREE.Matrix4
}

export interface Modele {
  parts: Part[]
  baseDim: number
  minY: number
  hauteur: number
  /** Images partagées, à rendre avec le modèle. */
  images: string[]
  /** Pièces tirées du modèle : port d'une plante qui manque d'eau, haie taillée… */
  derives: Map<string, Part[]>
}

const compterTriangles = (g: THREE.BufferGeometry) => (g.index ?? g.attributes.position).count / 3
export const triangles = (parts: Part[]) => parts.reduce((n, p) => n + compterTriangles(p.geometry), 0)
const poids = (parts: Part[]) => parts.reduce((n, { geometry: g }) =>
  n + (g.index?.array.byteLength ?? 0) + Object.values(g.attributes).reduce((m, a) => m + a.array.byteLength, 0), 0)

// ---- Images partagées ------------------------------------------------------

/** Empreinte d'un fichier image : sa taille et deux sommes mêlées de tous ses octets. */
export function empreinte(octets: ArrayBuffer): string {
  const entiers = octets.byteLength >> 2
  let a = 0x9e3779b9, b = 0x85ebca6b
  const mots = new Uint32Array(octets, 0, entiers), reste = new Uint8Array(octets, entiers * 4)
  const meler = (mot: number) => {
    a = Math.imul(a ^ mot, 0x01000193)
    b = Math.imul(b ^ mot, 0x5bd1e995)
    b ^= b >>> 15
  }
  mots.forEach(meler)
  reste.forEach(meler)
  return [octets.byteLength, a >>> 0, b >>> 0].map(n => n.toString(36)).join("-")
}

interface ImagePartagee {
  source: Promise<THREE.Source>
  usages: number
  octets: number
}

/** Côté (pixels) en dessous duquel une image reste telle quelle, même sur un téléphone. */
const COTE_MIN = 256

/**
 * Divise par deux la définition d'une image décodée : quatre fois moins de mémoire,
 * pour un écran où une plante n'occupe que quelques centaines de pixels. En cas de
 * refus du navigateur, l'image d'origine sert.
 */
export async function reduire(source: THREE.Source): Promise<THREE.Source> {
  const image = source.data as (ImageBitmap & { close?: () => void }) | undefined
  if (!image || typeof createImageBitmap !== "function" || Math.max(image.width, image.height) <= COTE_MIN) return source
  const resizeWidth = image.width >> 1, resizeHeight = image.height >> 1
  try {
    const petite = await createImageBitmap(image, { resizeWidth, resizeHeight, resizeQuality: "medium", premultiplyAlpha: "none", colorSpaceConversion: "none" })
    // Un navigateur ancien ignore la taille demandée.
    if (petite.width !== resizeWidth) petite.close()
    else {
      source.data = petite
      image.close?.()
    }
  } catch { /* L'image d'origine reste en place. */ }
  return source
}

/**
 * Les stades et les variétés d'une espèce reprennent souvent le même atlas.
 * Chaque image n'est décodée, gardée et envoyée à la carte graphique qu'une
 * fois ; elle est rendue avec le dernier modèle qui s'en sert.
 */
export function creerImages(alleger = false) {
  const images = new Map<string, ImagePartagee>()
  return {
    emprunter(cle: string, decoder: () => Promise<THREE.Source>): Promise<THREE.Source> {
      let image = images.get(cle)
      if (!image) {
        const nouvelle: ImagePartagee = image = { source: alleger ? decoder().then(reduire) : decoder(), usages: 0, octets: 0 }
        images.set(cle, nouvelle)
        // Quatre octets par pixel, en mémoire puis sur la carte avec ses niveaux réduits.
        nouvelle.source.then(({ data }) => { nouvelle.octets = (data?.width ?? 0) * (data?.height ?? 0) * 9.4 }, () => images.delete(cle))
      }
      image.usages++
      return image.source
    },
    rendre(cle: string) {
      const image = images.get(cle)
      if (!image || --image.usages > 0) return
      images.delete(cle)
      // GLTFLoader décode les atlas intégrés en ImageBitmap quand c'est possible.
      image.source.then(({ data }) => data?.close?.(), () => {})
    },
    /** Mémoire d'une image, ou de toutes. */
    octets: (cle?: string) => cle === undefined ? [...images.values()].reduce((n, i) => n + i.octets, 0) : images.get(cle)?.octets ?? 0,
    nombre: () => images.size,
  }
}
export type Images = ReturnType<typeof creerImages>

/** Fait passer les images intégrées d'un GLB par la réserve commune. */
function partager(images: Images, prises: Map<string, Promise<THREE.Source>>) {
  return (parser: GLTFParser): GLTFLoaderPlugin => {
    const decoder = parser.loadImageSource.bind(parser)
    const cles = new Map<number, string>()
    parser.loadImageSource = async (index, chargeur) => {
      const vue: number | undefined = parser.json.images[index].bufferView
      if (vue === undefined) return decoder(index, chargeur)
      const cle = cles.get(index) ?? empreinte(await parser.getDependency("bufferView", vue))
      cles.set(index, cle)
      const lire = () => decoder(index, chargeur).then(t => t.source)
      // Une seule prise par modèle, même si plusieurs matières lisent l'image.
      const prise = prises.get(cle) ?? images.emprunter(cle, lire)
      prises.set(cle, prise)
      const texture = new THREE.Texture()
      try {
        texture.source = await prise
      } catch (erreur) {
        prises.delete(cle)
        throw erreur
      }
      // Pas de `needsUpdate` : il renverrait à la carte une image déjà en place.
      texture.version = 1
      return texture
    }
    return { name: "GLEBA_images_partagees" }
  }
}

// ---- Modèles ---------------------------------------------------------------

function liberer(parts: Part[]) {
  const textures = new Set<THREE.Texture>()
  for (const mat of new Set(parts.flatMap(p => p.material))) {
    for (const valeur of Object.values(mat)) {
      if (valeur?.isTexture) textures.add(valeur)
    }
    mat.dispose()
  }
  for (const geo of new Set(parts.map(p => p.geometry))) geo.dispose()
  for (const texture of textures) texture.dispose()
}

export function libererModele({ parts, derives, images: cles }: Modele, images: Images) {
  liberer([...parts, ...[...derives.values()].flat()])
  cles.forEach(images.rendre)
}

const identite = new THREE.Matrix4()

/** Réseau coupé ou serveur débordé : le fichier existe, il suffit d'y revenir. */
export class PannePassagere extends Error {}

async function telecharger(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const passagere = (erreur: unknown) => { throw signal.aborted ? erreur : new PannePassagere("Réseau indisponible") }
  const reponse = await fetch(url, { signal }).catch(passagere)
  if (reponse.status === 429 || reponse.status >= 500) throw new PannePassagere("Serveur indisponible")
  if (!reponse.ok) throw new Error("Modèle 3D indisponible")
  return reponse.arrayBuffer().catch(passagere)
}

export async function chargerGlb(url: string, signal: AbortSignal, images: Images): Promise<Modele> {
  // L'aperçu autonome résout les chemins du catalogue vers des URL locales.
  // Les GLB sont autonomes, textures comprises. L'importeur reste propriétaire
  // des URL blob créées pour les essais.
  const octets = await telecharger(THREE.DefaultLoadingManager.resolveURL(url), signal)
  const prises = new Map<string, Promise<THREE.Source>>()
  const parts: Part[] = []
  try {
    const chargeur = new GLTFLoader().register(partager(images, prises))
    const { scene } = await chargeur.parseAsync(octets, "")
    scene.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(scene, true)
    const size = box.getSize(new THREE.Vector3())
    const baseDim = Math.max(size.x, size.z)
    // Un arbre ou un arbuste porte des rameaux peints sur des cartes ; un légume, de vraies feuilles.
    const rameaux = Math.min(baseDim, size.y) > 1.2
    scene.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh || !m.geometry) return
      // Conserver les matériaux PBR et leur alphaTest pour que l'ombre suive
      // le contour découpé des feuilles et des fleurs.
      for (const mat of [m.material].flat()) preparerMateriau(mat, rameaux)
      parts.push({ geometry: m.geometry, material: m.material, matrix: m.matrixWorld.equals(identite) ? undefined : m.matrixWorld.clone() })
    })
    if (!parts.length || !(baseDim > 0) || !Number.isFinite(baseDim)) throw new Error("Modèle 3D vide")
    return { parts, baseDim, minY: box.min.y, hauteur: size.y, images: [...prises.keys()], derives: new Map() }
  } catch (erreur) {
    liberer(parts)
    // Un décodage engagé peut encore finir : ne rendre les images qu'après.
    await Promise.allSettled(prises.values())
    for (const cle of prises.keys()) images.rendre(cle)
    throw erreur
  }
}

/** Pièces tirées d'un modèle, faites une fois et partagées par tous les lots. */
export function tirer(modele: Modele, cle: string, faire: (m: Modele) => Part[]): Part[] {
  let parts = modele.derives.get(cle)
  if (!parts) modele.derives.set(cle, parts = faire(modele))
  return parts
}

/** Pièces au port demandé ; `fletri` vaut 0 quand la plante a assez d'eau. */
export function pieces(modele: Modele, fletri: number): Part[] {
  if (!fletri) return modele.parts
  return tirer(modele, "eau/" + fletri, ({ parts, baseDim, minY, hauteur }) => {
    // Un même matériau peut servir plusieurs pièces : une seule copie, mêmes textures.
    const copies = new Map<THREE.Material, THREE.Material>()
    const fane = (mat: THREE.Material) => {
      let copie = copies.get(mat)
      if (!copie) {
        copies.set(mat, copie = mat.clone())
        // Une copie three ne reprend pas les retouches de shader.
        preparerMateriau(copie)
        fanerMateriau(copie)
      }
      return copie
    }
    return parts.map(({ geometry, material, matrix }) => ({
      geometry: fletrirPiece(geometry, matrix ?? identite, fletri, { rayon: baseDim / 2, sol: minY, hauteur }),
      material: Array.isArray(material) ? material.map(fane) : fane(material),
    }))
  })
}

// ---- Réserve de modèles ----------------------------------------------------

/** Ordre des téléchargements : la version légère de ce qui se voit d'abord, un stade voisin en dernier. */
export const PRIORITE = { voisin: 0, horsChamp: 1, detail: 2, leger: 3 }

interface Entree {
  url: string
  /** `reprise` : une panne passagère, l'essai suivant est programmé. */
  etat: "file" | "cours" | "reprise" | "pret" | "echec"
  essais: number
  minuterie?: ReturnType<typeof setTimeout>
  priorite: number
  usages: number
  /** Chargé d'avance pour un stade voisin : personne ne le tient encore. */
  prevu: boolean
  controleur: AbortController
  modele?: Modele
}

interface OptionsCache {
  charger?: (url: string, signal: AbortSignal, images: Images) => Promise<Modele>
  /** Téléchargements et décodages menés de front : la scène reste fluide pendant qu'elle se garnit. */
  simultanes?: number
  /** Octets gardés pour les modèles qui ne sont plus affichés, en plus de ceux qui le sont. */
  reserve?: number
  /** Images réduites de moitié au décodage, pour un appareil qui a peu de mémoire. */
  alleger?: boolean
}

/** Attente (ms) avant de redemander un fichier après chaque panne passagère. */
const REPRISES = [1500, 5000, 15_000, 45_000]

/**
 * Un seul téléchargement par URL et par scène, partagé entre les lots. Un stade
 * qui n'est plus affiché reste en réserve tant que la mémoire le permet :
 * revenir en arrière sur la frise ne recharge rien.
 */
export function creerCacheGlb({ charger = chargerGlb, simultanes = 8, reserve = 220e6, alleger = false }: OptionsCache = {}) {
  // Du plus anciennement au plus récemment demandé.
  const entrees = new Map<string, Entree>()
  const ecouteurs = new Set<() => void>()
  const images = creerImages(alleger)
  let enCours = 0

  function oublier(e: Entree) {
    entrees.delete(e.url)
    clearTimeout(e.minuterie)
    e.controleur.abort()
    if (e.modele) libererModele(e.modele, images)
  }

  function octets() {
    let total = images.octets()
    for (const { modele } of entrees.values()) if (modele) total += poids(modele.parts) + poids([...modele.derives.values()].flat())
    return total
  }

  /** Octets que plus personne n'affiche ; une image partagée avec un modèle affiché n'en est pas. */
  function dormants() {
    const affichees = new Set<string>(), seules = new Set<string>()
    for (const { usages, modele } of entrees.values()) if (usages) modele?.images.forEach(cle => affichees.add(cle))
    let total = 0
    for (const { usages, modele } of entrees.values()) {
      if (usages || !modele) continue
      total += poids(modele.parts) + poids([...modele.derives.values()].flat())
      for (const cle of modele.images) if (!affichees.has(cle)) seules.add(cle)
    }
    for (const cle of seules) total += images.octets(cle)
    return total
  }

  /** Les modèles détaillés, lourds, partent avant les versions légères ; à poids égal, le plus ancien. */
  function purger() {
    const libres = [...entrees.values()].filter(e => !e.usages && e.etat === "pret")
    libres.sort((a, b) => Number(b.priorite === PRIORITE.detail) - Number(a.priorite === PRIORITE.detail))
    for (const e of libres) {
      if (dormants() <= reserve) return
      oublier(e)
    }
  }

  function lancer(e: Entree) {
    e.etat = "cours"
    enCours++
    charger(e.url, e.controleur.signal, images).then(modele => {
      // Le décodage déjà engagé peut finir après l'abandon du téléchargement.
      if (e.controleur.signal.aborted) return libererModele(modele, images)
      e.modele = modele
      e.etat = "pret"
      purger()
    }, erreur => {
      // En cas d'échec, la version légère ou la géométrie locale reste en place.
      e.etat = "echec"
      const delai = erreur instanceof PannePassagere && !e.controleur.signal.aborted ? REPRISES[e.essais++] : undefined
      if (!delai) return
      e.etat = "reprise"
      e.minuterie = setTimeout(() => {
        e.etat = "file"
        avancer()
      }, delai)
    }).finally(() => {
      enCours--
      avancer()
      if (!e.controleur.signal.aborted) ecouteurs.forEach(f => f())
    })
  }

  function avancer() {
    while (enCours < simultanes) {
      let suivante: Entree | undefined
      for (const e of entrees.values()) if (e.etat === "file" && (!suivante || e.priorite > suivante.priorite)) suivante = e
      if (!suivante) return
      lancer(suivante)
    }
  }

  function demander(url: string, priorite: number): Entree {
    const connue = entrees.get(url)
    const e: Entree = connue ?? { url, etat: "file", essais: 0, priorite, usages: 0, prevu: false, controleur: new AbortController() }
    e.priorite = Math.max(e.priorite, priorite)
    entrees.delete(url)
    entrees.set(url, e)
    // Les lots d'un même rendu s'annoncent d'abord : le plus utile part en premier.
    if (!connue) queueMicrotask(avancer)
    return e
  }

  return {
    lire: (url: string) => entrees.get(url)?.modele,
    /** Vrai quand il ne faut plus rien attendre de ce fichier. */
    enEchec: (url: string) => entrees.get(url)?.etat === "echec",
    /** Demande un modèle et le garde jusqu'à l'appel de la fonction rendue. */
    tenir(url: string, priorite = PRIORITE.horsChamp) {
      const e = demander(url, priorite)
      e.usages++
      let rendu = false
      return () => {
        if (rendu) return
        rendu = true
        if (--e.usages || entrees.get(url) !== e) return
        // Les lots peuvent se reformer pendant le même rendu (changement de date).
        queueMicrotask(() => {
          if (e.usages || entrees.get(url) !== e) return
          if (e.etat === "pret") purger()
          else if (!e.prevu || e.etat === "echec" || e.etat === "reprise") oublier(e)
        })
      }
    },
    /** Charge d'avance, après tout le reste et sans le retenir. */
    prevoir(url: string) {
      if (!entrees.has(url)) demander(url, PRIORITE.voisin).prevu = true
    },
    /** Plus rien n'arrive ni n'attend. */
    auRepos: () => !enCours && ![...entrees.values()].some(e => e.etat === "file"),
    /** À chaque modèle reçu ou perdu. */
    ecouter(f: () => void) {
      ecouteurs.add(f)
      return () => { ecouteurs.delete(f) }
    },
    octets,
    images,
    liberer() {
      for (const e of [...entrees.values()]) oublier(e)
    },
  }
}
export type CacheGlb = ReturnType<typeof creerCacheGlb>
