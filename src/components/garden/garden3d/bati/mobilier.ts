import { Atelier, BLANC, compter, nuance, poser, repere, type Point } from "./atelier"
import type { Cote, Murs } from "./batiment"
import { teinter, type Teinte } from "./matieres"

/** Ce qu'un bâtiment abrite, d'après son nom. Il ne choisit que le décor intérieur. */
export type Usage = "volailles" | "betail" | "clapier" | "logis" | "froid" | "reserve"

export function usageBatiment(nom?: string | null): Usage {
  const n = (nom ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  if (/\b(poulaill|poule|poulet|volaill|canard|pintad|pigeon|caill)|\b(oies?|dindes?)\b/.test(n)) return "volailles"
  if (/\b(chevr|berger|mouton|brebis|etable|stabul|vache|bovin|veau|ecurie|cheva|poney|porc|coch|animaux|betail)|\banes?\b/.test(n)) return "betail"
  if (/\b(clapier|lapin|cobaye|hamster|rongeur)/.test(n)) return "clapier"
  if (/\b(froid|frigo)/.test(n)) return "froid"
  if (/\b(maison|habitation|logement|logis|gite|chalet|bureau|boutique|accueil)/.test(n)) return "logis"
  return "reserve"
}

interface Piece {
  /** Demi-largeur et demi-longueur entre les murs. */
  x1: number
  z1: number
  H: number
  murs: Murs
  usage: Usage
}

const PIN = teinter("bois", "#b8986a"), VIEUX = teinter("bois", "#8a745a"), FER: Teinte = [0.05, 0.05, 0.055], GALVA = teinter("zinc", "#a9afae"), ACIER = teinter("zinc", "#6f7069")
const KRAFT = teinter("enduit", "#c4a877"), TERRE_CUITE = teinter("enduit", "#b4643f"), PAILLE: Teinte = BLANC

/** Longueurs de mur libres, hors des portes : milieu et largeur, dans le repère du mur vu de dedans. */
function places({ L, ouvertures }: Cote, marge: number) {
  const r: { x: number; l: number }[] = []
  let x = marge
  for (const o of [...ouvertures.filter(o => o.y0 < 0.3).map(o => ({ x0: L - o.x1 - 0.3, x1: L - o.x0 + 0.3 })).sort((p, q) => p.x0 - q.x0), { x0: L - marge, x1: L }]) {
    if (o.x0 - x > 0.5) r.push({ x: (x + o.x0) / 2, l: o.x0 - x })
    x = Math.max(x, o.x1)
  }
  return r.sort((p, q) => q.l - p.l)
}

/** Garnit la pièce, sobrement : de quoi donner l'échelle et dire à quoi elle sert. */
export function meubler(a: Atelier, piece: Piece) {
  const { x1, z1, H, murs, usage } = piece, { cotes, ep, sol } = murs, [est, ouest, , nord] = cotes
  if (x1 < 0.55 || z1 < 0.55 || H < 1.5) return
  /** Pose un meuble contre un mur, à la place `rang` par ordre de longueur libre ; il s'en va avec ce mur. */
  const contre = (cote: Cote, rang: number, marge: number, f: (l: number) => void) => {
    const place = places(cote, ep + marge)[rang]
    if (!place) return
    a.meuble(cote.pan, () => a.dans(cote.m, () => a.dans(repere([cote.L - place.x, sol, -ep - 0.02], [-1, 0, 0], [0, 1, 0]), () => f(place.l))))
  }
  /** Pose un meuble au milieu de la pièce ; il reste quoi qu'on coupe. */
  const poserA = (x: number, z: number, f: () => void, t = 0) => a.occuper(() => a.dans(poser(x, sol, z), () => a.dans(tourner(t), f)))
  const seuils = (c: Cote) => c.ouvertures.filter(o => o.y0 < 0.3).length
  // Le long mur le plus libre porte le plus gros meuble.
  const [libre, autre] = seuils(est) <= seuils(ouest) && est.ouvertures.length <= ouest.ouvertures.length ? [est, ouest] : [ouest, est]
  if (usage === "volailles") {
    contre(nord, 0, 0.1, l => perchoirs(a, Math.min(l, 4), z1 > 1.1 ? 0.15 : 0))
    contre(libre, 0, 0.15, l => pondoirs(a, Math.min(l * 0.7, 2.6)))
    poserA(x1 * 0.12, z1 * 0.1, () => mangeoire(a))
  } else if (usage === "betail") {
    if (x1 > 1.3) poserA(x1 * 0.2, 0, () => cloison(a, 2 * z1 - 0.1))
    contre(libre, 0, 0.3, l => ratelier(a, Math.min(l * 0.8, 5)))
    contre(nord, 0, 0.25, l => ballots(a, Math.min(l * 0.45, 2.8), 2, x1 > 2 ? 1 : 0))
    poserA(-x1 * 0.35, z1 * 0.35, () => auge(a, Math.min(1.6, z1), [1, -1]))
  } else if (usage === "clapier") {
    contre(libre, 0, 0.1, l => cases(a, Math.min(l * 0.85, 3.6)))
    if (x1 > 1.4) contre(nord, 0, 0.25, l => ballots(a, Math.min(l * 0.45, 1.9), 2, 0))
    for (const [x, z] of [[-0.1, 0.3], [0.15, -0.2]]) poserA(x * x1, z * z1, () => ecuelle(a))
  } else if (usage === "logis") {
    poserA(0, z1 * 0.05, () => table(a, Math.min(2, z1 * 0.9), Math.min(0.85, x1 * 0.5)))
    contre(libre, 0, 0.3, l => etagere(a, Math.min(l * 0.5, 2.2), Math.min(1.9, H - 0.4)))
    contre(nord, 0, 0.3, l => coffre(a, Math.min(l * 0.5, 1.4)))
  } else if (murs.forme === "cabane") {
    contre(libre, 0, 0.1, l => etabli(a, Math.min(l, 1.7), Math.min(0.5, x1 * 0.6)))
    contre(nord, 0, 0.12, l => outils(a, Math.min(l, 1.3), Math.min(1.5, H - 0.35)))
    contre(autre, 0, 0.35, l => { if (l > 0.9 && x1 > 0.8) a.dans(poser(l * 0.3, 0, 0.22), () => sacs(a, 3)) })
  } else {
    const grand = murs.forme !== "dependance"
    contre(libre, 0, grand ? 0.6 : 0.3, l => ballots(a, Math.min(l * (grand ? 0.62 : 0.4), grand ? 9 : 2), grand ? 3 : 2, grand ? 2 : 1))
    contre(autre, 0, 0.5, l => etagere(a, Math.min(l * 0.8, grand ? 5 : 2.6), Math.min(2.1, H - 0.5)))
    contre(autre, 1, 0.5, l => { if (l > 1.3) etabli(a, Math.min(l * 0.9, 2.4), 0.6) })
    contre(nord, 0, grand ? 1.6 : 0.5, l => outils(a, Math.min(l * 0.4, 1.8), 1.55))
    // Elle tient à l'angle opposé aux ballots, et s'efface avec le pignon quand on la regarderait de derrière.
    const froid = usage === "froid" && x1 > 2.2 && z1 > 3
    if (froid) a.meuble(nord.pan, () => a.dans(poser((libre === est ? -1 : 1) * (x1 - 1.35), sol, -z1 + 1.6), () => chambreFroide(a, 2.6, 3.1)))
    if (grand) for (const [x, z, t] of [[-0.06, 0.16, 0.05], [0.16, 0.34, -0.09], [-0.1, 0.55, 0.02]]) poserA(x * x1, z * z1, () => palox(a), t)
    else poserA(x1 * 0.1, z1 * 0.12, () => { caisse(a, 0.6, 0.32, 0.4); a.dans(poser(0.03, 0.325, 0.01), () => caisse(a, 0.6, 0.32, 0.4)) })
  }
}

const tourner = (t: number) => { const c = Math.cos(t), s = Math.sin(t); return repere([0, 0, 0], [c, 0, -s], [0, 1, 0]) }

/** Botte de paille, deux ficelles, et les brins qui dépassent si rien n'est posé dessus. */
function botte(a: Atelier, x: number, y: number, z: number, tour: number, brins: number) {
  const [L, h, l] = [0.92, 0.36, 0.46]
  a.dans(poser(x, y + h / 2, z), () => a.dans(tourner(tour), () => {
    a.bloc("paille", [0, 0, 0], [L, h, l], { teinte: nuance(PAILLE, a.alea(0.84, 1.08)), biseau: 0.035, gauchi: 0.025 })
    for (const s of [-1, 1]) for (const [p, q, vers] of [[[0, h / 2, -l / 2], [0, h / 2, l / 2], [0, 1, 0]], [[0, h / 2, l / 2], [0, -h / 2, l / 2], [0, 0, 1]]] as [Point, Point, Point][]) {
      a.barre("bois", [s * L * 0.22, p[1], p[2]], [s * L * 0.22, q[1], q[2]], 0.012, 0.006, { teinte: [0.5, 0.18, 0.08], vers, sans: "dos bouts" })
    }
    for (let i = 0; i < brins; i++) brin(a, [a.alea(-0.47, 0.47) * L, h * 0.47, (i % 2 ? 1 : -1) * l * a.alea(0.3, 0.5)], a.alea(0.05, 0.13))
  }))
}

/** Un brin de paille, dressé ou couché au hasard. */
function brin(a: Atelier, [x, y, z]: Point, h: number) {
  const t = a.alea() * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), w = 0.0022, couche = a.alea(0.5, 1.6), v = a.alea(0.7, 1.1), ton: Teinte = [0.62 * v, 0.44 * v, 0.17 * v]
  a.face("herbe", [[x - s * w, y, z + c * w], [x + s * w, y, z - c * w], [x + c * h * couche, y + h * 0.5, z + s * h * couche]], [[0, 0], [1, 0], [0.5, 1]], ton, [0, 1, 0])
}

/** Tas de bottes en gradins : `rangs` de haut contre le mur, `devant` rangs plus bas devant. */
function ballots(a: Atelier, l: number, rangs: number, devant: number) {
  const pas = 0.95, n = Math.max(1, Math.floor(l / pas))
  /** Abscisses des bottes du rang `k` en partant du mur, à l'étage `j`. */
  const rangee = (k: number, j: number) => {
    if (k > devant || j >= rangs - k) return []
    const m = Math.max(1, n - (j % 2) - k), d = k ? (n - m) * pas / 2 * (k % 2 ? 1 : -1) : 0
    return Array.from({ length: m }, (_, i) => (i - (m - 1) / 2) * pas + d)
  }
  const couverte = (x: number, r: number[]) => r.length > 0 && x > r[0] - 0.01 && x < r[r.length - 1] + 0.01
  for (let k = 0; k <= devant; k++) for (let j = 0; j < rangs - k; j++) for (const x of rangee(k, j)) {
    // Sous un rang et derrière un autre, une botte ne se voit pas.
    const dessous = couverte(x, rangee(k, j + 1))
    if (dessous && couverte(x, rangee(k + 1, j))) continue
    botte(a, x + a.alea(-0.015, 0.015), j * 0.355, 0.28 + k * 0.49 + a.alea(-0.02, 0.02), a.alea(-0.05, 0.05), dessous ? 0 : 26)
  }
}

/** Caisse à claire-voie. */
function caisse(a: Atelier, l: number, h: number, p: number, teinte: Teinte = PIN) {
  const e = 0.014, t = compter(h, 0.13, 2, 5), lame = h / t - 0.022
  for (const x of [-1, 1]) for (const z of [-1, 1]) a.barre("bois", [x * (l / 2 - e - 0.017), 0, z * (p / 2 - e - 0.017)], [x * (l / 2 - e - 0.017), h, z * (p / 2 - e - 0.017)], 0.034, 0.034, { teinte: nuance(teinte, 0.85) })
  for (let i = 0; i < t; i++) {
    const y = (i + 0.5) * h / t
    for (const s of [-1, 1]) {
      a.barre("bois", [-l / 2, y, s * (p / 2 - e / 2)], [l / 2, y, s * (p / 2 - e / 2)], lame, e, { teinte, vers: [0, 0, s] })
      a.barre("bois", [s * (l / 2 - e / 2), y, -p / 2 + e], [s * (l / 2 - e / 2), y, p / 2 - e], lame, e, { teinte, vers: [s, 0, 0] })
    }
  }
  for (let i = 0, n = compter(p, 0.13, 2, 9); i < n; i++) { const z = -p / 2 + e + (i + 0.5) * (p - 2 * e) / n; a.barre("bois", [-l / 2 + e, 0.02, z], [l / 2 - e, 0.02, z], (p - 2 * e) / n - 0.01, 0.012, { teinte: nuance(teinte, 0.8), vers: [0, 1, 0], sans: "bouts" }) }
}

/** Palox : grande caisse de récolte sur ses trois patins. */
function palox(a: Atelier) {
  for (const x of [-0.5, 0, 0.5]) a.barre("bois", [x, 0.05, -0.5], [x, 0.05, 0.5], 0.09, 0.1, { teinte: VIEUX, vers: [0, 1, 0] })
  a.dans(poser(0, 0.1, 0), () => caisse(a, 1.2, 0.62, 1, nuance(PIN, 0.9)))
}

/** Établi : plateau de madriers, étau, tablette et caisse dessous. */
function etabli(a: Atelier, l: number, p: number) {
  const h = 0.88, n = compter(p, 0.2, 2, 4)
  for (let i = 0; i < n; i++) { const z = (i + 0.5) * p / n; a.barre("bois", [-l / 2, h, z], [l / 2, h, z], p / n - 0.006, 0.055, { teinte: VIEUX, vers: [0, 1, 0] }) }
  for (const x of [-l / 2 + 0.09, l / 2 - 0.09]) {
    for (const z of [0.06, p - 0.06]) a.barre("bois", [x, 0, z], [x, h - 0.03, z], 0.085, 0.085, { teinte: nuance(VIEUX, 0.88), sans: "bouts" })
    a.barre("bois", [x, 0.2, 0.06], [x, 0.2, p - 0.06], 0.07, 0.05, { teinte: nuance(VIEUX, 0.85), vers: [1, 0, 0], sans: "bouts" })
  }
  a.barre("bois", [-l / 2 + 0.05, 0.24, p * 0.5], [l / 2 - 0.05, 0.24, p * 0.5], p * 0.8, 0.028, { teinte: nuance(PIN, 0.85), vers: [0, 1, 0] })
  a.barre("bois", [-l / 2 + 0.1, h - 0.09, p - 0.04], [l / 2 - 0.1, h - 0.09, p - 0.04], 0.12, 0.03, { teinte: nuance(VIEUX, 0.95) })
  a.bloc("zinc", [l * 0.34, h + 0.1, p - 0.06], [0.12, 0.15, 0.14], { teinte: [0.06, 0.09, 0.1], biseau: 0.015 })
  a.tige("zinc", [[l * 0.34 - 0.1, h + 0.06, p + 0.05], [l * 0.34 + 0.1, h + 0.06, p + 0.05]], 0.009, 6, { teinte: GALVA, lisse: true })
  a.dans(poser(-l * 0.18, 0.255, p * 0.45), () => caisse(a, Math.min(0.55, l * 0.4), 0.26, p * 0.62))
  pots(a, -l * 0.28, h + 0.028, p * 0.35, 3)
}

/** Pots de terre cuite, seuls ou empilés. */
function pots(a: Atelier, x: number, y: number, z: number, n: number) {
  for (let i = 0; i < n; i++) {
    const r = a.alea(0.055, 0.085), h = r * 1.8, px = x + i * 0.19, t = nuance(TERRE_CUITE, a.alea(0.85, 1.1))
    a.tige("enduit", [[px, y, z], [px, y + h * 0.78, z], [px, y + h * 0.78, z], [px, y + h, z]], [r * 0.66, r * 0.94, r * 1.08, r * 1.1], 12, { teinte: t, lisse: true, sommet: 0.25 })
  }
}

/** Rayonnage à quatre tablettes, garni de caisses et de pots. */
function etagere(a: Atelier, l: number, h: number) {
  const p = 0.46, m = compter(l, 1.3, 1, 5), n = Math.max(3, Math.round(h / 0.52))
  for (let i = 0; i <= m; i++) {
    const x = -l / 2 + 0.03 + (l - 0.06) * i / m
    for (const z of [0.03, p - 0.03]) a.barre("bois", [x, 0, z], [x, h, z], 0.055, 0.055, { teinte: VIEUX })
  }
  for (let j = 0; j < n; j++) {
    const y = 0.16 + (h - 0.24) * j / (n - 1)
    for (const z of [0.12, 0.34]) a.barre("bois", [-l / 2, y, z], [l / 2, y, z], 0.2, 0.026, { teinte: nuance(PIN, 0.95), vers: [0, 1, 0] })
    if (j === n - 1) { pots(a, -l * 0.32, y + 0.013, 0.24, Math.min(5, Math.floor(l * 2))); continue }
    for (let i = 0; i < m; i++) {
      const large = (l - 0.1) / m, x = -l / 2 + 0.05 + (i + 0.5) * large
      if (a.alea() < 0.25) continue
      const k = large > 1 ? 2 : 1, cl = Math.min(0.52, large / k - 0.08)
      for (let q = 0; q < k; q++) if (a.alea() < 0.85) a.dans(poser(x + (q - (k - 1) / 2) * (cl + 0.05), y + 0.014, p / 2), () => caisse(a, cl, Math.min(0.26, (h - 0.24) / (n - 1) - 0.12), 0.36, nuance(PIN, a.alea(0.82, 1.08))))
    }
  }
}

/** Outils de jardin appuyés au mur. */
function outils(a: Atelier, l: number, h: number) {
  const n = compter(l, 0.24, 3, 7)
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * l / n, genre = i % 4, long = h * a.alea(0.92, 1), penche = a.alea(-0.05, 0.05), manche = nuance(PIN, a.alea(0.8, 1.05))
    const en = (t: number): Point => [x + penche * t, long * t, 0.3 - 0.27 * t]
    a.tige("bois", [en(genre === 3 ? 0.14 : 0.2), en(1)], 0.016, 7, { teinte: manche, lisse: true })
    const pied = en(0), haut = en(0.22), dir: Point = [0, 0.27, long]
    if (genre === 0) a.barre("zinc", [pied[0], pied[1] + 0.01, pied[2]], [haut[0], haut[1], haut[2]], 0.18, 0.008, { teinte: ACIER, vers: dir })
    else if (genre === 1) {
      for (let k = 0; k < 4; k++) a.tige("zinc", [[pied[0] + (k - 1.5) * 0.055, pied[1] + 0.01, pied[2]], [haut[0] + (k - 1.5) * 0.055, haut[1], haut[2]]], 0.006, 5, { teinte: ACIER, lisse: true })
      a.barre("zinc", [haut[0] - 0.1, haut[1], haut[2]], [haut[0] + 0.1, haut[1], haut[2]], 0.022, 0.014, { teinte: ACIER, vers: dir })
    } else if (genre === 2) {
      a.barre("zinc", [haut[0] - 0.2, haut[1] - 0.12, haut[2] + 0.02], [haut[0] + 0.2, haut[1] - 0.12, haut[2] + 0.02], 0.03, 0.02, { teinte: [0.09, 0.05, 0.035], vers: dir })
      for (let k = 0; k < 11; k++) a.barre("zinc", [haut[0] - 0.19 + k * 0.038, haut[1] - 0.12, haut[2] + 0.03], [haut[0] - 0.19 + k * 0.038, haut[1] - 0.14, haut[2] + 0.1], 0.007, 0.007, { teinte: [0.09, 0.05, 0.035] })
    } else a.bloc("paille", [en(0.07)[0], en(0.07)[1] + 0.02, en(0.07)[2]], [0.3, long * 0.17, 0.07], { teinte: [0.55, 0.42, 0.3], biseau: 0.02, gauchi: 0.01 })
  }
}

/** Sacs de terreau empilés. */
function sacs(a: Atelier, n: number) {
  for (let i = 0; i < n; i++) a.dans(poser(a.alea(-0.02, 0.02), 0.075 + i * 0.135, 0), () => a.dans(tourner(a.alea(-0.12, 0.12)), () => a.bloc("enduit", [0, 0, 0], [0.62, 0.15, 0.4], { teinte: nuance(KRAFT, a.alea(0.85, 1.1)), biseau: 0.055, gauchi: 0.02 })))
}

/** Râtelier à foin contre le mur, et son auge. */
function ratelier(a: Atelier, l: number) {
  const n = compter(l, 0.16, 4, 34)
  for (const [y, z] of [[0.72, 0.09], [1.36, 0.52]]) a.barre("bois", [-l / 2, y, z], [l / 2, y, z], 0.07, 0.07, { teinte: VIEUX, vers: [0, 0, 1] })
  for (let i = 0; i <= n; i++) { const x = -l / 2 + 0.03 + (l - 0.06) * i / n; a.tige("bois", [[x, 0.72, 0.1], [x, 1.37, 0.52]], 0.013, 6, { teinte: nuance(PIN, a.alea(0.8, 1)), lisse: true, bouts: false }) }
  for (const s of [-1, 1]) a.barre("bois", [s * l / 2, 1.36, 0.02], [s * l / 2, 1.36, 0.52], 0.07, 0.05, { teinte: VIEUX, vers: [1, 0, 0] })
  for (let i = 0, m = compter(l, 0.8, 1, 7); i < m; i++) {
    const c = l / m, x = -l / 2 + (i + 0.5) * c
    a.dans(poser(x, 1.1, 0.2), () => a.bloc("paille", [0, 0, 0], [c * 0.98, a.alea(0.36, 0.5), 0.26], { teinte: [0.62, 0.72, 0.62], biseau: 0.07, gauchi: 0.05 }))
    for (let k = 0; k < 26; k++) brin(a, [x + a.alea(-0.5, 0.5) * c, a.alea(1.2, 1.32), a.alea(0.08, 0.34)], a.alea(0.08, 0.2))
  }
  a.dans(poser(0, 0, 0.32), () => auge(a, l * 0.96, [1]))
}

/** Auge en bois, garnie d'un peu de foin ; on y mange du côté `bords` : 1 vers la pièce, -1 vers le mur. */
function auge(a: Atelier, l: number, bords: readonly number[]) {
  for (const s of bords) a.poste("auge", [-l / 2 + 0.06, 0, s * 0.14], [l / 2 - 0.06, 0, s * 0.14], [0, 0, -s])
  for (const s of [-1, 1]) {
    a.barre("bois", [-l / 2, 0.3, s * 0.18], [l / 2, 0.3, s * 0.18], 0.24, 0.03, { teinte: VIEUX, vers: [0, s * 0.25, s] })
    a.barre("bois", [s * (l / 2 - 0.02), 0.3, -0.17], [s * (l / 2 - 0.02), 0.3, 0.17], 0.24, 0.03, { teinte: VIEUX, vers: [s, 0, 0] })
    for (const t of [-1, 1]) a.barre("bois", [s * (l / 2 - 0.12), 0, t * 0.13], [s * (l / 2 - 0.12), 0.2, t * 0.13], 0.07, 0.07, { teinte: nuance(VIEUX, 0.85) })
  }
  a.barre("paille", [-l / 2 + 0.03, 0.26, 0], [l / 2 - 0.03, 0.26, 0], 0.33, 0.05, { teinte: [0.72, 0.8, 0.7], vers: [0, 1, 0], sans: "dos" })
}

/** Barrière à trois lisses, percée d'un passage. */
function cloison(a: Atelier, l: number) {
  const n = compter(l, 1.9, 2, 14), passage = Math.floor(n / 2)
  for (let i = 0; i <= n; i++) { const z = -l / 2 + l * i / n; a.barre("bois", [0, 0, z], [0, 1.2, z], 0.1, 0.1, { teinte: nuance(VIEUX, a.alea(0.85, 1)) }) }
  for (let i = 0; i < n; i++) {
    if (i === passage) continue
    const z0 = -l / 2 + l * i / n, z1 = z0 + l / n
    for (const y of [0.3, 0.68, 1.06]) a.barre("bois", [0.06, y, z0], [0.06, y, z1], 0.13, 0.03, { teinte: nuance(PIN, a.alea(0.8, 1)), vers: [1, 0, 0] })
  }
}

/** Perchoirs en gradins ; `ecart` : place laissée le long du mur pour la queue des poules. */
function perchoirs(a: Atelier, l: number, ecart: number) {
  const niveaux = [[0.42, 0.75], [0.7, 0.45], [0.98, 0.15]].map(([y, z]) => [y, z + ecart] as const)
  for (const s of [-1, 1]) a.barre("bois", [s * (l / 2 - 0.12), 0.02, 1.08 + ecart], [s * (l / 2 - 0.12), 1.06, 0.05 + ecart], 0.09, 0.045, { teinte: VIEUX, vers: [s, 0, 0] })
  for (const [y, z] of niveaux) {
    a.tige("bois", [[-l / 2 + 0.02, y + 0.05, z], [l / 2 - 0.02, y + 0.05, z]], 0.026, 9, { teinte: nuance(PIN, a.alea(0.85, 1)), lisse: true })
    a.poste("perche", [-l / 2 + 0.2, y + 0.074, z], [l / 2 - 0.2, y + 0.074, z], [0, 0, 1])
  }
}

/** Pondoirs : une rangée de cases garnies de paille, sous un couvercle en pente. */
function pondoirs(a: Atelier, l: number) {
  const n = compter(l, 0.36, 2, 8), c = l / n, y = 0.42, h = 0.42, p = 0.38
  a.barre("bois", [-l / 2, y, p / 2], [l / 2, y, p / 2], p, 0.025, { teinte: PIN, vers: [0, 1, 0] })
  a.barre("bois", [-l / 2 - 0.03, y + h + 0.1, p / 2], [l / 2 + 0.03, y + h + 0.1, p / 2], p + 0.1, 0.022, { teinte: VIEUX, vers: [0, 1, 0.42] })
  a.barre("bois", [-l / 2, y + 0.06, p], [l / 2, y + 0.06, p], 0.13, 0.022, { teinte: PIN })
  a.tige("bois", [[-l / 2, y - 0.02, p + 0.16], [l / 2, y - 0.02, p + 0.16]], 0.018, 7, { teinte: PIN, lisse: true })
  for (const s of [-1, 1]) {
    a.barre("bois", [s * (l / 2 - 0.05), y - 0.02, 0.02], [s * (l / 2 - 0.05), y - 0.02, p + 0.18], 0.05, 0.05, { teinte: VIEUX, vers: [0, 1, 0] })
    for (const z of [0.05, p - 0.03]) a.barre("bois", [s * (l / 2 - 0.05), 0, z], [s * (l / 2 - 0.05), y, z], 0.055, 0.055, { teinte: VIEUX })
  }
  for (let i = 0; i <= n; i++) a.barre("bois", [-l / 2 + i * c, y + h / 2 + 0.01, 0.01], [-l / 2 + i * c, y + h / 2 + 0.01, p], h, 0.02, { teinte: nuance(PIN, 0.92), vers: [1, 0, 0] })
  for (let i = 0; i < n; i++) {
    const x = -l / 2 + (i + 0.5) * c
    a.bloc("paille", [x, y + 0.055, p * 0.5], [c - 0.04, 0.09, p - 0.05], { teinte: BLANC, biseau: 0.03, gauchi: 0.015, sans: "-y" })
    a.poste("nid", [x, y + 0.085, p * 0.7], [x, y + 0.085, p * 0.7], [0, 0, 1])
    for (let k = 0; k < 8; k++) brin(a, [x + a.alea(-0.4, 0.4) * c, y + 0.1, p * a.alea(0.3, 0.95)], a.alea(0.04, 0.1))
  }
}

/** Cases à lapins sur deux étages, garnies de paille, à portes grillagées. */
function cases(a: Atelier, l: number) {
  const n = compter(l, 0.72, 1, 5), c = l / n, p = 0.6, pied = 0.4, h = 0.46, haut = pied + 2 * h, fil = teinter("zinc", "#9a9f9c")
  a.barre("bois", [-l / 2, pied + h, 0.012], [l / 2, pied + h, 0.012], 2 * h, 0.02, { teinte: nuance(VIEUX, 0.85) })
  for (let i = 0; i < 4; i++) a.barre("bois", [-l / 2 - 0.03, haut + 0.012, (i + 0.5) * (p + 0.02) / 4], [l / 2 + 0.03, haut + 0.012, (i + 0.5) * (p + 0.02) / 4], (p + 0.02) / 4 - 0.004, 0.024, { teinte: VIEUX, vers: [0, 1, 0] })
  for (let i = 0; i <= n; i++) {
    const x = -l / 2 + i * c
    a.barre("bois", [x, pied, p / 2], [x, haut, p / 2], p - 0.03, 0.02, { teinte: nuance(PIN, 0.88), vers: [1, 0, 0] })
    a.barre("bois", [x, 0, p], [x, haut, p], 0.05, 0.045, { teinte: VIEUX })
    if (i % n === 0) a.barre("bois", [x, 0, 0.05], [x, pied, 0.05], 0.05, 0.05, { teinte: VIEUX, sans: "bouts" })
  }
  for (const y of [pied, pied + h]) {
    a.barre("bois", [-l / 2, y, p / 2], [l / 2, y, p / 2], p, 0.024, { teinte: PIN, vers: [0, 1, 0] })
    for (let i = 0; i < n; i++) {
      const x = -l / 2 + (i + 0.5) * c, w = c / 2 - 0.03, bas = y + 0.02, cime = y + h - 0.02, u = a.alea()
      a.bloc("paille", [x, y + 0.05, p / 2], [c - 0.05, 0.08, p - 0.07], { teinte: BLANC, biseau: 0.03, gauchi: 0.02, sans: "-y" })
      for (let k = 0; k < 6; k++) brin(a, [x + a.alea(-0.4, 0.4) * c, y + 0.088, p * a.alea(0.3, 0.92)], a.alea(0.04, 0.1))
      a.poste("case", [x - 0.08, y + 0.085, p * 0.5], [x + 0.08, y + 0.085, p * 0.5], [a.alea() < 0.5 ? -1 : 1, 0, 0.3])
      for (const s of [-1, 1]) a.barre("bois", [x + s * (w - 0.017), bas, p + 0.012], [x + s * (w - 0.017), cime, p + 0.012], 0.034, 0.018, { teinte: PIN, sans: "bouts" })
      for (const v of [bas + 0.017, cime - 0.017]) a.barre("bois", [x - w, v, p + 0.013], [x + w, v, p + 0.013], 0.034, 0.018, { teinte: PIN, sans: "bouts" })
      // Fils tous les trois centimètres, tenus par quelques traverses : le bas du treillis, resserré.
      a.face("grillage", [[x - w, bas, p + 0.004], [x + w, bas, p + 0.004], [x + w, cime, p + 0.004], [x - w, cime, p + 0.004]], [[u, 0], [u + w / 0.09, 0], [u + w / 0.09, 0.42], [u, 0.42]], fil, [0, 0, 1])
      a.barre("zinc", [x + w - 0.05, y + h * 0.55, p + 0.026], [x + w + 0.03, y + h * 0.55, p + 0.026], 0.014, 0.008, { teinte: ACIER })
    }
  }
}

/** Écuelle de terre cuite, posée dans la litière. */
function ecuelle(a: Atelier) {
  a.poste("tremie", [0, 0, 0], [0, 0, 0], [0, 0, 1], 0.12)
  a.tige("enduit", [[0, 0, 0], [0, 0.05, 0], [0, 0.065, 0]], [0.1, 0.12, 0.125], 14, { teinte: TERRE_CUITE, lisse: true, sommet: 0.3 })
}

/** Trémie à grain et son plateau, en tôle galvanisée. */
function mangeoire(a: Atelier) {
  a.poste("tremie", [0, 0, 0], [0, 0, 0], [0, 0, 1], 0.21)
  a.tige("zinc", [[0, 0.02, 0], [0, 0.07, 0]], [0.19, 0.21], 18, { teinte: GALVA, lisse: true, sommet: 0.45 })
  a.tige("zinc", [[0, 0.07, 0], [0, 0.36, 0], [0, 0.44, 0]], [0.12, 0.12, 0.03], 16, { teinte: nuance(GALVA, 1.1), lisse: true })
}

/** Table et ses deux bancs, dans la longueur de la pièce. */
function table(a: Atelier, l: number, p: number) {
  const plateau = (x: number, y: number, large: number, n: number, e: number) => {
    for (let i = 0; i < n; i++) { const c = x - large / 2 + (i + 0.5) * large / n; a.barre("bois", [c, y, -l / 2], [c, y, l / 2], large / n - 0.005, e, { teinte: PIN, vers: [0, 1, 0] }) }
    for (const z of [-l / 2 + 0.14, l / 2 - 0.14]) for (const s of [-1, 1]) a.barre("bois", [x + s * (large / 2 - 0.05), 0, z], [x + s * (large / 2 - 0.05), y - e / 2, z], 0.07, 0.07, { teinte: VIEUX, sans: "bouts" })
  }
  plateau(0, 0.74, p, 4, 0.04)
  for (const s of [-1, 1]) plateau(s * (p / 2 + 0.26), 0.44, 0.28, 2, 0.035)
}

/** Meuble bas à deux portes. */
function coffre(a: Atelier, l: number) {
  a.bloc("bois", [0, 0.44, 0.24], [l, 0.84, 0.44], { teinte: VIEUX, biseau: 0.01 })
  a.barre("bois", [-l / 2 - 0.02, 0.88, 0.245], [l / 2 + 0.02, 0.88, 0.245], 0.5, 0.035, { teinte: PIN, vers: [0, 1, 0] })
  for (const s of [-1, 1]) {
    a.barre("bois", [s * l / 4, 0.1, 0.47], [s * l / 4, 0.8, 0.47], l / 2 - 0.05, 0.022, { teinte: PIN, sans: "dos" })
    a.tige("zinc", [[s * 0.05, 0.42, 0.49], [s * 0.05, 0.52, 0.49]], 0.008, 6, { teinte: FER, lisse: true })
  }
}

/** Chambre froide : panneaux blancs, porte à joint et groupe posé dessus. */
function chambreFroide(a: Atelier, l: number, p: number) {
  const h = 2.35, blanc: Teinte = [0.62, 0.65, 0.66], joint: Teinte = [0.24, 0.26, 0.27]
  a.bloc("peint", [0, h / 2, 0], [l, h, p], { teinte: blanc, biseau: 0.02 })
  for (const s of [-1, 1]) for (let i = 1, n = compter(p, 1.1, 2, 4); i < n; i++) a.barre("peint", [s * (l / 2 + 0.001), 0.03, -p / 2 + p * i / n], [s * (l / 2 + 0.001), h - 0.03, -p / 2 + p * i / n], 0.012, 0.004, { teinte: joint, vers: [s, 0, 0] })
  a.dans(poser(-0.25, 0.04, p / 2), () => {
    a.barre("peint", [0, 0, 0.012], [0, 2, 0.012], 1.02, 0.03, { teinte: joint })
    a.barre("peint", [0, 0.03, 0.04], [0, 1.97, 0.04], 0.94, 0.05, { teinte: blanc })
    a.tige("zinc", [[0.36, 0.95, 0.07], [0.36, 0.96, 0.12], [0.36, 1.22, 0.12], [0.36, 1.23, 0.07]], 0.013, 7, { teinte: FER, lisse: true })
    for (const y of [0.35, 1.65]) a.barre("zinc", [-0.5, y, 0.05], [-0.28, y, 0.075], 0.05, 0.02, { teinte: GALVA })
  })
  a.bloc("peint", [l * 0.12, h + 0.2, -p * 0.2], [0.85, 0.4, 0.6], { teinte: nuance(joint, 1.5), biseau: 0.015 })
  for (let k = 0; k < 7; k++) a.barre("peint", [l * 0.12 - 0.34, h + 0.06 + k * 0.045, -p * 0.2 + 0.305], [l * 0.12 + 0.34, h + 0.06 + k * 0.045, -p * 0.2 + 0.305], 0.02, 0.012, { teinte: [0.03, 0.03, 0.035], vers: [0, 0.4, 1] })
}
