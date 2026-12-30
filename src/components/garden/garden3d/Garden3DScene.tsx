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
import { Abri, Ouvrage } from "./Structures"
import { raccorder, type Raccord } from "./bati/raccords"
import { typeOuvrage } from "./bati/ouvrages"
import { Ressource } from "./Ressource"
import { typeObjet } from "@/lib/jardin/objets-plan"
import { hashId, implantation, budgetPlants } from "./implantation"
import { grandeurNature } from "./grandeur"
import { Contacts } from "./Contacts"
import { Etiquettes } from "./Etiquettes"
import { reculEcranEtroit, reculVueBasse } from "./cadrage"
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
  voirContacts: boolean
  budget: number
  /** Au survol, à la place des cultures quand il n'y en a pas. */
  nue: string
  onHover: (id: string | null) => void
  onSelect: (planche: Planche3D) => void
}

const Bed = React.memo(function Bed({ p, eau, objets, hovered, selected, voirContacts, apercu, catalogue, onHover, onSelect, budget, nue }: BedProps) {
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

  const cible = fields.reduce((h, lot, i) => {
    const { reference = 0, hauteur = 0 } = modeles[i].modele3D ?? {}
    const port = reference ? hauteur / reference : lot.modele === "ble" ? 4 : lot.modele === "mais" ? 2.7
      : ["laitue", "chou", "fraise", "courgette", "courge"].includes(lot.modele) ? 0.7 : 1.9
    return Math.max(h, ...lot.instances.map(pied => SOL + pied.size * port))
  }, 0.18)
  const abri = abriPlanche(p, objets)

  return (
    <group position={[cx, 0, cz]} rotation={[0, rotY, 0]}>
      <Terre l={L} p={P} graine={seed} plants={plants} aspect={eau?.aspect} />
      {(hovered || selected) && <Contour l={L} p={P} selected={selected} />}
      {/* Cible de survol invisible couvrant le volume de la planche (cultures
          comprises) → détail au survol, sans gêner l'orbite. */}
      <mesh
        position={[0, cible / 2, 0]}
        onPointerOver={(e) => { e.stopPropagation(); onHover(p.id); document.body.style.cursor = "pointer" }}
        onPointerOut={(e) => { e.stopPropagation(); onHover(null); document.body.style.cursor = "auto" }}
        onClick={(e) => { e.stopPropagation(); if (e.delta < 5) onSelect(p) }}
      >
        <boxGeometry args={[L, cible, P]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {fields.map(({ id, culture, ...lot }, i) => <Vegetation key={id} {...lot} {...modeles[i]} baseY={SOL - 0.006} fletrissement={eau?.fletris[culture.id]} />)}
      {voirContacts && cultures.length > 1 && <Contacts lots={emprises} />}
      {abri && <Abri l={L} p={P} bas={abri === "bas"} />}
      {/* Encart de détails au survol — taille fixe (lisible à tout zoom) */}
      {hovered && !selected && (
        <Html position={[0, SOL + 1.0, 0]} center zIndexRange={[40, 20]} style={{ pointerEvents: "none" }}>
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
            <div style={{ fontWeight: 700, fontSize: 14 }}>{p.nom || "Planche"}</div>
            <div style={{ color: "#6b7a70", fontSize: 12, marginBottom: cultures.length ? 6 : 0 }}>
              {L.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}×{P.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}&nbsp;m
              {p.type ? ` · ${p.type}` : ""}
            </div>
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
          </div>
        </Html>
      )}
    </group>
  )
})

// ---- Objets de jardin (procéduraux) ---------------------------------------

function Objet({ o, semaine, raccord }: { o: Objet3D; semaine: number; raccord?: Raccord }) {
  const l = Math.max(0.01, o.largeur), p = Math.max(0.01, o.longueur)
  let node: React.ReactNode
  if (o.type === "allee" || o.type === "passage") node = <Allee l={l} p={p} couleur={o.couleur || OBJET_COLORS[o.type]} />
  else if (o.type === "eau") node = <Mare l={l} p={p} semaine={semaine} />
  else if (o.type === "haie") node = <Haie largeur={l} longueur={p} hauteur={typeObjet(o.type).hauteur3D} nom={o.nom} />
  else node = <Ouvrage type={typeOuvrage(o)} id={o.id} l={l} p={p} couleur={o.couleur} raccord={raccord} />
  return (
    <group position={[o.posX + o.largeur / 2, 0, o.posY + o.longueur / 2]} rotation={[0, -(o.rotation2D * Math.PI) / 180, 0]}>
      {node}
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
  /** Hauteur (px) des bandeaux posés en haut et en bas de la scène. */
  bandeaux?: number
}

function Navigation({ size, cx, cz, autoRotate, cadrage, bandeaux }: {
  size: number; cx: number; cz: number; autoRotate: boolean; cadrage?: Cadrage; bandeaux: number
}) {
  const camera = useThree(state => state.camera)
  const invalidate = useThree(state => state.invalidate)
  const aspect = useThree(state => state.size.width / state.size.height)
  const recul = useThree(state => reculVueBasse(state.size.height, bandeaux))
  const distance = Math.max(1.09, 1.17 / aspect) * recul
  const controles = React.useRef<React.ElementRef<typeof OrbitControls>>(null)
  const navigationManuelle = React.useRef(false)
  const precedent = React.useRef<Cadrage | undefined>(undefined)
  React.useLayoutEffect(() => {
    const vue = controles.current
    if (!vue || (navigationManuelle.current && cadrage === precedent.current)) return
    precedent.current = cadrage
    navigationManuelle.current = false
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
  // De loin, un plan proche à 3 cm ne laisserait plus assez de précision pour
  // départager le sol et l'image satellite posée 2 cm au-dessus.
  useFrame(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || !controles.current) return
    const recule = camera.position.distanceTo(controles.current.target) * 0.01
    const near = 2 ** Math.round(Math.log2(Math.min(1, Math.max(0.035, recule))))
    if (camera.near === near) return
    camera.near = near
    camera.updateProjectionMatrix()
  })
  return (
    <OrbitControls ref={controles}
      onStart={() => { navigationManuelle.current = true }}
      enableDamping dampingFactor={0.12} screenSpacePanning={false} zoomToCursor
      maxPolarAngle={Math.PI / 2 - 0.055} minDistance={0.42} maxDistance={size * 2.4 * distance}
      autoRotate={autoRotate} autoRotateSpeed={0.6}
    />
  )
}

export default function Garden3DScene({
  data, eau, fond, autoRotate = false, showLabels = false, selectedPlancheId = null, reperees, direPlancheNue, onSelectPlanche,
  catalogue: fourni, chargeCatalogue = true, children, apercu, paysage = false, heureSolaire = 14, voirContacts = false, cadrage, onReady, bandeaux = 0,
}: Garden3DSceneProps) {
  const { cx, cz, size } = React.useMemo(() => computeLayout(data, fond), [data, fond])
  const distant = useCatalogue3D(chargeCatalogue)
  const catalogue = fourni ?? distant
  const [hoverBed, setHoverBed] = React.useState<string | null>(null)
  React.useEffect(() => () => { document.body.style.cursor = "auto" }, [])
  // Une fonction neuve à chaque rendu de la page redessinerait toutes les planches.
  const choix = React.useRef(onSelectPlanche)
  React.useEffect(() => { choix.current = onSelectPlanche }, [onSelectPlanche])
  const choisir = React.useCallback((planche: Planche3D) => choix.current?.(planche), [])
  const budget = budgetPlants(data.planches)
  const semaine = data.semaine ?? 35
  const raccords = React.useMemo(() => raccorder(data.objets), [data.objets])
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
              hovered={hoverBed === p.id} selected={selectedPlancheId === p.id}
              nue={direPlancheNue?.(p.id) ?? "Aucune culture en cours"} onHover={setHoverBed} onSelect={choisir}
            />
          ))}
          {reperees && <Reperes planches={data.planches} ids={reperees} />}
          {(showLabels || eau || reperees) && (
            <Etiquettes planches={data.planches} eau={eau} reperees={reperees} noms={showLabels} cx={cx} cz={cz} survolId={hoverBed} selectionId={selectedPlancheId} />
          )}
          {data.objets.map((o) => (
            <Objet key={`o-${o.id}`} o={o} semaine={semaine} raccord={raccords.get(o.id)} />
          ))}
          <Verger arbres={data.arbres} semaine={semaine} catalogue={catalogue} />
        </group>
      </Pepiniere>
      </SolsVivants>
      <Navigation size={size} cx={cx} cz={cz} cadrage={cadrage} autoRotate={autoRotate} bandeaux={bandeaux} />
    </Canvas>
  )
}
