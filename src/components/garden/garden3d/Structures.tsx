import * as React from "react"
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import * as THREE from "three"
import type { Allure } from "@/lib/elevage/allures"
import { Troupeau } from "./animaux/Troupeau"
import { accueilSansMeubles, memesEmprises } from "./animaux/placement"
import type { Accueil, Emprise, Lots, Volume } from "./bati/atelier"
import { contient, Coupe, enveloppe } from "./bati/coupe"
import { interieur } from "./bati/interieur"
import { Matiere, Ombre } from "./bati/Matiere"
import type { NomMatiere } from "./bati/matieres"
import type { Usage } from "./bati/mobilier"
import { construire, type Ouvrage as Plan } from "./bati/ouvrages"
import { LIBRE } from "./bati/raccords"
import type { Cible } from "./visite"

/** Matières posées au sol ou trop fines pour porter une ombre utile. */
const SANS_OMBRE = new Set<NomMatiere>(["grillage", "sol", "terre", "herbe", "verre"])
/** Matières que leur propre reflet éclaire. */
const ECLATANTES = new Set<NomMatiere>(["vitrage", "film", "verre"])
/** Ordre des transparences, du sol vers l'œil. */
const RANG: Partial<Record<NomMatiere, number>> = { sol: 1, grillage: 2, vitrage: 3, film: 3 }

function Lot({ nom, geo }: { nom: NomMatiere; geo: THREE.BufferGeometry }) {
  return (
    <mesh name={nom} geometry={geo} castShadow={!SANS_OMBRE.has(nom)} receiveShadow={!ECLATANTES.has(nom)} renderOrder={RANG[nom] ?? 0}>
      <Matiere nom={nom} />
      <Ombre nom={nom} />
    </mesh>
  )
}

const oeil = new THREE.Vector3()

const calme = typeof window === "undefined" ? null : window.matchMedia?.("(prefers-reduced-motion: reduce)")
/** Relu à chaque fois : le réglage du système peut changer en cours de route. */
export const animationsReduites = () => calme?.matches ?? false

/** Ouvrages en attente : un par tâche, pour que la page réponde entre deux. */
const chantiers: (() => void)[] = []
let enTrain = false
function avancer() {
  const chantier = chantiers.shift()
  enTrain = chantiers.length > 0
  if (enTrain) setTimeout(avancer)
  chantier?.()
}
function differer(chantier: () => void) {
  chantiers.push(chantier)
  if (!enTrain) setTimeout(avancer)
  enTrain = true
  return () => {
    const i = chantiers.indexOf(chantier)
    if (i >= 0) chantiers.splice(i, 1)
  }
}

const RIEN: Lots = [], AUCUNE: readonly Emprise[] = []
/** Temps (ms) que prend un ouvrage pour se refermer sur ses bêtes. */
const FERMETURE = 1500

/** Ce que font le survol et le clic d'une cible de la scène, la même pour toutes. */
export interface Gestes {
  onPointerMove: (e: ThreeEvent<PointerEvent>) => void
  onPointerOut: (e: ThreeEvent<PointerEvent>) => void
  onClick: (e: ThreeEvent<MouseEvent>) => void
}

/** Volume invisible qui reçoit le pointeur à la place de ce qu'il entoure. */
export function Touche({ cible, gestes, children, ...reste }: { cible: Cible; gestes: Gestes; children?: React.ReactNode } & Omit<React.ComponentProps<"mesh">, "ref" | "userData">) {
  return (
    <mesh {...reste} {...gestes} userData={cible}>
      {children}
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}

interface OuvrageProps extends Plan {
  /** Coupé du côté d'où on le regarde. */
  ouvert?: boolean
  /** Ce qu'un bâtiment laisse alors voir. */
  usage?: Usage
  /** Bêtes logées, montrées quand l'ouvrage est ouvert. */
  betes?: readonly Allure[]
  /** Planches sous une serre ou un tunnel, dans le repère de l'ouvrage : les bêtes n'y marchent pas. */
  planches?: readonly Emprise[]
  onCompte?: (id: number, dessinees: number) => void
  /** Ce que désigne un clic sur l'ouvrage. */
  cible?: Cible
  gestes?: Gestes
}

/** Ouvrage bâti : un maillage par matière, refait seulement si ses dimensions, sa couleur ou ses raccords changent. */
export function Ouvrage({ type, id, l, p, couleur, raccord: { debut, fin, place } = LIBRE, ouvert = false, usage = "reserve", betes, planches = AUCUNE, onCompte, cible, gestes }: OuvrageProps) {
  const [lots, setLots] = React.useState(RIEN)
  React.useEffect(() => differer(() => setLots(construire({ type, id, l, p, couleur, raccord: { debut, fin, place } }))), [type, id, l, p, couleur, debut, fin, place])
  // L'ancien ouvrage reste en place tant que le nouveau n'est pas prêt.
  React.useEffect(() => () => lots.forEach(({ geo }) => geo.dispose()), [lots])
  const volume = lots[0]?.geo.userData.volume as Volume | undefined
  const coupe = React.useMemo(() => volume && new Coupe(volume), [volume]), invalidate = useThree(s => s.invalidate)

  // L'intérieur d'un bâtiment n'est bâti que la première fois qu'on l'ouvre.
  const [visite, setVisite] = React.useState(ouvert)
  if (ouvert && !visite) setVisite(true)
  const [dedans, setDedans] = React.useState<{ volume?: Volume; lots: Lots }>({ lots: RIEN })
  React.useEffect(() => visite && volume?.murs ? differer(() => setDedans({ volume, lots: interieur(volume, id, usage) })) : undefined, [visite, volume, id, usage])
  React.useEffect(() => () => dedans.lots.forEach(({ geo }) => geo.dispose()), [dedans])
  const meubles = dedans.volume === volume ? dedans.lots : RIEN

  // Les bêtes ne restent en mémoire que le temps de la visite. Celles d'un bâtiment attendent ses meubles.
  const [habite, setHabite] = React.useState(ouvert)
  if (ouvert && !habite) setHabite(true)
  React.useEffect(() => {
    if (ouvert) return
    const fermeture = setTimeout(() => setHabite(false), FERMETURE)
    return () => clearTimeout(fermeture)
  }, [ouvert])
  // La frise refait les planches à chaque date ; les bêtes n'ont à se déplacer que si l'une d'elles a bougé.
  const [sols, setSols] = React.useState(planches)
  if (sols !== planches && !memesEmprises(sols, planches)) setSols(planches)
  const accueil = React.useMemo(() => volume?.murs ? meubles[0]?.geo.userData.accueil as Accueil | undefined : volume && accueilSansMeubles(volume, sols), [volume, meubles, sols])

  const cliquable = !!cible, contour = React.useMemo(() => cliquable && volume ? enveloppe(volume) : null, [cliquable, volume])
  React.useEffect(() => () => contour?.dispose(), [contour])

  const murs = React.useRef<THREE.Group>(null), piece = React.useRef<THREE.Group>(null), coupes = React.useRef(RIEN)
  React.useEffect(() => invalidate(), [ouvert, coupe, meubles, invalidate])
  useFrame(({ camera }, dt) => {
    const g = murs.current
    if (!g || !piece.current) return
    // À chaque image, même sans volume : un bâtiment changé en compost ne doit pas rester effacé.
    if (!coupe) { g.visible = true; return }
    g.worldToLocal(oeil.copy(camera.position))
    // La scène ne se dessine qu'à la demande : après une pause, la première image compte pour une seule.
    const bouge = coupe.suivre(oeil, ouvert, animationsReduites() ? 9 : Math.min(dt, 0.05))
    if (bouge || coupes.current !== meubles) {
      for (const { geo } of lots) coupe.decouper(geo)
      for (const { geo } of meubles) coupe.decouper(geo)
      coupes.current = meubles
    }
    // Un bâtiment fermé s'efface quand la vue recule jusque dans ses murs : sinon, ils la bouchent.
    g.visible = !coupe.fermee || ouvert || !coupe.volume.plein || !contient(coupe.volume, oeil)
    piece.current.visible = !coupe.fermee || ouvert
    // Vue de dedans, une vitre ne montrerait que sa fausse pièce.
    for (const lot of g.children) if (lot.name === "verre") lot.visible = !piece.current.visible
    if (bouge) invalidate()
  })
  return (
    <>
      <group ref={murs}>{lots.map(({ nom, geo }) => <Lot key={nom} nom={nom} geo={geo} />)}</group>
      <group ref={piece} visible={false}>
        {meubles.map(({ nom, geo }) => <Lot key={nom} nom={nom} geo={geo} />)}
        {habite && !!betes?.length && accueil && coupe && <Troupeau id={id} allures={betes} accueil={accueil} coupe={coupe} onCompte={onCompte} />}
      </group>
      {contour && cible && gestes && <Touche cible={cible} gestes={gestes} geometry={contour} visible={false} />}
    </>
  )
}

/** Abri d'une planche : tunnel de film à sa taille, ou châssis de couche s'il est bas. */
export function Abri({ bas = false, ...reste }: { bas?: boolean } & Pick<OuvrageProps, "l" | "p" | "ouvert" | "cible" | "gestes">) {
  return <Ouvrage type={bas ? "chassis" : "tunnel"} id={0} {...reste} />
}
