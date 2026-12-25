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
import { directionSoleil } from "@/components/garden/garden3d/soleil"
import type { Garden3DData, Planche3D } from "@/components/garden/garden3d/types"
import { fermeAuJour } from "@/lib/vitrine/ferme-demo"

import { adoucir, EXPOSITION, interpolerCadrage, type Cadrage } from "./cadrages"
import { Decor } from "./Decor"

type LireCamera = React.MutableRefObject<(() => Cadrage | null) | null>

/** Relit le point de vue courant, y compris après une rotation à la main. */
function Sonde({ lecture }: { lecture: LireCamera }) {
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
      const etroit = Math.max(1, Math.min(1.72, 0.8 / (taille.width / taille.height)))
      const recul = camera.position.clone().sub(cible).divideScalar(etroit)
      return { x: cible.x - origine.x, z: cible.z - origine.z, hauteur: Math.max(0, cible.y), recul: [recul.x, recul.y, recul.z] }
    }
    return () => {
      lecture.current = null
    }
  }, [camera, taille, lecture])
  return <group ref={repere} />
}

/**
 * La scène ne redessine qu'à la demande, à chaque modèle reçu : elle est prête
 * quand son dessin ne change plus. Au-delà de huit secondes, on la montre quand
 * même, les derniers plants arriveront sous les yeux du visiteur.
 */
function Lumiere({ onPret }: { onPret: () => void }) {
  const gl = useThree((s) => s.gl)
  // À chaque image : la scène de l'application remet son exposition à chaque rendu.
  useFrame((etat) => { etat.gl.toneMappingExposure = EXPOSITION })
  React.useEffect(() => {
    const debut = performance.now()
    let triangles = -1
    let depuis = debut
    const minuterie = window.setInterval(() => {
      const maintenant = performance.now()
      if (gl.info.render.triangles !== triangles) {
        triangles = gl.info.render.triangles
        depuis = maintenant
        return
      }
      if ((triangles > 0 && maintenant - depuis > 500) || maintenant - debut > 8000) {
        window.clearInterval(minuterie)
        onPret()
      }
    }, 100)
    return () => window.clearInterval(minuterie)
  }, [gl, onPret])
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
  cible: Cadrage
  noms: boolean
  selection: string | null
  sansMouvement: boolean
  onSelection: (planche: string) => void
  onPret: () => void
}

export default function SceneFerme({ jour, heure, cible, noms, selection, sansMouvement, onSelection, onPret }: SceneFermeProps) {
  const data = React.useMemo(() => fermeAllegee(jour), [jour])
  const [cadrage, setCadrage] = React.useState<Cadrage>(cible)
  const lecture: LireCamera = React.useRef(null)
  const premiere = React.useRef(true)

  React.useEffect(() => {
    if (premiere.current) {
      premiere.current = false
      return
    }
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
  }, [cible, sansMouvement])

  const choisir = React.useCallback((p: Planche3D) => onSelection(p.id), [onSelection])
  const semaine = data.semaine ?? 28
  const soleil = directionSoleil(semaine, heure, 46.5, data.jourAnnee)[1]

  return (
    <Garden3DScene
      data={data}
      heureSolaire={heure}
      cadrage={cadrage}
      showLabels={noms}
      selectedPlancheId={selection}
      onSelectPlanche={choisir}
    >
      <Decor semaine={semaine} soleil={soleil} points={512} />
      <Lumiere onPret={onPret} />
      <Sonde lecture={lecture} />
    </Garden3DScene>
  )
}
