import * as React from "react"
import { useFrame } from "@react-three/fiber"
import type * as THREE from "three"

import type { Allure } from "@/lib/elevage/allures"
import type { Accueil } from "../bati/atelier"
import type { Coupe } from "../bati/coupe"
import type { Forme, Plantation } from "../lots"
import { LotPlante } from "../Vegetation"
import type { Animaux3D } from "./catalogue"
import { placer, type Bete } from "./placement"

/** Une bête n'a pas de forme de remplacement : elle paraît quand son modèle est là. */
const RIEN: Forme = { cle: "rien", parts: [], tenir: () => () => {} }

/** Modèles des bêtes, lus une fois pour toute la scène ; `undefined` tant qu'ils sont attendus. */
export const CatalogueAnimaux = React.createContext<Animaux3D | undefined>(undefined)

interface Rangee { cle: string; plan: Plantation; pan: number; haut: number }

/** Un lot à dessiner par modèle, et par meuble que la coupe peut ôter. */
function ranger(betes: readonly Bete[]): Rangee[] {
  const rangees = new Map<string, Rangee>()
  for (const { modele, attitude: { url, loin, avant, arriere, cote, hauteur }, x, y, z, cap, echelle, pan, haut } of betes) {
    const cle = [modele, pan, haut].join("/"), diametre = Math.max(avant + arriere, 2 * cote)
    let rangee = rangees.get(cle)
    if (!rangee) rangees.set(cle, rangee = { cle, pan, haut, plan: { instances: [], baseY: 0, regulier: true, modele: { url, loin, diametre, hauteur, reference: diametre }, forme: () => RIEN } })
    rangee.plan.instances.push({ x, y, z, size: diametre * echelle, rotY: cap })
  }
  return [...rangees.values()]
}

/** Des bêtes qui s'en vont avec le meuble qui les porte. */
function Rang({ rangee: { plan, pan, haut }, coupe }: { rangee: Rangee; coupe: Coupe }) {
  const groupe = React.useRef<THREE.Group>(null)
  useFrame(() => { if (groupe.current) groupe.current.visible = coupe.tient(pan, haut) })
  return <group ref={groupe}><LotPlante plan={plan} /></group>
}

interface TroupeauProps {
  /** Ouvrage qui les loge : le même garde ses bêtes à la même place. */
  id: number
  allures: readonly Allure[]
  accueil: Accueil
  coupe: Coupe
  /** Nombre de bêtes dessinées ; zéro dès qu'il n'en reste aucune. */
  onCompte?: (id: number, dessinees: number) => void
}

/** Les bêtes d'un bâtiment ouvert, dans le repère de l'ouvrage. */
export function Troupeau({ id, allures, accueil, coupe, onCompte }: TroupeauProps) {
  const animaux = React.useContext(CatalogueAnimaux)
  const betes = React.useMemo(() => animaux && placer(accueil, allures, animaux, id), [animaux, accueil, allures, id])
  const rangees = React.useMemo(() => ranger(betes ?? []), [betes])
  React.useEffect(() => {
    onCompte?.(id, betes?.length ?? 0)
    return () => onCompte?.(id, 0)
  }, [betes, id, onCompte])
  return <group rotation={[0, coupe.volume.quart ? Math.PI / 2 : 0, 0]}>{rangees.map(r => <Rang key={r.cle} rangee={r} coupe={coupe} />)}</group>
}
