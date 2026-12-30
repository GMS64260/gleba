import { Atelier, BLANC, borner, compter, doux, nuance, poser, repere } from "./atelier"
import { angle, EST, NORD, OUEST, SUD } from "./coupe"
import { barder, chainer, embraser, largeurBaie, maconner, poserClins, type Baie, type Paroi } from "./murs"
import { coulissante, dormant, fenetre, vantail, vitre, volet } from "./menuiseries"
import { passage } from "./pied"
import { couvrir, type Toiture } from "./toitures"
import { colorer, teinter, type Teinte } from "./matieres"

export interface Emprise { l: number; p: number; couleur?: string | null }
export type FormeBatiment = "cabane" | "dependance" | "grange" | "hangar"

/** La forme ne dépend que des dimensions ; `tirage` départage deux grands volumes possibles. */
export function formeBatiment(l: number, p: number, tirage: number): FormeBatiment {
  const aire = l * p, large = Math.min(l, p)
  if (aire < 9 || large < 1.6) return "cabane"
  if (aire <= 60) return "dependance"
  return large > 13 || tirage < 0.5 ? "hangar" : "grange"
}

type Genre = "porte" | "portail" | "coulissante" | "fenetre" | "jour" | "trappe" | "volige"
export interface Ouverture extends Baie { genre: Genre; droite?: boolean; volets?: boolean }
export interface Cote { pan: number; L: number; pignon: boolean; m: ReturnType<typeof repere>; ouvertures: Ouverture[] }

/** Ce que l'intérieur d'un bâtiment reprend de ses murs (`interieur.ts`). */
export interface Murs {
  forme: FormeBatiment
  cotes: readonly Cote[]
  /** Épaisseur, depuis le repère de chaque mur. */
  ep: number
  /** Soubassement, et retrait du parement extérieur au-dessus de lui. */
  socle: number
  nu: number
  /** Profondeur du plan des menuiseries. */
  fond: number
  /** Parement intérieur au-dessus du soubassement. */
  nom: "bois" | "pierre" | "enduit"
  teinte: Teinte
  menuiserie: Teinte
  porte: Teinte
  boiserie: Teinte
  /** Hauteur du sol fini. */
  sol: number
  /** Largeur des planches d'angle d'une cabane. */
  corniere?: number
}

const COULEURS = {
  boisCabane: ["#8f8778", "#7b5f45", "#94714c", "#66705a", "#6d5a48"],
  boisGrand: ["#7d6a55", "#6b5644", "#8b8172", "#5f4c3b"],
  enduit: ["#d3c4a4", "#cdb084", "#d9ceb6", "#c7b7a2", "#cfb298"],
  menuiserie: ["#6f8791", "#707b5c", "#8c8f8a", "#763a30", "#6e5139", "#d8d4c6"],
  bac: ["#5b6266", "#56675a", "#7c4d42", "#a9adad"],
} as const
const CHAUX = teinter("enduit", "#ddd6c6")
export const PIERRE_TAILLE = teinter("enduit", "#cdbf9f"), BETON = teinter("enduit", "#a7a49a"), CHENE = teinter("bois", "#6f5a45")
const PIERRES: Teinte[] = [[1.2, 1.17, 1.24], [1.1, 1.06, 1.07], [1.28, 1.21, 1.2]]

/** Baie centrée en `x`, gardée dans le mur. */
const baie = (genre: Genre, x: number, y0: number, l: number, h: number, options: Partial<Ouverture> = {}): Ouverture => ({ genre, x0: x - l / 2, x1: x + l / 2, y0, y1: y0 + h, ...options })

/**
 * Bâtiment de ferme, faîtage dans le sens long. Repère interne : faîtage selon z,
 * demi-largeur X, demi-longueur Z ; les murs tiennent exactement dans l'emprise.
 */
export function batiment(a: Atelier, { l, p, couleur }: Emprise) {
  const forme = formeBatiment(l, p, a.alea()), W = Math.min(l, p), L = Math.max(l, p)
  a.quart = l > p
  if (forme === "cabane") cabane(a, W, L, couleur)
  else if (forme === "dependance") dependance(a, W, L, couleur)
  else if (forme === "grange") grange(a, W, L, couleur)
  else hangar(a, W, L, couleur)
  return forme
}

/** Les quatre murs, vus chacun de l'extérieur. */
function cotes(X: number, Z: number): { est: Cote; ouest: Cote; sud: Cote; nord: Cote } {
  const cote = (pan: number, L: number, pignon: boolean, o: [number, number, number], x: [number, number, number]): Cote => ({ pan, L, pignon, m: repere(o, x, [0, 1, 0]), ouvertures: [] })
  return {
    est: cote(EST, 2 * Z, false, [X, 0, Z], [0, 0, -1]),
    ouest: cote(OUEST, 2 * Z, false, [-X, 0, -Z], [0, 0, 1]),
    sud: cote(SUD, 2 * X, true, [-X, 0, Z], [1, 0, 0]),
    nord: cote(NORD, 2 * X, true, [X, 0, -Z], [-1, 0, 0]),
  }
}

/** Dessine un mur dans son repère, à la charge du pan que la coupe retire. */
const dresser = (a: Atelier, { pan, m }: Cote, f: () => void) => a.pan(pan, () => a.dans(m, f))

function paroi({ L, pignon, ouvertures }: Cote, bas: number, H: number, pente: number, retrait = 0): Paroi {
  const t = pignon ? Math.tan(pente) : 0
  return { x0: retrait, x1: L - retrait, bas, haut: x => H + t * Math.min(x, L - x), cassures: pignon ? [L / 2] : [], baies: ouvertures }
}

/** Pied sali par la pluie et ombre sous le toit, où la lumière diffuse n'arrive pas. */
function patiner(a: Atelier, X: number, H: number, pente: number, sale = 1) {
  const tan = Math.tan(pente)
  a.patine = (nom, x, y, z) => {
    if (nom === "verre" || nom === "zinc" || nom === "tuile" || nom === "tole") return BLANC
    const tache = 0.75 + 0.25 * Math.sin(x * 7.1 + z * 5.3) * Math.sin(x * 2.3 - z * 3.1), pied = sale * tache * (1 - doux(0, 0.75, y))
    const sous = H + Math.max(0, X - Math.abs(x)) * tan - y
    // Le mortier du faîtage est au-dessus du toit : il reste en pleine lumière.
    const sousToit = nom === "enduit" && sous < -0.02 ? 0 : 0.44 * (1 - doux(0, 0.8, sous)), k = (1 - 0.5 * pied) * (1 - sousToit)
    return [k * (1 - 0.02 * pied), k, k * (1 - 0.12 * pied)]
  }
}

interface Baies { nom: "bois" | "pierre" | "enduit"; teinte: Teinte; fond: number; menuiserie: Teinte; porte: Teinte; encadre?: Teinte; linteau?: Teinte; bois?: boolean }

/** Embrasures, menuiseries, appuis et linteaux d'un mur ; le nu extérieur est en `z`. */
function percer(a: Atelier, cote: Cote, { nom, teinte, fond, menuiserie, porte, encadre, linteau, bois }: Baies, z = 0) {
  for (const o of cote.ouvertures) {
    const l = o.x1 - o.x0, h = o.y1 - o.y0
    if (l < 0.08 || h < 0.08) continue
    const sol = o.y0 < 0.3
    if (sol && l > 0.6) a.dans(poser(o.x0 + l / 2, 0, 0), () => passage(a, l, 0.9 + l * 0.3))
    if (o.genre === "coulissante") {
      a.plan("bois", [[o.x0, o.y0, z - 0.04], [o.x1, o.y0, z - 0.04], [o.x1, o.y1, z - 0.04], [o.x0, o.y1, z - 0.04]], { teinte: [0.04, 0.04, 0.04] })
      a.dans(poser(o.x0, o.y0, z), () => coulissante(a, l, h, porte, o.droite ? -1 : 1, (o.droite ? o.x0 : cote.L - o.x1) - 0.35))
      // Dalle de seuil : sans elle, un jour d'herbe éclairée passe sous le vantail.
      a.bloc("enduit", [o.x0 + l / 2, 0.01, z - 0.12], [l + 0.3, 0.06, 0.5], { teinte: nuance(BETON, 0.85), biseau: 0.012, gauchi: 0.006, sans: "-y" })
      continue
    }
    embraser(a, nom, o, fond, teinte, z)
    const f = z - fond
    a.dans(poser(o.x0, o.y0, f), () => {
      if (o.genre === "fenetre") a.dans(poser(0, 0, 0.04), () => fenetre(a, l, h, menuiserie))
      else if (o.genre === "jour") vitre(a, l, h, 0, 0, l, h, 0.02)
      else if (o.genre === "portail") {
        for (const [x, d] of [[0.02, false], [l / 2 + 0.006, true]] as const) a.dans(poser(x, 0.03, 0.05), () => vantail(a, l / 2 - 0.026, h - 0.05, porte, { lame: 0.17, droite: d, cadre: true }))
      } else {
        const s = Math.min(0.055, l * 0.08)
        a.dans(poser(0, 0, 0.035), () => dormant(a, l, h, menuiserie, s))
        a.dans(poser(s + 0.004, 0.02, 0.05), () => vantail(a, l - 2 * s - 0.008, h - s - 0.026, porte, { droite: o.droite }))
      }
    })
    const lin = Math.min(0.2, 0.09 + l * 0.05)
    if (linteau && !o.volets) a.bloc("bois", [(o.x0 + o.x1) / 2, o.y1 + lin / 2, z - 0.05], [l + 0.36, lin, 0.13], { teinte: linteau, biseau: 0.012, gauchi: 0.012, sans: "-z" })
    if (encadre) {
      // Pierres de taille autour de la baie, plus saillantes que l'enduit.
      const e = 0.15, n = compter(h, 0.32, 1, 14)
      for (let i = 0; i < n; i++) for (const [x, s] of [[o.x0, -1], [o.x1, 1]] as const) {
        const w = i % 2 ? e * 1.55 : e
        a.bloc("enduit", [x + s * w / 2, o.y0 + (i + 0.5) * h / n, z - 0.04], [w, h / n - 0.008, 0.1], { teinte: encadre, biseau: 0.01, gauchi: 0.004, sans: "-z" })
      }
      if (!linteau) a.bloc("enduit", [(o.x0 + o.x1) / 2, o.y1 + 0.1, z - 0.035], [l + 2 * e + 0.08, 0.2, 0.1], { teinte: encadre, biseau: 0.012, sans: "-z" })
    }
    if (bois) {
      // Tapées et bandeau d'une baie dans un bardage.
      const e = 0.09, d = z + 0.045
      for (const x of [o.x0 - e / 2 + 0.01, o.x1 + e / 2 - 0.01]) a.barre("bois", [x, o.y0 - (sol ? 0 : e - 0.01), d], [x, o.y1 + e - 0.01, d], e, 0.034, { teinte: menuiserie, sans: "dos" })
      a.barre("bois", [o.x0 - e * 0.4, o.y1 + e / 2 - 0.01, d + 0.006], [o.x1 + e * 0.4, o.y1 + e / 2 - 0.01, d + 0.006], e, 0.036, { teinte: menuiserie, sans: "dos" })
    }
    if (!sol && o.genre !== "jour") {
      if (bois) a.barre("bois", [o.x0 - 0.08, o.y0 - 0.02, z + 0.055], [o.x1 + 0.08, o.y0 - 0.02, z + 0.055], 0.13, 0.04, { teinte: menuiserie, vers: [0, 1, 0.12] })
      else a.bloc("enduit", [(o.x0 + o.x1) / 2, o.y0 - 0.039, z - 0.03], [l + 0.2, 0.09, 0.17], { teinte: encadre ?? PIERRE_TAILLE, biseau: 0.014 })
    } else if (sol && o.genre !== "portail") a.bloc("enduit", [(o.x0 + o.x1) / 2, 0.045, z - fond / 2 - 0.01], [l + 0.02, 0.09, fond + 0.02], { teinte: BETON, biseau: 0.012 })
    if (o.volets) for (const [x, d] of [[o.x0 - l / 2 - 0.02, true], [o.x1 + 0.02, false]] as const) a.dans(poser(x, o.y0 - 0.01, z + 0.022), () => volet(a, l / 2, h + 0.02, porte, d))
  }
}

/** Fenêtres également espacées sur un long mur, hors des baies déjà placées. */
function rythmer(cote: Cote, espace: number, max: number, creer: (x: number, i: number) => Ouverture, marge = 0.6) {
  const n = Math.floor(borner((cote.L - 2 * marge) / espace, 0, max))
  for (let i = 0; i < n; i++) {
    const o = creer(marge + (cote.L - 2 * marge) * (i + 0.5) / n, i), large = o.volets ? (o.x1 - o.x0) / 2 + 0.12 : 0.25
    if (cote.ouvertures.every(b => o.x1 + large < b.x0 - (b.volets ? large : 0.1) || o.x0 - large > b.x1 + (b.volets ? large : 0.1))) cote.ouvertures.push(o)
  }
}

function toiture(X: number, Z: number, H: number, reste: Pick<Toiture, "pente" | "genre" | "teinte" | "boiserie"> & Partial<Toiture>): Toiture {
  return { X, Z, H, debord: Math.min(0.22, X * 0.3), rive: Math.min(0.18, X * 0.25, Z * 0.25), ...reste }
}

/** Moins de 9 m² : cabane de jardin en bardage, sur plots. */
function cabane(a: Atelier, W: number, L: number, couleur?: string | null) {
  const X = W / 2, Z = L / 2, H = borner(0.5 + W * 0.95, 0.35, 2.02), pente = a.alea(0.5, 0.64)
  const clins = a.alea() < 0.5, genre = a.choix(["tuile", "onde", "planche"] as const), bois = colorer("bois", couleur, a.choix(COULEURS.boisCabane))
  const claire = a.alea() < 0.35, cadre = teinter("bois", claire ? "#d9d4c5" : couleur ? "#6a5846" : a.choix(["#5d4a3a", "#7d7466", "#4f4a42"])), porte = a.alea() < 0.5 ? nuance(bois, 0.86) : cadre
  const teinte: Teinte = genre === "tuile" ? tonTuile(a) : genre === "onde" ? teinter("tole", a.choix(["#8f9696", "#6d7a70", "#8b5a48"])) : nuance(teinter("bois", "#8a8073"), a.alea(0.85, 1.05))
  patiner(a, X, H, pente, 0.85)
  const plot = Math.min(0.12, H * 0.06), sabot = Math.min(0.1, H * 0.06), y0 = plot + sabot * 0.4
  const nu = 0.06 * Math.min(1, W), c = cotes(X - nu, Z - nu), { est, ouest, sud } = c
  // Porte au pignon si la largeur s'y prête, sinon sur le long pan.
  const face = W >= 1.25 ? sud : est, lp = largeurBaie(0.82, face.L, 0.2), hp = Math.min(1.84, H - plot - (face === sud ? 0.02 : 0.2))
  if (lp > 0.35 && hp > 0.6) {
    const x = face === sud ? face.L / 2 + (W > 2 ? a.choix([-0.14, 0.14]) * (W - 1.2) : 0) : face.L * 0.3
    face.ouvertures.push(baie("porte", x, plot + sabot, lp, hp, { droite: a.alea() < 0.5 }))
  }
  const hf = Math.min(0.56, H * 0.3), yf = H * 0.52
  if (L > 1.7 && H > 1.3) for (const m of face === est ? [ouest] : [est, ouest]) {
    const lf = largeurBaie(L > 2.6 ? 0.82 : 0.6, m.L, 0.45)
    if (lf > 0.3) m.ouvertures.push(baie("fenetre", m.L * (L > 2.6 ? 0.5 : 0.52), yf, lf, hf))
  }
  for (const m of [est, ouest, sud, c.nord]) dresser(a, m, () => {
    // Le bardage s'arrête sur la lisse basse. La porte le coupe jusqu'en bas : pas de bouts de planches sous son seuil.
    const mur = paroi(m, W > 0.5 ? plot + sabot * 0.94 : y0, H, pente)
    mur.baies = mur.baies.map((b, i) => m.ouvertures[i].genre === "porte" ? { ...b, y0: -1 } : b)
    if (clins) poserClins(a, mur, { teinte: bois, lame: 0.145 })
    else barder(a, mur, { teinte: bois, lame: 0.14 })
    percer(a, m, { nom: "bois", teinte: nuance(bois, 0.8), fond: 0.05, menuiserie: cadre, porte, bois: true })
    // Lisse basse et planches cornières.
    if (W > 0.5) {
      a.barre("bois", [0.012, plot + sabot / 2, 0.012], [m.L - 0.012, plot + sabot / 2, 0.012], sabot, 0.034, { teinte: nuance(cadre, 0.7), sans: "dos" })
      const e = Math.min(0.085, W * 0.05)
      for (const x of [e / 2 - 0.028, m.L - e / 2 + 0.028]) for (const [ya, yb] of [[y0, H * 0.4], [H * 0.4, H + 0.05]]) a.barre("bois", [x, ya, 0.0155 + 0.012], [x, yb, 0.0155 + 0.012], e, 0.024, { teinte: cadre, sans: "dos bouts", ecart: 0.03 })
    }
  })
  // Plancher : sans lui, le soleil passerait sous la cabane.
  a.plan("bois", [[-X + nu, y0 + 0.01, -Z + nu], [X - nu, y0 + 0.01, -Z + nu], [X - nu, y0 + 0.01, Z - nu], [-X + nu, y0 + 0.01, Z - nu]], { teinte: [0.12, 0.1, 0.09] })
  if (W > 0.7) {
    const nz = compter(L, 1.5, 1, 14), t = Math.min(0.2, W * 0.12)
    for (let i = 0; i <= nz; i++) for (const s of [-1, 1]) a.bloc("enduit", [s * (X - t / 2 - 0.02), plot / 2, -Z + t / 2 + 0.02 + (L - t - 0.04) * i / nz], [t, plot, t], { teinte: BETON, biseau: 0.01, gauchi: 0.01, sans: "-y" })
  }
  couvrir(a, toiture(X, Z, H, { pente, genre, teinte, boiserie: cadre, debord: Math.min(0.24, X * 0.3), rive: Math.min(0.2, X * 0.25), budget: 9000, arase: W > 0.5 ? plot + sabot * 0.94 : y0 }))
  a.volume!.murs = { forme: "cabane", cotes: [est, ouest, sud, c.nord], ep: 0.05, socle: 0, nu: 0, fond: 0.05, nom: "bois", teinte: nuance(bois, 1.15), menuiserie: cadre, porte, boiserie: cadre, sol: y0 + 0.03, corniere: W > 0.5 ? Math.min(0.085, W * 0.05) : undefined }
}

const tonTuile = (a: Atelier): Teinte => a.choix([[1.25, 1.06, 0.98], [1.42, 1.08, 0.94], [1.12, 1.02, 0.98], [1.3, 1.14, 1.06]] as const)

/** De 9 à 60 m² : dépendance de ferme, bardée ou enduite, sur soubassement de pierre. */
function dependance(a: Atelier, W: number, L: number, couleur?: string | null) {
  const X = W / 2, Z = L / 2, H = 2.3 + borner((W - 2.5) * 0.1, 0, 0.35), pente = a.alea(0.52, 0.64), enduite = a.alea() < 0.5
  const tuile = tonTuile(a), poutre = a.alea() < 0.35, pierre = a.choix(PIERRES), cadre = teinter("bois", a.choix(COULEURS.menuiserie)), socle = enduite ? 0.42 : a.alea(0.62, 0.85)
  const mur = enduite ? colorer("enduit", couleur, a.choix(COULEURS.enduit)) : colorer("bois", couleur, a.choix(COULEURS.boisGrand)), retrait = enduite ? 0.014 : 0.05
  const ep = enduite ? Math.min(0.5, W * 0.12) : 0.2
  const c = cotes(X, Z), { est, ouest, sud, nord } = c
  patiner(a, X, H, pente)
  const lp = largeurBaie(0.95, W, 0.45), volets = enduite && L > 3.4
  if (lp > 0.6) sud.ouvertures.push(baie("porte", W * (W > 3.2 ? 0.34 : 0.5), 0.02, lp, 2.02, { droite: a.alea() < 0.5 }))
  if (L >= 6.5) est.ouvertures.push(baie("portail", L * 0.74, 0.02, Math.min(2.1, L * 0.28), 2.08))
  else if (lp <= 0.6 && L > 2) est.ouvertures.push(baie("porte", L * 0.3, 0.02, 0.88, 2))
  if (W > 3.2) sud.ouvertures.push(baie("fenetre", W * 0.73, 1.02, Math.min(0.72, W * 0.18), 0.82))
  const fen = (x: number) => baie("fenetre", x, 1.02, enduite ? 0.76 : 0.86, enduite ? 0.98 : 0.72, { volets })
  rythmer(est, volets ? 2.5 : 2.1, 8, fen)
  rythmer(ouest, volets ? 2.9 : 2.6, 8, fen)
  if (W > 3.6) for (const m of [sud, nord]) m.ouvertures.push(baie("volige", W / 2, H + 0.12, 0.62, Math.min(0.72, X * Math.tan(pente) - 0.62)))
  // Trappe à volailles d'un petit poulailler bardé.
  if (!enduite && W * L < 20 && L > 2.6) est.ouvertures.push(baie("trappe", 0.62, socle * 0.35, 0.3, 0.38))
  for (const m of [est, ouest, sud, nord]) dresser(a, m, () => {
    const bas = paroi(m, 0, socle, 0), haut = paroi(m, socle, H, pente, retrait)
    maconner(a, "pierre", { ...bas, haut: () => socle }, pierre)
    // Larmier du soubassement, coupé aux portes.
    let x = 0
    for (const o of [...m.ouvertures.filter(o => o.y0 < socle && o.y1 > socle).sort((u, v) => u.x0 - v.x0), { x0: m.L, x1: m.L }]) {
      if (o.x0 - x > 0.05) a.plan("enduit", [[x, socle, 0], [o.x0, socle, 0], [o.x0, socle + 0.035, -0.09], [x, socle + 0.035, -0.09]], { teinte: nuance(PIERRE_TAILLE, 0.5) })
      x = o.x1
    }
    if (enduite) maconner(a, "enduit", haut, mur, -retrait)
    else barder(a, haut, { teinte: mur, lame: 0.17, z: -retrait - 0.02 })
    percer(a, m, enduite
      ? { nom: "enduit", teinte: mur, fond: 0.17, menuiserie: cadre, porte: cadre, encadre: PIERRE_TAILLE, linteau: poutre ? CHENE : undefined }
      : { nom: "bois", teinte: nuance(mur, 0.8), fond: 0.1, menuiserie: cadre, porte: cadre, bois: true }, -retrait)
  })
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) a.pan(angle(sx, sz), () => {
    if (enduite) chainer(a, sx * X, sz * Z, sx, sz, 0, H - 0.02, nuance(PIERRE_TAILLE, 0.88), ep)
    else {
      chainer(a, sx * X, sz * Z, sx, sz, 0, socle + 0.02, PIERRE_TAILLE, ep)
      const q = 0.13
      a.barre("bois", [sx * (X - q / 2 - 0.03), socle + 0.02, sz * (Z - q / 2 - 0.03)], [sx * (X - q / 2 - 0.03), H + 0.03, sz * (Z - q / 2 - 0.03)], q, q, { teinte: cadre, vers: [sx, 0, 0], sans: "bouts" })
    }
  })
  couvrir(a, toiture(X, Z, H, { pente, genre: "tuile", teinte: tuile, boiserie: CHENE, debord: 0.32, rive: enduite ? 0.12 : 0.26, gouttiere: true }))
  a.volume!.murs = {
    forme: "dependance", cotes: [est, ouest, sud, nord], socle, menuiserie: cadre, porte: cadre, boiserie: CHENE, sol: 0.03, ep,
    ...enduite ? { nu: retrait, fond: 0.17 + retrait, nom: "enduit", teinte: CHAUX }
      : { nu: retrait + 0.02, fond: 0.1 + retrait, nom: "bois", teinte: nuance(mur, 1.2) },
  }
}

/** Plus de 60 m², en pierre : grange à grande porte, linteaux de chêne, jours étroits. */
function grange(a: Atelier, W: number, L: number, couleur?: string | null) {
  const X = W / 2, Z = L / 2, H = borner(3.3 + (W - 6) * 0.12, 2.9, 4.4), pente = Math.min(a.alea(0.58, 0.68), Math.atan(5 / X))
  const tuile = tonTuile(a), pierre = a.choix(PIERRES), cadre = teinter("bois", a.choix(COULEURS.menuiserie)), c = cotes(X, Z), { est, ouest, sud, nord } = c
  // Une couleur choisie se voit sur un enduit à la chaux, pas sur la pierre nue.
  const nom = couleur ? "enduit" as const : "pierre" as const, teinte = couleur ? colorer("enduit", couleur, couleur) : pierre
  patiner(a, X, H, pente)
  const hp = Math.min(3.05, H - 0.45), lp = Math.min(3.2, L * 0.34)
  est.ouvertures.push(baie("portail", L * 0.5, 0.02, lp, hp))
  sud.ouvertures.push(baie("porte", W * 0.27, 0.02, 1.02, 2.1, { droite: true }))
  if (W > 5.5) sud.ouvertures.push(baie("fenetre", W * 0.7, 1.15, 0.8, 0.9))
  const comble = X * Math.tan(pente)
  if (comble > 1.7) for (const m of [sud, nord]) m.ouvertures.push(baie("volige", W / 2, H + 0.05, 0.95, Math.min(1.25, comble - 1)))
  const etroite = (x: number, i: number) => i % 2 ? baie("jour", x, 1.5, 0.17, 0.78) : baie("fenetre", x, 1.55, 0.78, 0.72)
  rythmer(est, 2.3, 14, etroite, 0.9)
  rythmer(ouest, 2.6, 14, etroite, 0.9)
  rythmer(nord, 2.6, 4, x => baie("jour", x, 1.5, 0.17, 0.78), 0.9)
  for (const m of [est, ouest, sud, nord]) dresser(a, m, () => {
    const mur = paroi(m, 0, H, pente, 0.012)
    if (couleur) {
      maconner(a, "pierre", { ...paroi(m, 0, 0.7, 0, 0.012), haut: () => 0.7 }, pierre, -0.012)
      maconner(a, "enduit", { ...mur, bas: 0.7 }, teinte, -0.004)
    } else maconner(a, "pierre", mur, pierre, -0.012)
    percer(a, m, { nom, teinte, fond: 0.26, menuiserie: cadre, porte: cadre, linteau: CHENE }, -0.012)
  })
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) a.pan(angle(sx, sz), () => chainer(a, sx * X, sz * Z, sx, sz, 0, H - 0.02, nuance(PIERRE_TAILLE, 0.84), 0.5))
  couvrir(a, toiture(X, Z, H, { pente, genre: "tuile", teinte: tuile, boiserie: CHENE, debord: 0.38, rive: 0.13, gouttiere: true, budget: 11_500 }))
  a.volume!.murs = { forme: "grange", cotes: [est, ouest, sud, nord], ep: 0.5, socle: 0, nu: 0.012, fond: 0.272, nom: "pierre", teinte: nuance(pierre, 1.25), menuiserie: cadre, porte: cadre, boiserie: CHENE, sol: 0.03 }
}

/** Plus de 60 m², en bois : hangar agricole, bardage vertical et bac acier. */
function hangar(a: Atelier, W: number, L: number, couleur?: string | null) {
  const X = W / 2, Z = L / 2, H = borner(3.5 + (W - 6) * 0.1, 3.1, 6), pente = Math.min(a.alea(0.26, 0.33), Math.atan(6 / X)), socle = 0.5
  const mur = colorer("bois", couleur, a.choix(COULEURS.boisGrand)), porte = nuance(mur, a.alea(0.74, 0.88)), cadre = teinter("bois", "#5b4d40"), bac = teinter("tole", a.choix(COULEURS.bac))
  const c = cotes(X, Z), { est, ouest, sud, nord } = c, retrait = 0.13
  patiner(a, X, H, pente)
  const lp = Math.min(4.3, W * 0.42), hp = Math.min(3.7, H - 0.62)
  sud.ouvertures.push(baie("coulissante", W * 0.44, 0.02, lp, hp, {}))
  if (L > 15) est.ouvertures.push(baie("coulissante", L * 0.36, 0.02, Math.min(4, L * 0.2), Math.min(3.4, H - 0.75), {}))
  est.ouvertures.push(baie("porte", L * (L > 15 ? 0.09 : 0.16), 0.02, 0.95, 2.08))
  const haute = (x: number) => baie("fenetre", x, Math.min(2.2, H - 1.05), 1.35, 0.62)
  rythmer(est, 3.4, 9, haute, 0.8)
  rythmer(ouest, 3.4, 9, haute, 0.8)
  if (W > 9) rythmer(nord, 3.6, 5, haute, 0.8)
  for (const m of [est, ouest, sud, nord]) dresser(a, m, () => {
    maconner(a, "enduit", { ...paroi(m, 0, socle, 0), haut: () => socle }, BETON)
    let x = 0
    for (const o of [...m.ouvertures.filter(o => o.y0 < socle).sort((u, v) => u.x0 - v.x0), { x0: m.L, x1: m.L }]) {
      if (o.x0 - x > 0.05) a.plan("enduit", [[x, socle, 0], [o.x0, socle, 0], [o.x0, socle + 0.02, -0.16], [x, socle + 0.02, -0.16]], { teinte: nuance(BETON, 0.6) })
      x = o.x1
    }
    barder(a, paroi(m, socle, H, pente, retrait * 0.5), { teinte: mur, lame: 0.19, z: -retrait, max: W > 14 ? 78 : 96 })
    percer(a, m, { nom: "bois", teinte: nuance(mur, 0.7), fond: 0.06, menuiserie: cadre, porte, bois: true }, -retrait + 0.012)
  })
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const q = 0.17, x = sx * (X - q / 2 - 0.045), z = sz * (Z - q / 2 - 0.045)
    a.pan(angle(sx, sz), () => {
      a.barre("bois", [x, socle, z], [x, H * 0.5, z], q, q, { teinte: cadre, vers: [sx, 0, 0], sans: "bouts", ecart: 0 })
      a.barre("bois", [x, H * 0.5, z], [x, H + 0.02, z], q, q, { teinte: cadre, vers: [sx, 0, 0], sans: "bouts", ecart: 0 })
    })
  }
  couvrir(a, toiture(X, Z, H, { pente, genre: "bac", teinte: bac, boiserie: cadre, debord: 0.42, rive: 0.24, gouttiere: true, arase: socle }))
  a.volume!.murs = { forme: "hangar", cotes: [est, ouest, sud, nord], ep: 0.2, socle, nu: retrait, fond: 0.06 + retrait - 0.012, nom: "bois", teinte: nuance(mur, 1.1), menuiserie: cadre, porte, boiserie: cadre, sol: 0.03 }
}
