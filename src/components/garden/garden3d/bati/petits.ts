import * as THREE from "three"
import { Atelier, BLANC, borner, compter, doux, nuance, poser, repere, type Point } from "./atelier"
import type { Emprise } from "./batiment"
import { maconner, type Paroi } from "./murs"
import { herbes, touffe } from "./pied"
import { LIBRE, type Raccord } from "./raccords"
import { colorer, PHOTOS, teinter, type Teinte } from "./matieres"

const GRIS = "#91887a"

/** Couleur choisie, adoucie : une pierre peinte en aplat ne serait plus de la pierre. */
function teinterPierre(nom: "pierre" | "seche", couleur: string | null | undefined, naturelle: Teinte): Teinte {
  if (!couleur) return naturelle
  const t = colorer(nom, couleur, couleur)
  return [0, 1, 2].map(i => naturelle[i] * 0.45 + t[i] * 0.55) as unknown as Teinte
}

/**
 * Mur. L'appareil suit l'épaisseur et la place le long de la ligne, jamais
 * l'identifiant : les copies posées bout à bout forment un seul mur.
 */
export function mur(a: Atelier, { l, p, couleur }: Emprise, hauteur: number, { debut, fin, place }: Raccord = LIBRE) {
  a.quart = l > p
  const e = Math.min(l, p), L = Math.max(l, p), X = e / 2, Z = L / 2, H = Math.min(hauteur, 0.5 + L * 2)
  const sec = e >= 0.28, mince = e < 0.14, nom = mince ? "enduit" as const : sec ? "seche" as const : "pierre" as const
  const teinte = mince ? colorer("enduit", couleur, "#c9bda4") : teinterPierre(sec ? "seche" : "pierre", couleur, sec ? [1.42, 1.6, 1.95] : [1.32, 1.27, 1.32])
  const couronne = mince ? 0.05 : sec ? 0.2 : 0.075, h = H - couronne, fruit = sec ? Math.min(0.05, e * 0.12) : 0, saillie = mince || sec ? 0 : Math.min(0.025, e * 0.12), nu = X - saillie
  a.patine = (_, x, y, z) => {
    const k = 1 - 0.48 * (1 - doux(0, 0.55, y)) * (0.8 + 0.2 * Math.sin((z + place) * 4.3) * Math.sin((z + place) * 1.7)) - 0.16 * doux(h - 0.35, h, y) * (y < h ? 1 : 0)
    return [k, k, k * (1 - 0.08 * (1 - doux(0, 0.6, y)))]
  }
  const pose = (large: number): Paroi => ({ x0: 0, x1: large, bas: 0, haut: () => h, cassures: [], baies: [] }), metres = PHOTOS[nom].metres[0]
  for (const s of [1, -1]) {
    const i = Math.atan2(fruit, h)
    a.dans(repere([s * nu, 0, s * Z], [0, 0, -s], [-s * Math.sin(i), Math.cos(i), 0]), () => maconner(a, nom, pose(L), teinte, 0, [(-s * place - Z) / metres, 0.31]))
    if ((s > 0 ? fin : debut) === "libre") a.dans(repere([-s * nu, 0, s * Z], [s, 0, 0], [0, 1, 0]), () => maconner(a, nom, { ...pose(2 * nu), haut: x => Math.min(h, h * Math.min(x, 2 * nu - x) / Math.max(1e-3, fruit)), cassures: fruit ? [fruit, 2 * nu - fruit] : [] }, nuance(teinte, 0.94)))
  }
  if (mince) {
    a.bloc("enduit", [0, h + couronne / 2, 0], [e, couronne, L], { teinte: nuance(teinte, 1.1), biseau: 0.012 })
  } else if (sec) {
    // Couronnement de pierres dressées sur chant, un peu inclinées et inégales.
    a.plan(nom, [[-nu + fruit, h - 0.01, Z], [nu - fruit, h - 0.01, Z], [nu - fruit, h - 0.01, -Z], [-nu + fruit, h - 0.01, -Z]], { teinte: nuance(teinte, 0.4) })
    const n = compter(L, 0.115, 2, 260), pas = L / n
    let z = -Z
    for (let i = 0; i < n; i++) {
      const reste = Z - z, ep = i === n - 1 ? reste : Math.min(reste, pas * a.alea(0.6, 1.45)), hp = couronne * a.alea(0.76, 1), w = 2 * (nu - fruit) * a.alea(0.82, 1), bout = i < 2 || i > n - 3
      if (ep < 0.01) break
      a.dans(poser(a.alea(-0.5, 0.5) * (2 * (nu - fruit) - w), h + hp / 2 - 0.02, z + ep / 2).multiply(new THREE.Matrix4().makeRotationX(bout ? 0 : 0.13 + a.alea(-0.06, 0.06))), () => a.bloc(nom, [0, 0, 0], [w, hp, ep * (bout ? 0.98 : 1.04)], { teinte: nuance(teinte, a.alea(0.78, 1.1)), biseau: 0.02, gauchi: Math.min(0.03, ep * 0.2), sans: "-y" }))
      z += ep
    }
  } else {
    // Dalles débordantes, joints ouverts.
    const n = compter(L, 0.52, 1, 160), pas = L / n
    for (let i = 0; i < n; i++) a.bloc("enduit", [0, h + couronne / 2, -Z + (i + 0.5) * pas], [e, couronne * a.alea(0.86, 1), pas - Math.min(0.008, pas * 0.1)], { teinte: nuance(teinter("enduit", "#b5ab96"), a.alea(0.86, 1.1)), biseau: 0.014, gauchi: 0.006 })
  }
  if (!mince && L > 1) {
    const taille = teinter("enduit", "#ada088")
    // Têtes de mur : de grosses pierres traversantes aux bouts libres.
    if (!sec) for (const sz of [1, -1]) if ((sz > 0 ? fin : debut) === "libre") teteDeMur(a, sz * Z, sz, h, taille, 2 * nu)
  }
  herbes(a, X, Z, { parMetre: 5, max: 220, hauteur: 1.15 })
}

function teteDeMur(a: Atelier, z: number, sz: number, haut: number, teinte: Teinte, large: number) {
  const n = compter(haut, 0.29, 1, 20), h = haut / n
  for (let i = 0; i < n; i++) {
    const lz = i % 2 ? a.alea(0.34, 0.46) : a.alea(0.18, 0.25)
    a.bloc("enduit", [0, (i + 0.5) * h, z - sz * lz / 2], [large + 0.012, h - 0.01, lz], { teinte: nuance(teinte, a.alea(0.82, 1.08)), biseau: 0.014, gauchi: 0.006, sans: sz > 0 ? "-z" : "+z" })
  }
}

/** Piquet refendu, planté un peu de travers, tête en biseau. */
function piquet(a: Atelier, x: number, z: number, h: number, r: number, teinte: Teinte) {
  const dx = a.alea(-0.022, 0.022) * h, dz = a.alea(-0.022, 0.022) * h, k = a.alea(0.88, 1.06)
  a.tige("bois", [[x, -0.05, z], [x + dx * 0.3, h * 0.35, z + dz * 0.3], [x + dx * 0.8, h * 0.8, z + dz * 0.7], [x + dx, h * k, z + dz]], [r * 1.06, r, r * 0.95, r * 0.82], 6, { teinte: nuance(teinte, a.alea(0.86, 1.1)), bosse: 0.26, sommet: 0.85 })
  return [x + dx, z + dz] as const
}

/** Clôture : traverses refendues jusqu'à douze mètres, grillage à moutons au-delà. */
export function cloture(a: Atelier, { l, p, couleur }: Emprise, hauteur: number, { debut, fin }: Raccord = LIBRE) {
  a.quart = l > p
  const e = Math.min(l, p), L = Math.max(l, p), Z = L / 2, H = Math.min(hauteur, 0.35 + L * 1.5), r = Math.min(borner(e / 2, 0.012, 0.075), L * 0.2), bois = colorer("bois", couleur, GRIS)
  a.patine = (nom, x, y) => nom === "bois" ? nuance(BLANC, 0.58 + 0.42 * doux(0, 0.28, y)) : BLANC
  const grillage = L > 12, n = compter(L, grillage ? 2.6 : 2.1, 1, 150)
  // Un bout libre garde son piquet dans l'emprise ; au raccord, le piquet commun est à cheval.
  const premier = -Z + (debut === "libre" ? r : 0), pas = (Z - (fin === "libre" ? r : 0) - premier) / n, z = (i: number) => premier + pas * i
  const plante = (i: number) => !(i === 0 && debut === "suit" || i === n && fin === "suit")
  for (let i = 0; i <= n; i++) if (plante(i)) piquet(a, 0, z(i), H * (grillage && i % 6 === 0 ? 1.08 : 1), grillage && i % 6 === 0 ? r * 1.25 : r, bois)
  if (!grillage) {
    const rangs = H > 1 ? [0.28, 0.56, 0.84] : [0.4, 0.8]
    for (let i = 0; i < n; i++) for (const y of rangs) {
      // Chaque traverse passe devant un piquet puis derrière le suivant.
      const s = (i + rangs.indexOf(y)) % 2 ? 1 : -1, d = r * 0.75, q = Math.min(0.042, r * 0.8), da = a.alea(-0.02, 0.02), db = a.alea(-0.02, 0.02), za = Math.max(-Z, z(i) - 0.07), zb = Math.min(Z, z(i + 1) + 0.07)
      a.tige("bois", [[s * d, y * H + da, za], [a.alea(-0.012, 0.012), y * H + (da + db) / 2 - pas * 0.006, (za + zb) / 2], [-s * d, y * H + db, zb]], [q, q * 1.12, q * 0.9], 5, { teinte: nuance(bois, a.alea(0.9, 1.12)), bosse: 0.34 })
    }
  } else {
    const x = -r * 1.02, h = Math.min(0.95, H * 0.8), k = h / 0.95, metal: Teinte = teinter("zinc", "#8f9591")
    for (let i = 0; i < n; i++) {
      // Le treillis plonge un peu entre deux piquets.
      const za = z(i), zb = z(i + 1), zm = (za + zb) / 2, f = 0.012
      for (const [z0, z1, y0, y1] of [[za, zm, 0.03, 0.03 - f], [zm, zb, 0.03 - f, 0.03]]) {
        const u = [(z0 + Z) / 0.9 / k, (z1 + Z) / 0.9 / k]
        a.face("grillage", [[x, y0, z0], [x, y1, z1], [x, y1 + h, z1], [x, y0 + h, z0]], [[u[0], 0], [u[1], 0], [u[1], 1], [u[0], 1]], metal, [-1, 0, 0])
      }
      if (H > 1) for (const y of [h + 0.13]) a.tige("zinc", [[x, y, za], [x, y - 0.02, zm], [x, y, zb]], 0.0024, 3, { teinte: metal, lisse: true, bouts: false })
      for (const y of [0.05, h * 0.52, h * 0.97]) a.barre("zinc", [0.0, y, za - 0.012], [0.0, y, za + 0.012], 2 * r * 1.03, 0.004, { teinte: nuance(metal, 0.7), vers: [0, 1, 0] })
    }
    // Jambes de force aux deux bouts : la tension d'un vrai grillage l'exige.
    for (const s of [1, -1]) if ((s > 0 ? fin : debut) === "libre") a.tige("bois", [[0, 0.02, s * (Z - Math.min(pas * 0.62, 1.5))], [0, H * 0.72, s * (Z - r * 2)]], r * 0.8, 6, { teinte: nuance(bois, 0.95), bosse: 0.28 })
  }
  for (let i = 0; i <= n; i++) if (i < 60 && plante(i)) for (let k = 0; k < 3; k++) touffe(a, a.alea(-1, 1) * (r + 0.05), z(i) + a.alea(-1, 1) * (r + 0.06), a.alea(0.07, 0.2), 6)
  if (L < 60) herbes(a, 0.02, Z, { parMetre: 2.2, max: 160, hauteur: 1.1 })
}

/** Poteau de bois, équarri s'il est épais ; pilier maçonné au-delà de trente centimètres. */
export function poteau(a: Atelier, { l, p, couleur }: Emprise, hauteur: number) {
  const m = Math.min(l, p), M = Math.max(l, p), H = Math.min(hauteur, 0.4 + m * 14)
  a.patine = (_, x, y) => nuance(BLANC, 0.6 + 0.4 * doux(0, 0.3, y))
  if (m >= 0.3 && M <= 1.6) {
    // Moellons montés au mortier, chapeau et socle de pierre taillée.
    const t = teinter("enduit", "#a89c84"), corps = teinterPierre("pierre", couleur, [1.32, 1.27, 1.32]), r = 0.022, haut = H - 0.09
    for (const [o, x, large] of [[[-l / 2 + r, 0, p / 2 - r], [1, 0, 0], l], [[l / 2 - r, 0, -p / 2 + r], [-1, 0, 0], l], [[l / 2 - r, 0, p / 2 - r], [0, 0, -1], p], [[-l / 2 + r, 0, -p / 2 + r], [0, 0, 1], p]] as [Point, Point, number][]) {
      a.dans(repere(o, x, [0, 1, 0]), () => maconner(a, "pierre", { x0: 0, x1: large - 2 * r, bas: 0, haut: () => haut, cassures: [], baies: [] }, corps))
    }
    a.bloc("enduit", [0, 0.09, 0], [l, 0.18, p], { teinte: nuance(t, 0.86), biseau: 0.02, gauchi: 0.006, sans: "-y" })
    a.bloc("enduit", [0, H - 0.05, 0], [l, 0.09, p], { teinte: nuance(t, 1.05), biseau: 0.022, gauchi: 0.006 })
  } else if (m < 0.13 || M > 2.2 * m) {
    if (M > 2.2 * m) a.barre("bois", [0, 0, 0], [0, H, 0], l, p, { teinte: colorer("bois", couleur, GRIS) })
    else piquet(a, 0, 0, H, m / 2, colorer("bois", couleur, GRIS))
  } else {
    // Bois équarri à la hache : arêtes abattues, fentes portées par la photo.
    const t = colorer("bois", couleur, "#8a7a66"), c = Math.min(0.02, m * 0.12), [x, z] = [l / 2, p / 2]
    for (const [ya, yb] of [[-0.03, H * 0.3], [H * 0.3, H - 0.03]]) {
      a.barre("bois", [0, ya, 0], [0, yb, 0], l - 2 * c, p, { teinte: t, sans: "chants bouts", ecart: 0.03 })
      a.barre("bois", [0, ya, 0], [0, yb, 0], p - 2 * c, l, { teinte: t, vers: [1, 0, 0], sans: "chants bouts", ecart: 0.03 })
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) a.barre("bois", [sx * (x - c / 2 - 0.001), ya, sz * (z - c / 2 - 0.001)], [sx * (x - c / 2 - 0.001), yb, sz * (z - c / 2 - 0.001)], c * 1.42, 0.002, { teinte: nuance(t, 1.1), vers: [sx, 0, sz], sans: "dos chants bouts" })
    }
    a.bloc("bois", [0, H - 0.025, 0], [l, 0.05, p], { teinte: nuance(t, 0.95), biseau: 0.018, sans: "-y" })
  }
  herbes(a, l / 2, p / 2, { parMetre: 14, max: 40, hauteur: 1.2 })
}

/** Bordure : planche sur piquets, rondins couchés au-delà de dix centimètres d'épaisseur. */
export function bordure(a: Atelier, { l, p, couleur }: Emprise) {
  a.quart = l > p
  const e = Math.min(l, p), L = Math.max(l, p), Z = L / 2, t = colorer("bois", couleur, "#8c7259")
  a.patine = (_, x, y) => nuance(BLANC, 0.55 + 0.45 * doux(0, 0.13, y))
  const n = compter(L, 2.2, 1, 120), pas = L / n
  if (e >= 0.09 && e <= 0.5) {
    const r = Math.min(e / 2, 0.11), y = r * 0.72
    for (let i = 0; i < n; i++) {
      const za = -Z + i * pas + 0.006, zb = za + pas - 0.012, dx = () => a.alea(-1, 1) * Math.max(0, e / 2 - r) * 0.8
      a.tige("bois", [[dx(), y, za], [dx(), y + a.alea(-0.006, 0.006), (za + zb) / 2], [dx(), y, zb]], [r, r * 0.98, r * 0.93], 9, { teinte: nuance(t, a.alea(0.85, 1.12)), bosse: 0.07, sommet: 1.15 })
      for (const z of [za + Math.min(0.22, pas * 0.15), zb - Math.min(0.22, pas * 0.15)]) if (pas > 0.6 && e > 0.12) a.tige("bois", [[(i % 2 ? 1 : -1) * (e / 2 - 0.018), -0.04, z], [(i % 2 ? 1 : -1) * (e / 2 - 0.02), r * 1.55, z]], [0.018, 0.016], 6, { teinte: nuance(t, 0.8), bosse: 0.2 })
    }
  } else if (e < 0.09) {
    const h = 0.15, ep = Math.min(0.03, e * 0.8)
    for (let i = 0; i < n; i++) {
      const za = -Z + i * pas + 0.002, zb = za + pas - 0.004
      a.barre("bois", [0, h / 2 - 0.01, za], [0, h / 2 - 0.01 + a.alea(-0.004, 0.004), zb], h, ep, { teinte: t, vers: [1, 0, 0] })
      if (e > 0.03 && pas > 0.5) for (const z of [za + 0.12, zb - 0.12]) a.barre("bois", [(ep + 0.018) / 2, -0.03, z], [(ep + 0.018) / 2, h * 0.96, z], 0.035, 0.018, { teinte: nuance(t, 0.82), vers: [1, 0, 0] })
    }
  } else {
    // Emprise large : un cadre de planches.
    for (const s of [1, -1]) a.barre("bois", [s * (e / 2 - 0.02), 0.07, -Z], [s * (e / 2 - 0.02), 0.07, Z], 0.15, 0.036, { teinte: t, vers: [s, 0, 0] })
    for (const s of [1, -1]) a.barre("bois", [-e / 2 + 0.04, 0.07, s * (Z - 0.02)], [e / 2 - 0.04, 0.07, s * (Z - 0.02)], 0.15, 0.036, { teinte: t, vers: [0, 0, s] })
  }
  herbes(a, e / 2, Z, { parMetre: 6, max: 150, hauteur: 0.8 })
}

/** Composteur de planches à claire-voie, un à trois casiers plus ou moins pleins. */
export function compost(a: Atelier, { l, p, couleur }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), X = W / 2, Z = L / 2, H = Math.min(0.95, 0.25 + W * 0.9), t = colorer("bois", couleur, "#8b7a63"), n = compter(L, 1.25, 1, 12), pas = L / n
  const q = Math.min(0.085, W * 0.09), e = Math.min(0.026, W * 0.05), rangs = compter(H, 0.155, 2, 7), h = H / rangs
  a.patine = (nom, x, y) => nom === "bois" ? nuance(BLANC, 0.55 + 0.45 * doux(0, 0.3, y)) : BLANC
  for (let i = 0; i <= n; i++) for (const s of [1, -1]) {
    const z = borner(-Z + i * pas, -Z + q / 2 + e, Z - q / 2 - e)
    a.barre("bois", [s * (X - q / 2 - e), -0.03, z], [s * (X - q / 2 - e), H + a.alea(0.01, 0.05), z], q, q, { teinte: nuance(t, 0.86), vers: [s, 0, 0] })
  }
  const jour = () => a.alea(-0.006, 0.006)
  for (let j = 0; j < rangs; j++) {
    const y = h * (j + 0.5), haut = h * 0.8
    for (let i = 0; i < n; i++) {
      const za = -Z + i * pas + 0.003, zb = za + pas - 0.006
      a.barre("bois", [-X + e / 2, y + jour(), za], [-X + e / 2, y + jour(), zb], haut, e, { teinte: t, vers: [-1, 0, 0], ecart: 0.2 })
      // Façade amovible : les planches du haut manquent à certains casiers.
      if (j < rangs - (i % 2 ? 2 : 1) || rangs < 4) a.barre("bois", [X - e / 2, y + jour(), za], [X - e / 2, y + jour(), zb], haut, e, { teinte: t, vers: [1, 0, 0], ecart: 0.2 })
    }
    for (let i = 0; i <= n; i++) {
      const z = i === 0 ? -Z + e / 2 : i === n ? Z - e / 2 : -Z + i * pas
      a.barre("bois", [-X + e, y + jour(), z], [X - e, y + jour(), z], haut, e, { teinte: t, vers: [0, 0, i ? 1 : -1], ecart: 0.2 })
    }
  }
  for (let i = 0; i < n; i++) tas(a, -Z + (i + 0.5) * pas, W - 2 * e - 0.01, pas - 2 * e - 0.01, H * [0.78, 0.5, 0.64][i % 3], [0.12, 0.55, 0.3][i % 3])
  herbes(a, X, Z, { parMetre: 7, max: 90, hauteur: 1.2 })
}

/** Tas bombé : compost brun mêlé de feuilles, de paille et d'épluchures. */
function tas(a: Atelier, zc: number, W: number, P: number, haut: number, frais: number) {
  if (W < 0.05 || P < 0.05) return
  const nx = compter(W, 0.1, 3, 16), nz = compter(P, 0.1, 3, 16), f = [a.alea(0, 6), a.alea(0, 6), a.alea(0, 6)]
  const h = (x: number, z: number) => {
    const u = 2 * x / W, v = 2 * z / P, d = Math.max(Math.abs(u), Math.abs(v))
    return haut * (1 + 0.17 * (1 - d * d) + 0.05 * Math.sin(x * 9 + f[0]) * Math.cos(z * 8 + f[1]) + 0.025 * Math.sin(x * 23 + z * 17 + f[2])) - 0.07 * d ** 6
  }
  const grille = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: nz + 1 }, (_, k) => {
    const x = -W / 2 + W * i / nx, z = -P / 2 + P * k / nz, d = 0.03
    const n: Point = [h(x - d, z) - h(x + d, z), 2 * d, h(x, z - d) - h(x, z + d)], bord = Math.max(Math.abs(2 * x / W), Math.abs(2 * z / P)), v = (0.74 - 0.36 * doux(0.75, 1, bord)) * a.alea(0.82, 1.18)
    return { p: [x, h(x, z), zc + z] as Point, n, uv: [x / 1.3 + f[0], z / 1.3 + f[1]] as const, t: [v * 0.44, v * 0.66, v * 0.8] as Teinte }
  }))
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const q = [grille[i][k], grille[i][k + 1], grille[i + 1][k + 1], grille[i + 1][k]]
    a.face("compost", q.map(c => c.p), q.map(c => c.uv), q.map(c => c.t), q.map(c => c.n))
  }
  // Débris : paille, tiges, feuilles et épluchures, plus nombreux sur le tas frais.
  const nb = Math.round(borner(W * P * (110 + 330 * frais), 10, 320))
  for (let i = 0; i < nb; i++) {
    const x = a.alea(-0.47, 0.47) * W, z = a.alea(-0.47, 0.47) * P, y = h(x, z) + 0.006, t = a.alea() * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), genre = a.alea(), v = a.alea(0.7, 1.2)
    if (genre < 0.62) {
      const l = a.alea(0.05, 0.16), w = 0.0017, ton: Teinte = [0.34 * v, 0.26 * v, 0.12 * v], dy = a.alea(-0.012, 0.03)
      a.face("herbe", [[x - s * w, y, zc + z + c * w], [x + s * w, y, zc + z - c * w], [x + c * l + s * w, y + dy, zc + z + s * l - c * w], [x + c * l - s * w, y + dy, zc + z + s * l + c * w]], [[0, 0], [1, 0], [1, 1], [0, 1]], ton, [0, 1, 0])
    } else {
      // Feuille repliée sur sa nervure, bouts relevés.
      const l = a.alea(0.014, 0.036), w = l * a.alea(0.35, 0.6), ton = nuance(a.choix([[0.1, 0.13, 0.03], [0.2, 0.13, 0.05], [0.24, 0.1, 0.035], [0.13, 0.085, 0.04], [0.27, 0.23, 0.14]] as const), v), creux = l * a.alea(0.15, 0.5), pli = w * a.alea(0.3, 0.9)
      for (const q of [1, -1]) {
        const cote: Point[] = [[x - c * l, y + creux, zc + z - s * l], [x - c * l * 0.2 + s * w * q, y + pli, zc + z - s * l * 0.2 - c * w * q], [x + c * l, y + creux * 0.7, zc + z + s * l]]
        a.face("herbe", cote, [[0, 0], [1, 0], [1, 1]], nuance(ton, q > 0 ? 1 : 0.8), [s * 0.35 * -q, 1, c * 0.35 * q])
      }
    }
  }
}

/** Objet divers : coffre fermé, caisse de récolte, palette ou plateau de palettes selon la taille. */
export function divers(a: Atelier, { l, p, couleur }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), t = colorer("bois", couleur, "#a48d6c")
  a.patine = (_, x, y) => nuance(BLANC, 0.7 + 0.3 * doux(0, 0.1, y))
  if (L <= 0.75 && L < W * 1.35) ruche(a, W, L, t)
  else if (L <= 0.75) caisse(a, W, L, Math.min(0.32, W * 0.75), t)
  else {
    const nx = compter(W, 0.95, 1, 9), nz = compter(L, 1.2, 1, 12), w = W / nx, d = L / nz
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) a.dans(poser(-W / 2 + (i + 0.5) * w, 0, -L / 2 + (k + 0.5) * d), () => palette(a, w - Math.min(0.012, w * 0.05), d - Math.min(0.012, d * 0.05), nuance(t, a.alea(0.86, 1.1)), nx * nz <= 24 ? "entiere" : i % (nx - 1) && k % (nz - 1) ? "dessus" : "bord"))
    if (nx * nz === 1 && W > 0.7) a.dans(repere([-W * 0.16, 0.145, -L * 0.2], [Math.cos(0.2), 0, -Math.sin(0.2)], [0, 1, 0]), () => caisse(a, 0.38, 0.52, 0.27, nuance(t, 1.06)))
  }
  herbes(a, W / 2, L / 2, { parMetre: 7, max: 90 })
}

/** Rucher : des ruches en ligne, espacées d'un bon pas. */
export function rucher(a: Atelier, { l, p, couleur }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), n = compter(L, 1, 1, 20), rangs = compter(W, 1.6, 1, 3), c = Math.min(0.5, W, L / n)
  a.patine = (_, x, y) => nuance(BLANC, 0.7 + 0.3 * doux(0, 0.1, y))
  for (let j = 0; j < rangs; j++) for (let i = 0; i < n; i++) {
    const teinte = couleur ? nuance(colorer("bois", couleur, couleur), a.alea(0.86, 1.1)) : teinter("bois", a.choix(["#a48d6c", "#8f9a86", "#b7ab8c", "#8b9aa0"]))
    // Entrée vers le dehors du rang : les abeilles ont besoin du passage.
    a.dans(repere([(j + 0.5) * W / rangs - W / 2, 0, (i + 0.5) * L / n - L / 2], [0, 0, -1], [0, 1, 0]), () => ruche(a, c, c, teinte))
  }
  herbes(a, W / 2, L / 2, { parMetre: 5, max: 90 })
}

/** Ruche ou coffre : deux corps de bois superposés sur un plateau, sous un toit de tôle tenu par une pierre. */
function ruche(a: Atelier, W: number, L: number, t: Teinte) {
  const k = Math.min(1, W / 0.45), e = Math.min(0.024, W * 0.05), X = W / 2 - 0.016 * k, Z = L / 2 - 0.016 * k, pied = 0.1 * k, plateau = pied + 0.024 * k
  for (const s of [1, -1]) {
    a.barre("bois", [-X + 0.01, pied / 2, s * Z * 0.62], [X - 0.01, pied / 2, s * Z * 0.62], pied, 0.06 * k, { teinte: nuance(t, 0.6), vers: [0, 0, s] })
  }
  a.barre("bois", [0, (pied + plateau) / 2, -Z], [0, (pied + plateau) / 2, L / 2], 2 * X, plateau - pied, { teinte: nuance(t, 0.72), vers: [0, 1, 0] })
  let y = plateau
  for (const [haut, rangs, clair] of [[0.3 * k, 2, 1], [0.165 * k, 1, 1.07]] as const) {
    const h = haut / rangs, ton = nuance(t, clair)
    for (let j = 0; j < rangs; j++) for (const s of [1, -1]) {
      const m = y + (j + 0.5) * h
      a.barre("bois", [-X, m, s * (Z - e / 2)], [X, m, s * (Z - e / 2)], h - 0.002, e, { teinte: ton, vers: [0, 0, s], ecart: 0.09 })
      a.barre("bois", [s * (X - e / 2), m, -Z + e], [s * (X - e / 2), m, Z - e], h - 0.002, e, { teinte: ton, vers: [s, 0, 0], ecart: 0.09, sans: "bouts" })
    }
    // Poignées, puis le trait d'ombre entre deux corps.
    for (const s of [1, -1]) a.barre("bois", [-W * 0.2, y + haut * 0.66, s * (Z + 0.008 * k)], [W * 0.2, y + haut * 0.66, s * (Z + 0.008 * k)], 0.026 * k, 0.016 * k, { teinte: nuance(ton, 0.82), vers: [0, 0, s] })
    y += haut + 0.004 * k
  }
  a.barre("bois", [-W * 0.3, plateau + 0.009 * k, Z + 0.001], [W * 0.3, plateau + 0.009 * k, Z + 0.001], 0.016 * k, 0.002, { teinte: [0.03, 0.03, 0.03], sans: "dos bouts chants" })
  a.bloc("tole", [0, y + 0.034 * k, 0], [W, 0.07 * k, L], { teinte: teinter("tole", "#a9aeac"), biseau: 0.004 * k })
  if (W > 0.3 && a.alea() < 0.7) a.bloc("enduit", [a.alea(-0.06, 0.06) * k, y + 0.099 * k, a.alea(-0.06, 0.06) * k], [0.2 * k, 0.062 * k, 0.12 * k], { teinte: teinter("enduit", "#8f8a80"), biseau: 0.014 * k, gauchi: 0.008 * k, sans: "-y" })
}

/** Caisse à claire-voie, vide. */
function caisse(a: Atelier, W: number, L: number, H: number, t: Teinte) {
  const e = Math.min(0.012, W * 0.05), n = compter(H, 0.1, 2, 4), h = H / n, c = Math.min(0.04, W * 0.12)
  for (const s of [1, -1]) {
    for (let j = 0; j < n; j++) {
      const y = (j + 0.5) * h
      a.barre("bois", [s * (W / 2 - e / 2), y, -L / 2], [s * (W / 2 - e / 2), y, L / 2], h * 0.82, e, { teinte: t, vers: [s, 0, 0], ecart: 0.18 })
      a.barre("bois", [-W / 2 + e, y, s * (L / 2 - e / 2)], [W / 2 - e, y, s * (L / 2 - e / 2)], h * 0.82, e, { teinte: t, vers: [0, 0, s], ecart: 0.18 })
    }
    for (const z of [1, -1]) a.barre("bois", [s * (W / 2 - e - c / 2), 0, z * (L / 2 - e - c / 2)], [s * (W / 2 - e - c / 2), H + 0.012, z * (L / 2 - e - c / 2)], c, c, { teinte: nuance(t, 0.9), vers: [s, 0, 0] })
  }
  for (let i = 0, m = compter(W, 0.1, 2, 6); i < m; i++) a.barre("bois", [-W / 2 + e + (W - 2 * e) * (i + 0.5) / m, e, -L / 2 + e], [-W / 2 + e + (W - 2 * e) * (i + 0.5) / m, e, L / 2 - e], (W - 2 * e) / m * 0.88, e, { teinte: nuance(t, 0.75), vers: [0, 1, 0] })
}

/** Palette ; dans un grand plateau, seules celles du bord montrent leurs dés. */
function palette(a: Atelier, W: number, L: number, t: Teinte, detail: "entiere" | "bord" | "dessus") {
  const n = compter(L, 0.17, 3, 9), pas = L / n, e = 0.02, h = 0.144
  for (let i = 0; i < n; i++) a.barre("bois", [-W / 2, h - e / 2, -L / 2 + (i + 0.5) * pas], [W / 2, h - e / 2, -L / 2 + (i + 0.5) * pas], pas * (i % 2 ? 0.62 : 0.82), e, { teinte: t, vers: [0, 1, 0], ecart: 0.2, sans: detail === "entiere" ? "" : "dos" })
  for (const x of [-W / 2 + 0.05, 0, W / 2 - 0.05]) {
    if (detail === "dessus") continue
    a.barre("bois", [x, h - 1.5 * e, -L / 2], [x, h - 1.5 * e, L / 2], Math.min(0.1, W * 0.12), e, { teinte: nuance(t, 0.85), vers: [0, 1, 0] })
    a.barre("bois", [x, e / 2, -L / 2], [x, e / 2, L / 2], Math.min(0.1, W * 0.12), e, { teinte: nuance(t, 0.8), vers: [0, 1, 0] })
    if (detail === "bord") for (const z of [-L / 2 + 0.07, 0, L / 2 - 0.07]) a.barre("bois", [x, e, z], [x, h - 2 * e, z], Math.min(0.1, W * 0.12), Math.min(0.14, L * 0.12), { teinte: nuance(t, 0.75), sans: "bouts" })
    else for (const z of [-L / 2 + 0.07, 0, L / 2 - 0.07]) a.bloc("bois", [x, h / 2 - e / 2, z], [Math.min(0.1, W * 0.12), h - 3 * e, Math.min(0.14, L * 0.12)], { teinte: nuance(t, 0.75), biseau: 0.004 })
  }
}
