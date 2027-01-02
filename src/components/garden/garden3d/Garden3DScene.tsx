"use client"

import * as React from "react"
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber"
import { Html, Line, OrbitControls } from "@react-three/drei"
import * as THREE from "three"

import type { Garden3DData, Garden3DFond, Objet3D, Planche3D } from "./types"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import { phraseEtatEau } from "@/lib/jardin/phrases-eau"
import { abriPlanche } from "@/lib/jardin/abris-plan"
import { nomCulture } from "./detail"
import { computeLayout } from "./layout"
import { OBJET_COLORS } from "./procedural"
import { fichierLibre, modeleCulture, stadesVoisins, useCatalogue3D, type Catalogue3D } from "./modeles"
import { Vegetation, Verger, Haie, Pepiniere } from "./Vegetation"
import { SOL, Allee, Prairie, Terre } from "./Sol"
import { Herbe } from "./Herbe"
import { SolsVivants } from "./TerreEau"
import { Abri, animationsReduites, Ouvrage, Touche, type Gestes } from "./Structures"
import { raccorder, type Raccord } from "./bati/raccords"
import type { Allure } from "@/lib/elevage/allures"
import { useAnimaux3D } from "./animaux/catalogue"
import { usageHabite } from "./animaux/placement"
import { CatalogueAnimaux } from "./animaux/Troupeau"
import type { Emprise } from "./bati/atelier"
import { Ressource } from "./Ressource"
import { labelTypeObjet, typeObjet } from "@/lib/jardin/objets-plan"
import { hashId, implantation, budgetPlants } from "./implantation"
import { grandeurNature } from "./grandeur"
import { Contacts } from "./Contacts"
import { Etiquettes } from "./Etiquettes"
import { adoucir, reculEcranEtroit, reculVueBasse } from "./cadrage"
import { cleObjet, clePlanche, designer, entrer, entreVues, estOuvrable, lieux, ouvragesDe, planchesSous, typeOuvrage, vueSur, type Cible, type Visite, type Vue, type Zone } from "./visite"
import { Mare } from "./Mare"
import { Paysage } from "./Paysage"
import { saisonArbre } from "./saisons"
import { directionSoleil } from "./soleil"
import { Lumiere } from "./Lumiere"
import { RENDU } from "./voute"

function Contour({ l, p, selected }: { l: number; p: number; selected: boolean }) {
  const cadre = React.useMemo(() => {
    const x = l / 2, z = p / 2, ep = selected ? 0.018 : 0.013
    const rectangle = (a: number, b: number) => [
      new THREE.Vector2(-a, -b), new THREE.Vector2(a, -b),
      new THREE.Vector2(a, b), new THREE.Vector2(-a, b),
    ]
    const shape = new THREE.Shape(rectangle(x + ep, z + ep))
    shape.holes.push(new THREE.Path(rectangle(x, z).reverse()))
    return shape
  }, [l, p, selected])
  return (
    <mesh position={[0, 0.055, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <shapeGeometry args={[cadre]} />
      <meshBasicMaterial color={selected ? "#adce99" : "#e4c384"} transparent opacity={0.78} toneMapped={false} />
    </mesh>
  )
}

/**
 * Contour des planches repérées. Son épaisseur ne dépend pas du zoom : il se
 * voit la ferme entière à l'écran, par-dessus les cultures et les abris.
 */
function Reperes({ planches, ids }: { planches: Planche3D[]; ids: ReadonlySet<string> }) {
  // Chaque date refait la liste des planches : ne retracer que si l'une de celles-ci a bougé.
  const places = JSON.stringify(planches.filter(p => ids.has(p.id)).map(p => [p.posX, p.posY, p.largeur, p.longueur, p.rotation2D]))
  const traits = React.useMemo(() => (JSON.parse(places) as (number | null)[][]).flatMap(([posX, posY, largeur, longueur, rotation]) => {
    const l = Math.max(0.01, largeur ?? 1) / 2, long = Math.max(0.01, longueur ?? 1) / 2
    const angle = ((rotation ?? 0) * Math.PI) / 180
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const coins = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      const x = a * (l + 0.08), z = b * (long + 0.08)
      return new THREE.Vector3((posX ?? 0) + l + x * cos - z * sin, SOL, (posY ?? 0) + long + x * sin + z * cos)
    })
    return coins.flatMap((coin, i) => [coin, coins[(i + 1) % 4]])
  }), [places])
  if (!traits.length) return null
  const trait = { points: traits, segments: true, transparent: true, depthTest: false, toneMapped: false }
  return (
    <>
      <Line {...trait} color="#1f2a24" lineWidth={6} renderOrder={30} />
      <Line {...trait} color="#ffffff" lineWidth={3} renderOrder={31} />
    </>
  )
}

const metres = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })

/** Encart de détails au survol — taille fixe (lisible à tout zoom). */
function Bulle({ hauteur, titre, details, children }: { hauteur: number; titre: string; details: string; children?: React.ReactNode }) {
  return (
    <Html position={[0, hauteur, 0]} center zIndexRange={[40, 20]} style={{ pointerEvents: "none" }}>
      <div
        style={{
          minWidth: 150,
          maxWidth: 250,
          background: "rgba(255,255,255,0.97)",
          color: "#1f2a24",
          borderRadius: 12,
          padding: "10px 12px",
          boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
          font: "13px system-ui, sans-serif",
          lineHeight: 1.35,
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 14 }}>{titre}</div>
        <div style={{ color: "#6b7a70", fontSize: 12, marginBottom: children ? 6 : 0 }}>{details}</div>
        {children}
      </div>
    </Html>
  )
}

interface ApercuGlb {
  nom: string
  url: string
}

interface BedProps {
  catalogue?: Catalogue3D
  apercu?: ApercuGlb
  p: Planche3D
  /** État d'eau de la planche, calque « Arrosage » allumé. */
  eau?: EauPlanche
  objets: Objet3D[]
  hovered: boolean
  selected: boolean
  /** Son propre abri est coupé, pour la montrer. */
  ouvert: boolean
  voirContacts: boolean
  budget: number
  /** Au survol, à la place des cultures quand il n'y en a pas. */
  nue: string
  gestes: Gestes
}

const Bed = React.memo(function Bed({ p, eau, objets, hovered, selected, ouvert, voirContacts, apercu, catalogue, gestes, budget, nue }: BedProps) {
  const L = Math.max(0.01, p.largeur ?? 1)
  const P = Math.max(0.01, p.longueur ?? 1)
  const cx = (p.posX ?? 0) + L / 2
  const cz = (p.posY ?? 0) + P / 2
  const rotY = -((p.rotation2D ?? 0) * Math.PI) / 180
  const seed = hashId(p.id)
  const cultures = p.cultures
  const emprises = React.useMemo(() => implantation(p, budget), [p, budget])
  // Les contacts se lisent sur les emprises du plan ; les plants se dessinent à leur vraie taille.
  const fields = React.useMemo(() => emprises.map(lot => apercu && apercu.nom === lot.culture.espece.id
    ? lot : { ...lot, instances: grandeurNature(catalogue, lot) }), [emprises, catalogue, apercu])
  const plants = React.useMemo(() => fields.flatMap(f => f.instances), [fields])
  const modeles = React.useMemo(() => fields.map(({ id, culture, croissance }) => apercu && apercu.nom === culture.espece.id
    ? { modele3D: fichierLibre(apercu.url) }
    : { modele3D: modeleCulture(catalogue, culture, croissance, hashId(id)), voisins: stadesVoisins(catalogue, culture, croissance, hashId(id)) },
  ), [fields, catalogue, apercu])

  const haut = fields.reduce((h, lot, i) => {
    const { reference = 0, hauteur = 0 } = modeles[i].modele3D ?? {}
    const port = reference ? hauteur / reference : lot.modele === "ble" ? 4 : lot.modele === "mais" ? 2.7
      : ["laitue", "chou", "fraise", "courgette", "courge"].includes(lot.modele) ? 0.7 : 1.9
    return Math.max(h, ...lot.instances.map(pied => SOL + pied.size * port))
  }, 0.18)
  const abri = abriPlanche(p, objets), cible = React.useMemo(() => ({ planche: p.id }), [p.id])

  return (
    <group position={[cx, 0, cz]} rotation={[0, rotY, 0]}>
      <Terre l={L} p={P} graine={seed} plants={plants} aspect={eau?.aspect} />
      {(hovered || selected) && <Contour l={L} p={P} selected={selected} />}
      {/* Cible de survol invisible couvrant le volume de la planche (cultures
          comprises) → détail au survol, sans gêner l'orbite. */}
      <Touche cible={cible} gestes={gestes} position={[0, haut / 2, 0]}>
        <boxGeometry args={[L, haut, P]} />
      </Touche>
      {fields.map(({ id, culture, ...lot }, i) => <Vegetation key={id} {...lot} {...modeles[i]} baseY={SOL - 0.006} fletrissement={eau?.fletris[culture.id]} />)}
      {voirContacts && cultures.length > 1 && <Contacts lots={emprises} />}
      {abri && <Abri l={L} p={P} bas={abri === "bas"} ouvert={selected || ouvert} cible={cible} gestes={gestes} />}
      {hovered && !selected && (
        <Bulle hauteur={SOL + 1} titre={p.nom || "Planche"} details={`${metres(L)}×${metres(P)}\u00a0m${p.type ? ` · ${p.type}` : ""}`}>
          {cultures.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {cultures.map((c) => (
                <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: c.espece?.couleur || "#5c9134", flexShrink: 0 }} />
                  <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nomCulture(c)}</span>
                  <span style={{ color: "#0f8a5f", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{Math.round(c.croissance * 100)}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: "#6b7a70", fontStyle: "italic" }}>{nue}</div>
          )}
          {eau && eau.inconnu !== "sans-culture" && <div style={{ marginTop: 6, fontWeight: 600 }}>{phraseEtatEau(eau)}</div>}
        </Bulle>
      )}
    </group>
  )
})

// ---- Objets de jardin (procéduraux) ---------------------------------------

interface ObjetProps {
  o: Objet3D
  semaine: number
  raccord?: Raccord
  /** Montré en coupe. */
  ouvert: boolean
  survole: boolean
  betes?: readonly Allure[]
  planches?: readonly Emprise[]
  onCompte?: (id: number, dessinees: number) => void
  /** Absent quand rien n'est prévu pour l'ouvrir. */
  gestes?: Gestes
}

function Objet({ o, semaine, raccord, ouvert, survole, betes, planches, onCompte, gestes }: ObjetProps) {
  const l = Math.max(0.01, o.largeur), p = Math.max(0.01, o.longueur), type = typeOuvrage(o)
  const cible = React.useMemo(() => estOuvrable(o) ? { ouvrage: o.id } : undefined, [o])
  let node: React.ReactNode
  if (o.type === "allee" || o.type === "passage") node = <Allee l={l} p={p} couleur={o.couleur || OBJET_COLORS[o.type]} />
  else if (o.type === "eau") node = <Mare l={l} p={p} semaine={semaine} />
  else if (o.type === "haie") node = <Haie largeur={l} longueur={p} hauteur={typeObjet(o.type).hauteur3D} nom={o.nom} />
  else node = <Ouvrage type={type} id={o.id} l={l} p={p} couleur={o.couleur} raccord={raccord} ouvert={ouvert} usage={usageHabite(o.nom, betes)} betes={betes} planches={planches} onCompte={onCompte} cible={cible} gestes={gestes} />
  return (
    <group position={[o.posX + o.largeur / 2, 0, o.posY + o.longueur / 2]} rotation={[0, -(o.rotation2D * Math.PI) / 180, 0]}>
      {node}
      {survole && !ouvert && (
        <Bulle hauteur={2.4} titre={o.nom || labelTypeObjet(type)} details={`${metres(l)}×${metres(p)}\u00a0m`}>
          <div style={{ color: "#0f8a5f", fontWeight: 600 }}>Voir l&apos;intérieur</div>
        </Bulle>
      )}
    </group>
  )
}

// ---- Fond (image satellite / plan géoréférencé, partagé avec la 2D) --------

function Fond({ fond }: { fond: Garden3DFond }) {
  const texture = useLoader(THREE.TextureLoader, fond.image)
  texture.colorSpace = THREE.SRGBColorSpace
  const w = fond.imageWidth * fond.scale
  const h = fond.imageHeight * fond.scale
  const fx = fond.offsetX + w / 2
  const fz = fond.offsetY + h / 2
  const rot = (fond.rotation * Math.PI) / 180
  return (
    <group position={[fx, 0.015, fz]} rotation={[0, -rot, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial map={texture} transparent opacity={fond.opacity} roughness={1} metalness={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

// ---- Scène -----------------------------------------------------------------

interface Cadrage {
  x: number
  z: number
  hauteur: number
  recul: [number, number, number]
  /** Recul au plus sur un écran étroit, quand un bâtiment se trouve derrière la caméra. */
  reculMax?: number
}

export interface Garden3DSceneProps {
  catalogue?: Catalogue3D
  chargeCatalogue?: boolean
  apercu?: ApercuGlb
  children?: React.ReactNode
  paysage?: boolean
  heureSolaire?: number
  voirContacts?: boolean
  cadrage?: Cadrage
  onReady?: () => void
  data: Garden3DData
  /** Manque d'eau par planche ; absent, la scène ne montre rien de l'arrosage. */
  eau?: ReadonlyMap<string, EauPlanche>
  fond?: Garden3DFond | null
  autoRotate?: boolean
  showLabels?: boolean
  selectedPlancheId?: string | null
  /** Planches à montrer d'un contour, même de loin. */
  reperees?: ReadonlySet<string>
  /** Survol d'une planche nue : ce que la date affichée permet d'en dire. */
  direPlancheNue?: (plancheId: string) => string
  onSelectPlanche?: (planche: Planche3D) => void
  /** Serre, tunnel ou bâtiment montré en coupe. */
  visite?: Visite | null
  /** Clic sur une serre, un tunnel ou un bâtiment, ailleurs que sur ses planches. */
  onVisite?: (objet: Objet3D) => void
  /** Bêtes logées dans chaque ouvrage (`Objet3D.id`), visibles quand il est ouvert. */
  betes?: ReadonlyMap<number, readonly Allure[]>
  /** Combien de ces bêtes la scène dessine : la place peut manquer. */
  onCompte?: (id: number, dessinees: number) => void
  /** Ce que les panneaux posés sur la scène en laissent voir, lu quand la caméra part. */
  zoneLibre?: () => Zone
  /** Hauteur (px) des bandeaux posés en haut et en bas de la scène. */
  bandeaux?: number
}

interface NavigationProps {
  data: Garden3DData
  size: number
  cx: number
  cz: number
  autoRotate: boolean
  cadrage?: Cadrage
  bandeaux: number
  visite: Visite | null
  zoneLibre?: () => Zone
  /** Lieu où la vue vient d'entrer, ou null quand elle en sort. */
  onEntrer: (cle: string | null) => void
}

function Navigation({ data, size, cx, cz, autoRotate, cadrage, bandeaux, visite, zoneLibre, onEntrer }: NavigationProps) {
  const camera = useThree(state => state.camera)
  const invalidate = useThree(state => state.invalidate)
  const aspect = useThree(state => state.size.width / state.size.height)
  const recul = useThree(state => reculVueBasse(state.size.height, bandeaux))
  const distance = Math.max(1.09, 1.17 / aspect) * recul
  const controles = React.useRef<React.ElementRef<typeof OrbitControls>>(null)
  const navigationManuelle = React.useRef(false)
  const trajet = React.useRef<{ de: Vue; vers: Vue; t: number; duree: number } | null>(null)
  const precedent = React.useRef<Cadrage | undefined>(undefined)
  React.useLayoutEffect(() => {
    const vue = controles.current
    if (!vue || (navigationManuelle.current && cadrage === precedent.current)) return
    precedent.current = cadrage
    navigationManuelle.current = false
    trajet.current = null
    if (cadrage) {
      vue.target.set(cadrage.x - cx, cadrage.hauteur, cadrage.z - cz)
      camera.position.set(...cadrage.recul).multiplyScalar(reculEcranEtroit(aspect, cadrage.reculMax)).add(vue.target)
    } else {
      vue.target.set(0, 0, 0)
      camera.position.set(0.49, 0.79, 0.88).multiplyScalar(size * distance)
    }
    camera.lookAt(vue.target)
    vue.update()
    invalidate()
  }, [camera, distance, size, cx, cz, cadrage, aspect, invalidate])

  // Trajet vers l'ouvrage qu'on ouvre, puis retour à la vue d'avant. Un geste l'arrête là où il en est.
  // `suivie` part de rien : un ouvrage déjà ouvert quand la scène paraît a lui aussi son trajet.
  const avant = React.useRef<Vue | null>(null), suivie = React.useRef<Visite | null>(null), lieu = React.useRef<string | null>(null)
  const contexte = React.useRef({ data, aspect, zoneLibre })
  React.useEffect(() => { contexte.current = { data, aspect, zoneLibre } }, [data, aspect, zoneLibre])
  const lire = React.useCallback((): Vue | null => {
    const c = controles.current?.target, o = camera.position
    return c ? { oeil: [o.x + cx, o.y, o.z + cz], cible: [c.x + cx, c.y, c.z + cz] } : null
  }, [camera, cx, cz])
  React.useEffect(() => {
    if (visite === suivie.current) return
    suivie.current = visite
    const de = lire(), ouvre = !!visite && (visite.objet !== null || !!visite.planche)
    if (!visite?.trajet || !de) { if (!ouvre) avant.current = null; return }
    let vers = avant.current
    if (ouvre) {
      const { data, aspect, zoneLibre } = contexte.current, [x, y, z] = de.oeil.map((v, i) => v - de.cible[i])
      vers = vueSur(visite, data, {
        azimut: Math.atan2(x, z), elevation: Math.atan2(y, Math.hypot(x, z)), aspect, zone: zoneLibre?.(),
        champ: camera instanceof THREE.PerspectiveCamera ? camera.fov : 42,
      })
      avant.current ??= de
    } else avant.current = null
    if (!vers) return
    navigationManuelle.current = true
    const loin = Math.hypot(...vers.oeil.map((v, i) => v - de.oeil[i]))
    trajet.current = { de, vers, t: 0, duree: animationsReduites() ? 0 : Math.min(1.7, 0.7 + 0.25 * Math.log2(1 + loin / 4)) }
    invalidate()
  }, [visite, lire, camera, invalidate])

  const endroits = React.useMemo(() => lieux(data), [data])
  useFrame((_, dt) => {
    const vue = controles.current
    if (!(camera instanceof THREE.PerspectiveCamera) || !vue) return
    const parcours = trajet.current
    if (parcours) {
      // Une image en retard ne fait pas sauter la caméra.
      parcours.t = parcours.duree ? Math.min(1, parcours.t + Math.min(dt, 0.05) / parcours.duree) : 1
      const { oeil, cible } = entreVues(parcours.de, parcours.vers, adoucir(parcours.t))
      vue.target.set(cible[0] - cx, cible[1], cible[2] - cz)
      camera.position.set(oeil[0] - cx, oeil[1], oeil[2] - cz)
      camera.lookAt(vue.target)
      vue.update()
      if (parcours.t >= 1) trajet.current = null
      invalidate()
    }
    // Au repos, la vue d'ensemble d'un petit jardin ne l'ouvre pas : il faut s'en être approché.
    const ici = parcours || !navigationManuelle.current ? null : lire(), entre = ici && entrer(endroits, ici, { champ: camera.fov, aspect }, lieu.current)
    if (entre !== lieu.current) onEntrer(lieu.current = entre)
    // De loin, un plan proche à 3 cm ne laisserait plus assez de précision pour
    // départager le sol et l'image satellite posée 2 cm au-dessus.
    const recule = camera.position.distanceTo(vue.target) * 0.01
    const near = 2 ** Math.round(Math.log2(Math.min(1, Math.max(0.035, recule))))
    if (camera.near === near) return
    camera.near = near
    camera.updateProjectionMatrix()
  })
  return (
    <OrbitControls ref={controles}
      onStart={() => { navigationManuelle.current = true; trajet.current = null }}
      enableDamping dampingFactor={0.12} screenSpacePanning={false} zoomToCursor
      maxPolarAngle={Math.PI / 2 - 0.055} minDistance={0.42} maxDistance={size * 2.4 * distance}
      autoRotate={autoRotate} autoRotateSpeed={0.6}
    />
  )
}

const FERMES: Visite = { objet: null, trajet: false }

export default function Garden3DScene({
  data, eau, fond, autoRotate = false, showLabels = false, selectedPlancheId = null, reperees, direPlancheNue, onSelectPlanche,
  catalogue: fourni, chargeCatalogue = true, children, apercu, paysage = false, heureSolaire = 14, voirContacts = false, cadrage, onReady, bandeaux = 0,
  visite = null, onVisite, betes, onCompte, zoneLibre,
}: Garden3DSceneProps) {
  const { cx, cz, size } = React.useMemo(() => computeLayout(data, fond), [data, fond])
  const distant = useCatalogue3D(chargeCatalogue)
  const catalogue = fourni ?? distant

  // Une fonction neuve à chaque rendu de la page redessinerait toutes les planches.
  const abris = React.useMemo(() => new Map(data.planches.map(p => [p.id, new Set(ouvragesDe(p, data.objets).map(o => o.id))])), [data.planches, data.objets])
  const actuel = React.useRef({ data, abris, onSelectPlanche, onVisite })
  React.useEffect(() => { actuel.current = { data, abris, onSelectPlanche, onVisite } }, [data, abris, onSelectPlanche, onVisite])
  const [survol, setSurvol] = React.useState<Cible | null>(null)
  const [gestes] = React.useState<Gestes>(() => {
    // Toutes les cibles rendent la même réponse : la première touchée la donne et arrête là.
    const viser = (e: { intersections: readonly { object: THREE.Object3D }[]; stopPropagation: () => void }) => {
      e.stopPropagation()
      return designer(e.intersections.map(i => i.object.userData as Cible), actuel.current.abris)
    }
    return {
      onPointerMove: e => {
        const cible = viser(e)
        setSurvol(s => s?.planche === cible?.planche && s?.ouvrage === cible?.ouvrage ? s : cible)
      },
      onPointerOut: () => setSurvol(null),
      onClick: e => {
        const cible = viser(e), { data, onSelectPlanche, onVisite } = actuel.current
        if (e.delta >= 5 || !cible) return
        const planche = data.planches.find(p => p.id === cible.planche), objet = data.objets.find(o => o.id === cible.ouvrage)
        if (planche) onSelectPlanche?.(planche)
        else if (objet) onVisite?.(objet)
      },
    }
  })
  /** Lieu que la vue ouvre en y entrant ; il se referme quand elle en sort. */
  const [entree, setEntree] = React.useState<string | null>(null)
  const ouvert = visite ?? FERMES, survolId = survol?.planche ?? null
  // Leur catalogue n'est lu qu'à la première visite d'un bâtiment habité.
  const [animauxVus, setAnimauxVus] = React.useState(false)
  if (!animauxVus && data.objets.some(o => (ouvert.objet === o.id || entree === cleObjet(o.id)) && betes?.get(o.id)?.length)) setAnimauxVus(true)
  const animaux = useAnimaux3D(animauxVus)
  const main = survolId !== null || survol?.ouvrage !== undefined && survol.ouvrage !== ouvert.objet && entree !== cleObjet(survol.ouvrage)
  React.useEffect(() => {
    if (!main) return
    document.body.style.cursor = "pointer"
    return () => { document.body.style.cursor = "auto" }
  }, [main])
  const budget = budgetPlants(data.planches)
  const semaine = data.semaine ?? 35
  const raccords = React.useMemo(() => raccorder(data.objets), [data.objets])
  const planchesHabitees = React.useMemo(() => new Map(data.objets.filter(o => betes?.has(o.id)).map(o => [o.id, planchesSous(o, data.planches)])), [data.objets, data.planches, betes])
  const { saison } = saisonArbre(semaine)
  const [est, haut, sud] = directionSoleil(semaine, heureSolaire, 46.5, data.jourAnnee)

  return (
    <Canvas
      onCreated={({ scene }) => {
        if (onReady) scene.onAfterRender = renderer => {
          if (renderer.info.render.triangles < 100) return
          scene.onAfterRender = () => {}
          requestAnimationFrame(onReady)
        }
      }}
      shadows="soft"
      frameloop="demand"
      dpr={[1, 1.6]}
      camera={{ fov: 42, near: 0.035, far: Math.max(3000, size * 14) }}
      gl={{ antialias: true, ...RENDU }}
    >
      <Lumiere size={size} soleil={[est, haut, sud]} />
      <Prairie size={size} saison={saison} horizon={!paysage} />
      <Herbe data={data} fond={fond} cx={cx} cz={cz} saison={saison} />
      {paysage && <Paysage size={size} saison={saison} />}
      <SolsVivants>
      <Pepiniere catalogue={catalogue} semaine={semaine}>
        <group position={[-cx, 0, -cz]}>
          {children}
          {fond && <Ressource key={fond.image} fallback={null}><Fond fond={fond} /></Ressource>}
          {data.planches.map((p) => (
            <Bed
              key={`b-${p.id}`} p={p} eau={eau?.get(p.id)} objets={data.objets} budget={budget}
              apercu={apercu} catalogue={catalogue}
              voirContacts={voirContacts && (!selectedPlancheId || selectedPlancheId === p.id)}
              hovered={survolId === p.id} selected={selectedPlancheId === p.id} ouvert={ouvert.planche === p.id || entree === clePlanche(p.id)}
              nue={direPlancheNue?.(p.id) ?? "Aucune culture en cours"} gestes={gestes}
            />
          ))}
          {reperees && <Reperes planches={data.planches} ids={reperees} />}
          {(showLabels || eau || reperees) && (
            <Etiquettes planches={data.planches} eau={eau} reperees={reperees} noms={showLabels} cx={cx} cz={cz} survolId={survolId} selectionId={selectedPlancheId} />
          )}
          <CatalogueAnimaux.Provider value={animaux}>
          {data.objets.map((o) => (
            <Objet
              key={cleObjet(o.id)} o={o} semaine={semaine} raccord={raccords.get(o.id)} gestes={onVisite && gestes}
              ouvert={ouvert.objet === o.id || entree === cleObjet(o.id)} survole={survol?.ouvrage === o.id}
              betes={betes?.get(o.id)} planches={planchesHabitees.get(o.id)} onCompte={onCompte}
            />
          ))}
          </CatalogueAnimaux.Provider>
          <Verger arbres={data.arbres} semaine={semaine} catalogue={catalogue} />
        </group>
      </Pepiniere>
      </SolsVivants>
      <Navigation
        data={data} size={size} cx={cx} cz={cz} cadrage={cadrage} autoRotate={autoRotate} bandeaux={bandeaux}
        visite={visite} zoneLibre={zoneLibre} onEntrer={setEntree}
      />
    </Canvas>
  )
}
