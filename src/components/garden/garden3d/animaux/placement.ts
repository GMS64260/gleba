/**
 * Où se tiennent les bêtes d'un bâtiment ouvert, et ce qu'elles y font. Module pur :
 * un même lot se retrouve toujours à la même place.
 *
 * Repère de l'ouvrage avant son quart de tour, celui de ses meubles : x en travers,
 * z en long, y vers le haut.
 */
import type { Allure, Stature } from "@/lib/elevage/allures"
import type { Accueil, Emprise, Poste, Volume } from "../bati/atelier"
import { usageBatiment, type Usage } from "../bati/mobilier"
import { rnd } from "../procedural"
import type { Animaux3D, Attitude, Attitudes } from "./catalogue"

/** Une bête posée. */
export interface Bete {
  /** Ce qui se dessine d'un même modèle : « chevre/alpine/femelle/couche ». */
  modele: string
  attitude: Attitude
  x: number
  y: number
  z: number
  /** Cap (rad) : 0 regarde vers +x, un quart de tour vers -z. */
  cap: number
  /** Taille rapportée à celle du modèle. */
  echelle: number
  /** Mur et hauteur du meuble qui la porte : elle s'en va avec lui. 0 : elle est au sol. */
  pan: number
  haut: number
}

interface Moeurs {
  /** Part de chaque attitude chez les bêtes libres ; celles qu'un jeune n'a pas ne comptent pas. */
  poses: Record<string, number>
  /** Part du troupeau que chaque meuble attire. */
  meubles?: Partial<Record<Poste["genre"], number>>
  /** De combien la tête passe au-dessus de l'auge (m). */
  museau?: number
}

const HERBIVORE: Moeurs = { poses: { debout: 4, broute: 2, couche: 4 }, meubles: { auge: 0.4 }, museau: 0.12 }
const VOLAILLE: Moeurs = { poses: { debout: 2, marche: 3, picore: 4, couche: 1.5, roue: 2 }, meubles: { perche: 0.3, nid: 0.12, tremie: 0.2 } }
const MOEURS: Record<string, Moeurs> = {
  chevre: HERBIVORE, mouton: HERBIVORE, bovin: HERBIVORE,
  equin: { poses: { debout: 4, repos: 3, broute: 2 }, meubles: { auge: 0.5 }, museau: 0.12 },
  porc: { poses: { debout: 3, fouille: 3, flanc: 3, couche: 1.5 }, meubles: { auge: 0.25 }, museau: -0.04 },
  poule: VOLAILLE, gallinace: { ...VOLAILLE, meubles: { perche: 0.25, tremie: 0.2 } },
  palmipede: { poses: { debout: 2, marche: 3, broute: 2, couche: 3 }, meubles: { tremie: 0.15 } },
  lapin: { poses: { assis: 4, couche: 3, broute: 3 }, meubles: { case: 0.4, tremie: 0.2 } },
  chien: { poses: { debout: 2, assis: 3, couche: 5 } }, chat: { poses: { debout: 1, assis: 4, couche: 4 } },
  voliere: { poses: { perche: 3, sol: 1 } }, rongeur: { poses: { assis: 3, broute: 3, couche: 2 }, meubles: { case: 1 } },
  rampant: { poses: { repos: 3, marche: 2, dresse: 1 } }, serpent: { poses: { love: 3, etire: 1 } },
  tortue: { poses: { marche: 3, rentre: 1 } }, escargot: { poses: { rampe: 4, retracte: 1 } },
}
/** Attitudes tenues sur ou devant un meuble : la première que le modèle connaît, ou l'une d'elles là où l'on se repose. */
const AU_MEUBLE: Record<Poste["genre"], readonly string[]> = { auge: ["mange", "debout"], perche: ["couche", "debout"], nid: ["couche"], case: ["assis", "couche"], tremie: ["picore", "broute"] }
/** L'eau manque à un axolotl posé sur de la paille : mieux vaut ne pas le montrer. */
const AQUATIQUE = /^rampant\/axolotl/

/** Bêtes dessinées ensemble, au plus : au-delà, on n'en distingue pas davantage. */
export const MAX_BETES = 90
/** Un jeune sans modèle à lui est un adulte en plus petit. */
const REDUIT = 0.6

/** Décors faits pour des bêtes, et leurs habitants ; à nombre égal, les plus grandes bêtes imposent le leur. */
const DECORS: readonly (readonly [Usage, readonly string[]])[] = [["betail", ["chevre", "mouton", "bovin", "porc", "equin"]], ["volailles", ["poule", "palmipede", "gallinace"]], ["clapier", ["lapin", "rongeur"]]]
const familleDe = (modele: string) => modele.slice(0, modele.indexOf("/"))

/** Décor d'un bâtiment : celui de ses bêtes quand son nom n'en dit rien, ou annonce d'autres habitants. */
export function usageHabite(nom: string | null | undefined, allures: readonly Allure[] = []): Usage {
  const usage = usageBatiment(nom), tetes = DECORS.map(([decor, familles]) => ({ decor, n: allures.reduce((n, a) => familles.includes(familleDe(a.modele)) ? n + a.nombre : n, 0) }))
  if (tetes.every(t => !t.n) || tetes.some(t => t.decor === usage && t.n)) return usage
  const { decor } = tetes.reduce((p, q) => q.n > p.n ? q : p)
  // Un hamster ne vide pas la maison de ses meubles.
  return usage === "logis" && decor === "clapier" ? usage : decor
}

/** Place d'une serre ou d'un tunnel : tout le sol, sauf ses planches, données dans le repère de l'ouvrage. */
export function accueilSansMeubles({ X, Z, arche, quart }: Volume, planches: readonly Emprise[]): Accueil {
  return {
    // Au pied d'un tunnel, le film descend trop bas pour qu'une bête s'y tienne.
    x1: X * (arche ? 0.8 : 1) - 0.1, z1: Z - 0.15, sol: 0.01, postes: [],
    emprises: planches.map(e => quart ? { x0: -e.z1, x1: -e.z0, z0: e.x0, z1: e.x1 } : e),
  }
}

export const memesEmprises = (a: readonly Emprise[], b: readonly Emprise[]) =>
  a.length === b.length && a.every((e, i) => (["x0", "x1", "z0", "z1"] as const).every(c => e[c] === b[i][c]))

// ---- Encombrement : chaque bête tient dans une file de disques ----------------

type Disque = readonly [x: number, z: number, r: number]

function disques({ avant, arriere, cote }: Attitude, echelle: number, x: number, z: number, cap: number): Disque[] {
  const r = cote * echelle, long = (avant + arriere) * echelle, n = Math.max(1, Math.ceil(long / (2 * r))), c = Math.cos(cap), s = Math.sin(cap)
  return Array.from({ length: n }, (_, i) => {
    const u = n > 1 ? r - arriere * echelle + (long - 2 * r) * i / (n - 1) : (avant - arriere) * echelle / 2
    return [x + u * c, z - u * s, r] as const
  })
}

/** Positions possibles de l'origine du modèle pour que ses quatre coins restent entre les murs.
 * Une queue déportée peut dépasser les disques qui servent à espacer les bêtes. */
function limites({ x1, z1 }: Accueil, { avant, arriere, cote }: Attitude, echelle: number, cap: number): Emprise {
  const c = Math.cos(cap), s = Math.sin(cap), milieu = (avant - arriere) * echelle / 2
  const demiLongueur = (avant + arriere) * echelle / 2, demiLargeur = cote * echelle
  // Le maillage de loin remis à l'échelle peut déborder de 48 mm, notamment pour un chat assis.
  const jeu = (2 * cote > avant + arriere ? 0.05 : 0.03) * echelle
  const dx = x1 - jeu - demiLongueur * Math.abs(c) - demiLargeur * Math.abs(s)
  const dz = z1 - jeu - demiLongueur * Math.abs(s) - demiLargeur * Math.abs(c)
  return { x0: -dx - milieu * c, x1: dx - milieu * c, z0: -dz + milieu * s, z1: dz + milieu * s }
}

const mord = (e: Emprise, [x, z, r]: Disque, marge: number) => {
  const dx = Math.max(e.x0 - x, 0, x - e.x1), dz = Math.max(e.z0 - z, 0, z - e.z1)
  return dx * dx + dz * dz < (r + marge) ** 2
}
const seTouchent = (a: readonly Disque[], b: readonly Disque[], marge: number) => a.some(([x, z, r]) => b.some(([u, v, q]) => (x - u) ** 2 + (z - v) ** 2 < (r + q + marge) ** 2))

/** Ce qu'une bête occupe, au sol et en hauteur, et le meuble où elle se tient. */
interface Place { corps: readonly Disque[]; bas: number; haut: number; meuble?: Emprise }
/** Aux étages d'un même meuble, l'une passe au-dessus de l'autre. */
const superposees = (a: Place, b: Place) => !!a.meuble && a.meuble === b.meuble && (a.bas >= b.haut || b.bas >= a.haut)

// ---- Troupeau ---------------------------------------------------------------

interface Sujet {
  /** Position dans son groupe, de 0 à 1 : quand tous ne tiennent pas, chaque groupe reste en proportion. */
  rang: number
  cle: string
  famille: string
  stature: Stature
  attitudes: Attitudes
  echelle: number
}

const surface = ({ avant, arriere, cote }: Attitude) => (avant + arriere) * cote

function rassembler(allures: readonly Allure[], animaux: Animaux3D, max: number, alea: () => number): Sujet[] {
  return allures.flatMap(({ modele, stature, nombre }) => {
    const famille = familleDe(modele)
    // Une race que ce catalogue n'a pas prend l'allure d'une autre de son espèce.
    const connu = animaux.has(modele) ? modele : [...animaux.keys()].find(m => familleDe(m) === famille)
    const fiche = connu && !AQUATIQUE.test(modele) ? animaux.get(connu) : undefined, propre = fiche?.[stature], attitudes = propre ?? fiche?.femelle ?? fiche?.male
    if (!attitudes) return []
    const reduction = stature === "petit" && !propre ? REDUIT : 1
    return Array.from({ length: Math.min(nombre, max) }, (_, i): Sujet => ({
      rang: (i + 0.5) / nombre, cle: `${connu}/${propre ? stature : attitudes === fiche?.femelle ? "femelle" : "male"}`, famille, stature, attitudes,
      echelle: reduction * (stature === "petit" ? 0.9 + 0.2 * alea() : 0.96 + 0.08 * alea()),
    }))
  }).sort((p, q) => p.rang - q.rang).slice(0, max)
}

/** Attitudes d'un sujet libre, la plus indiquée d'abord ; `tirage` (0 à 1) les répartit dans le troupeau. */
function envies({ famille, attitudes }: Sujet, tirage: number): string[] {
  const parts = MOEURS[famille]?.poses ?? {}, possibles = Object.keys(attitudes).filter(p => p in parts)
  if (!possibles.length) return Object.keys(attitudes)
  let reste = tirage * possibles.reduce((n, p) => n + parts[p], 0)
  const choisie = possibles.find(p => (reste -= parts[p]) < 0) ?? possibles[0]
  // Faute de place, on se couche ou on se redresse : la moins encombrante ensuite.
  return [choisie, ...possibles.filter(p => p !== choisie).sort((p, q) => surface(attitudes[p]) - surface(attitudes[q]))]
}

const TENTATIVES = 60

export function placer(accueil: Accueil, allures: readonly Allure[], animaux: Animaux3D, graine: number, max = MAX_BETES): Bete[] {
  let tirages = 0
  const alea = () => rnd(graine * 7.13 + 31.7 * ++tirages)
  const troupe = rassembler(allures, animaux, max, alea), betes: Bete[] = [], occupes: Place[] = [], places = new Set<Sujet>()

  /** Sans place imposée par la mère ou le mobilier, tirer un point où la bête tient tout entière.
   * `sauf` désigne le meuble qui accueille la bête. */
  const poser = (b: Sujet, pose: string, cap: number, marge: number, {
    x, y = accueil.sol, z, sauf, pan = 0, haut = 0,
  }: { x?: number; y?: number; z?: number; sauf?: Poste; pan?: number; haut?: number } = {}) => {
    const attitude = b.attitudes[pose], { x0, x1, z0, z1 } = limites(accueil, attitude, b.echelle, cap)
    if (x1 < x0 || z1 < z0) return false
    x ??= x0 + (x1 - x0) * alea()
    z ??= z0 + (z1 - z0) * alea()
    if (x < x0 || x > x1 || z < z0 || z > z1) return false
    const corps = disques(attitude, b.echelle, x, z, cap)
    if (accueil.emprises.some(e => e !== sauf?.emprise && corps.some(d => mord(e, d, marge)))) return false
    const place: Place = { corps, bas: y, haut: y + attitude.hauteur * b.echelle, meuble: sauf?.emprise }
    if (occupes.some(autre => !superposees(autre, place) && seTouchent(autre.corps, corps, marge))) return false
    occupes.push(place)
    betes.push({ modele: `${b.cle}/${pose}`, attitude, x, y, z, cap, echelle: b.echelle, pan, haut })
    places.add(b)
    return true
  }

  for (const genre of ["auge", "tremie", "nid", "case", "perche"] as const) {
    const postes = accueil.postes.filter(p => p.genre === genre)
    if (!postes.length) continue
    const amateurs = troupe.filter(b => !places.has(b) && (b.stature !== "petit" || genre === "case") && (genre !== "nid" || b.stature === "femelle") && MOEURS[b.famille]?.meubles?.[genre])
    for (const famille of new Set(amateurs.map(b => b.famille))) {
      const eux = amateurs.filter(b => b.famille === famille), { meubles, museau = 0 } = MOEURS[famille]
      for (const b of eux.slice(0, Math.max(genre === "auge" ? 1 : 0, Math.round(eux.length * meubles![genre]!)))) {
        const connues = AU_MEUBLE[genre].filter(p => b.attitudes[p]), choix = connues[genre === "perche" || genre === "case" ? Math.floor(alea() * connues.length) : 0]
        for (let t = 0; choix && t < 12 && !places.has(b); t++) {
          const p = postes[Math.floor(alea() * postes.length)], k = alea(), a = b.attitudes[choix], face = Math.atan2(-p.vers[2], p.vers[0])
          let [x, y, z] = [0, 1, 2].map(i => p.de[i] + (p.a[i] - p.de[i]) * k), cap = face + (alea() - 0.5) * 0.3
          if (genre === "auge") {
            const recul = a.avant * b.echelle - museau
            ;[x, y, z] = [x - Math.cos(cap) * recul, accueil.sol, z + Math.sin(cap) * recul]
          } else if (genre === "tremie") {
            cap = alea() * Math.PI * 2
            const recul = p.rayon! + a.avant * b.echelle + 0.005
            ;[x, y, z] = [x - Math.cos(cap) * recul, accueil.sol, z + Math.sin(cap) * recul]
          } else if (genre === "perche" && alea() < 0.3) cap += Math.PI
          const suspendue = genre === "perche" || genre === "nid" || genre === "case"
          poser(b, choix, cap, 0.02, { x, y, z, sauf: p, ...(suspendue && { pan: p.pan, haut: p.haut }) })
        }
      }
    }
  }

  // Les plus grands occupent le sol en premier. Les jeunes cherchent ensuite une place près d'eux.
  const encombrement = (b: Sujet) => (b.stature === "petit" ? 0 : 100) + Math.max(...Object.values(b.attitudes).map(surface)) * b.echelle ** 2
  const libres = troupe.filter(b => !places.has(b)).sort((p, q) => encombrement(q) - encombrement(p) || p.rang - q.rang), phase = alea()
  libres.forEach((b, i) => {
    const adultes = b.stature === "petit" ? betes.filter(m => m.modele.startsWith(b.famille + "/") && !m.modele.includes("/petit/") && !m.pan) : []
    // Un poulain suit une jument de sa race ; à défaut, n'importe quel adulte de son espèce.
    const siennes = adultes.filter(m => m.modele.startsWith(b.cle.replace(/[^/]+$/, "femelle/"))), meres = siennes.length ? siennes : adultes
    for (const pose of envies(b, (phase + i * 0.618034) % 1)) {
      const long = (b.attitudes[pose].avant + b.attitudes[pose].arriere) * b.echelle
      for (let t = 0; t < TENTATIVES && !places.has(b); t++) {
        // Garder la seconde moitié des essais pour les places plus serrées, dans l'axe des murs.
        const serre = t / TENTATIVES, libre = serre < 0.5
        const cap = libre ? alea() * Math.PI * 2 : (Math.floor(alea() * 4) + (alea() - 0.5) * 0.16) * Math.PI / 2
        const mere = libre && meres.length ? meres[Math.floor(alea() * meres.length)] : undefined, tour = alea() * Math.PI * 2, loin = mere && (mere.attitude.cote * mere.echelle + long * (0.6 + alea()))
        const x = mere ? mere.x + Math.cos(tour) * loin! : undefined, z = mere ? mere.z + Math.sin(tour) * loin! : undefined
        poser(b, pose, cap, 0.015 + 0.2 * long * Math.max(0, 0.8 - serre), { x, z })
      }
      if (places.has(b)) break
    }
  })
  return betes
}
