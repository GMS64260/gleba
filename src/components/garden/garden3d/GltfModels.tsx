"use client"

import * as React from "react"
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { fanerMateriau, fletrirPiece } from "./fletrissement"
import { rnd } from "./procedural"

export interface GltfInstance {
  /** Position dans le repère du parent, en mètres. */
  x: number
  z: number
  /** Diamètre de la plante, ou envergure en pleine feuille de l'arbre. */
  size: number
  rotY: number
}

interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material | THREE.Material[]
  matrix: THREE.Matrix4
}

interface Modele {
  parts: Part[]
  baseDim: number
  minY: number
  hauteur: number
  /** Mêmes pièces au port d'une plante qui manque d'eau, par palier. */
  fletris: Map<number, Part[]>
}

function liberer(parts: Part[]) {
  const materiaux = new Set(parts.flatMap(p => p.material))
  const textures = new Set<THREE.Texture>()
  for (const mat of materiaux) {
    for (const valeur of Object.values(mat)) {
      if (valeur?.isTexture) textures.add(valeur)
    }
    mat.dispose()
  }
  for (const geo of new Set(parts.map(p => p.geometry))) geo.dispose()
  for (const texture of textures) texture.dispose()
  // GLTFLoader décode les atlas intégrés en ImageBitmap quand c'est possible.
  for (const image of new Set([...textures].map(t => t.image))) image?.close?.()
}

async function charger(url: string, signal: AbortSignal): Promise<Modele> {
  // L'aperçu autonome résout les chemins du catalogue vers des URL locales.
  // Les GLB sont autonomes, textures comprises. L'importeur reste propriétaire
  // des URL blob créées pour les essais.
  const reponse = await fetch(THREE.DefaultLoadingManager.resolveURL(url), { signal })
  if (!reponse.ok) throw new Error("Modèle 3D indisponible")
  const { scene } = await new GLTFLoader().parseAsync(await reponse.arrayBuffer(), "")
  scene.updateWorldMatrix(true, true)
  const parts: Part[] = []
  scene.traverse(o => {
    const m = o as THREE.Mesh
    if (m.isMesh && m.geometry) {
      // Conserver les matériaux PBR et leur alphaTest pour que l'ombre suive
      // le contour découpé des feuilles et des fleurs.
      parts.push({ geometry: m.geometry, material: m.material, matrix: m.matrixWorld.clone() })
    }
  })
  const box = new THREE.Box3().setFromObject(scene, true)
  const size = box.getSize(new THREE.Vector3())
  const baseDim = Math.max(size.x, size.z)
  if (!parts.length || !(baseDim > 0) || !Number.isFinite(baseDim)) {
    liberer(parts)
    throw new Error("Modèle 3D vide")
  }
  return { parts, baseDim, minY: box.min.y, hauteur: size.y, fletris: new Map() }
}

/** Pièces au port demandé, partagées par tous les lots au même palier. */
function pieces({ parts, baseDim, minY, hauteur, fletris }: Modele, fletri: number): Part[] {
  if (!fletri) return parts
  let ployees = fletris.get(fletri)
  if (!ployees) {
    // Un même matériau peut servir plusieurs pièces : une seule copie, mêmes textures.
    const copies = new Map<THREE.Material, THREE.Material>()
    const fane = (mat: THREE.Material) => {
      let copie = copies.get(mat)
      if (!copie) {
        copies.set(mat, copie = mat.clone())
        fanerMateriau(copie)
      }
      return copie
    }
    ployees = parts.map(({ geometry, material, matrix }) => ({
      geometry: fletrirPiece(geometry, matrix, fletri, { rayon: baseDim / 2, sol: minY, hauteur }),
      material: Array.isArray(material) ? material.map(fane) : fane(material),
      matrix: new THREE.Matrix4(),
    }))
    fletris.set(fletri, ployees)
  }
  return ployees
}

const libererModele = ({ parts, fletris }: Modele) => liberer([...parts, ...[...fletris.values()].flat()])

interface Entree {
  controleur: AbortController
  abonnes: Set<() => void>
  modele?: Modele
}

/** Un seul téléchargement par URL et par scène, partagé entre les lots.
 * Un stade qui n'est plus affiché ne conserve ni le GLB ni ses atlas. */
export function creerCacheGlb() {
  const entrees = new Map<string, Entree>()

  function supprimer(url: string, entree: Entree) {
    entrees.delete(url)
    entree.controleur.abort()
    if (entree.modele) libererModele(entree.modele)
  }

  function ouvrir(url: string) {
    const entree: Entree = { controleur: new AbortController(), abonnes: new Set() }
    entrees.set(url, entree)
    charger(url, entree.controleur.signal).then(modele => {
      // Le décodage déjà engagé peut finir après l'abandon du téléchargement.
      if (entree.controleur.signal.aborted) return libererModele(modele)
      entree.modele = modele
      entree.abonnes.forEach(actualiser => actualiser())
    }, () => {
      // En cas d'échec, la géométrie locale reste en place.
    })
    return entree
  }

  return {
    lire: (url: string) => entrees.get(url)?.modele,
    suivre(url: string, actualiser: () => void) {
      const entree = entrees.get(url) ?? ouvrir(url)
      entree.abonnes.add(actualiser)
      return () => {
        entree.abonnes.delete(actualiser)
        // Les lots peuvent se reformer pendant le même rendu (changement de date).
        if (!entree.abonnes.size) queueMicrotask(() => {
          if (!entree.abonnes.size && entrees.get(url) === entree) supprimer(url, entree)
        })
      }
    },
    liberer() {
      entrees.forEach((entree, url) => supprimer(url, entree))
    },
  }
}

interface InstancedGltfProps {
  cache: ReturnType<typeof creerCacheGlb>
  url: string
  instances: GltfInstance[]
  baseY: number
  fallback: React.ReactNode
  /** Rapport diamètre au stade affiché / diamètre à maturité, arbres seuls. */
  rapport?: number
  /** Palier de flétrissement, 0 à 1. */
  fletri?: number
}

export function InstancedGltf({ cache, url, instances, baseY, fallback, rapport, fletri = 0 }: InstancedGltfProps) {
  const suivre = React.useCallback((fn: () => void) => cache.suivre(url, fn), [cache, url])
  const modele = React.useSyncExternalStore(suivre, () => cache.lire(url))

  const meshes = React.useMemo(() => {
    if (!modele || !instances.length) return []
    const { baseDim, minY } = modele
    const pose = new THREE.Matrix4(), matrice = new THREE.Matrix4()
    const echelle = new THREE.Vector3()
    return pieces(modele, fletri).map(part => {
      const im = new THREE.InstancedMesh(part.geometry, part.material, instances.length)
      im.castShadow = im.receiveShadow = true
      instances.forEach(({ size, x, z, rotY }, i) => {
        // À envergure égale, une branche nue garde la même section qu'en été.
        const s = size * (rapport ?? 1) / baseDim
        const sy = rapport === undefined ? s : s * (0.9 + rnd(rotY * 73) * 0.2)
        pose.makeRotationY(rotY).scale(echelle.set(s, sy, s))
        pose.setPosition(x, baseY - minY * sy, z)
        im.setMatrixAt(i, matrice.multiplyMatrices(pose, part.matrix))
      })
      im.instanceMatrix.needsUpdate = true
      return im
    })
  }, [modele, instances, rapport, baseY, fletri])

  // Le lot ne possède que les matrices d'instances, le cache possède le modèle.
  React.useEffect(() => () => meshes.forEach(m => m.dispose()), [meshes])
  return meshes.length ? <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</> : <>{fallback}</>
}
