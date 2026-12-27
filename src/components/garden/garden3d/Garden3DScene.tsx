"use client"

import * as React from "react"
import { Canvas, useLoader, useThree } from "@react-three/fiber"
import { Html, Line, OrbitControls } from "@react-three/drei"
import * as THREE from "three"

import type { Garden3DData, Garden3DFond, Objet3D, Planche3D } from "./types"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import { phraseEtatEau } from "@/lib/jardin/phrases-eau"
import { abriPlanche, estAbri } from "@/lib/jardin/abris-plan"
import { nomCulture } from "./detail"
import { computeLayout } from "./layout"
import { OBJET_COLORS, shade } from "./procedural"
import { modeleCulture, useCatalogue3D, type Catalogue3D } from "./modeles"
import { Vegetation, Verger, Haie, Pepiniere } from "./Vegetation"
import { SOL, Allee, Lisiere, Prairie, Terre, Surface } from "./Sol"
import { SolsVivants } from "./TerreEau"
import { Bois, Abri } from "./Structures"
import { Ressource } from "./Ressource"
import { typeObjet } from "@/lib/jardin/objets-plan"
import { hashId, implantation, budgetPlants } from "./implantation"
import { Contacts } from "./Contacts"
import { Etiquettes } from "./Etiquettes"
import { reculVueBasse } from "./cadrage"
import { Mare } from "./Mare"
import { Paysage } from "./Paysage"
import { saisonArbre } from "./saisons"
import { directionSoleil } from "./soleil"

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
  const fields = React.useMemo(() => implantation(p, budget), [p, budget])
  const plants = React.useMemo(() => fields.flatMap(f => f.instances), [fields])

  const cible = fields.reduce((h, lot) => {
    const port = lot.modele === "ble" ? 4 : lot.modele === "mais" ? 2.7
      : ["laitue", "chou", "fraise", "courgette", "courge"].includes(lot.modele) ? 0.7 : 1.9
    return Math.max(h, ...lot.instances.map(pied => SOL + pied.size * port))
  }, 0.18)
  const abri = abriPlanche(p, objets)

  return (
    <group position={[cx, 0, cz]} rotation={[0, rotY, 0]}>
      <Terre l={L} p={P} graine={seed} plants={plants} aspect={eau?.aspect} />
      <Lisiere l={L} p={P} graine={seed} />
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
      {fields.map(({ id, culture, ...lot }) => <Vegetation key={id} {...lot} url={apercu && apercu.nom === culture.espece.id ? apercu.url : modeleCulture(catalogue, culture, lot.croissance, hashId(id))} baseY={SOL - 0.006} fletrissement={eau?.fletris[culture.id]} />)}
      {voirContacts && cultures.length > 1 && <Contacts lots={fields} />}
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

function Objet({ o }: { o: Objet3D }) {
  const cx = o.posX + o.largeur / 2
  const cz = o.posY + o.longueur / 2
  const rotY = -(o.rotation2D * Math.PI) / 180
  const color = o.couleur || OBJET_COLORS[o.type] || OBJET_COLORS.autre
  // Hauteur bâtie du catalogue partagé (0 pour les objets rendus au sol).
  const hBati = typeObjet(o.type).hauteur3D

  let node: React.ReactNode
  const l = Math.max(0.01, o.largeur), p = Math.max(0.01, o.longueur)
  if (o.type === "allee" || o.type === "passage") {
    node = <Allee l={l} p={p} couleur={color} />
  } else if (o.type === "bordure" || o.type === "cloture" || o.type === "poteau") {
    node = <Bois type={o.type} l={l} p={p} h={hBati || 0.14} couleur={o.couleur ?? undefined} />
  } else if (o.type === "eau") {
    node = <Mare l={l} p={p} />
  } else if (estAbri(o)) {
    node = <Abri l={l} p={p} />
  } else if (o.type === "compost") {
    node = (
      <>
        <Bois type="compost" l={l} p={p} h={0.85} />
        <mesh position={[0, 0.32, 0]} receiveShadow>
          <boxGeometry args={[l, 0.64, p]} />
          <Surface nom="terre" couleur="#886854" />
        </mesh>
      </>
    )
  } else if (o.type === "mur") {
    node = (
      <mesh position={[0, hBati / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[l, hBati, p]} />
        <Surface nom="gravier" couleur={color} relief={0.25} />
      </mesh>
    )
  } else if (o.type === "batiment") {
    const h = hBati
    const pente = Math.atan2(Math.min(1.2, l * 0.21), l / 2)
    const pan = l / 2 + 0.12
    node = (
      <>
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[o.largeur, h, o.longueur]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
        {[-1, 1].map(sens => (
          <mesh key={sens} rotation={[0, 0, -sens * pente]}
            position={[sens * pan / 2, h + (l - pan) / 2 * Math.tan(pente), 0]} castShadow receiveShadow>
            <boxGeometry args={[pan / Math.cos(pente), 0.11, p + 0.24]} />
            <meshStandardMaterial color={shade(color, -0.37)} metalness={0.25} roughness={0.65} />
          </mesh>
        ))}
        <mesh position={[0, h, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[l / 2, 1, l / 2 * Math.tan(pente)]} castShadow receiveShadow>
          <cylinderGeometry args={[1, 1, p, 4]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
      </>
    )
  } else if (o.type === "haie") {
    node = <Haie largeur={l} longueur={p} hauteur={hBati} />
  } else {
    node = (
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.largeur, 0.4, o.longueur]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
    )
  }
  return (
    <group position={[cx, 0, cz]} rotation={[0, rotY, 0]}>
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
      camera.position.set(...cadrage.recul).multiplyScalar(Math.max(1, Math.min(1.72, 0.80 / aspect))).add(vue.target)
    } else {
      vue.target.set(0, 0, 0)
      camera.position.set(0.49, 0.79, 0.88).multiplyScalar(size * distance)
    }
    camera.lookAt(vue.target)
    vue.update()
    invalidate()
  }, [camera, distance, size, cx, cz, cadrage, aspect, invalidate])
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
  const { saison } = saisonArbre(semaine)
  const [est, haut, sud] = directionSoleil(semaine, heureSolaire, 46.5, data.jourAnnee)
  const sun: [number, number, number] = [est * size * 1.6, haut * size * 1.6, sud * size * 1.6]
  const ciel = haut < 0.32 ? "#f3e7d8" : "#cbdfea"
  const half = size * 0.79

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
      camera={{ fov: 42, near: 0.035, far: size * 14 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
    >
      <color attach="background" args={[ciel]} />
      <fog attach="fog" args={[ciel, size * 1.8, size * 4.7]} />
      <hemisphereLight args={["#eef6ff", "#baa983", 1.75 + 0.45 * (1 - haut)]} />
      <directionalLight
        castShadow
        position={sun}
        intensity={Math.min(3.2, Math.max(0, haut * 14))}
        color={haut < 0.35 ? "#ffe5c5" : "#fff4df"}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={0.5}
        shadow-camera-far={size * 4}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-bias={-0.00012}
        shadow-normalBias={0.007}
      />
      <Prairie size={size} saison={saison} />
      {paysage && <Paysage size={size} saison={saison} />}
      <SolsVivants>
      <Pepiniere>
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
            <Objet key={`o-${o.id}`} o={o} />
          ))}
          <Verger arbres={data.arbres} semaine={semaine} catalogue={catalogue} />
        </group>
      </Pepiniere>
      </SolsVivants>
      <Navigation size={size} cx={cx} cz={cz} cadrage={cadrage} autoRotate={autoRotate} bandeaux={bandeaux} />
    </Canvas>
  )
}
