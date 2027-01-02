import * as React from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"

import { saisonArbre } from "./saisons"
import { nervures } from "./Nervures"
import { arbre } from "./verger"
import { decouperHaie, placerHaie, tailler, type Troncon } from "./haie"
import { plante } from "./botanique"
import { fletrir, palierFletrissement } from "./fletrissement"
import { creerCacheGlb, type GltfInstance } from "./GltfModels"
import { Lot, Regie, type Forme, type Plantation } from "./lots"
import { estJeune, modeleArbre, modeleHaie, nommerArbre, periodeVariete3D, stadesVoisinsArbre, type Catalogue3D, type Modele3D } from "./modeles"
import { rnd } from "./procedural"
import { Rendu } from "./Rendu"
import type { Arbre3D } from "./types"

/** Téléphone ou tablette : moins de mémoire, une carte graphique plus lente et un écran plus petit. */
const mobile = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
/** Un téléphone n'a ni la mémoire ni les pixels qui justifient les images d'origine ; une tablette, si. */
const petitEcran = () => mobile() && (Math.min(screen.width, screen.height) < 600 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4)
const economiserDonnees = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true

// Géométries partagées à l'échelle de la scène, indépendantes de la date.
// La sortie de la vue 3D libère les buffers, même après de nombreux zooms.
function creerFormes() {
  const geometries = new Map<string, THREE.BufferGeometry>()
  const texture = nervures()
  const actives = new Map<THREE.BufferGeometry, number>()
  const matiere = (relief: boolean) => new THREE.MeshStandardMaterial({
    name: "Locale", side: THREE.DoubleSide, vertexColors: true, roughness: 0.76,
    ...(relief && { map: texture.map, bumpMap: texture.map, bumpScale: 0.003, roughnessMap: texture.roughnessMap }),
  })
  const matieres = [matiere(false), matiere(true)]

  // Ne pas conserver les dizaines de stades parcourus par le curseur.
  function purger() {
    if (geometries.size <= 72) return
    for (const [cle, geo] of geometries) {
      if (!actives.has(geo)) {
        geometries.delete(cle)
        geo.dispose()
      }
      if (geometries.size <= 56) break
    }
  }

  return {
    obtenir(cle: string, creer: () => THREE.BufferGeometry): Forme {
      let geometry = geometries.get(cle)
      if (!geometry) geometries.set(cle, geometry = creer())
      const g = geometry
      return {
        cle,
        parts: [{ geometry: g, material: matieres[g.hasAttribute("uv") ? 1 : 0] }],
        tenir() {
          actives.set(g, (actives.get(g) ?? 0) + 1)
          return () => {
            const restant = (actives.get(g) ?? 1) - 1
            if (restant) actives.set(g, restant)
            else actives.delete(g)
            purger()
          }
        },
      }
    },
    liberer() {
      geometries.forEach(g => g.dispose())
      geometries.clear()
      matieres.forEach(m => m.dispose())
      texture.map.dispose()
      texture.roughnessMap.dispose()
    },
  }
}

interface Serre {
  formes: ReturnType<typeof creerFormes>
  cache: ReturnType<typeof creerCacheGlb>
  regie: Regie
}

const Contexte = React.createContext<Serre | null>(null)
/** Ce que les haies du plan ont besoin de savoir de la date et du catalogue. */
const Saison = React.createContext<{ catalogue?: Catalogue3D; semaine: number }>({ semaine: 24 })

/** Règle le détail des plantes juste avant chaque image, une fois la caméra placée. */
function Regisseur({ regie }: { regie: Regie }) {
  const invalidate = useThree(state => state.invalidate)
  React.useEffect(() => regie.brancher(invalidate), [regie, invalidate])
  useFrame(({ camera, size }) => regie.image(camera, size.height), -0.5)
  return null
}

export function Pepiniere({ children, catalogue, semaine = 24 }: React.PropsWithChildren<{ catalogue?: Catalogue3D; semaine?: number }>) {
  const serre = React.useMemo<Serre>(() => {
    const petit = mobile()
    const cache = creerCacheGlb(petit ? { simultanes: 4, reserve: 60e6, alleger: petitEcran() } : {})
    return { formes: creerFormes(), cache, regie: new Regie(cache, petit ? 350_000 : 1_200_000, economiserDonnees() ? 0 : petit ? 8 : 30) }
  }, [])
  React.useEffect(() => () => {
    serre.cache.liberer()
    serre.formes.liberer()
  }, [serre])
  const saison = React.useMemo(() => ({ catalogue, semaine }), [catalogue, semaine])
  return (
    <Contexte.Provider value={serre}>
      <Regisseur regie={serre.regie} />
      <Rendu regie={serre.regie} />
      <Saison.Provider value={saison}>{children}</Saison.Provider>
    </Contexte.Provider>
  )
}

/** Pour savoir, à tout instant, si les plantes visibles sont toutes là. */
export function useGarnie(): () => boolean {
  const { regie } = React.useContext(Contexte)!
  return React.useCallback(() => regie.garnie(), [regie])
}

/** Un lot suit son plan sur place : ses objets survivent aux changements de date. */
export function LotPlante({ plan }: { plan: Plantation }) {
  const { regie } = React.useContext(Contexte)!
  const [lot] = React.useState(() => new Lot())
  React.useLayoutEffect(() => lot.definir(plan), [lot, plan])
  React.useEffect(() => regie.ajouter(lot), [regie, lot])
  return <primitive object={lot.groupe} />
}

interface LotProps {
  modele: string
  instances: GltfInstance[]
  croissance?: number
  fructification?: boolean
  saison?: number
  espece?: string
  varianteArbre?: number
  baseY?: number
  /** Modèle du catalogue ; la forme locale sert en attendant et à défaut. */
  modele3D?: Modele3D
  /** Versions légères des stades voisins, chargées d'avance. */
  voisins?: string[]
  hauteur?: number
  /** Manque d'eau visible sur le feuillage : 0 (port normal) à 1. Cultures seulement. */
  fletrissement?: number
}

/** Des pieds au même stade. Tous les niveaux de détail utilisent les mêmes poses. */
export function Vegetation({ modele, instances, croissance = 1, fructification = true, saison = 5, espece = "", varianteArbre, baseY = 0, modele3D, voisins, hauteur = 1, fletrissement = 0 }: LotProps) {
  const { formes } = React.useContext(Contexte)!
  const attente = React.useContext(Saison).catalogue === undefined
  const fletri = palierFletrissement(fletrissement)
  const plan = React.useMemo<Plantation>(() => {
    const ligneux = varianteArbre !== undefined
    return {
      instances, baseY, ligneux, voisins, fletri, attente, modele: modele3D, hauteurForme: hauteur,
      // Une liane tient à son fil : elle ne penche pas.
      regulier: modele === "liane",
      forme: detail => formes.obtenir([modele, croissance, fructification, varianteArbre, detail, saison, espece, fletri].join("/"), () =>
        ligneux ? arbre(modele, varianteArbre, detail, saison, espece) : fletrir(plante(modele, croissance, detail, fructification), fletri)),
    }
  }, [formes, modele, instances, croissance, fructification, saison, espece, varianteArbre, baseY, modele3D, voisins, hauteur, fletri, attente])
  return <LotPlante plan={plan} />
}

export function Verger({ arbres, semaine, catalogue }: { arbres: Arbre3D[]; semaine: number; catalogue?: Catalogue3D }) {
  const lots = React.useMemo(() => {
    const groupes = new Map<string, LotProps>()
    for (const arbre of arbres) {
      const a = nommerArbre(catalogue, arbre)
      const periode = a.periodeRecolteVariete ?? periodeVariete3D(catalogue, a.especeId || a.espece, a.variete)
      const { saison, espece } = saisonArbre(semaine, { ...a, periodeRecolteVariete: periode })
      const modele3D = modeleArbre(catalogue, a, saison, espece)
      // Trois charpentes locales ; un modèle du catalogue n'en a qu'une.
      const varianteArbre = modele3D ? 1 : a.id % 3
      // Le lot garde son nom d'une saison à l'autre : l'ancien stade reste affiché
      // le temps que le suivant arrive. Les secteurs limitent ce que déclenche un arbre proche.
      const cle = [a.type, varianteArbre, a.especeId || a.espece, a.variete, a.productif !== false, periode?.semaineRecolte, periode?.dureeRecolte,
        estJeune(catalogue, a), Math.floor(a.posX / 18), Math.floor(a.posY / 18)].join("/")
      let lot = groupes.get(cle)
      if (!lot) groupes.set(cle, lot = { modele: a.type, varianteArbre, saison, espece, modele3D, voisins: stadesVoisinsArbre(catalogue, a, saison, espece), instances: [] })
      lot.instances.push({ x: a.posX, z: a.posY, size: Math.max(0.1, a.envergure), rotY: a.type === "liane" ? 0 : rnd(a.id + 5) * Math.PI * 2 })
    }
    return Array.from(groupes)
  }, [arbres, semaine, catalogue])
  return <>{lots.map(([cle, lot]) => <Vegetation key={cle} {...lot} />)}</>
}

/** Forme locale d'un tronçon de haie : quelques arbustes serrés, au diamètre unitaire du lot. */
function haieLocale({ longueur, epaisseur, hauteur }: Troncon, size: number, detail: boolean) {
  const { instances, echelle, hauteurRelative } = placerHaie(longueur, epaisseur, hauteur)
  const arbuste = arbre("haie", 1, detail)
  const pose = new THREE.Matrix4(), etirer = new THREE.Matrix4().makeScale(echelle[0] / size, echelle[1] / size, echelle[2] / size)
  const plants = instances.map(({ x, z, size: d, rotY }) => arbuste.clone().applyMatrix4(
    pose.makeRotationY(rotY).scale(new THREE.Vector3(d, d * hauteurRelative, d)).setPosition(x, 0, z).premultiply(etirer)))
  const haie = mergeGeometries(plants)
  for (const g of [arbuste, ...plants]) g.dispose()
  return haie
}

/** Haie taillée aux dimensions du plan, avec le feuillage d'une essence du catalogue. */
export function Haie({ largeur, longueur, hauteur, nom }: { largeur: number; longueur: number; hauteur: number; nom?: string | null }) {
  const { formes } = React.useContext(Contexte)!
  const { catalogue, semaine } = React.useContext(Saison)
  const troncons = React.useMemo(() => decouperHaie(largeur, longueur, hauteur), [largeur, longueur, hauteur])
  const essence = React.useMemo(() => modeleHaie(catalogue, semaine, nom), [catalogue, semaine, nom])
  const plans = React.useMemo(() => troncons.map(({ troncon, instances }): Plantation => {
    const { size } = instances[0], cle = Object.values(troncon).join("/")
    return {
      instances, baseY: 0, ligneux: true, regulier: true, attente: catalogue === undefined,
      // Les premiers catalogues n'ont pas de version légère : la haie de loin se tire du même fichier.
      modele: essence && { ...essence, loin: essence.loin ?? essence.url, diametre: size, hauteur, reference: size },
      forme: detail => formes.obtenir(["haie", cle, detail].join("/"), () => haieLocale(troncon, size, detail)),
      tirage: essence && {
        cle: ["haie", cle, essence.garniture, essence.marcescent].join("/"), triangles: 4000,
        faire: (m, proche) => tailler(m, { ...essence, ...troncon }, proche),
      },
    }
  }), [troncons, essence, formes, hauteur, catalogue])
  return <>{plans.map((plan, i) => <LotPlante key={i} plan={plan} />)}</>
}
