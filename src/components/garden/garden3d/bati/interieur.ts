import { Atelier, compter, doux, ENTIERE, nuance, poser, repere, TRANCHE, type Lots, type Point, type Volume } from "./atelier"
import { BETON, PIERRE_TAILLE, type Cote, type Murs, type Ouverture } from "./batiment"
import { versant } from "./coupe"
import { dormant, fenetre } from "./menuiseries"
import { meubler, type Usage } from "./mobilier"
import { barder, maconner, type Baie, type Paroi } from "./murs"
import { teinter, type Teinte } from "./matieres"
import { charpente } from "./toitures"

/*
 * Dedans d'un bâtiment : sol, murs, charpente et mobilier, bâtis la première fois
 * qu'on l'ouvre. Chaque pièce suit le mur ou le versant qui la porte.
 */

/** Une baie, de dedans : l'ouverture dans le parement, plus large que la menuiserie quand le mur est épais. */
interface Percee { o: Ouverture; large: Baie; juste: Baie }

const estSeuil = (o: Ouverture) => o.y0 < 0.3

export function interieur(volume: Volume, id: number, usage: Usage): Lots {
  const { murs, X, H, tan, quart } = volume
  const a = new Atelier(id + 104_729)
  a.quart = quart
  if (!murs) return []
  const [est, , sud] = murs.cotes, x1 = sud.L / 2 - murs.ep, z1 = est.L / 2 - murs.ep
  if (x1 < 0.3 || z1 < 0.3 || H < 0.9) return []
  // Dans un angle, une surface reçoit moins de ciel : elle s'assombrit à l'approche de la deuxième paroi.
  a.patine = (nom, x, y, z) => {
    if (nom === "zinc" || nom === "paille") return [1, 1, 1]
    const [, d] = [x1 - Math.abs(x), z1 - Math.abs(z), y - murs.sol, H + (X - Math.abs(x)) * tan - y].map(Math.abs).sort((p, q) => p - q)
    const k = 0.62 + 0.38 * doux(0, 0.9, d)
    return [k, k, k]
  }
  a.accueil = { x1, z1, sol: murs.sol, emprises: [], postes: [] }
  plancher(a, x1, z1, murs, usage)
  for (const cote of murs.cotes) a.pan(cote.pan, () => a.dans(cote.m, () => doubler(a, volume, murs, cote, x1)))
  charpenter(a, volume, murs, x1, z1)
  meubler(a, { x1, z1, H, murs, usage })
  return a.livrer()
}

/** Sol fini : planches d'une cabane ou d'un logis, litière des animaux, terre battue ou béton. */
function plancher(a: Atelier, x1: number, z1: number, { forme, sol }: Murs, usage: Usage) {
  const litiere = usage === "volailles" || usage === "betail" || usage === "clapier"
  a.dans(repere([-x1, sol, z1], [1, 0, 0], [0, 0, -1]), () => {
    const dalle: Paroi = { x0: 0, x1: 2 * x1, bas: 0, haut: () => 2 * z1, cassures: [], baies: [] }
    if (litiere) maconner(a, "paille", dalle, [0.94, 0.93, 0.9])
    else if (forme === "cabane" || usage === "logis") barder(a, dalle, { teinte: teinter("bois", "#9b8467"), lame: 0.16, couvreJoints: false, z: -0.022 })
    else maconner(a, "enduit", dalle, forme === "hangar" ? teinter("enduit", "#a39c8b") : teinter("enduit", "#a08c6d"))
  })
}

/** Côté intérieur d'un mur, dans le repère de celui-ci : parement, baies, puis ce que la coupe montre de son épaisseur. */
function doubler(a: Atelier, { X, H, tan }: Volume, murs: Murs, cote: Cote, x1: number) {
  const { L, pignon, ouvertures } = cote, { ep, socle, sol, nom, teinte } = murs, demi = L / 2
  // Dessous du toit au-dessus d'un point du mur : abscisse le long du mur, profondeur vers l'intérieur.
  const sous = (x: number, prof: number) => H + tan * (pignon ? X - Math.abs(x - demi) : X - x1 - ep + prof)
  const recul = Math.max(0, ep - murs.fond), gain = recul > 0.12
  const percees: Percee[] = ouvertures.filter(o => o.x1 - o.x0 > 0.08 && o.y1 - o.y0 > 0.08).map(o => {
    const e = gain ? o.genre === "jour" ? 0.2 : 0.06 : 0, y0 = estSeuil(o) ? sol : o.y0
    return { o, juste: { x0: L - o.x1, x1: L - o.x0, y0, y1: o.y1 }, large: { x0: Math.max(ep, L - o.x1 - e), x1: Math.min(L - ep, L - o.x0 + e), y0: estSeuil(o) ? sol - 0.01 : y0 - e * 0.5, y1: o.y1 + e * 0.6 } }
  })
  const enduit = nom === "bois" ? socle > 0 : nom === "enduit"
  a.dans(repere([L, 0, -ep], [-1, 0, 0], [0, 1, 0]), () => {
    const mur: Paroi = { x0: 0, x1: L, bas: 0, haut: x => sous(x, ep), cassures: pignon ? [demi] : [], baies: percees.map(p => p.large) }
    if (nom === "bois") {
      const bas = Math.max(socle, sol)
      if (socle) maconner(a, "enduit", { ...mur, haut: () => socle, cassures: [] }, murs.forme === "hangar" ? BETON : nuance(PIERRE_TAILLE, 0.95))
      barder(a, { ...mur, bas }, { teinte, lame: 0.19, couvreJoints: false, z: -0.024, max: 64 })
      ossature(a, { ...mur, bas }, murs)
    } else maconner(a, nom, mur, teinte)
    for (const { o, large, juste } of percees) {
      if (recul > 0.015) tableau(a, enduit ? "enduit" : nom, large, juste, recul, nom === "bois" ? nuance(teinte, 0.9) : nuance(teinte, 0.95))
      a.dans(poser(juste.x0, juste.y0, -recul), () => menuiserie(a, o, juste.x1 - juste.x0, juste.y1 - juste.y0, murs))
    }
  })
  const patine = a.patine
  a.patine = undefined
  trancher(a, murs, cote, sous, percees)
  a.patine = patine
}

/** Retours d'une baie, du parement à la menuiserie. */
function tableau(a: Atelier, nom: "bois" | "pierre" | "enduit", l: Baie, j: Baie, prof: number, teinte: Teinte) {
  const z = -prof, plan = (points: Point[], k: number) => a.plan(nom, points, { teinte: nuance(teinte, k) })
  plan([[l.x0, l.y0, 0], [j.x0, j.y0, z], [j.x0, j.y1, z], [l.x0, l.y1, 0]], 0.92)
  plan([[j.x1, j.y0, z], [l.x1, l.y0, 0], [l.x1, l.y1, 0], [j.x1, j.y1, z]], 0.92)
  plan([[j.x0, j.y1, z], [j.x1, j.y1, z], [l.x1, l.y1, 0], [l.x0, l.y1, 0]], 0.7)
  plan([[j.x0, j.y0, z], [l.x0, l.y0, 0], [l.x1, l.y0, 0], [j.x1, j.y0, z]], 1)
}

/** Dos d'une fenêtre ou d'une porte ; l'origine est au coin bas de la baie, dans le plan des menuiseries. */
function menuiserie(a: Atelier, { genre }: Ouverture, l: number, h: number, { porte, menuiserie: cadre, fond, nu }: Murs) {
  const dos = (x0: number, large: number, haut: number, z: number, lame: number) => {
    const n = compter(large, lame, 1, 24), p = large / n
    for (let i = 0; i < n; i++) {
      const { u0, du, v0, dv } = a.bande("bois", p), xa = x0 + i * p + 0.003, xb = x0 + (i + 1) * p - 0.003
      a.face("bois", [[xa, 0.01, z], [xb, 0.01, z], [xb, haut, z], [xa, haut, z]], [[u0, v0], [u0 + du, v0], [u0 + du, v0 + haut * dv], [u0, v0 + haut * dv]], nuance(porte, a.alea(0.82, 1.08)))
    }
    for (const y of haut > 1 ? [0.14, 0.84] : [0.5]) a.barre("bois", [x0 + 0.04, y * haut, z + 0.014], [x0 + large - 0.04, y * haut, z + 0.014], Math.min(0.11, haut * 0.14), 0.026, { teinte: nuance(porte, 0.92), sans: "dos" })
  }
  if (genre === "jour") return
  // Elle coulisse dehors, contre le mur.
  if (genre === "coulissante") { dos(-0.04, l + 0.08, h + 0.02, nu - fond - 0.053, 0.18); return }
  if (genre === "fenetre") { a.dans(poser(0, 0, -0.04), () => fenetre(a, l, h, cadre, false)); return }
  if (genre === "portail") {
    for (const x of [0.02, l / 2 + 0.006]) dos(x, l / 2 - 0.026, h - 0.02, -0.036, 0.17)
    return
  }
  const s = Math.min(0.055, l * 0.08)
  a.dans(poser(0, 0, -0.035), () => dormant(a, l, h, cadre, s))
  dos(s + 0.004, l - 2 * s - 0.008, h - s - 0.006, -0.036, 0.13)
}

/** Montants et traverse d'une ossature de bois, entre les baies. */
function ossature(a: Atelier, { x1, bas, haut, baies }: Paroi, { ep, boiserie, forme }: Murs) {
  const grand = forme === "hangar", c = grand ? 0.17 : 0.07, bois = nuance(boiserie, grand ? 1 : 1.1)
  const n = compter(x1 - 2 * ep, grand ? 3.1 : 0.95, 1, 40), libre = (x: number, y: number) => baies.every(b => x < b.x0 - c * 0.6 || x > b.x1 + c * 0.6 || y < b.y0 || y > b.y1)
  for (let i = 0; i <= n; i++) {
    const x = ep + c / 2 + 0.005 + (x1 - 2 * ep - c - 0.01) * i / n, sommet = haut(x) - 0.03, coupes = [bas, bas + (sommet - bas) * 0.5, sommet]
    // Un montant qui tomberait dans une baie s'arrête à son linteau et repart sous son appui.
    for (let k = 1; k < coupes.length; k++) if (libre(x, (coupes[k] + coupes[k - 1]) / 2) && libre(x, coupes[k - 1] + 0.1) && libre(x, coupes[k] - 0.1)) {
      a.barre("bois", [x, coupes[k - 1], c / 2], [x, coupes[k], c / 2], c, c, { teinte: bois, sans: "dos bouts", ecart: 0.04 })
    }
  }
  if (grand) return
  const y = bas + (haut(ep) - bas) * 0.5
  let x = ep
  for (const b of [...baies.filter(b => b.y0 < y + c && b.y1 > y - c).sort((p, q) => p.x0 - q.x0), { x0: x1 - ep, x1 }]) {
    if (b.x0 - x > 0.1) a.barre("bois", [x, y, c * 0.4], [b.x0, y, c * 0.4], c, c * 0.8, { teinte: nuance(bois, 0.94), sans: "dos bouts" })
    x = b.x1
  }
}

/** Épaisseur du mur : ses deux bouts, que découvre le mur voisin quand il s'en va, et son dessus, qui suit la coupe. */
function trancher(a: Atelier, { ep, socle, nu, nom, corniere, sol, boiserie }: Murs, { pan, L, pignon }: Cote, sous: (x: number, prof: number) => number, percees: readonly Percee[]) {
  const matiere = nom === "bois" ? "bois" : "enduit", teinte = nom === "bois" ? teinter("bois", "#b59a72") : nuance(PIERRE_TAILLE, 1.08)
  // Un rien en retrait du mur voisin : tant qu'il est là, il les cache.
  const bouts: [number, number, number][] = nu > 0.02 && socle ? [[0, socle, 0.006], [socle, Infinity, nu + 0.006]] : [[0, Infinity, nu + 0.006]]
  for (const [y0, y1, r] of bouts) for (const s of [-1, 1]) {
    const x = s < 0 ? r : L - r, z = -(socle && y0 ? nu : 0)
    const p: Point[] = [[x, y0, -ep], [x, y0, z], [x, Math.min(y1, sous(x, -z)), z], [x, Math.min(y1, sous(x, ep)), -ep]]
    a.plan(matiere, s < 0 ? p : p.reverse(), { teinte, normale: [s, 0, 0] })
  }
  // Dos des planches d'angle, qui dépassent du mur.
  if (corniere) for (const x of [corniere / 2 - 0.028, L - corniere / 2 + 0.028]) {
    a.plan("bois", [[x + corniere / 2, sol, 0.012], [x - corniere / 2, sol, 0.012], [x - corniere / 2, sous(x, 0) + 0.04, 0.012], [x + corniere / 2, sous(x, 0) + 0.04, 0.012]], { teinte: nuance(boiserie, 0.9) })
  }
  const dessus = (xa: number, xb: number) => {
    const bords = pignon && xa < L / 2 && xb > L / 2 ? [xa, L / 2, xb] : [xa, xb]
    for (let i = 1; i < bords.length; i++) {
      const [p, q] = [bords[i - 1], bords[i]]
      if (q - p > 0.01) a.plan(matiere, [[p, sous(p, 0.004), -0.004], [q, sous(q, 0.004), -0.004], [q, sous(q, ep), -ep], [p, sous(p, ep), -ep]], { teinte, couche: matiere === "bois" })
    }
  }
  // Les longs murs portent les angles. Au droit d'une porte, il n'y a de dessus qu'au-dessus du linteau.
  let x = pignon ? ep : 0
  for (const o of [...percees.map(p => p.o).filter(estSeuil).sort((p, q) => p.x0 - q.x0), { x0: L - x, x1: L - x }]) {
    const de = x
    a.pan(pan, () => dessus(de, o.x0), TRANCHE)
    dessus(o.x0, o.x1)
    x = o.x1
  }
}

/** Voliges, chevrons, pannes et arbalétriers : ce qu'on voit du toit en levant les yeux. */
function charpenter(a: Atelier, { X, Z, H, tan }: Volume, { boiserie, forme }: Murs, x1: number, z1: number) {
  const pente = Math.atan(tan), cos = Math.cos(pente), sin = Math.sin(pente), { l, h, pannes } = charpente({ X, H, pente })
  // Le pré renvoie du vert sous un toit ouvert ; dessous, le bois resterait vert mousse.
  const bois: Teinte = [boiserie[0] * 1.12, boiserie[1] * 0.92, boiserie[2]]
  for (const { x, y, pan } of pannes) a.pan(pan, () => a.barre("bois", [x, y, -z1], [x, y, z1], l, h, { teinte: bois, vers: [0, 1, 0], sans: "bouts" }), ENTIERE)
  const R = X / cos, bas = (X - x1) / cos, n = compter(2 * z1, forme === "hangar" ? 1.1 : 0.62, 1, 46), s0 = Math.min(0.075, X * 0.06)
  const fermes = forme === "cabane" || 2 * z1 < 5 ? 0 : compter(2 * z1, forme === "hangar" ? 3.1 : 3.4, 2, 30)
  for (const s of [1, -1]) {
    a.pan(versant(s), () => a.dans(repere([s * X, H, s * z1], [0, 0, -s], [-s * cos, sin, 0]), () => {
      const nz = compter(2 * z1, 1.6, 1, 30), ny = compter(R - bas, 0.8, 1, 10)
      for (let i = 0; i < nz; i++) for (let j = 0; j < ny; j++) {
        const [xa, xb, ya, yb] = [2 * z1 * i / nz, 2 * z1 * (i + 1) / nz, bas + (R - bas) * j / ny, bas + (R - bas) * (j + 1) / ny]
        a.plan("bois", [[xa, ya, -0.004], [xa, yb, -0.004], [xb, yb, -0.004], [xb, ya, -0.004]], { teinte: nuance(bois, 0.82), u0: ya / 1.2, v0: xa / 2 })
      }
      const barre = (x: number, z: number, large: number, epais: number, k: number) => a.barre("bois", [x, bas, z], [x, R - 0.03, z], large, epais, { teinte: nuance(bois, k), vers: [0, 0, -1], sans: "dos bouts" })
      for (let i = 0; i <= n; i++) barre(s0 / 2 + (2 * z1 - s0) * i / n, -0.047, s0, 0.086, 0.92)
      for (let i = 1; i < fermes; i++) barre(2 * z1 * i / fermes, -0.16, 0.14, 0.26, 1)
    }))
    // Épaisseur du toit, au faîtage puis partout où la coupe s'arrête.
    const haut = H + X * tan, p: Point[] = [[-s * 0.004, haut - 0.09, -Z], [-s * 0.004, haut + 0.075, -Z], [-s * 0.004, haut + 0.075, Z], [-s * 0.004, haut - 0.09, Z]]
    a.pan(versant(s), () => a.plan("bois", s > 0 ? p.reverse() : p, { teinte: nuance(bois, 0.7), normale: [-s, 0, 0], couche: true }), TRANCHE)
  }
}
