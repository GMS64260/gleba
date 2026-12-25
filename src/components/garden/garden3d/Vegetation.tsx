import * as React from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"

import { saisonArbre } from "./saisons"
import { nervures } from "./Nervures"
import { arbre } from "./verger"
import { placerHaie } from "./haie"
import { plante } from "./botanique"
import { fletrir, palierFletrissement } from "./fletrissement"
import { creerCacheGlb, InstancedGltf, type GltfInstance } from "./GltfModels"
import { modeleArbre, periodeVariete3D, type Catalogue3D } from "./modeles"
import { rnd } from "./procedural"
import type { Arbre3D } from "./types"
import { Ressource } from "./Ressource"

// Géométries partagées à l'échelle de la scène, indépendantes de la date.
// La sortie de la vue 3D libère les buffers, même après de nombreux zooms.
function creerCatalogue() {
  const geometries = new Map<string, THREE.BufferGeometry>()
  const texture = nervures()
  const glb = creerCacheGlb()
  const actives = new Map<THREE.BufferGeometry, number>()
  return {
    texture,
    glb,
    obtenir(cle: string, creer: () => THREE.BufferGeometry) {
      let g = geometries.get(cle)
      if (!g) {
        g = creer()
        geometries.set(cle, g)
      }
      return g
    },
    // Ne pas conserver les dizaines de stades parcourus par le curseur.
    utiliser(g: THREE.BufferGeometry) {
      actives.set(g, (actives.get(g) ?? 0) + 1)
      return () => {
        const restant = (actives.get(g) ?? 1) - 1
        if (restant) actives.set(g, restant)
        else actives.delete(g)
      }
    },
    purger() {
      if (geometries.size > 72) {
        for (const [cle, geo] of geometries) {
          if (!actives.has(geo)) {
            geometries.delete(cle)
            geo.dispose()
          }
          if (geometries.size <= 56) break
        }
      }
    },
    liberer() {
      glb.liberer()
      geometries.forEach(g => g.dispose())
      texture.map.dispose()
      texture.roughnessMap.dispose()
    },
  }
}

const Catalogue = React.createContext<ReturnType<typeof creerCatalogue> | null>(null)

export function Pepiniere({ children }: React.PropsWithChildren) {
  const catalogue = React.useMemo(creerCatalogue, [])
  React.useEffect(() => () => catalogue.liberer(), [catalogue])
  return <Catalogue.Provider value={catalogue}>{children}</Catalogue.Provider>
}

interface LotProps {
  modele: string
  instances: GltfInstance[]
  croissance?: number
  fructification?: boolean
  saison?: number
  espece?: string
  varianteArbre?: number
  baseY?: number
  url?: string
  rapport?: number
  hauteur?: number
  /** Manque d'eau visible sur le feuillage : 0 (port normal) à 1. Cultures seulement. */
  fletrissement?: number
}

/** Un seul appel de dessin par lot. Les deux niveaux utilisent les mêmes poses. */
export function Vegetation({ modele, instances, croissance = 1, fructification = true, saison = 5, espece = "", varianteArbre, baseY = 0, url, rapport, hauteur = 1, fletrissement = 0 }: LotProps) {
  const groupe = React.useRef<THREE.Group>(null)
  const [detail, setDetail] = React.useState(false)
  const ligneux = varianteArbre !== undefined
  const limites = React.useMemo(() => {
    const boite = new THREE.Box3()
    let diametre = 0
    for (const p of instances) {
      boite.expandByPoint(new THREE.Vector3(p.x, baseY, p.z))
      diametre = Math.max(diametre, p.size)
    }
    const volume = boite.clone().expandByScalar(diametre)
    volume.max.y += diametre * 3
    return { boite, volume, diametre, oeil: new THREE.Vector3(), champ: new THREE.Frustum(), vue: new THREE.Matrix4() }
  }, [instances, baseY])

  useFrame(({ camera, size }) => {
    if (!groupe.current) return
    const { boite, volume, diametre, oeil, champ, vue } = limites
    groupe.current.worldToLocal(oeil.copy(camera.position))
    // Hystérésis autour de la taille apparente pour éviter le va-et-vient.
    const pixels = diametre * size.height / Math.max(0.01, boite.distanceToPoint(oeil))
    const seuil = ligneux ? 65 : 26
    // Les lots très denses (ex. semis, longues haies) passent en détail
    // de plus près pour limiter le coût du zoom.
    const densite = Math.sqrt(Math.max(1, instances.length / (ligneux ? 10 : 55)))
    // Ne pas télécharger les modèles situés derrière la caméra lors du zoom.
    vue.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(groupe.current.matrixWorld)
    const proche = pixels > seuil * densite * (detail ? 0.82 : 1) && champ.setFromProjectionMatrix(vue).intersectsBox(volume)
    if (proche !== detail) setDetail(proche)
  })

  const catalogue = React.useContext(Catalogue)!
  const fletri = palierFletrissement(fletrissement)
  const geometrie = catalogue.obtenir([modele, croissance, fructification, varianteArbre, detail, saison, espece, fletri].join("/"), () =>
    ligneux ? arbre(modele, varianteArbre, detail, saison, espece) : fletrir(plante(modele, croissance, detail, fructification), fletri))

  React.useLayoutEffect(() => catalogue.utiliser(geometrie), [catalogue, geometrie])
  React.useEffect(() => catalogue.purger(), [catalogue, geometrie])
  const mesh = React.useMemo(() => {
    const texture = geometrie.hasAttribute("uv") ? catalogue.texture : null
    const mat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide, vertexColors: true, roughness: 0.76,
      map: texture?.map ?? null, bumpMap: texture?.map ?? null, bumpScale: 0.003,
      roughnessMap: texture?.roughnessMap ?? null,
    })
    const lot = new THREE.InstancedMesh(geometrie, mat, instances.length)
    lot.castShadow = lot.receiveShadow = true
    const m = new THREE.Matrix4(), teinte = new THREE.Color()
    instances.forEach(({ x, z, size, rotY }, i) => {
      const v = rnd(rotY * 73)
      m.makeRotationY(rotY).scale(new THREE.Vector3(size, size * hauteur * (0.9 + v * 0.2), size))
      m.setPosition(x, baseY, z)
      lot.setMatrixAt(i, m)
      lot.setColorAt(i, teinte.setRGB(0.84 + v * 0.32, 0.87 + rnd(rotY) * 0.25, 0.74 + v * 0.42))
    })
    return lot
  }, [instances, geometrie, baseY, hauteur, catalogue])
  React.useEffect(() => () => { mesh.dispose(); mesh.material.dispose() }, [mesh])
  const local = <primitive object={mesh} />
  return (
    <group ref={groupe}>
      {url && detail ? (
        <Ressource key={url} fallback={local}>
          <InstancedGltf cache={catalogue.glb} url={url} instances={instances} baseY={baseY} rapport={rapport} fletri={fletri} fallback={local} />
        </Ressource>
      ) : local}
    </group>
  )
}

export function Verger({ arbres, semaine, catalogue }: { arbres: Arbre3D[]; semaine: number; catalogue?: Catalogue3D }) {
  const lots = React.useMemo(() => {
    const groupes = new Map<string, LotProps>()
    for (const a of arbres) {
      const varianteArbre = a.id % 3
      const periode = a.periodeRecolteVariete ?? periodeVariete3D(catalogue, a.especeId || a.espece, a.variete)
      const { saison, espece } = saisonArbre(semaine, { ...a, periodeRecolteVariete: periode })
      const profil = modeleArbre(catalogue, a, saison, espece)
      const rapport = profil ? profil.diametre / profil.diametreAdulte : undefined
      // Éviter qu’un seul arbre proche ne déclenche le niveau fin sur tout le verger.
      const cle = [a.type, varianteArbre, saison, espece, profil?.url, rapport, Math.floor(a.posX / 18), Math.floor(a.posY / 18)].join("/")
      const lot = groupes.get(cle) ?? { modele: a.type, varianteArbre, saison, espece, url: profil?.url, rapport, instances: [] as GltfInstance[] }
      lot.instances.push({ x: a.posX, z: a.posY, size: Math.max(0.1, a.envergure), rotY: a.type === "liane" ? 0 : rnd(a.id + 5) * Math.PI * 2 })
      groupes.set(cle, lot)
    }
    return Array.from(groupes)
  }, [arbres, semaine, catalogue])
  return <>{lots.map(([cle, lot]) => <Vegetation key={cle} {...lot} />)}</>
}

export function Haie({ largeur, longueur, hauteur }: { largeur: number; longueur: number; hauteur: number }) {
  const { instances, echelle, hauteurRelative } = React.useMemo(
    () => placerHaie(largeur, longueur, hauteur), [largeur, longueur, hauteur],
  )
  return (
    <group scale={echelle}>
      <Vegetation modele="haie" varianteArbre={1} instances={instances} hauteur={hauteurRelative} />
    </group>
  )
}
