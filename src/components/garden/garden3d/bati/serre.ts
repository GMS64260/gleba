import { Atelier, BLANC, borner, compter, doux, nuance, poser, repere, type Point } from "./atelier"
import type { Emprise } from "./batiment"
import { angle, EST, faitage, NORD, OUEST, SUD, versant } from "./coupe"
import { carreaux, maconner, type Baie, type Paroi } from "./murs"
import { bourrelet, solAbri } from "./pied"
import { colorer, teinter, type Teinte } from "./matieres"

const ALU = ["#c3c8c6", "#5d6f62", "#e4e6e0", "#4a5053"] as const

/** Vitre indépendante, à peine de travers : chaque carreau accroche un autre morceau de ciel. */
function vitre(a: Atelier, p: readonly Point[], sale: readonly number[] = p.map(() => 0.1), nom: "vitrage" | "film" = "vitrage") {
  const [u, v] = [p[1], p[p.length - 1]].map(q => q.map((c, i) => c - p[0][i])), n: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const m = Math.hypot(...n) || 1, d = () => a.alea(-0.013, 0.013), k = a.alea(0.9, 1.1)
  // Verre propre : à peine vert et sombre. La poussière du bas des vitres, elle, blanchit.
  const tons = sale.map(s => { const c = (0.05 + 1.5 * Math.max(0, s - 0.08)) * k; return [c * 0.92, c * 1.06, c * 0.98] as const })
  a.face(nom, p, p.map(q => [q[0] + q[2], q[1]] as const), tons, [n[0] / m + d(), n[1] / m + d(), n[2] / m + d()], sale.map(s => 0.045 + s * a.alea(0.22, 0.34)))
}

/** Ce que toutes les chapelles d'une serre partagent. */
interface Cadre { L: number; H: number; ep: number; y0: number; metal: Teinte; travees: number; porte: number; hp: number; rang: number }

const PENTE = 0.47, TAN = Math.tan(PENTE)

/**
 * Serre de jardin ou de culture, sur muret dès qu'elle est assez large. Passé dix
 * mètres, un seul toit monterait trop haut : elle se partage en chapelles.
 */
export function serre(a: Atelier, { l, p, couleur }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), X = W / 2, Z = L / 2, nb = W > 9.6 ? Math.min(10, Math.ceil(W / 8)) : 1, w = W / nb
  const H = Math.min(2.5, 0.72 + W * 0.4), metal = colorer("tole", couleur, a.choix(ALU)), maconne = W >= 2.2, muret = maconne ? 0.42 : Math.min(0.1, W * 0.06), ep = maconne ? 0.14 : 0.03
  const porte = W >= 1.15 ? Math.min(w > 4.5 ? 1.7 : 0.92, w * 0.5) : 0, hp = Math.min(2.06, H + (w - porte) / 2 * TAN - 0.12), entree = Math.floor((nb - 1) / 2), xp = (entree + 0.5) * w
  a.patine = (nom, x, y, z) => {
    if (nom !== "pierre" && nom !== "enduit") return BLANC
    const k = 1 - 0.45 * (1 - doux(0, 0.4, y)) * (0.8 + 0.2 * Math.sin(x * 9 + z * 6))
    return [k, k, k * 0.95]
  }
  if (W > 1.5) solAbri(a, X - ep, Z - ep, 1.15)
  // Muret : dehors, dessus, dedans, interrompu à la porte.
  const pierre: Teinte = [1.3, 1.24, 1.26], dessus = teinter("enduit", "#b9b09b")
  const murs = [
    { L, m: repere([X, 0, Z], [0, 0, -1], [0, 1, 0]), baies: [] as Baie[] }, { L, m: repere([-X, 0, -Z], [0, 0, 1], [0, 1, 0]), baies: [] as Baie[] },
    { L: W, m: repere([-X, 0, Z], [1, 0, 0], [0, 1, 0]), baies: porte ? [{ x0: xp - porte / 2, x1: xp + porte / 2, y0: -1, y1: 3 }] : [] },
    { L: W, m: repere([X, 0, -Z], [-1, 0, 0], [0, 1, 0]), baies: [] as Baie[] },
  ]
  for (const { L: large, m, baies } of murs) a.dans(m, () => {
    const mur: Paroi = { x0: 0, x1: large, bas: 0, haut: () => muret, cassures: [], baies }
    if (maconne) {
      maconner(a, "pierre", mur, pierre)
      a.dans(repere([large, 0, -ep], [-1, 0, 0], [0, 1, 0]), () => maconner(a, "pierre", { ...mur, baies: baies.map(b => ({ ...b, x0: large - b.x1, x1: large - b.x0 })) }, nuance(pierre, 0.8)))
    }
    let x = 0
    for (const b of [...baies, { x0: large, x1: large }]) {
      if (b.x0 - x > 0.02) {
        if (maconne) a.bloc("enduit", [(x + b.x0) / 2, muret + 0.02, -ep / 2], [b.x0 - x, 0.045, ep], { teinte: dessus, biseau: 0.008 })
        else a.barre("tole", [x, muret / 2, -0.015], [b.x0, muret / 2, -0.015], muret, 0.03, { teinte: metal, ecart: 0.02 })
      }
      x = b.x1
    }
  })
  const travees = compter(L, W < 1.5 ? 0.6 : 0.74, 1, Math.min(56, Math.floor(130 / nb))), y0 = muret + (maconne ? 0.045 : 0), axes = Array.from({ length: nb }, (_, i) => (i + 0.5) * w - X)
  // La coupe garde le muret : il dit où s'arrête la serre.
  a.volume = { X, Z, H, tan: TAN, debord: 0, toits: axes.map(x => ({ x, demi: w / 2 })), arase: y0, plein: false }
  axes.forEach((x, i) => a.dans(poser(x, 0, 0), () => chapelle(a, w, i > 0, i < nb - 1, { L, H, ep, y0, metal, travees, porte: i === entree ? porte : 0, hp, rang: i })))
}

/** Une chapelle : ossature, verre, lucarnes, pignons. `ouest` et `est` disent si une autre la prolonge de ce côté. */
function chapelle(a: Atelier, W: number, ouest: boolean, est: boolean, { L, H, ep, y0, metal, travees, porte, hp, rang }: Cadre) {
  const X = W / 2, Z = L / 2, tan = TAN, cos = Math.cos(PENTE), sin = Math.sin(PENTE), F = H + X * tan, fin = nuance(metal, 0.96)
  const pas = L / travees, n = 0.022, e = Math.min(0.045, W * 0.04), bx = X - ep / 2, bz = Z - ep / 2
  // Les bouts des petits fers sont toujours pris dans une autre pièce.
  const barre = (p: Point, q: Point, large: number, haut: number, vers: Point, t = fin) => a.barre("tole", p, q, large, haut, { teinte: t, vers, ecart: 0.02, sans: t === fin ? "bouts" : "" })

  // Longs pans : montants, lisse à mi-hauteur, vitres.
  const mi = H - y0 > 0.9 ? y0 + (H - y0) * 0.52 : 0
  for (const s of [1, -1]) {
    if (s > 0 ? est : ouest) {
      // Entre deux chapelles : un seul chéneau, porté par des poteaux.
      if (s < 0) continue
      barre([X, H, -Z], [X, H, Z], ep + 0.07, 0.07, [0, 1, 0], metal)
      for (let i = 0, m = compter(L, 3, 1, 12); i <= m; i++) barre([X, 0, -bz + 2 * bz * i / m], [X, H, -bz + 2 * bz * i / m], 0.07, 0.07, [1, 0, 0], metal)
      for (const t of [1, -1]) barre([X, y0, t * bz], [X, H, t * bz], ep, e, [0, 0, t], metal)
      continue
    }
    const mur = s > 0 ? EST : OUEST
    for (let i = 0; i <= travees; i++) {
      const z = -bz + 2 * bz * i / travees, bout = i === 0 || i === travees
      a.pan(bout ? angle(s, i ? 1 : -1) : mur, () => barre([s * bx, y0, z], [s * bx, H, z], bout ? e * 1.3 : n, bout ? e * 1.3 : e, [s, 0, 0]))
    }
    a.pan(mur, () => {
      if (mi) barre([s * bx, mi, -bz], [s * bx, mi, bz], n, e, [s, 0, 0])
      // Chéneau et pied.
      barre([s * bx, H, -Z], [s * bx, H, Z], 0.075, 0.06, [s, 0, 0], metal)
      barre([s * bx, y0 + 0.014, -bz], [s * bx, y0 + 0.014, bz], 0.03, e, [s, 0, 0])
      for (let i = 0; i < travees; i++) {
        const za = -bz + 2 * bz * i / travees, zb = -bz + 2 * bz * (i + 1) / travees, [z1, z2] = s > 0 ? [zb, za] : [za, zb]
        const etages: [number, number, number, number][] = mi ? [[y0, mi, 0.3, 0.12], [mi, H, 0.12, 0.09]] : [[y0, H, 0.28, 0.1]]
        for (const [ya, yb, sa, sb] of etages) vitre(a, [[s * bx, ya, z1], [s * bx, ya, z2], [s * bx, yb, z2], [s * bx, yb, z1]], [sa, sa, sb, sb])
      }
    })
  }

  // Toit : chevrons, panne, vitres à recouvrement, une lucarne toutes les quatre travées.
  const R = bx / cos, h = Math.min(1.2, R * 0.5)
  for (const s of [1, -1]) a.pan(versant(s, rang), () => a.dans(repere([s * bx, H + 0.03, s * bz], [0, 0, -s], [-s * cos, sin, 0]), () => {
    const large = 2 * bz
    for (let i = 0; i <= travees; i++) {
      const x = large * i / travees, bout = i === 0 || i === travees
      barre([x, 0, 0], [x, R, 0], bout ? e : n, e, [0, 0, 1])
    }
    for (let k = 1, m = W > 3.4 ? compter(R, 2.2, 2, 6) : 1; k < m; k++) barre([0, R * k / m, -0.05], [large, R * k / m, -0.05], 0.035, 0.04, [0, 0, 1])
    for (let i = 0; i < travees; i++) {
      const xa = large * i / travees, xb = large * (i + 1) / travees, lucarne = W > 1.4 && travees > 1 && (i + (s > 0 ? 1 : 0)) % 4 === 1, haut = lucarne ? R - h : R
      // Carreaux d'un mètre et demi au plus, chacun posé sur le précédent.
      for (let k = 0, m = haut > 1.1 ? compter(haut, 1.45, lucarne ? 1 : 2, 3) : 1; k < m; k++) {
        const ya = haut * k / m, z = 0.004 + 0.007 * k, bas = k ? 0.15 : 0.2
        vitre(a, [[xa, k ? ya - 0.015 : 0, z], [xb, k ? ya - 0.015 : 0, z], [xb, haut * (k + 1) / m, z], [xa, haut * (k + 1) / m, z]], [bas, bas, 0.09, 0.09])
      }
      if (lucarne) {
        // Châssis articulé au faîtage, plus ou moins ouvert.
        const ouvert = a.alea() < 0.6 ? a.alea(0.22, 0.42) : 0.03
        barre([xa, R - h, 0], [xb, R - h, 0], n, e, [0, 0, 1])
        a.dans(repere([xa, R - 0.02, 0.028], [1, 0, 0], [0, Math.cos(ouvert), -Math.sin(ouvert)]), () => {
          for (const x of [0.012, xb - xa - 0.012]) barre([x, 0, 0], [x, -h, 0], 0.026, 0.024, [0, 0, 1])
          for (const y of [-0.012, -h + 0.012]) barre([0, y, 0], [xb - xa, y, 0], 0.026, 0.024, [0, 0, 1], metal)
          vitre(a, [[0, -h, 0.002], [xb - xa, -h, 0.002], [xb - xa, 0, 0.002], [0, 0, 0.002]], [0.12, 0.12, 0.08, 0.08])
        })
        if (ouvert > 0.1) a.tige("tole", [[(xa + xb) / 2, R - h, 0.01], [(xa + xb) / 2, R - Math.cos(ouvert) * h, 0.02 + Math.sin(ouvert) * h]], 0.006, 5, { teinte: metal, lisse: true })
      }
    }
  }))
  a.pan(faitage(rang), () => barre([0, F + 0.035 - ep * 0.2, -Z], [0, F + 0.035 - ep * 0.2, Z], 0.09, 0.055, [0, 1, 0], metal))

  // Pignons.
  for (const s of [1, -1]) a.pan(s > 0 ? SUD : NORD, () => a.dans(repere([-s * X, 0, s * bz], [s, 0, 0], [0, 1, 0]), () => {
    const haut = (x: number) => H + tan * (Math.min(x, W - x) - ep / 2) + 0.02, baie: Baie[] = porte && s > 0 ? [{ x0: X - porte / 2, x1: X + porte / 2, y0: -1, y1: hp }] : []
    const m = compter(W, ouest || est ? 1.1 : 0.7, 2, ouest || est ? 10 : 24), colonnes = Array.from({ length: m - 1 }, (_, i) => W * (i + 1) / m).filter(x => baie.every(b => x < b.x0 - 0.12 || x > b.x1 + 0.12))
    const mur: Paroi = { x0: ep / 2, x1: W - ep / 2, bas: y0, haut, cassures: [X], baies: baie }
    for (const q of carreaux(mur, colonnes, [mi || H, H])) vitre(a, q.map(([x, y]) => [x, y, 0] as const), q.map(([, y]) => 0.3 - 0.2 * doux(y0, y0 + 0.9, y)))
    for (const x of [...colonnes, ...baie.flatMap(b => [b.x0, b.x1]), ...(baie.length ? [] : [X])]) barre([x, baie.some(b => x === b.x0 || x === b.x1) ? 0 : y0, 0], [x, haut(x), 0], n, e, [0, 0, 1])
    for (const [xa, xb] of baie.length ? [[ep / 2, baie[0].x0], [baie[0].x1, W - ep / 2]] : [[ep / 2, W - ep / 2]]) if (xb - xa > 0.03) for (const y of [y0 + 0.014, ...(mi ? [mi] : []), H]) barre([xa, y, 0], [xb, y, 0], 0.028, e, [0, 0, 1])
    for (const d of [-1, 1]) barre([X + d * bx, H, 0.004], [X, F + 0.02, 0.004], 0.05, e * 1.1, [0, 0, 1], metal)
    if (!baie.length) return
    // Porte coulissante : rail au-dessus, vantail un peu tiré.
    const { x0, x1 } = baie[0], tire = porte * 0.16
    barre([x0, hp, 0], [x1, hp, 0], 0.035, e, [0, 0, 1])
    if (haut(x0) > hp + 0.05) barre([x0 - 0.03, hp + 0.03, 0.045], [Math.min(W - ep, x1 + porte * 0.9), hp + 0.03, 0.045], 0.05, 0.03, [0, 0, 1], metal)
    a.dans(poser(x0 + tire, 0.03, 0.05), () => {
      const vantaux = porte > 1.2 ? 2 : 1, lv = porte / vantaux
      for (let k = 0; k < vantaux; k++) {
        const b = k * lv, t = 0.04
        for (const x of [b + t / 2, b + lv - t / 2]) barre([x, 0, 0], [x, hp - 0.04, 0], t, 0.026, [0, 0, 1], metal)
        for (const y of [t / 2, 0.44, hp * 0.55, hp - 0.04 - t / 2]) barre([b + t, y, 0], [b + lv - t, y, 0], t, 0.024, [0, 0, 1], metal)
        a.barre("tole", [b + t, 0.24, -0.002], [b + lv - t, 0.24, -0.002], 0.38, 0.01, { teinte: nuance(metal, 0.9) })
        for (const [ya, yb] of [[0.46, hp * 0.55 - 0.02], [hp * 0.55 + 0.02, hp - 0.08]]) vitre(a, [[b + t, ya, 0], [b + lv - t, ya, 0], [b + lv - t, yb, 0], [b + t, yb, 0]])
      }
    })
  }))
  // Contreventement des travées d'angle.
  if (L > 5 && H > 1.4) for (const s of [1, -1]) if (!(s > 0 ? est : ouest)) a.pan(s > 0 ? EST : OUEST, () => {
    for (const t of [1, -1]) a.tige("tole", [[s * (bx - e), y0 + 0.05, t * bz], [s * (bx - e), H - 0.05, t * (bz - pas * 1.9)]], 0.007, 5, { teinte: metal, lisse: true, bouts: false })
  })
}

/** Demi-section d'un arceau : pied droit puis voûte. `t` va de 0 (gauche) à 1 (droite). */
function arceau(r: number, h: number, n: number) {
  const voute = Math.min(r, h * 0.8), points: [number, number][] = [[-r, 0]]
  for (let i = 0; i <= n; i++) {
    const t = Math.PI * i / n
    points.push([-r * Math.cos(t), h - voute + voute * Math.sin(t) ** 0.94])
  }
  points.push([r, 0])
  return points
}

/** Normale d'une section d'arceau en chaque point, vers le dehors. */
function versDehors(section: readonly [number, number][]) {
  return section.map((_, i) => {
    const q = section[Math.max(0, i - 1)], s = section[Math.min(section.length - 1, i + 1)], dx = s[0] - q[0], dy = s[1] - q[1], m = Math.hypot(dx, dy) || 1
    return [-dy / m, dx / m] as const
  })
}

/** Tunnel maraîcher : arceaux galvanisés, film tendu et creusé entre deux arceaux, pignons à portes. */
export function tunnel(a: Atelier, { l, p }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), petit = W < 2.6, marge = Math.min(petit ? 0.05 : 0.14, W * 0.08), r = W / 2 - marge, Z = L / 2 - Math.min(marge, L * 0.1)
  const h = Math.min(3.6, 1.05 + W * 0.36, 0.3 + W * 1.3), ep = petit ? 0.013 : W > 6 ? 0.03 : 0.022, galva: Teinte = teinter("zinc", "#a3aaa9")
  const travees = compter(2 * Z, petit ? 1.25 : 1.75, 1, 70), tresLong = travees > 40, n = petit ? 14 : tresLong ? 16 : travees > 20 ? 22 : 32, section = arceau(r, h, n), pasZ = 2 * Z / travees
  if (W > 1.9) solAbri(a, r, Z, 0.85)
  const normales = versDehors(section)
  // Les arceaux de rive se voient de près, sur le ciel : deux fois plus de facettes.
  const rive = tresLong ? section : arceau(r, h, 2 * n), normalesRive = versDehors(rive)
  for (let i = 0; i <= travees; i++) {
    const z = -Z + pasZ * i, bout = i === 0 || i === travees, ligne = bout ? rive : section, nor = bout ? normalesRive : normales
    a.tige("zinc", ligne.map(([x, y], k) => [x - nor[k][0] * ep, y - nor[k][1] * ep - (k === 0 || k === ligne.length - 1 ? 0.05 : 0), z]), bout ? ep * 1.15 : ep, tresLong ? 4 : petit ? 5 : 6, { teinte: galva, lisse: true, bouts: false })
  }
  // Lisses : faîtière et flancs. Entretoises et poinçons dans les grands tunnels.
  const lisse = (k: number) => { const [x, y] = section[k], [u, v] = normales[k]; a.tige("zinc", [[x - u * ep * 2.6, y - v * ep * 2.6, -Z], [x - u * ep * 2.6, y - v * ep * 2.6, Z]], ep * 0.75, tresLong ? 5 : 8, { teinte: galva, lisse: true }) }
  // La section commence et finit par un pied : la courbe part du deuxième point.
  const rang = (part: number) => 1 + Math.round(n * part)
  for (const part of petit ? [0.5] : [0.5, 0.14, 0.86, 0.27, 0.73]) lisse(rang(part))
  if (W > 4.4) {
    const yb = Math.min(h - 0.75, 2.25), k = section.findIndex(([, y], i) => i > 0 && y >= yb), x = -section[k][0]
    for (let i = 0; i <= travees; i += travees > 24 ? 3 : 2) {
      const z = -Z + pasZ * i
      a.tige("zinc", [[-x, yb, z], [x, yb, z]], ep * 0.65, 5, { teinte: galva, lisse: true, bouts: false })
      for (const s of [-1, 1]) a.tige("zinc", [[s * x * 0.28, yb, z], [s * x * 0.42, h - (h - yb) * 0.17, z]], ep * 0.5, 5, { teinte: galva, lisse: true, bouts: false })
    }
    // Contreventement : il part avec son pignon, sinon il barre l'entrée de la coupe.
    if (travees > 2) for (const t of [1, -1]) a.pan(t > 0 ? SUD : NORD, () => {
      for (const s of [1, -1]) a.tige("zinc", [[s * (r - ep * 3), 0.05, t * Z], [-section[rang(0.23)][0] * s - s * ep * 3, section[rang(0.23)][1], t * (Z - pasZ)]], ep * 0.7, 5, { teinte: galva, lisse: true, bouts: false })
    })
  }

  // Film : il s'appuie sur les arceaux et se creuse entre eux, sans jamais passer sous les lisses.
  const m = tresLong ? 2 : 4, creux = Math.min(0.06, pasZ * 0.03, ep * 1.5) * (petit ? 0.6 : 1), long: number[] = [0]
  for (let i = 1; i < section.length; i++) long.push(long[i - 1] + Math.hypot(section[i][0] - section[i - 1][0], section[i][1] - section[i - 1][1]))
  const u0 = a.alea(), v0 = a.alea(), grille: { p: Point; n: Point; uv: [number, number]; s: number }[][] = []
  for (let i = 0; i <= travees * m; i++) {
    const t = (i % m) / m, z = -Z + pasZ * i / m, f = creux * Math.sin(Math.PI * t) ** 2, df = creux * Math.PI * Math.sin(2 * Math.PI * t) / pasZ
    grille.push(section.map(([x, y], k) => {
      const [u, v] = normales[k], libre = k === 0 || k === section.length - 1 ? 0 : 1
      // Buée et poussière au bas du film, plus claires au faîtage.
      return { p: [x - u * f * libre, y - v * f * libre, z], n: [u, v, df * libre], uv: [u0 + z / 3.1, v0 + long[k] / 3.1], s: 0.26 - 0.14 * doux(0, h * 0.45, y) + (t === 0 ? 0.05 : 0) }
    }))
  }
  // La coupe n'ôte que le film : les arceaux continuent de dessiner le tunnel.
  a.volume = { X: r, Z, H: h, tan: 0, debord: 0, toits: [{ x: 0, demi: r }], arche: section, arase: 0, plein: false }
  for (let i = 1; i < grille.length; i++) for (let k = 1; k < section.length; k++) {
    const q = [grille[i - 1][k - 1], grille[i][k - 1], grille[i][k], grille[i - 1][k]]
    a.pan(versant(2 * k < section.length ? -1 : 1), () => a.face("film", q.map(c => c.p), q.map(c => c.uv), BLANC, q.map(c => c.n), q.map(c => c.s)))
  }
  pignons(a, section, rive, { r, Z, W, ep, galva })
  for (const s of [1, -1]) bourrelet(a, s * r, -Z, Z, s, marge * 1.25, petit ? 0.05 : 0.09)
}

interface Bout { r: number; Z: number; W: number; ep: number; galva: Teinte }

/** Pignon de film sur ossature, avec sa porte à deux vantaux si la largeur le permet. */
function pignons(a: Atelier, section: [number, number][], rive: [number, number][], { r, Z, W, ep, galva }: Bout) {
  const haut = (x: number) => {
    const i = Math.max(2, section.findIndex(q => q[0] >= x - 1e-9)), [xa, ya] = section[Math.min(i, section.length - 2) - 1], [xb, yb] = section[Math.min(i, section.length - 2)]
    return Math.max(0.02, xb - xa < 1e-6 ? yb : ya + (yb - ya) * borner((x - xa) / (xb - xa), 0, 1))
  }
  const lp = W < 1.5 ? 0 : W < 4 ? Math.min(1, W * 0.4) : Math.min(3, W * 0.4), hp = Math.min(W < 4 ? 1.95 : 2.35, haut(lp / 2) - 0.16), t = ep * 0.8
  const cassures = section.slice(2, -2).map(q => q[0]), normales = versDehors(rive)
  for (const s of [1, -1]) a.dans(repere([0, 0, s * (Z + 0.004)], [s, 0, 0], [0, 1, 0]), () => {
    const porte = lp > 0.4 && hp > 1, baies: Baie[] = porte ? [{ x0: -lp / 2, x1: lp / 2, y0: -1, y1: hp }] : []
    a.pan(s > 0 ? SUD : NORD, () => {
      const mur: Paroi = { x0: -r, x1: r, bas: 0, haut, cassures, baies }
      for (const q of carreaux(mur, [], [0.5, 1.4])) {
        const u = a.alea(0, 0.02)
        a.face("film", q.map(([x, y]) => [x, y, 0] as const), q.map(([x, y]) => [u + x / 3.3, y / 3.3] as const), BLANC, [0, 0, 1], q.map(([, y]) => 0.26 - 0.13 * doux(0, 0.9, y)))
      }
      const tube = (p: Point, q: Point, k = 1) => a.tige("zinc", [p, q], t * k, 6, { teinte: galva, lisse: true, bouts: false })
      if (porte) {
        for (const x of [-lp / 2, lp / 2]) tube([x, 0, -t], [x, haut(x), -t])
        tube([-lp / 2, hp, -t], [lp / 2, hp, -t])
        const n = lp > 1.3 ? 2 : 1, lv = lp / n
        for (let k = 0; k < n; k++) {
          const x0 = -lp / 2 + k * lv + 0.02, x1 = x0 + lv - 0.04, z = 0.03
          for (const [p, q] of [[[x0, 0.06, z], [x0, hp - 0.03, z]], [[x1, 0.06, z], [x1, hp - 0.03, z]], [[x0, 0.06, z], [x1, 0.06, z]], [[x0, hp - 0.03, z], [x1, hp - 0.03, z]], [[x0, hp * 0.48, z], [x1, hp * 0.48, z]], [[k ? x0 : x1, 0.06, z], [k ? x1 : x0, hp * 0.48, z]]] as [Point, Point][]) tube(p, q, 0.8)
          // Le film du premier vantail recouvre le jeu qui le sépare du second.
          const xf = n > 1 && !k ? x1 + 0.045 : x1
          a.face("film", [[x0, 0.03, z], [xf, 0.03, z], [xf, hp + 0.02, z], [x0, hp + 0.02, z]], [[0.3, 0], [0.3 + lv / 2, 0], [0.3 + lv / 2, hp / 2], [0.3, hp / 2]], BLANC, [0, 0, 1], [0.26, 0.26, 0.14, 0.14])
        }
      } else if (W > 0.8) tube([0, 0, -t], [0, haut(0), -t])
      if (W > 4) for (const x of [-r * 0.72, r * 0.72]) tube([x, 0, -t], [x, haut(x), -t])
      if (W > 4) for (const d of [-1, 1]) tube([d * lp / 2, 1.1, -t], [d * r * 0.985, 1.1, -t], 0.8)
    })
    // Latte qui pince le film sur l'arceau de rive.
    a.tige("zinc", rive.map(([x, y], k) => [x + normales[k][0] * 0.004, Math.max(0, y + normales[k][1] * 0.004), 0.012]), ep * 0.55, 5, { teinte: nuance(galva, 1.1), lisse: true, bouts: false })
  })
  if (lp && W > 2) for (const s of [1, -1]) a.dans(repere([0, 0, s * Z], [0, 0, s], [0, 1, 0]), () => {
    bourrelet(a, 0, -r, -lp / 2 - 0.05, 1, 0.13, 0.06)
    bourrelet(a, 0, lp / 2 + 0.05, r, 1, 0.13, 0.06)
  })
}

/** Châssis de couche : coffre en planches, panneaux vitrés inclinés, certains entrouverts. */
export function chassis(a: Atelier, { l, p }: Emprise) {
  a.quart = l > p
  const W = Math.min(l, p), L = Math.max(l, p), X = W / 2, Z = L / 2, bois = teinter("bois", "#9a8468"), peint = teinter("bois", "#cfcabb"), double = W > 1.9
  const bas = Math.min(0.3, W * 0.5), haut = double ? Math.min(0.62, bas + W * 0.12) : Math.min(0.56, bas + W * 0.22), e = Math.min(0.032, W * 0.08)
  a.patine = (nom, x, y) => nom === "bois" ? nuance(BLANC, 0.6 + 0.4 * doux(0, 0.2, y)) : BLANC
  const h = (x: number) => double ? haut - (haut - bas) * Math.abs(x) / X : bas + (haut - bas) * (x + X) / W
  // La coupe n'ôte que les panneaux : le coffre ne cache rien. D'un seul tenant, ils descendent du bord x+.
  a.volume = { X, Z, H: bas, tan: (haut - bas) / (double ? X : W), debord: 0, toits: [double ? { x: 0, demi: X } : { x: X, demi: W }], arase: haut, plein: false }
  // Coffre : deux planches de haut, pignons rognés selon la pente.
  for (const s of [1, -1]) {
    const H = h(s * X), n = H > 0.36 ? 3 : 2
    for (let j = 0; j < n; j++) a.barre("bois", [s * (X - e / 2), H * (j + 0.5) / n, -Z], [s * (X - e / 2), H * (j + 0.5) / n, Z], H / n - 0.004, e, { teinte: bois, vers: [s, 0, 0] })
    a.dans(repere([-s * X, 0, s * (Z - e)], [s, 0, 0], [0, 1, 0]), () => {
      const mur: Paroi = { x0: 0, x1: W, bas: 0, haut: x => h(s * (x - X)), cassures: double ? [X] : [], baies: [] }
      for (const [z, sens] of [[e, 1], [0, -1]]) for (const q of carreaux(mur, [], [bas * 0.5, bas])) {
        const { u0, v0 } = a.bande("bois", 0.14), points = q.map(([x, y]) => [x, y, z] as const), uv = q.map(([x, y]) => [u0 + (y - q[0][1]) * 0.7, v0 + x / 2] as const)
        a.face("bois", sens > 0 ? points : [...points].reverse(), sens > 0 ? uv : [...uv].reverse(), nuance(bois, a.alea(0.86, 1.1)))
      }
    })
    for (const t of [1, -1]) a.barre("bois", [s * (X - e - 0.02), 0, t * (Z - e - 0.02)], [s * (X - e - 0.02), h(s * X) - 0.01, t * (Z - e - 0.02)], 0.04, 0.04, { teinte: nuance(bois, 0.8) })
  }
  const n = compter(L, 1.25, 1, 60), large = L / n
  for (const s of double ? [1, -1] : [-1]) a.pan(versant(s), () => {
    // Vantail articulé en haut, face au bas de pente.
    const pivot: Point = double ? [0, haut + 0.012, 0] : [X, haut + 0.012, 0], bord: Point = double ? [s * X, bas + 0.012, 0] : [-X, bas + 0.012, 0]
    const dx = bord[0] - pivot[0], dy = bord[1] - pivot[1], R = Math.hypot(dx, dy) + Math.min(0.01, W * 0.02), base = Math.atan2(-dy, Math.abs(dx)), sens = Math.sign(dx) || 1
    for (let i = 0; i < n; i++) {
      const ouvert = i % 3 === 1 && n > 1 ? a.alea(0.16, 0.34) : 0, angle = base - ouvert, z0 = -Z + (i + (sens > 0 ? 1 : 0)) * large
      const haut3: Point = [-sens * Math.cos(angle), Math.sin(angle), 0]
      a.dans(repere([pivot[0] - haut3[0] * R, pivot[1] - haut3[1] * R, z0], [0, 0, -sens], haut3), () => {
        const c = Math.min(0.055, large * 0.12, R * 0.12), v = 0.035, g = 0.004, k = compter(large - 2 * c, 0.34, 1, 5), rangs = compter(R, 0.4, 1, 4)
        for (const x of [g + c / 2, large - g - c / 2]) a.barre("bois", [x, 0, v / 2], [x, R, v / 2], c, v, { teinte: peint })
        for (const y of [c / 2, R - c / 2]) a.barre("bois", [g + c, y, v / 2], [large - g - c, y, v / 2], c, v * 0.95, { teinte: peint })
        for (let q = 1; q < k; q++) { const x = c + (large - 2 * c) * q / k; a.barre("bois", [x, c, v / 2], [x, R - c, v / 2], 0.022, v * 0.8, { teinte: peint }) }
        for (let q = 0; q < k; q++) for (let w = 0; w < rangs; w++) {
          const xa = c + (large - 2 * c) * q / k, xb = c + (large - 2 * c) * (q + 1) / k, ya = c + (R - 2 * c) * w / rangs, yb = c + (R - 2 * c) * (w + 1) / rangs + 0.01
          vitre(a, [[xa, ya, v * 0.55 + 0.004], [xb, ya, v * 0.55 + 0.004], [xb, yb, v * 0.55], [xa, yb, v * 0.55]], [0.22, 0.22, 0.12, 0.12])
        }
      })
      if (ouvert) {
        const z = -Z + (i + 0.5) * large, x = pivot[0] - haut3[0] * (R - 0.05), y = pivot[1] - haut3[1] * (R - 0.05)
        a.barre("bois", [bord[0] - sens * 0.015, bas - 0.02, z], [x, y, z], 0.03, 0.02, { teinte: nuance(bois, 0.9), vers: [sens, 0, 0] })
      }
    }
  })
}
