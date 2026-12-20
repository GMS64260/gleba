"use client"

import * as React from "react"
import { Canvas, useLoader, useThree } from "@react-three/fiber"
import { Html, OrbitControls } from "@react-three/drei"
import * as THREE from "three"

import type { Garden3DData, Garden3DFond, Objet3D, Planche3D } from "./types"
import { computeLayout } from "./layout"
import { OBJET_COLORS, shade, placerPlants } from "./procedural"
import { portCulture, modelPourCulture } from "./gltf-map"
import { Vegetation, Verger, Haie, Pepiniere } from "./Vegetation"
import { SOL, Allee, Lisiere, Prairie, Terre, Surface } from "./Sol"
import { Bois, Abri } from "./Structures"
import { Ressource } from "./Ressource"
import { typeObjet } from "@/lib/jardin/objets-plan"
import { empreintePlantMetres } from "@/lib/plan/unites-plants"

function hashId(id: string | number): number {
  const s = String(id)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h) % 100000
}

function Contour({ l, p, selected }: { l: number; p: number; selected: boolean }) {
  const cadre = React.useMemo(() => {
    const x = l / 2, z = p / 2, ep = selected ? 0.036 : 0.022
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
      <meshBasicMaterial color={selected ? "#34d399" : "#ffd78a"} toneMapped={false} />
    </mesh>
  )
}

interface BedProps {
  p: Planche3D
  showLabels: boolean
  hovered: boolean
  selected: boolean
  budget: number
  onHover: (id: string | null) => void
  onSelect?: (planche: Planche3D) => void
}

const Bed = React.memo(function Bed({ p, showLabels, hovered, selected, onHover, onSelect, budget }: BedProps) {
  const L = Math.max(0.01, p.largeur ?? 1)
  const P = Math.max(0.01, p.longueur ?? 1)
  const cx = (p.posX ?? 0) + L / 2
  const cz = (p.posY ?? 0) + P / 2
  const rotY = -((p.rotation2D ?? 0) * Math.PI) / 180
  const seed = hashId(p.id)
  const cultures = p.cultures
  const { fields, plants } = React.useMemo(() => {
    const bandWidth = L / Math.max(1, cultures.length)
    const fields = cultures.map((c, k) => {
      const centre = -L / 2 + bandWidth * (k + 0.5)
      const pieds = placerPlants(bandWidth, P, empreintePlantMetres(c), c.croissance, seed + c.id * 101, budget, c)
      return {
        id: c.id, url: modelPourCulture(c), ...portCulture(c),
        instances: pieds.map(pl => ({ x: pl.x + centre, z: pl.z, size: pl.r * 2, rotY: pl.rotY })),
      }
    })
    return { fields, plants: fields.flatMap(f => f.instances) }
  }, [cultures, L, P, seed, budget])

  const noms = [...new Set(cultures.map((c) => c.espece?.nom).filter(Boolean))] as string[]
  const cible = fields.reduce((h, lot) => {
    const port = lot.modele === "ble" ? 4 : lot.modele === "mais" ? 2.7
      : ["laitue", "chou", "fraise", "courgette", "courge"].includes(lot.modele) ? 0.7 : 1.9
    return Math.max(h, ...lot.instances.map(pied => SOL + pied.size * port))
  }, 0.18)
  const isSerre = p.type ? /serre|tunnel|ch[aâ]ssis/i.test(p.type) : false

  return (
    <group position={[cx, 0, cz]} rotation={[0, rotY, 0]}>
      <Terre l={L} p={P} graine={seed} plants={plants} />
      <Lisiere l={L} p={P} graine={seed} />
      {(hovered || selected) && <Contour l={L} p={P} selected={selected} />}
      {/* Cible de survol invisible couvrant le volume de la planche (cultures
          comprises) → détail au survol, sans gêner l'orbite. */}
      <mesh
        position={[0, cible / 2, 0]}
        onPointerOver={(e) => { e.stopPropagation(); onHover(p.id); document.body.style.cursor = "pointer" }}
        onPointerOut={(e) => { e.stopPropagation(); onHover(null); document.body.style.cursor = "auto" }}
        onClick={(e) => { e.stopPropagation(); if (e.delta < 5) onSelect?.(p) }}
      >
        <boxGeometry args={[L, cible, P]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {fields.map(({ id, ...lot }) => <Vegetation key={id} {...lot} baseY={SOL - 0.008} />)}
      {isSerre && <Abri l={L} p={P} bas={/ch[aâ]ssis/i.test(p.type ?? "")} />}
      {/* Étiquette */}
      {showLabels && !hovered && noms.length > 0 && (
        <Html position={[0, SOL + 0.6, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div
            style={{
              whiteSpace: "nowrap",
              background: "rgba(255,255,255,0.92)",
              color: "#1f2a24",
              font: "600 13px system-ui, sans-serif",
              padding: "3px 9px",
              borderRadius: 999,
              boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
            }}
          >
            {noms.slice(0, 2).join(" · ")}
            {noms.length > 2 ? ` +${noms.length - 2}` : ""}
          </div>
        </Html>
      )}
      {/* Encart de détails au survol — taille fixe (lisible à tout zoom) */}
      {hovered && (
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
                    <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.espece?.nom || "Culture"}</span>
                    <span style={{ color: "#0f8a5f", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{Math.round(c.croissance * 100)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: "#6b7a70", fontStyle: "italic" }}>Aucune culture en cours</div>
            )}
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
    node = (
      <>
        <mesh position={[0, 0.06, 0]} receiveShadow>
          <boxGeometry args={[o.largeur, 0.12, o.longueur]} />
          <meshStandardMaterial color="#3f2f22" roughness={1} />
        </mesh>
        <mesh position={[0, 0.13, 0]}>
          <boxGeometry args={[Math.max(l * 0.8, l - 0.1), 0.02, Math.max(p * 0.8, p - 0.1)]} />
          <meshStandardMaterial color="#528888" roughness={0.15} metalness={0.08} transparent opacity={0.86} />
        </mesh>
      </>
    )
  } else if (o.type === "serre" || o.type === "tunnel") {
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

export interface Garden3DSceneProps {
  data: Garden3DData
  fond?: Garden3DFond | null
  autoRotate?: boolean
  showLabels?: boolean
  selectedPlancheId?: string | null
  onSelectPlanche?: (planche: Planche3D) => void
}

function Navigation({ size, autoRotate }: { size: number; autoRotate: boolean }) {
  const camera = useThree(state => state.camera)
  const aspect = useThree(state => state.size.width / state.size.height)
  const distance = Math.max(1.09, 1.17 / aspect)
  const navigationManuelle = React.useRef(false)
  React.useLayoutEffect(() => {
    // Une variation d’envergure sur la barre de temps ne doit pas annuler un zoom.
    if (navigationManuelle.current) return
    camera.position.set(0.49, 0.79, 0.88).multiplyScalar(size * distance)
    camera.lookAt(0, 0, 0)
  }, [camera, distance, size])
  return (
    <OrbitControls
      onStart={() => { navigationManuelle.current = true }}
      enableDamping dampingFactor={0.12} screenSpacePanning={false} zoomToCursor
      maxPolarAngle={Math.PI / 2 - 0.07} minDistance={0.72} maxDistance={size * 2.4 * distance}
      autoRotate={autoRotate} autoRotateSpeed={0.6}
    />
  )
}

export default function Garden3DScene({ data, fond, autoRotate = false, showLabels = false, selectedPlancheId = null, onSelectPlanche }: Garden3DSceneProps) {
  const { cx, cz, size } = React.useMemo(() => computeLayout(data, fond), [data, fond])
  const [hoverBed, setHoverBed] = React.useState<string | null>(null)
  React.useEffect(() => () => { document.body.style.cursor = "auto" }, [])
  const budget = React.useMemo(() => {
    const total = data.planches.reduce((n, p) => n + p.cultures.length, 0)
    return Math.max(16, Math.min(160, Math.floor(4800 / Math.max(1, total))))
  }, [data.planches])
  const sun: [number, number, number] = [-size * 0.74, size * 0.95, size * 0.38]
  const half = size * 0.79

  return (
    <Canvas
      shadows="soft"
      frameloop="demand"
      dpr={[1, 1.6]}
      camera={{ fov: 42, near: 0.035, far: size * 14 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
    >
      <color attach="background" args={["#d6e5ec"]} />
      <fog attach="fog" args={["#d6e5ec", size * 2.85, size * 5]} />
      <hemisphereLight args={["#e2eeff", "#ab986f", 1.65]} />
      <directionalLight
        castShadow
        position={sun}
        intensity={2.95}
        color="#fff4e0"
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
      <Prairie size={size} />
      <Pepiniere>
        <group position={[-cx, 0, -cz]}>
          {fond && <Ressource key={fond.image} fallback={null}><Fond fond={fond} /></Ressource>}
          {data.planches.map((p) => (
            <Bed
              key={`b-${p.id}`} p={p} budget={budget} showLabels={showLabels}
              hovered={hoverBed === p.id} selected={selectedPlancheId === p.id}
              onHover={setHoverBed} onSelect={onSelectPlanche}
            />
          ))}
          {data.objets.map((o) => (
            <Objet key={`o-${o.id}`} o={o} />
          ))}
          <Verger arbres={data.arbres} />
        </group>
      </Pepiniere>
      <Navigation size={size} autoRotate={autoRotate} />
    </Canvas>
  )
}
