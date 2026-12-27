"use client"

import * as React from "react"

import { formatDistance } from "@/lib/plan-fond-utils"
import { abriPlanche, estAbri } from "@/lib/jardin/abris-plan"
import { couleurObjet, typeObjet } from "@/lib/jardin/objets-plan"
import { etiquettePlanche, largeurTexte } from "@/lib/jardin/etiquette-planche"
import { empriseNomPlanche } from "@/lib/jardin/cadre-plan"
import { COULEURS_TYPES_ARBRE } from "@/lib/verger/types-arbre"
import { DEFAULT_LAYERS, type GardenLayers } from "@/lib/jardin/calques"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import { mentionEau, phraseEtatEau } from "@/lib/jardin/phrases-eau"
import { CoucheArrosage } from "./arrosage/CoucheArrosage"
import { TraceGoutte } from "./arrosage/GoutteEau"
import { etatGoutte } from "./arrosage/tons"
import { formatNombre } from "@/lib/format-utils"

export interface SelectionItem {
  type: 'planche' | 'objet' | 'arbre'
  id: string | number
}

interface PlancheWithCulture {
  id: string
  nom: string
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
  ilot: string | null
  type?: string | null // Serre, Tunnel, Châssis, Plein champ… (couvert translucide)
  cultures: {
    id: number
    nbRangs: number | null
    espacement: number | null
    // Fraction de croissance à la date affichée (plan vivant) : 1 = adulte.
    croissance?: number | null
    itp: {
      espacementRangs: number | null
      espacement: number | null
    } | null
    espece: {
      id: string
      nom: string | null
      couleur: string | null
      etalement: number | null
      famille: { id?: string; couleur: string | null } | null
    }
  }[]
}

interface ObjetJardin {
  id: number
  nom: string | null
  type: string
  largeur: number
  longueur: number
  posX: number
  posY: number
  rotation2D: number
  couleur: string | null
}

interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
  variete: string | null
  posX: number
  posY: number
  envergure: number
  // Projection adulte : cercle pointillé. Priorité au champ de l'arbre,
  // repli sur l'étalement de l'espèce du catalogue.
  envergureAdulte?: number | null
  especeEtalement?: number | null
  couleur: string | null
}

/** Diamètre adulte projeté d'un arbre (m), ou null si inconnu/inférieur à l'actuel. */
function envergureProjetee(arbre: Arbre): number | null {
  const projetee = arbre.envergureAdulte ?? arbre.especeEtalement ?? null
  return projetee && projetee > arbre.envergure ? projetee : null
}

// Les couleurs par défaut des objets viennent du catalogue partagé
// (@/lib/jardin/objets-plan) : 2D, 3D et écran d'édition doivent s'accorder.

// Couleurs par défaut pour les types d'arbres : liste unique
// (src/lib/verger/types-arbre.ts), lianes et forestiers compris.
const ARBRE_COLORS: Record<string, string> = COULEURS_TYPES_ARBRE

interface BackgroundImageSettings {
  image: string | null // Data URL ou URL
  opacity: number // 0-1
  scale: number // metres par pixel de l'image originale
  offsetX: number // decalage X en metres
  offsetY: number // decalage Y en metres
  rotation: number // rotation en degres
  // Contours de parcelle en PIXELS image : dessinés dans le même repère que
  // la photo, ils suivent calibration/décalage/rotation
  contour?: number[][][] | null
}

// ---- Rendu « organique » : helpers déterministes (stables entre renders) ----

/** Pseudo-aléatoire déterministe 0..1 dérivé d'une graine entière. */
function rnd(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Mélange une couleur hex vers le blanc (amt > 0) ou le noir (amt < 0). */
function shade(hex: string, amt: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const target = amt > 0 ? 255 : 0
  const mix = (c: number) => Math.max(0, Math.min(255, Math.round(c + (target - c) * Math.abs(amt))))
  const r = mix((n >> 16) & 255)
  const g = mix((n >> 8) & 255)
  const b = mix(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`
}

/** Id d'élément SVG sûr dérivé d'une couleur (#22c55e → 22c55e). */
const colorId = (hex: string) => hex.replace(/[^0-9a-zA-Z]/g, "")

// ---- Silhouettes végétales par famille botanique -------------------------
//
// Chaque culture est dessinée avec une silhouette « vue de dessus » propre à
// sa famille : un buisson de Solanacées ne ressemble pas à des fanes de
// carotte ni à un plant d'ail. Tout est procédural (aucun asset) ; le jour où
// un pack de sprites SVG existe, il suffira de remplacer le contenu du
// symbole <defs> correspondant — les <use> instanciés ne changent pas.

type Silhouette =
  | 'rosette'      // défaut : salades, choux, épinards…
  | 'buisson'      // Solanacées : feuillage vert + fruits colorés à maturité
  | 'grandes-feuilles' // Cucurbitacées : larges lobes + gros fruit
  | 'fanes'        // Apiacées : fanes fines plumeuses, collet coloré
  | 'dressee'      // Alliacées : tiges fines en éventail
  | 'folioles'     // Fabacées : petites folioles rondes + gousses
  | 'lames'        // Poacées : longues lames croisées
  | 'touffe'       // Lamiacées (aromatiques) : coussin dense

const SILHOUETTES_FAMILLE: Record<string, Silhouette> = {
  Solanaceae: 'buisson',
  Cucurbitaceae: 'grandes-feuilles',
  Apiaceae: 'fanes',
  Alliaceae: 'dressee',
  Amaryllidaceae: 'dressee',
  Fabaceae: 'folioles',
  Poaceae: 'lames',
  Lamiaceae: 'touffe',
}

function silhouettePour(familleId: string | null | undefined): Silhouette {
  return (familleId && SILHOUETTES_FAMILLE[familleId]) || 'rosette'
}

/** Ces silhouettes affichent des fruits/gousses quand la culture approche la maturité. */
const SILHOUETTES_A_FRUITS: Silhouette[] = ['buisson', 'grandes-feuilles', 'folioles']

const VERTS_FEUILLAGE = ['#4f7d2b', '#5c9134', '#436e23']

/**
 * Contour de couronne organique : cercle de rayon r déformé par un bruit
 * déterministe (seed) puis lissé en courbes de Bézier (Catmull-Rom).
 */
function blobPath(r: number, seed: number): string {
  const n = 9
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2
    const rr = r * (0.88 + 0.22 * rnd(seed * 13 + i))
    pts.push({ x: Math.cos(angle) * rr, y: Math.sin(angle) * rr })
  }
  let d = `M ${pts[0].x.toFixed(3)} ${pts[0].y.toFixed(3)}`
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]
    const p1 = pts[i]
    const p2 = pts[(i + 1) % n]
    const p3 = pts[(i + 2) % n]
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${c1x.toFixed(3)} ${c1y.toFixed(3)}, ${c2x.toFixed(3)} ${c2y.toFixed(3)}, ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`
  }
  return d + " Z"
}

/** Ellipse orientée vers l'extérieur, à `dist` du centre sous l'angle `deg`. */
function petale(deg: number, dist: number, rx: number, ry: number, fill: string, key?: number | string) {
  const rad = (deg * Math.PI) / 180
  const cx = Math.cos(rad) * dist
  const cy = Math.sin(rad) * dist
  return (
    <ellipse
      key={key ?? deg}
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      transform={`rotate(${deg} ${cx.toFixed(3)} ${cy.toFixed(3)})`}
      fill={fill}
    />
  )
}

/**
 * Symboles <defs> d'une culture : `feuillage-<id>` (silhouette unitaire,
 * rayon ≈ 1) et, pour les familles fruitières, `fruits-<id>` superposé quand
 * la culture approche la maturité.
 */
function defsCulture(cultureId: number, silhouette: Silhouette, couleur: string, seed: number) {
  const vert = VERTS_FEUILLAGE[Math.floor(rnd(seed) * VERTS_FEUILLAGE.length)]
  const vertFonce = shade(vert, -0.22)
  const feuillageId = `feuillage-${cultureId}`
  const fruitsId = `fruits-${cultureId}`
  const strokeFruit = shade(couleur, -0.3)

  switch (silhouette) {
    case 'buisson': // Solanacées : buisson vert, fruits colorés
      return (
        <>
          <g id={feuillageId}>
            {[0, 51, 103, 154, 206, 257, 309].map(a => petale(a, 0.5, 0.58, 0.3, vert))}
            <circle r={0.4} fill={vertFonce} />
            <circle cx={-0.15} cy={-0.18} r={0.2} fill="#ffffff" opacity={0.15} />
          </g>
          <g id={fruitsId}>
            <circle cx={0.28} cy={0.12} r={0.19} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
            <circle cx={-0.3} cy={0.22} r={0.16} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
            <circle cx={-0.05} cy={-0.32} r={0.17} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
          </g>
        </>
      )
    case 'grandes-feuilles': // Cucurbitacées : larges lobes, gros fruit
      return (
        <>
          <g id={feuillageId}>
            {[20, 92, 164, 236, 308].map(a => {
              const rad = (a * Math.PI) / 180
              return (
                <circle
                  key={a}
                  cx={Math.cos(rad) * 0.45}
                  cy={Math.sin(rad) * 0.45}
                  r={0.52}
                  fill={vert}
                />
              )
            })}
            <circle r={0.34} fill={vertFonce} />
            <circle cx={-0.18} cy={-0.2} r={0.22} fill="#ffffff" opacity={0.14} />
          </g>
          <g id={fruitsId}>
            <circle cx={0.3} cy={0.28} r={0.3} fill={couleur} stroke={strokeFruit} strokeWidth={0.035} />
            <circle cx={0.22} cy={0.2} r={0.09} fill="#ffffff" opacity={0.25} />
          </g>
        </>
      )
    case 'fanes': // Apiacées : fanes plumeuses, collet coloré au centre
      return (
        <g id={feuillageId}>
          {Array.from({ length: 12 }).map((_, i) =>
            petale(i * 30 + rnd(seed + i) * 12, 0.42, 0.5, 0.055, i % 2 ? vert : vertFonce, i)
          )}
          <circle r={0.16} fill={couleur} stroke={strokeFruit} strokeWidth={0.025} />
        </g>
      )
    case 'dressee': // Alliacées : tiges fines en étoile
      return (
        <g id={feuillageId}>
          {Array.from({ length: 8 }).map((_, i) =>
            petale(i * 45 + rnd(seed + i) * 16, 0.4, 0.55, 0.07, i % 2 ? couleur : shade(couleur, -0.18), i)
          )}
          <circle r={0.12} fill={shade(couleur, -0.25)} />
        </g>
      )
    case 'folioles': // Fabacées : folioles rondes, gousses à maturité
      return (
        <>
          <g id={feuillageId}>
            {Array.from({ length: 9 }).map((_, i) => {
              const rad = ((i * 40 + rnd(seed + i) * 20) * Math.PI) / 180
              const dist = i % 2 ? 0.62 : 0.32
              return (
                <circle
                  key={i}
                  cx={Math.cos(rad) * dist}
                  cy={Math.sin(rad) * dist}
                  r={0.26}
                  fill={i % 3 ? vert : vertFonce}
                />
              )
            })}
          </g>
          <g id={fruitsId}>
            {[25, 145, 265].map(a => petale(a, 0.42, 0.3, 0.075, couleur))}
          </g>
        </>
      )
    case 'lames': // Poacées : longues lames croisées
      return (
        <g id={feuillageId}>
          {[0, 45, 90, 135].map(a => petale(a, 0, 0.9, 0.09, a % 90 ? vertFonce : vert))}
          <circle r={0.13} fill={couleur} />
        </g>
      )
    case 'touffe': // Lamiacées : coussin dense
      return (
        <g id={feuillageId}>
          {Array.from({ length: 11 }).map((_, i) => {
            const rad = rnd(seed + i * 3) * Math.PI * 2
            const dist = rnd(seed + i * 7) * 0.55
            return (
              <circle
                key={i}
                cx={Math.cos(rad) * dist}
                cy={Math.sin(rad) * dist}
                r={0.3}
                fill={i % 3 === 2 ? shade(couleur, -0.18) : couleur}
              />
            )
          })}
          <circle cx={-0.12} cy={-0.15} r={0.18} fill="#ffffff" opacity={0.16} />
        </g>
      )
    default: // rosette : 6 lobes orientés vers l'extérieur + cœur éclairci
      return (
        <g id={feuillageId}>
          {[0, 60, 120, 180, 240, 300].map(a => petale(a, 0.52, 0.55, 0.38, couleur))}
          <circle r={0.45} fill={shade(couleur, 0.15)} />
          <circle cx={-0.15} cy={-0.18} r={0.22} fill="#ffffff" opacity={0.22} />
        </g>
      )
  }
}

export type GardenTool = 'select' | 'measure' | 'calibrate' | 'fond'

/** Liaison d'association entre deux planches (calque « associations »). */
export interface LiaisonAssociation {
  x1: number
  y1: number
  x2: number
  y2: number
  type: 'favorable' | 'incompatible'
}

interface GardenViewProps {
  planches: PlancheWithCulture[]
  objets?: ObjetJardin[]
  arbres?: Arbre[]
  editable?: boolean
  selection?: SelectionItem[]
  onSelectionChange?: (selection: SelectionItem[]) => void
  /** Tap confirmé ou activation clavier ; ne se déclenche jamais au début d'un geste. */
  onSelectionActivate?: (selection: SelectionItem[]) => void
  onGroupMove?: (dx: number, dy: number) => void
  onPlancheMove?: (id: string, x: number, y: number) => void
  onObjetMove?: (id: number, x: number, y: number) => void
  onArbreMove?: (id: number, x: number, y: number) => void
  onArbreMoveEnd?: (
    id: number,
    x: number,
    y: number,
    startX: number,
    startY: number
  ) => void
  scale?: number // pixels per meter
  onScaleChange?: (scale: number) => void
  /** Chaque nouvelle valeur ramène le défilement au cadrage d'ouverture (Recentrer). */
  recadrage?: number
  /**
   * Cadre limité à ce qui est affiché. Par défaut, le cadre compte les noms
   * des planches et la projection adulte des arbres même masqués : masquer
   * un calque ne fait pas sauter le plan. La tuile Plan de l'accueil, qui les
   * masque toujours, cadre sur ce qu'elle montre, comme la boîte qu'elle
   * donne au plan (D357).
   */
  cadreAffichageSeul?: boolean
  // Couleurs personnalisables
  plancheColor?: string
  selectedColor?: string
  gridColor?: string
  // Image de fond
  backgroundImage?: BackgroundImageSettings
  // Outil actif : 'measure' = règle 2 points, 'calibrate' = calibration du
  // fond, 'fond' = glisser l'image de fond pour la caler sous les planches
  tool?: GardenTool
  // Calibration : appelé avec les 2 points cliqués (coordonnées monde, mètres)
  onCalibrate?: (p1: { x: number; y: number }, p2: { x: number; y: number }) => void
  // Outil 'fond' : décalage cumulatif de l'image, en mètres du plan
  onFondMove?: (dx: number, dy: number) => void
  // Calques togglables (fond, grille, étiquettes, projection adulte, associations)
  layers?: Partial<GardenLayers>
  // Liaisons d'association entre planches (rendues si layers.associations)
  liaisons?: LiaisonAssociation[]
  /** Calque « Arrosage » : manque d'eau par planche. Absent, le plan reste tel quel. */
  eau?: ReadonlyMap<string, EauPlanche>
}

export function GardenView({
  planches,
  objets = [],
  arbres = [],
  editable = false,
  selection = [],
  onSelectionChange,
  onSelectionActivate,
  onGroupMove,
  onPlancheMove,
  onObjetMove,
  onArbreMove,
  onArbreMoveEnd,
  scale = 50,
  onScaleChange,
  recadrage,
  cadreAffichageSeul = false,
  plancheColor = "#8B5A2B",
  selectedColor = "#3f6b4f",
  gridColor = "#e5e7eb",
  backgroundImage,
  tool = 'select',
  onCalibrate,
  onFondMove,
  layers,
  liaisons,
  eau,
}: GardenViewProps) {
  const calques: GardenLayers = { ...DEFAULT_LAYERS, ...layers }
  // Valeurs simples pour le cadrage : `calques` est un objet neuf à chaque rendu.
  const nomsDansLeCadre = !cadreAffichageSeul || calques.etiquettes
  const projectionDansLeCadre = !cadreAffichageSeul || calques.projectionAdulte
  const svgRef = React.useRef<SVGSVGElement>(null)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = React.useState<{ type: 'planche' | 'objet' | 'arbre'; id: string | number } | null>(null)
  const [groupDrag, setGroupDrag] = React.useState<{ startX: number; startY: number; lastX: number; lastY: number } | null>(null)
  const [marquee, setMarquee] = React.useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null)
  const [offset, setOffset] = React.useState({ x: 0, y: 0 })
  const [hasMoved, setHasMoved] = React.useState(false)
  const arbreDragRef = React.useRef<{
    id: number
    startX: number
    startY: number
    x: number
    y: number
  } | null>(null)
  const [viewBox, setViewBox] = React.useState({ x: -1, y: -1, w: 20, h: 15 })
  const [bgImageSize, setBgImageSize] = React.useState<{ width: number; height: number } | null>(null)
  const [containerSize, setContainerSize] = React.useState({ width: 0, height: 0 })
  const activePointers = React.useRef(new Map<number, { x: number; y: number }>())
  const pinchStart = React.useRef<{ distance: number; scale: number } | null>(null)
  const tapSelection = React.useRef<{ pointerId: number; x: number; y: number; seuil: number; selection: SelectionItem[] } | null>(null)

  // Pan du plan : glisser sur le fond fait défiler le conteneur. La sélection
  // rectangle (marquee) reste disponible via Maj+glisser. Le pan travaille en
  // coordonnées écran, car le défilement change le mapping écran→SVG.
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const panStart = React.useRef<{ clientX: number; clientY: number; scrollLeft: number; scrollTop: number } | null>(null)
  const [panning, setPanning] = React.useState(false)

  // D384 : le glissement fait défiler ce conteneur ; « Recentrer » le ramène
  // donc au cadrage d'ouverture en plus de l'échelle, sinon le haut du plan
  // restait hors champ.
  React.useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    scroller.scrollLeft = 0
    scroller.scrollTop = 0
  }, [recadrage])

  // Outils mesure/calibration : points cliqués (monde, mètres) + survol live.
  // Le point n'est posé qu'au pointerup si le doigt/curseur n'a pas bougé,
  // pour ne pas parasiter le pinch-zoom à deux doigts.
  const toolActive = tool !== 'select'
  const [toolPoints, setToolPoints] = React.useState<{ x: number; y: number }[]>([])
  const [toolHover, setToolHover] = React.useState<{ x: number; y: number } | null>(null)
  const toolDown = React.useRef<{ clientX: number; clientY: number } | null>(null)

  // Outil 'fond' : dernier point (monde) du glisser en cours. Le viewBox est
  // figé pendant ce glisser (fondDragging), pour la même raison que le drag
  // d'un élément : le recalculer à chaque mousemove fausse le mapping écran→SVG.
  const fondDrag = React.useRef<{ x: number; y: number } | null>(null)
  const [fondDragging, setFondDragging] = React.useState(false)

  React.useEffect(() => {
    // Changement d'outil → repartir de zéro
    setToolPoints([])
    setToolHover(null)
    toolDown.current = null
  }, [tool])

  // Memoized selection sets for O(1) lookup
  const selectedPlanches = React.useMemo(() => new Set(
    selection.filter(s => s.type === 'planche').map(s => s.id as string)
  ), [selection])
  const selectedObjets = React.useMemo(() => new Set(
    selection.filter(s => s.type === 'objet').map(s => s.id as number)
  ), [selection])
  const selectedArbres = React.useMemo(() => new Set(
    selection.filter(s => s.type === 'arbre').map(s => s.id as number)
  ), [selection])

  // Convert client coordinates to SVG coordinates
  const clientToSvg = React.useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return null
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const ctm = svg.getScreenCTM()
    if (!ctm) return null
    return pt.matrixTransform(ctm.inverse())
  }, [])

  // Observer la taille du conteneur parent (pas le SVG)
  React.useEffect(() => {
    const el = containerRef.current
    if (!el) return
    // Mesurer immédiatement
    setContainerSize({ width: el.clientWidth, height: el.clientHeight })
    const ro = new ResizeObserver(() => {
      setContainerSize({ width: el.clientWidth, height: el.clientHeight })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Charger les dimensions de l'image de fond
  React.useEffect(() => {
    if (!backgroundImage?.image) {
      setBgImageSize(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      setBgImageSize({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.src = backgroundImage.image
  }, [backgroundImage?.image])

  // Calculer la taille du jardin basée sur les planches, objets, arbres ET image de fond
  React.useEffect(() => {
    // Audit 2026-07 (#25) : ne PAS recalculer le viewBox pendant un drag. Le
    // mapping écran→SVG (getScreenCTM) dépend du viewBox ; le recalculer à
    // chaque mousemove décalait la conversion, faisant « fuir » l'élément
    // déplacé vers des coordonnées de plus en plus négatives. Le viewBox est
    // figé le temps du drag puis réajusté à la fin (dragging → null).
    // Même règle pour un déplacement groupé : le cadre bougeait pendant le
    // geste et deux planches déplacées ensemble étaient enregistrées trop loin.
    if (dragging || groupDrag || fondDragging) return

    // Inclure l'image de fond meme s'il n'y a pas d'elements
    const hasElements = planches.length > 0 || objets.length > 0 || arbres.length > 0
    const hasBackground = backgroundImage?.image && bgImageSize

    if (!hasElements && !hasBackground) return

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity

    // Les éléments tournent autour de leur centre. Compter leur emprise
    // réelle évite de rogner les rangs horizontaux au bord du plan.
    const inclure = (x: number, y: number, w: number, h: number, rotation: number) => {
      const angle = rotation * Math.PI / 180
      const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
      const dx = (w * cos + h * sin) / 2, dy = (w * sin + h * cos) / 2
      minX = Math.min(minX, x + w / 2 - dx)
      minY = Math.min(minY, y + h / 2 - dy)
      maxX = Math.max(maxX, x + w / 2 + dx)
      maxY = Math.max(maxY, y + h / 2 + dy)
    }
    if (hasBackground && bgImageSize) {
      inclure(backgroundImage.offsetX, backgroundImage.offsetY,
        bgImageSize.width * backgroundImage.scale, bgImageSize.height * backgroundImage.scale, backgroundImage.rotation)
    }
    for (const p of planches) inclure(p.posX ?? 0, p.posY ?? 0, p.largeur ?? 0.8, p.longueur ?? 2, p.rotation2D ?? 0)
    for (const o of objets) inclure(o.posX, o.posY, o.largeur, o.longueur, o.rotation2D)

    arbres.forEach(a => {
      // Inclure la projection adulte (cercle pointillé) dans le cadrage
      const r = Math.max(a.envergure, projectionDansLeCadre ? envergureProjetee(a) ?? 0 : 0) / 2
      minX = Math.min(minX, a.posX - r)
      minY = Math.min(minY, a.posY - r)
      maxX = Math.max(maxX, a.posX + r)
      maxY = Math.max(maxY, a.posY + r)
    })

    // Si aucune bound trouvee, utiliser des valeurs par defaut
    if (minX === Infinity) minX = 0
    if (minY === Infinity) minY = 0
    if (maxX === -Infinity) maxX = 10
    if (maxY === -Infinity) maxY = 8

    // Dans l’éditeur, l’origine reste toujours dans le cadre (x, y ≤ -1) :
    // la largeur se mesure donc depuis ce bord gauche, pas depuis minX, sinon
    // une parcelle filtrée loin de l'origine (planches à x = 45 m) tombait
    // en partie ou entièrement hors du cadre.
    const margin = 1
    // Le nom d'une planche, centré sur elle, peut déborder cette marge : le
    // cadre le contient aussi, sinon l'écran et l'export PNG le rognaient
    // (D357). Masqué, il compte encore, sauf pour un cadre limité à ce qui
    // est affiché (`cadreAffichageSeul`).
    const margeNom = 0.2
    let gauche = minX - margin, haut = minY - margin
    let droite = maxX + margin, bas = maxY + margin
    if (nomsDansLeCadre) {
      planches.forEach(p => {
        const nom = empriseNomPlanche(p)
        gauche = Math.min(gauche, nom.minX - margeNom)
        haut = Math.min(haut, nom.minY - margeNom)
        droite = Math.max(droite, nom.maxX + margeNom)
        bas = Math.max(bas, nom.maxY + margeNom)
      })
    }
    // Dans la vignette, une ferme loin de l'origine doit remplir la tuile.
    const x = cadreAffichageSeul ? gauche : Math.min(gauche, -1)
    const y = cadreAffichageSeul ? haut : Math.min(haut, -1)
    setViewBox({
      x,
      y,
      w: cadreAffichageSeul ? droite - x : Math.max(droite - x, 10),
      h: cadreAffichageSeul ? bas - y : Math.max(bas - y, 8)
    })
  }, [planches, objets, arbres, backgroundImage, bgImageSize, dragging, groupDrag, fondDragging, nomsDansLeCadre, projectionDansLeCadre, cadreAffichageSeul])

  // Check if an item is in the current selection
  const isItemSelected = React.useCallback((type: SelectionItem['type'], id: string | number) => {
    if (type === 'planche') return selectedPlanches.has(id as string)
    if (type === 'objet') return selectedObjets.has(id as number)
    return selectedArbres.has(id as number)
  }, [selectedPlanches, selectedObjets, selectedArbres])

  // Hit-test: find all items whose bounding box intersects the given rect
  const computeItemsInRect = React.useCallback((x1: number, y1: number, x2: number, y2: number): SelectionItem[] => {
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2)
    const minY = Math.min(y1, y2), maxY = Math.max(y1, y2)
    const items: SelectionItem[] = []

    planches.forEach(p => {
      const px = p.posX ?? 0, py = p.posY ?? 0
      const pw = p.largeur ?? 0.8, pl = p.longueur ?? 2
      if (px + pw > minX && px < maxX && py + pl > minY && py < maxY) {
        items.push({ type: 'planche', id: p.id })
      }
    })

    objets.forEach(o => {
      if (o.posX + o.largeur > minX && o.posX < maxX && o.posY + o.longueur > minY && o.posY < maxY) {
        items.push({ type: 'objet', id: o.id })
      }
    })

    arbres.forEach(a => {
      const r = a.envergure / 2
      if (a.posX + r > minX && a.posX - r < maxX && a.posY + r > minY && a.posY - r < maxY) {
        items.push({ type: 'arbre', id: a.id })
      }
    })

    return items
  }, [planches, objets, arbres])

  const registerPointer = (e: React.PointerEvent) => {
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (activePointers.current.size > 1) tapSelection.current = null
    svgRef.current?.setPointerCapture?.(e.pointerId)
    if (activePointers.current.size === 2) {
      const [a, b] = Array.from(activePointers.current.values())
      pinchStart.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale }
      setDragging(null)
      setGroupDrag(null)
      setMarquee(null)
      panStart.current = null
      setPanning(false)
    }
  }

  const selectionEtiquette = (id: string, multiple: boolean): SelectionItem[] => {
    const planche = { type: 'planche' as const, id }
    if (!multiple) return [planche]
    return selectedPlanches.has(id)
      ? selection.filter(item => !(item.type === 'planche' && item.id === id))
      : [...selection, planche]
  }

  // Une étiquette sélectionne son élément sans amorcer son déplacement.
  const handleEtiquettePointerDown = (event: React.PointerEvent, id: string) => {
    if (toolActive || !onSelectionChange) return
    event.stopPropagation()
    registerPointer(event)
    if (activePointers.current.size > 1) return
    const nouvelle = selectionEtiquette(id, event.shiftKey)
    tapSelection.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, seuil: event.pointerType === 'touch' || event.pointerType === 'pen' ? 6 : 0, selection: nouvelle }
    setDragging(null)
    setGroupDrag(null)
    setMarquee(null)
    panStart.current = null
    setPanning(false)
    onSelectionChange(nouvelle)
  }

  const handleItemPointerDown = (e: React.PointerEvent, type: SelectionItem['type'], id: string | number) => {
    // Outil actif : le clic sur un élément pose un point comme sur le fond
    // (l'événement remonte jusqu'au SVG qui gère l'outil).
    if (toolActive) return

    registerPointer(e)
    if (activePointers.current.size > 1) return
    const nouvelle = e.shiftKey
      ? isItemSelected(type, id) ? selection.filter(item => !(item.type === type && item.id === id)) : [...selection, { type, id }]
      : isItemSelected(type, id) && selection.length > 1 ? selection : [{ type, id }]
    tapSelection.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, seuil: e.pointerType === 'touch' || e.pointerType === 'pen' ? 6 : 0, selection: nouvelle }
    if (!editable) {
      // Non-edit mode: simple click select
      onSelectionChange?.([{ type, id }])
      return
    }

    e.stopPropagation()
    setHasMoved(false)

    const svgP = clientToSvg(e.clientX, e.clientY)
    if (!svgP) return

    // Shift+click: toggle in selection
    if (e.shiftKey) {
      const alreadySelected = isItemSelected(type, id)
      if (alreadySelected) {
        onSelectionChange?.(selection.filter(s => !(s.type === type && s.id === id)))
      } else {
        onSelectionChange?.([...selection, { type, id }])
      }
      return
    }

    const alreadySelected = isItemSelected(type, id)

    // Au doigt, faire défiler un plan couvert de planches en déplaçait une,
    // enregistrée aussitôt : un élément se touche d'abord, puis se glisse.
    if (e.pointerType === 'touch' && !alreadySelected) {
      const scroller = scrollRef.current
      panStart.current = { clientX: e.clientX, clientY: e.clientY, scrollLeft: scroller?.scrollLeft ?? 0, scrollTop: scroller?.scrollTop ?? 0 }
      setPanning(true)
      return
    }

    if (alreadySelected && selection.length > 1) {
      // Start group drag
      setGroupDrag({ startX: svgP.x, startY: svgP.y, lastX: svgP.x, lastY: svgP.y })
    } else {
      // Select only this item and start single drag
      if (!alreadySelected) {
        onSelectionChange?.([{ type, id }])
      }

      // Compute offset for single drag
      if (type === 'planche') {
        const planche = planches.find(p => p.id === id)
        if (planche) setOffset({ x: svgP.x - (planche.posX ?? 0), y: svgP.y - (planche.posY ?? 0) })
      } else if (type === 'objet') {
        const objet = objets.find(o => o.id === id)
        if (objet) setOffset({ x: svgP.x - objet.posX, y: svgP.y - objet.posY })
      } else {
        const arbre = arbres.find(a => a.id === id)
        if (arbre) {
          setOffset({ x: svgP.x - arbre.posX, y: svgP.y - arbre.posY })
          arbreDragRef.current = {
            id: arbre.id,
            startX: arbre.posX,
            startY: arbre.posY,
            x: arbre.posX,
            y: arbre.posY,
          }
        }
      }
      setDragging({ type, id })
    }
  }

  // Mouse down on SVG background: start marquee
  const handleSvgPointerDown = (e: React.PointerEvent) => {
    registerPointer(e)
    if (activePointers.current.size > 1) {
      toolDown.current = null
      return
    }
    if (tool === 'fond') {
      // Glisser l'image de fond : on mémorise le point de départ (monde) et
      // chaque pointermove remonte le delta au parent, qui décale les réglages.
      if (!onFondMove) return
      const svgP = clientToSvg(e.clientX, e.clientY)
      if (!svgP) return
      fondDrag.current = { x: svgP.x, y: svgP.y }
      setFondDragging(true)
      return
    }
    if (toolActive) {
      // Le point sera posé au pointerup si le pointeur n'a pas bougé (clic)
      toolDown.current = { clientX: e.clientX, clientY: e.clientY }
      return
    }
    if (!editable) return
    // Only react to background clicks (not bubbled from items)
    if (e.target !== svgRef.current && !(e.target as Element)?.closest?.('rect[data-bg]')) return

    setHasMoved(false)

    // Maj+glisser : sélection rectangle. Glisser simple : déplacement de la vue.
    if (e.shiftKey) {
      const svgP = clientToSvg(e.clientX, e.clientY)
      if (!svgP) return
      setMarquee({ startX: svgP.x, startY: svgP.y, currentX: svgP.x, currentY: svgP.y })
      return
    }

    const scroller = scrollRef.current
    panStart.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      scrollLeft: scroller?.scrollLeft ?? 0,
      scrollTop: scroller?.scrollTop ?? 0,
    }
    setPanning(true)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activePointers.current.has(e.pointerId)) {
      activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const tap = tapSelection.current
    if (tap && (activePointers.current.size > 1 || (tap.pointerId === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > tap.seuil))) tapSelection.current = null

    if (activePointers.current.size >= 2 && pinchStart.current && onScaleChange) {
      e.preventDefault()
      const [a, b] = Array.from(activePointers.current.values())
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      const nextScale = Math.min(120, Math.max(6, pinchStart.current.scale * distance / pinchStart.current.distance))
      onScaleChange(Math.round(nextScale))
      return
    }

    if (tool === 'fond') {
      if (!fondDrag.current || activePointers.current.size > 1) return
      const svgP = clientToSvg(e.clientX, e.clientY)
      if (!svgP) return
      onFondMove?.(svgP.x - fondDrag.current.x, svgP.y - fondDrag.current.y)
      fondDrag.current = { x: svgP.x, y: svgP.y }
      return
    }

    if (toolActive) {
      const svgP = clientToSvg(e.clientX, e.clientY)
      if (svgP && activePointers.current.size <= 1) setToolHover({ x: svgP.x, y: svgP.y })
      return
    }

    if (!editable) return
    // Le tremblement d'un tap tactile n'est pas un déplacement de l'élément.
    if (tapSelection.current?.pointerId === e.pointerId) return

    // Pan du fond : défilement du conteneur en coordonnées écran
    if (panStart.current) {
      const dx = e.clientX - panStart.current.clientX
      const dy = e.clientY - panStart.current.clientY
      if (!hasMoved && Math.hypot(dx, dy) > 3) setHasMoved(true)
      const scroller = scrollRef.current
      if (scroller) {
        scroller.scrollLeft = panStart.current.scrollLeft - dx
        scroller.scrollTop = panStart.current.scrollTop - dy
      }
      return
    }

    const svgP = clientToSvg(e.clientX, e.clientY)
    if (!svgP) return

    // Marquee mode
    if (marquee) {
      setHasMoved(true)
      setMarquee(prev => prev ? { ...prev, currentX: svgP.x, currentY: svgP.y } : null)
      return
    }

    // Group drag mode
    if (groupDrag) {
      setHasMoved(true)
      const snapGrid = 10
      const dx = Math.round((svgP.x - groupDrag.lastX) * snapGrid) / snapGrid
      const dy = Math.round((svgP.y - groupDrag.lastY) * snapGrid) / snapGrid
      if (dx !== 0 || dy !== 0) {
        onGroupMove?.(dx, dy)
        setGroupDrag(prev => prev ? { ...prev, lastX: prev.lastX + dx, lastY: prev.lastY + dy } : null)
      }
      return
    }

    // Single drag mode
    if (dragging) {
      const snapGrid = 10
      const newX = Math.round((svgP.x - offset.x) * snapGrid) / snapGrid
      const newY = Math.round((svgP.y - offset.y) * snapGrid) / snapGrid

      // Feedback Marc 2026-05-16 — Bug 05 : un simple clic sur un arbre
      // déclenchait une sauvegarde alors qu'aucun déplacement n'avait
      // eu lieu. Cause : tout léger frémissement souris fait passer en
      // mode drag, et `onArbreMove` est appelé avec une position
      // identique (après snap) → setHasChanges(true) → toast "Plan
      // sauvegardé". On ne propage le déplacement QUE si la nouvelle
      // position (snap inclus) diffère de l'actuelle.
      let currentX = 0
      let currentY = 0
      if (dragging.type === 'planche') {
        const p = planches.find(p => p.id === dragging.id)
        currentX = p?.posX ?? 0
        currentY = p?.posY ?? 0
      } else if (dragging.type === 'objet') {
        const o = objets.find(o => o.id === dragging.id)
        currentX = o?.posX ?? 0
        currentY = o?.posY ?? 0
      } else if (dragging.type === 'arbre') {
        const a = arbres.find(a => a.id === dragging.id)
        currentX = a?.posX ?? 0
        currentY = a?.posY ?? 0
      }

      if (newX === currentX && newY === currentY) return

      setHasMoved(true)
      if (dragging.type === 'planche') {
        onPlancheMove?.(dragging.id as string, newX, newY)
      } else if (dragging.type === 'objet') {
        onObjetMove?.(dragging.id as number, newX, newY)
      } else if (dragging.type === 'arbre') {
        onArbreMove?.(dragging.id as number, newX, newY)
        if (arbreDragRef.current?.id === dragging.id) {
          arbreDragRef.current.x = newX
          arbreDragRef.current.y = newY
        }
      }
    }
  }

  const finishInteraction = (touche: SelectionItem[] | null) => {
    // Fin du pan : un clic sans mouvement sur le fond désélectionne tout ;
    // sur un élément touché au doigt, il le sélectionne.
    if (panStart.current) {
      if (!hasMoved) onSelectionChange?.(touche ?? [])
      panStart.current = null
      setPanning(false)
      setHasMoved(false)
      return
    }

    // Marquee release: select items in rect
    if (marquee) {
      if (hasMoved) {
        const items = computeItemsInRect(marquee.startX, marquee.startY, marquee.currentX, marquee.currentY)
        onSelectionChange?.(items)
      } else {
        // Click on background without moving = deselect all
        onSelectionChange?.([])
      }
      setMarquee(null)
      setHasMoved(false)
      return
    }

    // Group drag release
    if (groupDrag) {
      setGroupDrag(null)
      setHasMoved(false)
      return
    }

    // Single drag release: if didn't move, it was a click → select the item
    if (dragging && !hasMoved) {
      onSelectionChange?.([{ type: dragging.type, id: dragging.id }])
    } else if (dragging?.type === 'arbre' && hasMoved) {
      const mouvement = arbreDragRef.current
      if (mouvement?.id === dragging.id) {
        onArbreMoveEnd?.(
          mouvement.id,
          mouvement.x,
          mouvement.y,
          mouvement.startX,
          mouvement.startY
        )
      }
    }
    setDragging(null)
    arbreDragRef.current = null
    setHasMoved(false)
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    const tap = tapSelection.current
    const activation = tap && tap.pointerId === e.pointerId && activePointers.current.size === 1 && e.type !== 'pointercancel' && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= tap.seuil ? tap.selection : null
    if (tap?.pointerId === e.pointerId) tapSelection.current = null
    activePointers.current.delete(e.pointerId)
    if (activePointers.current.size < 2) pinchStart.current = null

    if (tool === 'fond') {
      fondDrag.current = null
      if (activePointers.current.size === 0) setFondDragging(false)
      return
    }

    if (toolActive) {
      const down = toolDown.current
      toolDown.current = null
      if (down && activePointers.current.size === 0) {
        const moved = Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY)
        if (moved < 8) {
          const svgP = clientToSvg(e.clientX, e.clientY)
          if (svgP) {
            const point = { x: svgP.x, y: svgP.y }
            setToolPoints(prev => {
              if (tool === 'calibrate' && prev.length === 1) {
                onCalibrate?.(prev[0], point)
                return []
              }
              // Mesure : un 3e clic démarre une nouvelle mesure
              return prev.length >= 2 ? [point] : [...prev, point]
            })
          }
        }
      }
      return
    }

    if (activePointers.current.size === 0) finishInteraction(activation)
    if (activation?.length) onSelectionActivate?.(activation)
  }

  const handleSvgClick = (e: React.MouseEvent) => {
    // In non-edit mode, click on background = deselect
    if (!editable && (e.target === svgRef.current || (e.target as Element)?.closest?.('rect[data-bg]'))) {
      onSelectionChange?.([])
    }
  }

  // Dimensions en pixels : au minimum la taille du conteneur
  const svgWidth = cadreAffichageSeul ? containerSize.width : Math.max(viewBox.w * scale, containerSize.width)
  const svgHeight = cadreAffichageSeul ? containerSize.height : Math.max(viewBox.h * scale, containerSize.height)

  // ViewBox effectif : couvre le contenu ET remplit le conteneur
  const effectiveViewBox = React.useMemo(() => {
    // L'aperçu utilise le centrage natif du SVG (xMidYMid meet).
    if (cadreAffichageSeul) return viewBox
    return {
      x: viewBox.x,
      y: viewBox.y,
      w: svgWidth / scale,
      h: svgHeight / scale,
    }
  }, [viewBox, svgWidth, svgHeight, scale, cadreAffichageSeul])

  const echelleRendu = cadreAffichageSeul ? Math.min(svgWidth / viewBox.w, svgHeight / viewBox.h) : scale
  const metres = scale >= 40 ? 1 : scale >= 20 ? 2 : scale >= 8 ? 5 : 10

  // Générer les lignes de grille basées sur le viewBox effectif
  const gridLines = React.useMemo(() => {
    const lines: { x1: number; y1: number; x2: number; y2: number; type: 'small' | 'medium' | 'large' }[] = []

    if (!calques.grille) return lines
    // Arrondir aux mètres pour aligner la grille
    const startX = Math.floor(effectiveViewBox.x)
    const endX = Math.ceil(effectiveViewBox.x + effectiveViewBox.w)
    const startY = Math.floor(effectiveViewBox.y)
    const endY = Math.ceil(effectiveViewBox.y + effectiveViewBox.h)

    // Lignes verticales
    for (let x = startX; x <= endX; x += 0.5) {
      const type = x % 5 === 0 ? 'large' : x % 1 === 0 ? 'medium' : 'small'
      lines.push({ x1: x, y1: startY, x2: x, y2: endY, type })
    }

    // Lignes horizontales
    for (let y = startY; y <= endY; y += 0.5) {
      const type = y % 5 === 0 ? 'large' : y % 1 === 0 ? 'medium' : 'small'
      lines.push({ x1: startX, y1: y, x2: endX, y2: y, type })
    }

    return lines
  }, [effectiveViewBox, calques.grille])

  return (
    <div ref={containerRef} className="h-full w-full relative">
      <div ref={scrollRef} className="absolute inset-0 overflow-auto">
      <svg
        ref={svgRef}
        width={svgWidth}
        height={svgHeight}
        viewBox={`${effectiveViewBox.x} ${effectiveViewBox.y} ${effectiveViewBox.w} ${effectiveViewBox.h}`}
        className={
          tool === 'fond'
            ? `${fondDragging ? "cursor-grabbing" : "cursor-move"} touch-none select-none`
            : toolActive
            ? "cursor-crosshair touch-none select-none"
            : editable
              ? `${panning ? "cursor-grabbing" : "cursor-grab"} touch-none select-none`
              : "touch-pan-x touch-pan-y"
        }
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={handleSvgClick}
      >
        <style>{`
          [data-selection-planche]:focus { outline: none; }
          [data-selection-planche][role="button"]:hover rect {
            stroke: #27452f;
            stroke-width: 1.5;
            stroke-opacity: 1;
            fill-opacity: 1;
          }
          [data-selection-planche][role="button"]:focus-visible rect {
            stroke: #075569;
            stroke-width: 2;
            stroke-opacity: 1;
            stroke-dasharray: 4 2;
          }
        `}</style>
        <defs>
          <linearGradient id="garden-background" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f4f8ee" />
            <stop offset="100%" stopColor="#e7f2dc" />
          </linearGradient>
          <filter id="garden-soft-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0.05" dy="0.08" stdDeviation="0.06" floodColor="#365314" floodOpacity="0.22" />
          </filter>

          {/* Textures procédurales, en unités monde (mètres) : elles se
              superposent en transparence à la couleur de base de l'élément,
              donc restent compatibles avec les couleurs personnalisées. */}
          <pattern id="tex-grass" patternUnits="userSpaceOnUse" width="0.9" height="0.9">
            <path d="M0.12 0.22 l0.025 -0.075 M0.155 0.22 l0.012 -0.055 M0.09 0.22 l-0.012 -0.05" stroke="#4d7c0f" strokeWidth="0.011" opacity="0.14" fill="none" strokeLinecap="round" />
            <path d="M0.62 0.5 l0.025 -0.07 M0.655 0.5 l0.01 -0.05 M0.59 0.5 l-0.014 -0.048" stroke="#4d7c0f" strokeWidth="0.011" opacity="0.12" fill="none" strokeLinecap="round" />
            <path d="M0.3 0.78 l0.022 -0.065 M0.33 0.78 l0.008 -0.045 M0.272 0.78 l-0.013 -0.045" stroke="#3f6212" strokeWidth="0.011" opacity="0.13" fill="none" strokeLinecap="round" />
            <path d="M0.8 0.16 l0.02 -0.06 M0.828 0.16 l0.008 -0.042" stroke="#65a30d" strokeWidth="0.01" opacity="0.11" fill="none" strokeLinecap="round" />
            <circle cx="0.45" cy="0.35" r="0.012" fill="#365314" opacity="0.05" />
            <circle cx="0.08" cy="0.62" r="0.01" fill="#365314" opacity="0.05" />
          </pattern>

          <pattern id="tex-soil" patternUnits="userSpaceOnUse" width="0.5" height="0.5">
            <circle cx="0.08" cy="0.11" r="0.022" fill="#000000" opacity="0.12" />
            <circle cx="0.3" cy="0.05" r="0.016" fill="#000000" opacity="0.1" />
            <circle cx="0.42" cy="0.2" r="0.02" fill="#000000" opacity="0.13" />
            <circle cx="0.18" cy="0.32" r="0.025" fill="#000000" opacity="0.09" />
            <circle cx="0.36" cy="0.42" r="0.018" fill="#000000" opacity="0.12" />
            <circle cx="0.48" cy="0.08" r="0.014" fill="#000000" opacity="0.1" />
            <circle cx="0.06" cy="0.44" r="0.015" fill="#ffffff" opacity="0.07" />
            <circle cx="0.25" cy="0.18" r="0.014" fill="#ffffff" opacity="0.08" />
            <circle cx="0.47" cy="0.34" r="0.013" fill="#ffffff" opacity="0.06" />
            <circle cx="0.14" cy="0.47" r="0.012" fill="#ffffff" opacity="0.06" />
          </pattern>

          <pattern id="tex-gravel" patternUnits="userSpaceOnUse" width="0.35" height="0.35">
            <ellipse cx="0.06" cy="0.08" rx="0.028" ry="0.02" fill="#57534e" opacity="0.35" />
            <ellipse cx="0.2" cy="0.05" rx="0.024" ry="0.018" fill="#fafaf9" opacity="0.4" />
            <ellipse cx="0.3" cy="0.13" rx="0.026" ry="0.02" fill="#78716c" opacity="0.35" />
            <ellipse cx="0.12" cy="0.2" rx="0.03" ry="0.022" fill="#e7e5e4" opacity="0.45" />
            <ellipse cx="0.27" cy="0.27" rx="0.025" ry="0.019" fill="#44403c" opacity="0.3" />
            <ellipse cx="0.05" cy="0.31" rx="0.022" ry="0.017" fill="#d6d3d1" opacity="0.4" />
            <ellipse cx="0.19" cy="0.33" rx="0.02" ry="0.015" fill="#a8a29e" opacity="0.35" />
            <ellipse cx="0.33" cy="0.02" rx="0.02" ry="0.015" fill="#d6d3d1" opacity="0.35" />
          </pattern>

          <pattern id="tex-wood" patternUnits="userSpaceOnUse" width="0.6" height="0.6">
            <path d="M0 0.1 Q 0.15 0.075 0.3 0.1 T 0.6 0.1" stroke="#000000" strokeWidth="0.008" opacity="0.18" fill="none" />
            <path d="M0 0.24 Q 0.2 0.27 0.4 0.24 T 0.6 0.245" stroke="#000000" strokeWidth="0.008" opacity="0.15" fill="none" />
            <path d="M0 0.4 Q 0.12 0.375 0.3 0.4 T 0.6 0.4" stroke="#000000" strokeWidth="0.008" opacity="0.17" fill="none" />
            <path d="M0 0.53 Q 0.22 0.555 0.42 0.53 T 0.6 0.535" stroke="#000000" strokeWidth="0.008" opacity="0.14" fill="none" />
            <circle cx="0.45" cy="0.32" r="0.02" fill="none" stroke="#000000" strokeWidth="0.008" opacity="0.15" />
          </pattern>

          <pattern id="tex-compost" patternUnits="userSpaceOnUse" width="0.4" height="0.4">
            <circle cx="0.07" cy="0.09" r="0.03" fill="#451a03" opacity="0.3" />
            <circle cx="0.25" cy="0.06" r="0.025" fill="#1c1917" opacity="0.25" />
            <circle cx="0.34" cy="0.18" r="0.028" fill="#451a03" opacity="0.28" />
            <circle cx="0.14" cy="0.24" r="0.026" fill="#292524" opacity="0.25" />
            <path d="M0.2 0.32 l0.06 -0.02" stroke="#eab308" strokeWidth="0.012" opacity="0.25" strokeLinecap="round" />
            <path d="M0.05 0.35 l0.05 0.015" stroke="#ca8a04" strokeWidth="0.01" opacity="0.22" strokeLinecap="round" />
            <circle cx="0.31" cy="0.33" r="0.02" fill="#78350f" opacity="0.3" />
          </pattern>

          {/* Maçonnerie : assises décalées, lisibles même sur un mur de 10 cm
              de large (le cas courant sur un plan de ferme). */}
          <pattern id="tex-maconnerie" patternUnits="userSpaceOnUse" width="0.5" height="0.5">
            <path d="M0 0.25 H0.5 M0 0.5 H0.5" stroke="#000000" strokeWidth="0.012" opacity="0.22" fill="none" />
            <path d="M0.25 0 V0.25 M0 0.25 V0.5 M0.5 0.25 V0.5" stroke="#000000" strokeWidth="0.012" opacity="0.18" fill="none" />
            <rect x="0" y="0" width="0.5" height="0.5" fill="#ffffff" opacity="0.05" />
          </pattern>

          {/* Bâti : hachure oblique, convention de plan pour une emprise couverte. */}
          <pattern id="tex-bati" patternUnits="userSpaceOnUse" width="0.4" height="0.4">
            <path d="M-0.1 0.1 l0.2 -0.2 M0 0.4 l0.4 -0.4 M0.3 0.5 l0.2 -0.2" stroke="#000000" strokeWidth="0.02" opacity="0.16" fill="none" />
          </pattern>

          {/* Haie : feuillage dense, sans dessiner un cercle par mètre linéaire. */}
          <pattern id="tex-haie" patternUnits="userSpaceOnUse" width="0.45" height="0.45">
            <circle cx="0.1" cy="0.12" r="0.075" fill="#3f6212" opacity="0.3" />
            <circle cx="0.31" cy="0.08" r="0.06" fill="#4d7c0f" opacity="0.28" />
            <circle cx="0.22" cy="0.28" r="0.08" fill="#365314" opacity="0.26" />
            <circle cx="0.4" cy="0.33" r="0.055" fill="#4d7c0f" opacity="0.3" />
            <circle cx="0.04" cy="0.36" r="0.05" fill="#3f6212" opacity="0.24" />
            <circle cx="0.17" cy="0.02" r="0.04" fill="#84cc16" opacity="0.22" />
          </pattern>

          <radialGradient id="grad-eau" cx="0.4" cy="0.35" r="0.8">
            <stop offset="0%" stopColor="#bfdbfe" />
            <stop offset="60%" stopColor="#7cb8f7" />
            <stop offset="100%" stopColor="#3b82f6" />
          </radialGradient>

          {/* Dégradés de couronne : un par couleur d'arbre présente sur le plan */}
          {[...new Set(arbres.map(a => a.couleur || ARBRE_COLORS[a.type] || ARBRE_COLORS.fruitier))].map(c => (
            <radialGradient key={c} id={`grad-arbre-${colorId(c)}`} cx="0.38" cy="0.35" r="0.75">
              <stop offset="0%" stopColor={shade(c, 0.28)} />
              <stop offset="65%" stopColor={c} />
              <stop offset="100%" stopColor={shade(c, -0.18)} />
            </radialGradient>
          ))}
        </defs>

        {/* Fond */}
        <rect
          data-bg="true"
          x={effectiveViewBox.x}
          y={effectiveViewBox.y}
          width={effectiveViewBox.w}
          height={effectiveViewBox.h}
          fill="url(#garden-background)"
        />
        {/* Touffes d'herbe discrètes (sous l'éventuelle image satellite) */}
        <rect
          x={effectiveViewBox.x}
          y={effectiveViewBox.y}
          width={effectiveViewBox.w}
          height={effectiveViewBox.h}
          fill="url(#tex-grass)"
          style={{ pointerEvents: "none" }}
        />

        {/* Image de fond (satellite) */}
        {calques.fond && backgroundImage?.image && bgImageSize && (
          <g
            transform={`
              translate(${backgroundImage.offsetX}, ${backgroundImage.offsetY})
              rotate(${backgroundImage.rotation}, ${(bgImageSize.width * backgroundImage.scale) / 2}, ${(bgImageSize.height * backgroundImage.scale) / 2})
            `}
            style={{ pointerEvents: "none" }}
          >
            <image
              href={backgroundImage.image}
              x={0}
              y={0}
              width={bgImageSize.width * backgroundImage.scale}
              height={bgImageSize.height * backgroundImage.scale}
              opacity={backgroundImage.opacity}
              preserveAspectRatio="none"
            />
            {/* Contour de la parcelle (px image × échelle → mètres). Trait à
                épaisseur constante à l'écran + liseré blanc pour rester
                lisible sur la photo à tous les niveaux de zoom. */}
            {backgroundImage.contour?.map((ring, i) => {
              const points = ring
                .map(
                  ([px, py]) =>
                    `${(px * backgroundImage.scale).toFixed(3)},${(py * backgroundImage.scale).toFixed(3)}`
                )
                .join(" ")
              return (
                <g key={i}>
                  <polygon
                    points={points}
                    fill="#22c55e"
                    fillOpacity={0.06}
                    stroke="#ffffff"
                    strokeWidth={5 / scale}
                    strokeLinejoin="round"
                    opacity={0.9}
                  />
                  <polygon
                    points={points}
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth={2.5 / scale}
                    strokeDasharray={`${8 / scale} ${5 / scale}`}
                    strokeLinejoin="round"
                  />
                </g>
              )
            })}
          </g>
        )}

        {/* Grille de fond - lignes réelles */}
        {calques.grille && <g className="grid-lines" pointerEvents="none">
          {gridLines.map((line, i) => (
            <line
              key={i}
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
              stroke={gridColor}
              opacity={line.type === 'large' ? 0.32 : line.type === 'medium' ? 0.14 : 0.06}
              strokeWidth={
                line.type === 'large' ? 0.04 :
                line.type === 'medium' ? 0.02 : 0.01
              }
            />
          ))}
        </g>}

        {/* Objets de jardin (rendus en premier, sous les planches) */}
        {objets.map((objet) => {
          const color = couleurObjet(objet.type, objet.couleur)
          const isSelected = selectedObjets.has(objet.id)
          const isDraggingThis = dragging?.type === 'objet' && dragging.id === objet.id
          // Un mur ou une clôture fait 10 à 20 cm de large : à 16 px/m la forme
          // dessinée mesure 2 px, cible inatteignable au doigt. On garantit
          // 26 px de prise, exprimés en unités monde comme les autres épaisseurs
          // constantes à l'écran — au zoom fort, la forme suffit et la cible
          // élargie disparaît d'elle-même.
          // Bornée par la longueur de l'objet : sur un poteau de 0,2 × 0,2 m,
          // une bande de 26 px capterait tout ce qui l'entoure.
          const largeurCible = Math.min(
            Math.max(objet.largeur, 26 / scale),
            Math.max(objet.longueur, objet.largeur)
          )
          const mince = largeurCible > objet.largeur
          const etiquetteLeLong = typeObjet(objet.type).lineaire && objet.largeur < 0.6
          const tailleEtiquette = etiquetteLeLong
            ? Math.max(Math.min(objet.longueur * 0.1, 0.3), 0.14)
            : Math.max(Math.min(objet.largeur * 0.3, objet.longueur * 0.15, 0.3), 0.12)

          return (
            <g
              key={`objet-${objet.id}`}
              transform={`translate(${objet.posX}, ${objet.posY}) rotate(${objet.rotation2D}, ${objet.largeur/2}, ${objet.longueur/2})`}
              onPointerDown={(e) => handleItemPointerDown(e, 'objet', objet.id)}
              filter="url(#garden-soft-shadow)"
              style={{ cursor: editable && onObjetMove ? (isDraggingThis ? "grabbing" : "grab") : "pointer" }}
            >
              {/* Cible de saisie élargie des éléments fins : dessinée en
                  premier, donc sous la forme, et transparente (fill="none" ne
                  recevrait pas les événements). */}
              {mince && (
                <rect
                  x={-(largeurCible - objet.largeur) / 2}
                  y={-2 / scale}
                  width={largeurCible}
                  height={objet.longueur + 4 / scale}
                  fill="transparent"
                />
              )}
              {/* Forme selon le type */}
              {objet.type === 'allee' || objet.type === 'passage' ? (
                // Allée/passage: gravier
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#a8a29e"}
                    strokeWidth={isSelected ? 0.08 : 0.02}
                    strokeDasharray={objet.type === 'passage' ? "0.1 0.05" : undefined}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill="url(#tex-gravel)"
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : objet.type === 'bordure' ? (
                // Bordure: bois (veinage)
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#57534e"}
                    strokeWidth={isSelected ? 0.08 : 0.04}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill="url(#tex-wood)"
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : objet.type === 'poteau' ? (
                // Poteau : section pleine, contour marqué
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#44403c"}
                    strokeWidth={isSelected ? 0.08 : 0.04}
                    rx={Math.min(objet.largeur, objet.longueur) * 0.2}
                  />
                  <circle
                    cx={objet.largeur / 2}
                    cy={objet.longueur / 2}
                    r={Math.min(objet.largeur, objet.longueur) * 0.18}
                    fill={shade(color, -0.35)}
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : objet.type === 'mur' ? (
                // Mur : maçonnerie, angles vifs, contour marqué
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#4b5563"}
                    strokeWidth={isSelected ? 0.08 : 0.03}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill="url(#tex-maconnerie)"
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : objet.type === 'cloture' ? (
                // Clôture : ligne continue et poteaux réguliers. Le pas suit la
                // longueur pour rester lisible du portail au fond de parcelle,
                // et reste borné pour ne pas dessiner 500 poteaux sur 1 km.
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    fillOpacity={0.35}
                    stroke={isSelected ? "#3b82f6" : color}
                    strokeWidth={isSelected ? 0.08 : 0.02}
                  />
                  <line
                    x1={objet.largeur / 2}
                    y1={0}
                    x2={objet.largeur / 2}
                    y2={objet.longueur}
                    stroke={color}
                    strokeWidth={Math.max(objet.largeur * 0.5, 0.04)}
                    style={{ pointerEvents: "none" }}
                  />
                  {(() => {
                    const pas = Math.max(objet.longueur / 40, 1.5)
                    const nb = Math.max(Math.floor(objet.longueur / pas) + 1, 2)
                    return Array.from({ length: nb }).map((_, i) => (
                      <circle
                        key={i}
                        cx={objet.largeur / 2}
                        cy={Math.min(i * pas, objet.longueur)}
                        r={Math.max(objet.largeur * 0.75, 0.07)}
                        fill={shade(color, -0.3)}
                        style={{ pointerEvents: "none" }}
                      />
                    ))
                  })()}
                </>
              ) : objet.type === 'batiment' ? (
                // Bâtiment : emprise hachurée et murs épais, convention de plan
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    fillOpacity={0.5}
                    stroke={isSelected ? "#3b82f6" : "#3f3f46"}
                    strokeWidth={isSelected ? 0.1 : 0.06}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill="url(#tex-bati)"
                    style={{ pointerEvents: "none" }}
                  />
                  {/* Trait de rive : lit la couverture sans modéliser le toit */}
                  {objet.largeur > 1 && objet.longueur > 1 && (
                    <line
                      x1={objet.largeur / 2}
                      y1={0.08}
                      x2={objet.largeur / 2}
                      y2={objet.longueur - 0.08}
                      stroke="#3f3f46"
                      strokeWidth={0.03}
                      opacity={0.5}
                      style={{ pointerEvents: "none" }}
                    />
                  )}
                </>
              ) : objet.type === 'haie' ? (
                // Haie : masse végétale, contour souple
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#3f6212"}
                    strokeWidth={isSelected ? 0.08 : 0.03}
                    rx={Math.min(objet.largeur, objet.longueur) / 2}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill="url(#tex-haie)"
                    rx={Math.min(objet.largeur, objet.longueur) / 2}
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : estAbri(objet) ? (
                // Serre ou tunnel : forme semi-transparente (voile)
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    fillOpacity={0.3}
                    stroke={isSelected ? "#3b82f6" : "#60a5fa"}
                    strokeWidth={isSelected ? 0.08 : 0.04}
                    rx={0.1}
                  />
                  {/* Arceaux */}
                  {Array.from({ length: Math.floor(objet.longueur / 0.5) }).map((_, i) => (
                    <line
                      key={i}
                      x1={0}
                      y1={(i + 0.5) * 0.5}
                      x2={objet.largeur}
                      y2={(i + 0.5) * 0.5}
                      stroke="#93c5fd"
                      strokeWidth={0.02}
                      style={{ pointerEvents: "none" }}
                    />
                  ))}
                </>
              ) : objet.type === 'eau' ? (
                // Point d'eau: dégradé profondeur + reflets
                <>
                  <ellipse
                    cx={objet.largeur / 2}
                    cy={objet.longueur / 2}
                    rx={objet.largeur / 2}
                    ry={objet.longueur / 2}
                    fill={objet.couleur ? color : "url(#grad-eau)"}
                    fillOpacity={objet.couleur ? 0.6 : 1}
                    stroke={isSelected ? "#3b82f6" : "#2563eb"}
                    strokeWidth={isSelected ? 0.08 : 0.03}
                  />
                  <ellipse
                    cx={objet.largeur / 2}
                    cy={objet.longueur / 2}
                    rx={objet.largeur * 0.32}
                    ry={objet.longueur * 0.32}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={0.018}
                    opacity={0.35}
                    style={{ pointerEvents: "none" }}
                  />
                  <ellipse
                    cx={objet.largeur / 2}
                    cy={objet.longueur / 2}
                    rx={objet.largeur * 0.16}
                    ry={objet.longueur * 0.16}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={0.015}
                    opacity={0.3}
                    style={{ pointerEvents: "none" }}
                  />
                </>
              ) : (
                // Autres objets: rectangle (texture compost le cas échéant)
                <>
                  <rect
                    x={0}
                    y={0}
                    width={objet.largeur}
                    height={objet.longueur}
                    fill={color}
                    stroke={isSelected ? "#3b82f6" : "#6b7280"}
                    strokeWidth={isSelected ? 0.08 : 0.03}
                    rx={0.05}
                  />
                  {objet.type === 'compost' && (
                    <rect
                      x={0}
                      y={0}
                      width={objet.largeur}
                      height={objet.longueur}
                      fill="url(#tex-compost)"
                      rx={0.05}
                      style={{ pointerEvents: "none" }}
                    />
                  )}
                </>
              )}
              {/* Halo de selection */}
              {isSelected && (
                <rect
                  x={-0.05}
                  y={-0.05}
                  width={objet.largeur + 0.1}
                  height={objet.longueur + 0.1}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth={0.05}
                  strokeDasharray="0.2 0.1"
                  rx={0.08}
                />
              )}
              {/* Nom si présent. Sur un élément linéaire étroit, l'étiquette
                  court le long de la longueur et se dimensionne sur elle : le
                  calcul d'origine, basé sur la largeur, rendait un « Mur » de
                  10 cm en corps 0,03 m, soit invisible à tout zoom utile. */}
              {calques.etiquettes && objet.nom && (
                <text
                  {...(etiquetteLeLong
                    ? { transform: `translate(${objet.largeur / 2}, ${objet.longueur / 2}) rotate(-90)` }
                    : { x: objet.largeur / 2, y: objet.longueur / 2 })}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={tailleEtiquette}
                  fill="#374151"
                  fontWeight="500"
                  stroke="#ffffff"
                  strokeWidth={tailleEtiquette * 0.16}
                  style={{ pointerEvents: "none", paintOrder: "stroke" }}
                >
                  {objet.nom}
                </text>
              )}
            </g>
          )
        })}

        {/* Arbres et arbustes */}
        {arbres.map((arbre) => {
          const color = arbre.couleur || ARBRE_COLORS[arbre.type] || ARBRE_COLORS.fruitier
          const isSelected = selectedArbres.has(arbre.id)
          const isDraggingThis = dragging?.type === 'arbre' && dragging.id === arbre.id
          const r = arbre.envergure / 2
          const projetee = calques.projectionAdulte ? envergureProjetee(arbre) : null
          const rAdulte = projetee ? projetee / 2 : null
          // Le nom tient sous la couronne, même quand les arbres se touchent.
          const corpsNom = Math.min(11 / scale, 2 * r / Math.max(3, largeurTexte(arbre.nom)))
          // Couronne organique déterministe (stable d'un render à l'autre)
          const couronne = blobPath(r, arbre.id + 1)
          const feuillageInterne = blobPath(r * 0.55, arbre.id + 40)

          return (
            <g
              key={`arbre-${arbre.id}`}
              // Cible stable des sondes navigateur (sélection d'un arbre par id).
              data-arbre-id={arbre.id}
              transform={`translate(${arbre.posX}, ${arbre.posY})`}
              onPointerDown={(e) => handleItemPointerDown(e, 'arbre', arbre.id)}
              filter="url(#garden-soft-shadow)"
              style={{ cursor: editable && onArbreMove ? (isDraggingThis ? "grabbing" : "grab") : "pointer" }}
            >
              {/* Projection de la couronne adulte (pointillés) */}
              {rAdulte && (
                <circle
                  cx={0}
                  cy={0}
                  r={rAdulte}
                  fill={color}
                  fillOpacity={0.06}
                  stroke={color}
                  strokeWidth={0.04}
                  strokeDasharray="0.18 0.12"
                  strokeOpacity={0.8}
                  style={{ pointerEvents: "none" }}
                />
              )}
              {/* Ombre portée de la couronne */}
              <path
                d={couronne}
                transform="translate(0.07, 0.09)"
                fill="rgba(0,0,0,0.17)"
              />
              {/* Couronne organique en dégradé */}
              <path
                d={couronne}
                fill={`url(#grad-arbre-${colorId(color)})`}
                stroke={isSelected ? "#3b82f6" : isDraggingThis ? "#60a5fa" : shade(color, -0.4)}
                strokeWidth={isSelected ? 0.1 : isDraggingThis ? 0.08 : 0.03}
              />
              {/* Masses de feuillage internes */}
              <path
                d={feuillageInterne}
                transform={`translate(${r * 0.18}, ${r * 0.2})`}
                fill={shade(color, -0.14)}
                opacity={0.35}
                style={{ pointerEvents: "none" }}
              />
              <path
                d={blobPath(r * 0.4, arbre.id + 77)}
                transform={`translate(${-r * 0.25}, ${-r * 0.22})`}
                fill={shade(color, 0.2)}
                opacity={0.4}
                style={{ pointerEvents: "none" }}
              />
              {/* Point central (tronc) */}
              <circle
                cx={0}
                cy={0}
                r={Math.min(0.1, r * 0.18)}
                fill="#78350f"
                style={{ pointerEvents: "none" }}
              />
              {/* Halo de selection */}
              {isSelected && (
                <circle
                  cx={0}
                  cy={0}
                  r={r + 0.1}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth={0.05}
                  strokeDasharray="0.2 0.1"
                />
              )}
              {/* Nom (sous la projection adulte si elle dépasse la couronne) */}
              {calques.etiquettes && (
                <text
                  x={0}
                  y={Math.max(r, rAdulte ?? 0) + corpsNom}
                  textAnchor="middle"
                  fontSize={corpsNom}
                  fill="#1f2937"
                  fontWeight="600"
                  stroke="#ffffff"
                  strokeWidth={corpsNom * 0.22}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  style={{ pointerEvents: "none" }}
                >
                  {arbre.nom}
                </text>
              )}
            </g>
          )
        })}

        {/* Planches */}
        {planches.map((planche) => {
          const x = planche.posX ?? 0
          const y = planche.posY ?? 0
          const w = planche.largeur ?? 0.8
          const l = planche.longueur ?? 2
          const abri = abriPlanche(planche, objets)
          const isDraggingThis = dragging?.type === 'planche' && dragging.id === planche.id

          return (
            <g
              key={planche.id}
              transform={`translate(${x}, ${y}) rotate(${planche.rotation2D ?? 0}, ${w/2}, ${l/2})`}
              onPointerDown={(e) => handleItemPointerDown(e, 'planche', planche.id)}
              filter="url(#garden-soft-shadow)"
              style={{ cursor: editable && onPlancheMove ? (isDraggingThis ? "grabbing" : "grab") : "pointer" }}
            >
              {/* Ombre */}
              <rect
                x={0.05}
                y={0.05}
                width={w}
                height={l}
                fill="rgba(0,0,0,0.15)"
                rx={0.05}
              />
              {/* Planche : terre nue texturée (les cultures apportent la couleur) */}
              <rect
                x={0}
                y={0}
                width={w}
                height={l}
                fill={plancheColor}
                stroke={isDraggingThis ? selectedColor : shade(plancheColor, -0.35)}
                strokeWidth={isDraggingThis ? 0.08 : 0.035}
                rx={0.05}
              />
              <rect
                x={0}
                y={0}
                width={w}
                height={l}
                fill="url(#tex-soil)"
                rx={0.05}
                style={{ pointerEvents: "none" }}
              />
              {/* Cultures en cours - sillons en pointillés */}
              {planche.cultures.length > 0 && (
                <>
                  {/* Bandes de couleurs en haut pour identification rapide */}
                  {planche.cultures.slice(0, 5).map((culture, idx) => {
                    const bandHeight = Math.min(0.1, l * 0.03)
                    const bandWidth = w / Math.min(planche.cultures.length, 5)
                    return (
                      <rect
                        key={`band-${culture.id}`}
                        x={idx * bandWidth}
                        y={0}
                        width={bandWidth}
                        height={bandHeight}
                        fill={culture.espece.couleur || culture.espece.famille?.couleur || "#22c55e"}
                        opacity={0.8}
                        style={{ pointerEvents: "none" }}
                      />
                    )
                  })}

                  {/* Cultures avec fond coloré + sillons centrés */}
                  {planche.cultures.slice(0, 3).map((culture, cultureIdx) => {
                    const nbRangs = culture.nbRangs || 3
                    const couleur = culture.espece.couleur || culture.espece.famille?.couleur || "#22c55e"
                    const largeurPlanche = planche.largeur || 0.8
                    const marge = 0.1 // Marge de chaque côté

                    // Si plusieurs cultures, diviser la planche en zones
                    const nbCultures = Math.min(planche.cultures.length, 3)
                    const zoneWidth = largeurPlanche / nbCultures
                    const zoneStartX = cultureIdx * zoneWidth
                    const zoneCenterX = zoneStartX + zoneWidth / 2

                    // Espacement entre rangs en mètres
                    const espacementRangsM = (culture.itp?.espacementRangs || 30) / 100

                    // Largeur totale occupée par les rangs (du centre du 1er au centre du dernier)
                    const largeurOccupee = (nbRangs - 1) * espacementRangsM

                    // Calculer l'espacement et la position de départ pour centrer
                    let spacing = espacementRangsM
                    const largeurDisponible = zoneWidth - 2 * marge

                    // Si ça dépasse la zone, ajuster l'espacement
                    if (largeurOccupee > largeurDisponible) {
                      spacing = nbRangs > 1 ? largeurDisponible / (nbRangs - 1) : 0
                    }

                    // Position du premier rang (centré)
                    const startX = zoneCenterX - (nbRangs - 1) * spacing / 2

                    // Empreinte des plantes à l'échelle : cercles au diamètre
                    // `espece.etalement` (m), espacés selon la culture/l'ITP —
                    // le pendant potager de l'envergure des arbres. Repli sur
                    // les sillons seuls si la donnée manque ou si le semis est
                    // trop dense pour rester lisible (ex. carottes en ligne).
                    const etalement = culture.espece.etalement || 0
                    const espacementPlantsM =
                      ((culture.espacement ?? culture.itp?.espacement ?? etalement * 100) || 0) / 100
                    const nbRangsDessines = Math.min(nbRangs, 10)
                    let plantsParRang = 0
                    let rayonPlant = 0
                    let premierPlantY = 0
                    if (etalement > 0 && espacementPlantsM >= 0.02) {
                      rayonPlant = Math.min(etalement / 2, zoneWidth / 2 - 0.01, l / 2 - 0.01)
                      const utile = l - 0.3 - 2 * rayonPlant
                      if (rayonPlant > 0.008 && utile >= 0) {
                        const n = Math.floor(utile / espacementPlantsM) + 1
                        if (n * nbRangsDessines <= 400) {
                          plantsParRang = n
                          premierPlantY =
                            0.15 + rayonPlant + (utile - (n - 1) * espacementPlantsM) / 2
                        }
                      }
                    }
                    // Zoom sémantique : sous 10 px/m une plante fait < 3 px,
                    // on retombe sur la zone teintée (plus lisible et léger).
                    const dessinePlants = plantsParRang > 0 && echelleRendu >= 10
                    // Silhouette selon la famille botanique ; fruits/gousses
                    // superposés quand la culture approche la maturité.
                    const silhouette = silhouettePour(culture.espece.famille?.id)
                    const fruitsVisibles =
                      SILHOUETTES_A_FRUITS.includes(silhouette) && (culture.croissance ?? 1) >= 0.75

                    return (
                      <g key={`culture-${culture.id}`}>
                        {/* Silhouette unitaire (rayon 1) de la famille botanique,
                            instanciée par plante via <use>. */}
                        {dessinePlants && <defs>{defsCulture(culture.id, silhouette, couleur, culture.id * 7)}</defs>}
                        {/* Fond coloré de la zone culture (plus soutenu quand
                            les plantes ne sont pas dessinées) */}
                        <rect
                          x={zoneStartX}
                          y={0}
                          width={zoneWidth}
                          height={l}
                          fill={couleur}
                          opacity={dessinePlants ? 0.14 : 0.3}
                          style={{ pointerEvents: "none" }}
                        />

                        {/* Sillons centrés (discrets quand les plantes sont dessinées) */}
                        {Array.from({ length: nbRangsDessines }).map((_, rangIdx) => {
                          const x = startX + rangIdx * spacing
                          return (
                            <line
                              key={rangIdx}
                              x1={x}
                              y1={0.15}
                              x2={x}
                              y2={l - 0.15}
                              stroke="#1f2937"
                              strokeWidth={dessinePlants ? 0.03 : 0.08}
                              strokeDasharray="0.2,0.12"
                              opacity={dessinePlants ? 0.25 : 0.6}
                              style={{ pointerEvents: "none" }}
                            />
                          )
                        })}

                        {/* Plantes à l'échelle (étalement à maturité) : rosettes
                            de feuillage avec rotation/taille/position légèrement
                            variées par un bruit déterministe — l'alignement
                            reste net, l'aspect devient organique. */}
                        {dessinePlants &&
                          Array.from({ length: nbRangsDessines }).map((_, rangIdx) => {
                            const x = startX + rangIdx * spacing
                            return (
                              <g key={`plants-${rangIdx}`} style={{ pointerEvents: "none" }}>
                                {Array.from({ length: plantsParRang }).map((_, plantIdx) => {
                                  const seed = culture.id * 131 + rangIdx * 17 + plantIdx
                                  const rot = Math.round(rnd(seed) * 360)
                                  // Plan vivant : la taille dessinée suit la croissance réelle
                                  const sc = rayonPlant * (culture.croissance ?? 1) * (0.88 + 0.24 * rnd(seed + 3))
                                  const dx = (rnd(seed + 7) - 0.5) * rayonPlant * 0.25
                                  const dy = (rnd(seed + 11) - 0.5) * rayonPlant * 0.25
                                  const px = x + dx
                                  const py = premierPlantY + plantIdx * espacementPlantsM + dy
                                  return (
                                    <g
                                      key={plantIdx}
                                      transform={`translate(${px.toFixed(3)}, ${py.toFixed(3)}) rotate(${rot}) scale(${sc.toFixed(3)})`}
                                    >
                                      <use href={`#feuillage-${culture.id}`} />
                                      {fruitsVisibles && <use href={`#fruits-${culture.id}`} />}
                                    </g>
                                  )
                                })}
                              </g>
                            )
                          })}

                      </g>
                    )
                  })}

                </>
              )}

              {/* Couvert translucide des planches sous abri (Serre/Tunnel/Châssis) */}
              {abri && (
                <g style={{ pointerEvents: "none" }}>
                  <rect
                    x={-0.06}
                    y={-0.06}
                    width={w + 0.12}
                    height={l + 0.12}
                    fill="#bfdbfe"
                    fillOpacity={0.25}
                    stroke="#60a5fa"
                    strokeWidth={0.035}
                    rx={0.1}
                  />
                  {abri === 'haut' &&
                    Array.from({ length: Math.max(1, Math.floor(l / 0.7)) }).map((_, i) => (
                      <line
                        key={i}
                        x1={-0.06}
                        y1={(i + 0.5) * 0.7}
                        x2={w + 0.06}
                        y2={(i + 0.5) * 0.7}
                        stroke="#93c5fd"
                        strokeWidth={0.025}
                        opacity={0.8}
                      />
                    ))}
                  <circle cx={0.12} cy={0.12} r={0.05} fill="#ffffff" opacity={0.5} />
                </g>
              )}
            </g>
          )
        })}

        {/* Manque d'eau, par-dessus le feuillage et les abris. */}
        {eau && <CoucheArrosage planches={planches} eau={eau} scale={scale} />}

        {/* Liseré au-dessus du feuillage et des abris, fixe en pixels même au dézoom. */}
        {planches.filter(p => selectedPlanches.has(p.id)).map(p => {
          const w = p.largeur ?? 0.8
          const l = p.longueur ?? 2
          return (
            <g
              key={p.id} pointerEvents="none" fill="none"
              transform={`translate(${p.posX ?? 0} ${p.posY ?? 0}) rotate(${p.rotation2D ?? 0} ${w / 2} ${l / 2})`}
            >
              <rect width={w} height={l} rx={0.08} stroke="#fffdf6" strokeWidth={4} vectorEffect="non-scaling-stroke" />
              <rect width={w} height={l} rx={0.08} stroke={selectedColor} strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </g>
          )
        })}

        {/* Une seule cible par planche, au-dessus des végétaux. Le contour natif
            du focus SVG serait agrandi par le zoom (5 px deviennent 5 mètres). */}
        {(calques.etiquettes || eau) && planches.map(planche => {
          const w = planche.largeur ?? 0.8
          const l = planche.longueur ?? 2
          const nom = planche.nom || planche.id
          const cultures = planche.cultures.map(c => c.espece.nom || c.espece.id)
          const etatEau = eau?.get(planche.id)
          const goutte = etatEau && etatEau.inconnu !== "sans-culture" ? etatEau : undefined
          // Étiquettes masquées : ne garder que le manque d'eau et le besoin inconnu.
          if (!calques.etiquettes && (!goutte || goutte.niveau === "bien" || goutte.inconnu === "exclue")) return null
          const titre = [nom, ...cultures].join(" · ") + (goutte ? `. ${phraseEtatEau(goutte)}` : "")
          const nomAffiche = calques.etiquettes ? nom : ""
          const etiquette = etiquettePlanche(
            nomAffiche, calques.etiquettes ? cultures : [], w, l, planche.rotation2D ?? 0, scale, goutte ? mentionEau(goutte) : undefined,
          )
          const { corps, largeur, hauteur, angle, mention, detail, goutteX, texteX } = etiquette
          const selectionnee = selectedPlanches.has(planche.id)
          const active = !toolActive && !!onSelectionChange
          const cx = (planche.posX ?? 0) + w / 2
          const cy = (planche.posY ?? 0) + l / 2
          return (
            <g
              key={planche.id}
              transform={`translate(${cx} ${cy}) rotate(${angle})`}
              data-selection-planche={planche.id}
              role={active ? "button" : undefined}
              tabIndex={active ? 0 : undefined}
              aria-pressed={active ? selectionnee : undefined}
              aria-label={`Détails de la planche ${titre}`}
              style={{ pointerEvents: active ? "all" : "none", cursor: active ? "pointer" : undefined, WebkitTapHighlightColor: "transparent" }}
              onPointerDown={event => handleEtiquettePointerDown(event, planche.id)}
              onKeyDown={event => {
                if (!active || (event.key !== "Enter" && event.key !== " ")) return
                event.preventDefault()
                const nouvelle = selectionEtiquette(planche.id, event.shiftKey)
                onSelectionChange(nouvelle)
                if (nouvelle.length) onSelectionActivate?.(nouvelle)
              }}
            >
              <title>{titre}</title>
              <rect
                x={-largeur / 2} y={-hauteur / 2} width={largeur} height={hauteur} rx={corps * 0.35}
                fill={selectionnee ? "#27452f" : "#fffdf6"} fillOpacity={selectionnee ? 1 : 0.94}
                stroke={selectionnee ? "#fffdf6" : "#425e45"} strokeOpacity={selectionnee ? 1 : 0.45}
                strokeWidth={selectionnee ? 1.5 : 0.8} vectorEffect="non-scaling-stroke"
              />
              {goutte && (
                // Contre-tournée : la goutte reste droite quelle que soit la planche.
                <g transform={`translate(${goutteX} 0) rotate(${-angle}) scale(${corps * 1.05})`} pointerEvents="none">
                  <TraceGoutte etat={etatGoutte(goutte)} />
                </g>
              )}
              {/* Sans arrondi des lettres au pixel : sous 10 px, le nom débordait de sa largeur estimée. */}
              <text
                x={texteX} y={corps * 0.34} textAnchor="middle" fontSize={corps} fontWeight="700" textRendering="geometricPrecision"
                fill={selectionnee ? "#ffffff" : "#1f2a24"} pointerEvents="none"
              >
                {nomAffiche}{mention}<tspan fontWeight="500" fill={selectionnee ? "#edf5de" : "#405747"}>{detail}</tspan>
              </text>
            </g>
          )
        })}

        {/* Calque associations : liaisons favorables/défavorables entre planches */}
        {calques.associations && liaisons && liaisons.length > 0 && (
          <g style={{ pointerEvents: "none" }}>
            {liaisons.map((li, i) => {
              const couleurLiaison = li.type === 'favorable' ? '#16a34a' : '#dc2626'
              const mx = (li.x1 + li.x2) / 2
              const my = (li.y1 + li.y2) / 2
              return (
                <g key={i}>
                  <line
                    x1={li.x1}
                    y1={li.y1}
                    x2={li.x2}
                    y2={li.y2}
                    stroke={couleurLiaison}
                    strokeWidth={0.07}
                    strokeDasharray={li.type === 'favorable' ? undefined : "0.2 0.14"}
                    strokeLinecap="round"
                    opacity={0.65}
                  />
                  <circle cx={mx} cy={my} r={0.16} fill="white" stroke={couleurLiaison} strokeWidth={0.03} />
                  <text
                    x={mx}
                    y={my + 0.07}
                    textAnchor="middle"
                    fontSize={0.2}
                    fontWeight={700}
                    fill={couleurLiaison}
                  >
                    {li.type === 'favorable' ? '✓' : '✕'}
                  </text>
                </g>
              )
            })}
          </g>
        )}

        {/* Rectangle de selection (marquee) */}
        {marquee && hasMoved && (
          <rect
            x={Math.min(marquee.startX, marquee.currentX)}
            y={Math.min(marquee.startY, marquee.currentY)}
            width={Math.abs(marquee.currentX - marquee.startX)}
            height={Math.abs(marquee.currentY - marquee.startY)}
            fill="rgba(59, 130, 246, 0.1)"
            stroke="#3b82f6"
            strokeWidth={0.04}
            strokeDasharray="0.15 0.08"
            style={{ pointerEvents: "none" }}
          />
        )}

        {/* Outil mesure / calibration : ligne + distance, tailles constantes à l'écran */}
        {toolActive && tool !== 'fond' && (() => {
          const p1 = toolPoints[0] ?? null
          const p2 = toolPoints[1] ?? (toolPoints.length === 1 ? toolHover : null)
          const couleurOutil = tool === 'calibrate' ? '#2563eb' : '#b45309'
          const px = (n: number) => n / scale
          const dist = p1 && p2 ? Math.hypot(p2.x - p1.x, p2.y - p1.y) : null
          const label = dist !== null ? formatDistance(dist) : null
          const mid = p1 && p2 ? { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } : null
          return (
            <g style={{ pointerEvents: "none" }}>
              {p1 && p2 && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={couleurOutil}
                  strokeWidth={px(2)}
                  strokeDasharray={toolPoints.length < 2 ? `${px(6)} ${px(4)}` : undefined}
                />
              )}
              {toolPoints.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r={px(5)} fill="white" stroke={couleurOutil} strokeWidth={px(2)} />
                  <circle cx={p.x} cy={p.y} r={px(1.5)} fill={couleurOutil} />
                </g>
              ))}
              {mid && label && (
                <g transform={`translate(${mid.x}, ${mid.y})`}>
                  <rect
                    x={-px(label.length * 4 + 8)}
                    y={-px(24)}
                    width={px(label.length * 8 + 16)}
                    height={px(18)}
                    rx={px(4)}
                    fill="white"
                    fillOpacity={0.92}
                    stroke={couleurOutil}
                    strokeWidth={px(1)}
                  />
                  <text
                    x={0}
                    y={-px(10)}
                    textAnchor="middle"
                    fontSize={px(12)}
                    fontWeight={600}
                    fill={couleurOutil}
                  >
                    {label}
                  </text>
                </g>
              )}
            </g>
          )
        })()}

        {/* Échelle lisible de 6 à 120 px/m, absente des miniatures. */}
        {!cadreAffichageSeul && (
          <g
            pointerEvents="none"
            transform={`translate(${effectiveViewBox.x + 8 / scale} ${effectiveViewBox.y + effectiveViewBox.h - 8 / scale}) scale(${1 / scale})`}
          >
            <rect y={-28} width={metres * scale + 16} height={28} fill="#fffdf6" fillOpacity={0.92} rx={5} />
            <path d={`M8 -10 v4 h${metres * scale} v-4`} stroke="#27452f" strokeWidth={1.5} fill="none" />
            <text x={8 + metres * scale / 2} y={-13} textAnchor="middle" fontSize={11} fill="#27452f" fontWeight="600">{formatNombre(metres, 2)} m</text>
          </g>
        )}
      </svg>
      </div>
    </div>
  )
}
