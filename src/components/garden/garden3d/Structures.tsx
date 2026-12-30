import * as React from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"
import { contient, type Lots, type Volume } from "./bati/atelier"
import { Matiere, Ombre } from "./bati/Matiere"
import type { NomMatiere } from "./bati/matieres"
import { construire, type Ouvrage as Plan } from "./bati/ouvrages"
import { LIBRE } from "./bati/raccords"

/** Matières posées au sol ou trop fines pour porter une ombre utile. */
const SANS_OMBRE = new Set<NomMatiere>(["grillage", "sol", "terre", "herbe", "verre"])
/** Matières que leur propre reflet éclaire. */
const ECLATANTES = new Set<NomMatiere>(["vitrage", "film", "verre"])
/** Ordre des transparences, du sol vers l'œil. */
const RANG: Partial<Record<NomMatiere, number>> = { sol: 1, grillage: 2, vitrage: 3, film: 3 }

function Lot({ nom, geo }: { nom: NomMatiere; geo: THREE.BufferGeometry }) {
  return (
    <mesh geometry={geo} castShadow={!SANS_OMBRE.has(nom)} receiveShadow={!ECLATANTES.has(nom)} renderOrder={RANG[nom] ?? 0}>
      <Matiere nom={nom} />
      <Ombre nom={nom} />
    </mesh>
  )
}

const oeil = new THREE.Vector3()

/** Ouvrages en attente : un par tâche, pour que la page réponde entre deux. */
const chantiers: (() => void)[] = []
let ouvert = false
function avancer() {
  const chantier = chantiers.shift()
  ouvert = chantiers.length > 0
  if (ouvert) setTimeout(avancer)
  chantier?.()
}
function differer(chantier: () => void) {
  chantiers.push(chantier)
  if (!ouvert) setTimeout(avancer)
  ouvert = true
  return () => {
    const i = chantiers.indexOf(chantier)
    if (i >= 0) chantiers.splice(i, 1)
  }
}

/** Ouvrage bâti : un maillage par matière, refait seulement si ses dimensions, sa couleur ou ses raccords changent. */
export function Ouvrage({ type, id, l, p, couleur, raccord: { debut, fin, place } = LIBRE }: Plan) {
  const [lots, setLots] = React.useState<Lots>([])
  React.useEffect(() => differer(() => setLots(construire({ type, id, l, p, couleur, raccord: { debut, fin, place } }))), [type, id, l, p, couleur, debut, fin, place])
  // L'ancien ouvrage reste en place tant que le nouveau n'est pas prêt.
  React.useEffect(() => () => lots.forEach(({ geo }) => geo.dispose()), [lots])
  // Un bâtiment s'efface quand la vue recule jusque dans ses murs : sinon, ils la bouchent.
  const groupe = React.useRef<THREE.Group>(null), volume = lots[0]?.geo.userData.volume as Volume | undefined
  useFrame(({ camera }) => {
    // À chaque image, même sans volume : un bâtiment changé en serre ne doit pas rester effacé.
    if (groupe.current) groupe.current.visible = !volume || !contient(volume, groupe.current.worldToLocal(oeil.copy(camera.position)))
  })
  return <group ref={groupe}>{lots.map(({ nom, geo }) => <Lot key={nom} nom={nom} geo={geo} />)}</group>
}

/** Abri d'une planche : tunnel de film à sa taille, ou châssis de couche s'il est bas. */
export function Abri({ l, p, bas = false }: { l: number; p: number; bas?: boolean }) {
  return <Ouvrage type={bas ? "chassis" : "tunnel"} id={0} l={l} p={p} />
}
