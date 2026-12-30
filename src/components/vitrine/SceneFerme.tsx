"use client"

/**
 * La Ferme du Bois Joli dans la scène 3D de l'application, sans connexion.
 *
 * Ce module importe three.js : il n'est chargé que par `FermeEn3D`, à la
 * demande. Il ajoute à la scène ce dont la page publique a besoin (trajets de
 * caméra, pays autour de la ferme) sans rien changer au dessin des planches.
 */

import { useFrame, useThree } from "@react-three/fiber"
import * as React from "react"
import * as THREE from "three"

import Garden3DScene from "@/components/garden/garden3d/Garden3DScene"
import type { Garden3DData, Objet3D, Planche3D } from "@/components/garden/garden3d/types"
import { useGarnie } from "@/components/garden/garden3d/Vegetation"
import type { Zone } from "@/components/garden/garden3d/visite"
import { fermeAuJour } from "@/lib/vitrine/ferme-demo"

import { adoucir, reculEcranEtroit } from "@/components/garden/garden3d/cadrage"
import { EXPOSITION, interpolerCadrage, VUES, type Arret, type Cadrage } from "./cadrages"

type LireCamera = React.MutableRefObject<(() => Cadrage | null) | null>

/** Relit le point de vue courant, y compris après une rotation à la main. */
function Sonde({ lecture, reculMax }: { lecture: LireCamera; reculMax?: number }) {
  const camera = useThree((s) => s.camera)
  const taille = useThree((s) => s.size)
  const repere = React.useRef<THREE.Group>(null)
  React.useEffect(() => {
    lecture.current = () => {
      if (!repere.current) return null
      const origine = repere.current.getWorldPosition(new THREE.Vector3())
      const direction = camera.getWorldDirection(new THREE.Vector3())
      // Point visé : là où l'axe de la caméra touche le sol.
      const portee = direction.y < -0.03 ? Math.min(camera.position.y / -direction.y, 160) : 40
      const cible = camera.position.clone().addScaledVector(direction, portee)
      // La scène recule la caméra sur un écran étroit : lire le recul d'origine.
      const etroit = reculEcranEtroit(taille.width / taille.height, reculMax)
      const recul = camera.position.clone().sub(cible).divideScalar(etroit)
      return { x: cible.x - origine.x, z: cible.z - origine.z, hauteur: Math.max(0, cible.y), recul: [recul.x, recul.y, recul.z], reculMax }
    }
    return () => {
      lecture.current = null
    }
  }, [camera, taille, lecture, reculMax])
  return <group ref={repere} />
}

/** Au-delà (ms), montrer la ferme quand même : les derniers plants arriveront sous les yeux du visiteur. */
const LIMITE = 12_000
/** Une fois toutes les plantes en place, temps laissé (ms) aux versions détaillées des plus proches. */
const DETAILS = 2500

/**
 * La scène ne redessine qu'à la demande, à chaque modèle reçu : elle est prête
 * quand toutes les plantes en vue sont là et que son dessin ne change plus.
 */
function Lumiere({ onPret }: { onPret: () => void }) {
  const gl = useThree((s) => s.gl)
  const garnie = useGarnie()
  // À chaque image : la scène de l'application remet son exposition à chaque rendu.
  useFrame((etat) => { etat.gl.toneMappingExposure = EXPOSITION })
  React.useEffect(() => {
    const debut = performance.now()
    let triangles = -1
    let change = debut
    let complete = Infinity
    const minuterie = window.setInterval(() => {
      const maintenant = performance.now()
      if (gl.info.render.triangles !== triangles) {
        triangles = gl.info.render.triangles
        change = maintenant
      }
      complete = garnie() ? Math.min(complete, maintenant) : Infinity
      const prete = maintenant - Math.max(complete, change) > 500 || maintenant - complete > DETAILS
      if ((triangles > 0 && prete) || maintenant - debut > LIMITE) {
        window.clearInterval(minuterie)
        onPret()
      }
    }, 100)
    return () => window.clearInterval(minuterie)
  }, [gl, garnie, onPret])
  return null
}

const memoire = new Map<string, Planche3D>()

/**
 * Croissance arrondie à 2 % et planches inchangées réutilisées telles quelles :
 * la lecture de l'année ne redessine que les planches qui ont bougé.
 */
function fermeAllegee(jour: number): Garden3DData {
  const data = fermeAuJour(jour)
  return {
    ...data,
    planches: data.planches.map((p) => {
      const cultures = p.cultures.map((c) => ({ ...c, croissance: Math.round(c.croissance * 50) / 50 }))
      const cle = `${p.id}|${p.nbBandes}|${cultures.map((c) => `${c.id}:${c.bande}:${c.croissance}`).join(",")}`
      const connue = memoire.get(cle)
      if (connue) return connue
      if (memoire.size > 900) memoire.clear()
      const planche = { ...p, cultures }
      memoire.set(cle, planche)
      return planche
    }),
  }
}

export interface SceneFermeProps {
  jour: number
  heure: number
  arret: Arret
  noms: boolean
  selection: string | null
  sansMouvement: boolean
  onSelection: (planche: string) => void
  /** Clic sur une serre, un tunnel ou un bâtiment, ailleurs que sur ses planches. */
  onVisite: (ouvrage: number) => void
  zoneLibre?: () => Zone
  onPret: () => void
}

export default function SceneFerme({ jour, heure, arret, noms, selection, sansMouvement, onSelection, onVisite, zoneLibre, onPret }: SceneFermeProps) {
  const data = React.useMemo(() => fermeAllegee(jour), [jour])
  const [cadrage, setCadrage] = React.useState<Cadrage>(arret.cadrage ?? VUES.ferme.cadrage)
  const lecture: LireCamera = React.useRef(null)
  const premiere = React.useRef(true)

  React.useEffect(() => {
    if (premiere.current) {
      premiere.current = false
      return
    }
    const cible = arret.cadrage
    if (!cible) return
    const depart = sansMouvement ? null : (lecture.current?.() ?? null)
    if (!depart) {
      setCadrage({ ...cible })
      return
    }
    const debut = performance.now()
    let image = 0
    const avancer = (maintenant: number) => {
      const t = Math.min(1, (maintenant - debut) / 1700)
      setCadrage(interpolerCadrage(depart, { ...cible }, adoucir(t)))
      if (t < 1) image = requestAnimationFrame(avancer)
    }
    image = requestAnimationFrame(avancer)
    return () => cancelAnimationFrame(image)
  }, [arret, sansMouvement])

  const choisir = React.useCallback((p: Planche3D) => onSelection(p.id), [onSelection])
  const entrer = React.useCallback((o: Objet3D) => onVisite(o.id), [onVisite])

  return (
    <Garden3DScene
      data={data}
      paysage
      heureSolaire={heure}
      cadrage={cadrage}
      showLabels={noms}
      selectedPlancheId={selection}
      onSelectPlanche={choisir}
      visite={arret.visite}
      onVisite={entrer}
      zoneLibre={zoneLibre}
    >
      <Lumiere onPret={onPret} />
      <Sonde lecture={lecture} reculMax={cadrage.reculMax} />
    </Garden3DScene>
  )
}
