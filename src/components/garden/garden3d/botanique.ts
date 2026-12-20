import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three"

const { PI, cos, sin, abs } = Math
const ANGLE_D_OR = PI * (3 - Math.sqrt(5))
const sol = new Vector3()
const haut = new Vector3(0, 1, 0)
const nervureClaire = new Color(0xcfdc95)
const axe = (y: number) => new Vector3(0, y, 0)
const direction = (a: number) => new Vector3(cos(a), 0, sin(a))
const rayon = (p: Vector3, a: number, r: number, y: number) =>
  p.clone().addScaledVector(direction(a), r).addScaledVector(haut, y)

type Limbe = "ovale" | "frise" | "chou" | "palme" | "ruban" | "decoupe"

/**
 * Un seul maillage indexé par modèle, partagé par tous les pieds du rang.
 * Les coordonnées des organes sont relatives au pied (Y vertical). La largeur
 * est ramenée à 1 à la fin, pour appliquer l'étalement en mètres à l'instance.
 */
export function plante(modele: string, adulte: boolean, detail: boolean): BufferGeometry {
  const positions: number[] = []
  const uv: number[] = []
  const couleurs: number[] = []
  const indices: number[] = []

  function sommet(p: Vector3, couleur: Color, lumiere: number, u = 0, v = 0) {
    if (detail) uv.push(u, v)
    positions.push(p.x, p.y, p.z)
    couleurs.push(couleur.r * lumiere, couleur.g * lumiere, couleur.b * lumiere)
  }

  // Relie les deux dernières coupes de la surface (fermées pour les volumes).
  function bande(n: number, ferme = false) {
    const debut = positions.length / 3 - 2 * n
    for (let i = 0; i < (ferme ? n : n - 1); i++) {
      const a = debut + i, b = debut + (i + 1) % n
      indices.push(a, b, a + n, a + n, b, b + n)
    }
  }

  function tige(base: Vector3, bout: Vector3, r: number, ton = 0x739139, pointe = 0.6) {
    const v = bout.clone().sub(base).normalize()
    const u = new Vector3().crossVectors(v, abs(v.y) > 0.9 ? direction(0) : haut).normalize()
    const w = new Vector3().crossVectors(v, u)
    const couleur = new Color(ton)
    const n = detail ? 5 : 3
    for (const p of [base, bout]) {
      const taille = p === base ? r : r * pointe
      for (let i = 0; i < n; i++) {
        const a = 2 * PI * i / n
        sommet(p.clone().addScaledVector(u, cos(a) * taille).addScaledVector(w, sin(a) * taille),
          couleur, p === base ? 0.56 : 1)
      }
    }
    bande(n, true)
  }

  /** Limbe incurvé. Le pli autour de la nervure suit l'inclinaison de la feuille. */
  function feuille(
    base: Vector3, angle: number, longueur: number, hauteur: number, arc: number,
    largeur: number, ton: number, forme: Limbe = "ovale",
  ) {
    const salade = forme === "frise" || forme === "chou"
    const palme = forme === "palme"
    const ruban = forme === "ruban"
    const decoupe = forme === "decoupe"
    const ample = salade || palme
    const rangs = detail ? (ample ? 11 : ruban ? 10 : decoupe ? 5 : 7) : (ample || ruban ? 4 : 3)
    const cols = detail ? (ample ? 8 : ruban || decoupe ? 2 : 4) : (ample || ruban ? 2 : 1)
    const d = direction(angle), cote = direction(angle + PI / 2)
    const couleur = new Color(ton).multiplyScalar(0.94 + 0.14 * sin(13 * angle))
    const phase = angle * 9.3
    const courbe = sin(phase) * largeur * 0.35

    for (let i = 0; i <= rangs; i++) {
      const t = salade ? 1 - (1 - i / rangs) ** 1.46 : i / rangs
      const pente = Math.atan2(hauteur + arc * (4 - 8 * t), longueur)
      const normale = haut.clone().multiplyScalar(cos(pente)).addScaledVector(d, -sin(pente))
      const centre = base.clone()
        .addScaledVector(d, longueur * t)
        .addScaledVector(haut, hauteur * t + arc * 4 * t * (1 - t))
        .addScaledVector(cote, courbe * t * t)
      const profil = ruban ? (1 - t ** 3) ** 0.7
        : sin(PI * (salade ? 0.88 * t ** 1.5 : t)) ** (ample ? 0.60 : 0.78)
      const lobe = decoupe ? 0.88 - 0.12 * cos(5 * PI * t)
        : palme ? 0.85 - 0.15 * cos(8 * PI * t) : 1
      const demiLargeur = largeur * (0.023 + profil * lobe) * (detail || salade ? 1 : 1.29)
      for (let j = 0; j <= cols; j++) {
        const u = 2 * j / cols - 1
        const s = ample && abs(u) === 0.25 ? u * 0.32 : u
        const bord = abs(s)
        const ondulation = sin(phase + 31 * t + s * 4) * (forme === "frise" ? 0.164 : 0.045)
        const pli = bord * (salade ? 0.25 : ruban ? 0.36 : 0.18)
          + s * 0.14 * sin(phase + 5 * t) + bord ** 2 * ondulation
        const p = centre.clone()
          .addScaledVector(cote, s * demiLargeur * (1 + bord * ondulation * 0.5))
          .addScaledVector(normale, pli * demiLargeur)
        if (salade || palme) {
          p.addScaledVector(d, -0.1 * longueur * bord * profil)
          if (salade) {
            const bout = hauteur * t ** 4
            const mouvement = sin(9 * s + phase + t * 5)
            p.addScaledVector(d, t ** 4 * longueur * (mouvement * 0.045 - 0.15 * s * s))
            p.addScaledVector(haut, bout * ((forme === "frise" ? 0.06 : 0.028) * mouvement - 0.13 * s * s))
          }
          p.addScaledVector(normale, largeur * 0.045 * sin(27 * t - bord * 5 + phase) * bord)
        }
        const nervure = s === 0 && detail && !decoupe
        const teinte = nervure ? couleur.clone().lerp(nervureClaire, (ample ? 0.72 : 0.19) * (1 - t)) : couleur
        // Du fût blanc au limbe bleuté, y compris sur les côtés du pli.
        const pigment = modele === "poireau" ? teinte.clone().lerp(nervureClaire, 0.72 * (1 - t) ** 6) : teinte
        sommet(p, pigment, (0.42 + 0.65 * Math.sqrt(t)) * (1 + 0.1 * cos(22 * t + 6 * bord)), ruban ? 0 : (1 + s) / 2, ruban ? 0 : t)
      }
      if (i) bande(cols + 1)
    }
  }

  /** Rotation d'un profil autour de l'axe du fruit. Les lobes marquent les côtes. */
  function fruit(centre: Vector3, r: number, h: number, ton: number, lobes = 0, effile = 0, inclinaison = haut) {
    const n = detail ? (lobes ? lobes * 4 : 13) : 5
    const anneaux = detail ? 7 : 3
    const couleur = new Color(ton)
    const u = new Vector3().crossVectors(inclinaison, abs(inclinaison.y) > 0.9 ? direction(0) : haut).normalize()
    const w = new Vector3().crossVectors(inclinaison, u)
    const bas = positions.length / 3
    sommet(centre.clone().addScaledVector(inclinaison, -h), couleur, 0.52, 1, 0)
    for (let i = 1; i < anneaux; i++) {
      const a = PI * i / anneaux
      const y = -cos(a)
      for (let j = 0; j < n; j++) {
        const b = 2 * PI * j / n
        const cote = lobes ? cos(lobes * b) : 0.23 * cos(5 * b + centre.y) * y ** 2
        const rayon = r * sin(a) ** (lobes ? 0.63 : 1) * (1 + effile * y) * (1 + 0.1 * cote)
        const p = centre.clone().addScaledVector(inclinaison, h * y)
          .addScaledVector(u, rayon * cos(b)).addScaledVector(w, rayon * sin(b))
        sommet(p, couleur, 0.82 + 0.27 * y + 0.1 * cote, 1, 0)
      }
      if (i > 1) bande(n, true)
    }
    const sommetFruit = positions.length / 3
    sommet(centre.clone().addScaledVector(inclinaison, h), couleur, 1.08, 1, 0)
    for (let j = 0; j < n; j++) {
      const suivant = (j + 1) % n
      indices.push(bas, bas + 1 + suivant, bas + 1 + j, sommetFruit, sommetFruit - n + j, sommetFruit - n + suivant)
    }
  }

  function etoile(p: Vector3, r: number, longueur: number, ton = 0x46651e) {
    if (!detail) return
    const couleur = new Color(ton)
    for (let j = 0; j < 5; j++) {
      const a = 2 * PI * j / 5
      const i = positions.length / 3
      sommet(p, couleur, 0.6)
      sommet(rayon(p, a + 0.38, r * 0.41, 0), couleur, 1)
      sommet(rayon(p, a - 0.38, r * 0.41, 0), couleur, 1)
      sommet(rayon(p, a, r * 0.9, -longueur), couleur, 0.8)
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    }
  }

  function rosette() {
    const chou = modele === "chou"
    const laitue = modele === "laitue"
    const betterave = modele === "betterave"
    const n = detail ? (chou || laitue ? 19 : 14) : 13
    if (chou && adulte) fruit(axe(0.245), 0.195, 0.19, 0x94b56e)
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const r = (0.5 - t ** 1.39 * 0.47) * (1 + 0.072 * sin(a * 2))
      const h = (betterave ? 0.193 : 0.055) + (betterave ? 0.63 : 0.404) * sin(t * PI * 0.69)
      const enroulement = (chou ? 0.129 : 0.076) * (1 - 2.45 * t)
      const base = rayon(sol, a, r * 0.3, h * 0.41)
      if (betterave) tige(sol, base, 0.018, 0xbc2349)
      const ton = chou ? (t < 0.55 ? 0x578358 : 0x8cac61)
        : laitue ? (t < 0.37 ? 0x619132 : t < 0.7 ? 0x8cb838 : 0xb7d64b)
        : betterave ? 0x427232 : 0x689439
      feuille(betterave ? base : sol, a, betterave ? r * 0.7 : r, betterave ? h * 0.59 : h,
        enroulement, (chou || laitue ? 0.289 : 0.15) * (1 - 0.58 * t),
        ton, chou ? "chou" : laitue ? "frise" : "ovale")
    }
  }

  function tomate() {
    const h = adulte ? 1.85 : 1.25
    tige(sol, axe(h), 0.019, 0x768c37, 0.23)
    const branches = detail ? 14 : 8
    for (let i = 0; i < branches; i++) {
      const t = i / branches, a = i * ANGLE_D_OR
      const depart = axe(h * (0.09 + 0.88 * t))
      const r = (0.36 + 0.035 * sin(6 * a)) * (1 - 0.59 * t ** 3)
      const bout = rayon(depart, a, r, 0.028 + 0.15 * t + 0.036 * sin(2 * a))
      tige(depart, bout, 0.009, 0x728734, 0.21)
      const ton = t < 0.6 ? 0x456920 : 0x638d2d
      const paires = detail ? 3 : 1
      for (let j = 0; j < paires; j++) {
        const base = depart.clone().lerp(bout, detail ? 0.32 + j * 0.26 : 0.62)
        for (const sens of [-1, 1]) {
          feuille(base, a + (1.29 - j * 0.13) * sens, r * (detail ? 0.54 : 0.69), -0.11 + 0.1 * t + 0.029 * sin(a * j + sens),
            0.015 + 0.02 * sin(a * sens), r * 0.204, ton, "decoupe")
        }
      }
      feuille(bout, a, r * 0.54, -0.1 + 0.13 * t, 0.04, r * 0.24, ton, "decoupe")
    }
    if (detail) {
      for (let j = 0; j < 3; j++) {
        feuille(axe(h), j * 2.09, 0.084, 0.098, 0.019, 0.037, 0x7f9e38, "decoupe")
      }
    }
    if (!adulte) return
    if (detail) {
      // Un bouquet encore en fleurs au-dessus des grappes mûres.
      const base = axe(1.47)
      const bouquet = rayon(base, 1.37, 0.21, 0.075)
      tige(base, bouquet, 0.007)
      for (let j = 0; j < 4; j++) {
        const p = rayon(bouquet, j * ANGLE_D_OR, 0.059, 0.017 * cos(j))
        tige(bouquet, p, 0.004)
        etoile(p, 0.035, -0.014, 0xffc808)
      }
    }
    for (let i = 0; i < 3; i++) {
      const a = 2.09 * i + 0.82
      const base = axe(0.55 + i * 0.34)
      const grappe = rayon(base, a, 0.312 - i * 0.029, 0.049)
      tige(base, grappe, 0.01)
      for (let j = 0; j < (detail ? 3 : 1); j++) {
        const r = 0.081 - j * 0.006 - i * 0.005
        const p = rayon(grappe, a + 2.09 * j, 0.091, -0.041 - j * 0.053)
        tige(grappe, p, 0.006)
        etoile(p, r, 0.032)
        const ton = i + j < 2 ? 0xdb3213 : i + j < 3 ? 0xea5d1b : 0xa2b340
        fruit(p.clone().addScaledVector(haut, -0.81 * r), r, r * 0.83, ton)
      }
    }
  }

  function allium() {
    const oignon = modele === "oignon"
    const base = oignon ? 0.13 : 0.43
    if (oignon && adulte) fruit(axe(0.055), 0.122, 0.088, 0xd4a960)
    tige(sol, axe(base + 0.13), oignon ? 0.036 : 0.054, 0xb5c48d)
    const n = 12
    for (let i = 0; i < n; i++) {
      const t = i / n
      const a = i * (oignon ? ANGLE_D_OR : PI + 0.108) + 0.44
      const r = 0.51 - t * 0.43
      const h = (oignon ? 0.55 : 0.32) + 1.14 * t + 0.09 * sin(5 * a)
      feuille(axe(base * (0.5 + t * 0.47)), a, r, h,
        (oignon ? 0.21 : 0.42) * (1 - 0.85 * t), oignon ? 0.023 : 0.064,
        i % 2 ? 0x528455 : 0x487864, "ruban")
    }
  }

  function graminee() {
    const mais = modele === "mais"
    const n = mais ? 1 : detail ? 8 : 4
    for (let i = 0; i < n; i++) {
      const a = i * ANGLE_D_OR
      const h = (mais ? 2.45 : 1.91) + 0.21 * sin(3 * a)
      const sommetTige = rayon(sol, a, mais ? 0 : 0.24 * (1 - i / n), h)
      const ton = mais ? 0x5b892b : adulte ? 0xa59c46 : 0x779535
      tige(sol, sommetTige, mais ? 0.022 : 0.009, ton)
      const feuilles = mais ? 13 : detail ? 6 : 3
      for (let j = 0; j < feuilles; j++) {
        const t = j / feuilles
        const base = sommetTige.clone().multiplyScalar(0.08 + 0.79 * t)
        feuille(base, a + PI * j + sin(j) * 0.38, (mais ? 0.53 : 0.27) * (1 - 0.6 * t ** 3),
          0.035 + t * 0.37 + 0.087 * cos(j * 2.71), 0.24 - t * 0.11 + 0.028 * sin(j * 6.9), mais ? 0.064 : 0.023, ton, "ruban")
      }
      if (!adulte) continue
      if (mais) {
        fruit(new Vector3(0.075, 1.15, 0), 0.063, 0.225, 0x8eae36, 0, -0.22, new Vector3(0.28, 0.96, 0))
        for (let j = 0; j < 5; j++) {
          tige(sommetTige, rayon(sommetTige, j * ANGLE_D_OR, j * 0.027, 0.23 - j * 0.024), 0.009, 0xb6a762)
        }
      } else {
        const epi = rayon(sommetTige, a, 0.016, 0.12)
        fruit(epi, 0.034, 0.14, 0xdbb859)
        if (detail) {
          for (let j = 0; j < 7; j++) {
            const grain = rayon(epi, j * ANGLE_D_OR, 0.02, (j - 3) * 0.029)
            tige(grain, rayon(grain, j * ANGLE_D_OR, 0.025, 0.13), 0.009, 0xdfbb6d, 0.06)
          }
        }
      }
    }
  }

  function fanes() {
    const n = detail ? 9 : 7
    for (let i = 0; i < n; i++) {
      const a = i * ANGLE_D_OR
      const bout = rayon(sol, a, (detail ? 0.49 : 0.443) - 0.4 * i / n, 0.6 + 0.69 * i / n + 0.14 * sin(a * 2))
      tige(sol, bout, 0.014, 0x73a032, 0.28)
      if (detail) feuille(bout, a, 0.043, 0.064, 0.006, 0.019, 0x7d9835, "decoupe")
      const paires = detail ? 7 : 3
      for (let j = 0; j < paires; j++) {
        const t = j / paires
        const base = bout.clone().multiplyScalar(0.35 + t * 0.61)
        for (const sens of [-1, 1]) {
          feuille(base, a + sens * (1.35 - t * 0.46 + 0.18 * cos(j * 5 + a)), 0.17 - t * 0.1,
            0.11 + 0.032 * sin(a + j), 0.024, 0.053 - t * 0.025,
            i % 2 ? 0x537d24 : 0x6a9735, "decoupe")
        }
      }
    }
  }

  function cucurbitacee() {
    const courge = modele === "courge"
    const melon = modele === "melon" || modele === "pasteque"
    const n = detail ? 13 : 10
    for (let i = 0; i < n; i++) {
      const t = i / n
      const a = i * ANGLE_D_OR
      const base = rayon(sol, a, 0.31 - 0.26 * t, 0.13 + 0.34 * t + 0.035 * sin(6 * a))
      tige(sol, base, 0.013, 0x7d9835)
      feuille(base, a, 0.24 - t * 0.07, 0.19 * t - 0.086, 0.045, 0.169 - 0.04 * t,
        i % 2 ? 0x497132 : 0x597c3c, "palme")
    }
    if (!adulte) return
    const nFruits = detail ? 3 : 1
    for (let i = 0; i < nFruits; i++) {
      const a = 1.17 + i * 2.3
      if (melon) {
        const p = rayon(sol, a, 0.32, 0.088)
        fruit(p, 0.105, 0.09, modele === "melon" ? 0xb5aa6d : 0x527535)
        tige(sol, p, 0.009)
      } else if (courge) {
        const p = rayon(sol, a, 0.35, 0.087)
        fruit(p, 0.107, 0.087, 0xde7819, 8)
        const pedoncule = rayon(p, a, -0.043, 0.106)
        tige(p, pedoncule, 0.019, 0x807239)
        tige(sol, pedoncule, 0.011, 0x7d9835)
      } else {
        const p = rayon(sol, a, 0.158, 0.084)
        fruit(p, 0.04, 0.159, 0x33551c, 0, 0.19, rayon(sol, a, 1, 0.15).normalize())
        tige(rayon(p, a, 0.148, 0.018), rayon(p, a, 0.181, 0.032), 0.019, 0xfcb213)
      }
    }
  }

  function fraisier() {
    const n = detail ? 11 : 7
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const base = rayon(sol, a, 0.3 - 0.26 * t, 0.17 + t * 0.29)
      tige(sol, base, 0.008)
      for (const sens of [-1, 0, 1]) {
        feuille(base, a + sens * 1.21, 0.195, 0.11 * t - 0.065, 0.038, 0.078, 0x487726)
      }
    }
    if (!adulte) return
    for (let j = 0; j < (detail ? 5 : 2); j++) {
      const a = ANGLE_D_OR * j + 1
      const base = rayon(sol, a, 0.2, 0.22)
      const p = rayon(sol, a, 0.39 + 0.047 * sin(a), 0.12 + 0.035 * cos(a))
      tige(sol, base, 0.006)
      tige(base, p, 0.005)
      fruit(p.clone().addScaledVector(haut, -0.044), 0.046, 0.053, 0xcd2015, 0, 0.36)
      etoile(p, 0.045, 0.012)
    }
  }

  function buisson() {
    const poivron = modele === "poivron", aubergine = modele === "aubergine"
    const haricot = modele === "haricot"
    const h = poivron || aubergine ? 1.35 : 0.96
    const ton = aubergine ? 0x745a5e : 0x749636
    const feuilles = aubergine ? 0x526d3e : haricot ? 0x62912f : poivron ? 0x42711d : 0x69972d
    tige(sol, axe(h), 0.018, ton, 0.29)
    const n = 8
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const base = axe(h * (0.12 + 0.64 * t))
      const bout = rayon(base, a, 0.29 - t * 0.14, h * (0.31 + 0.043 * sin(2 * a)))
      tige(base, bout, 0.011, ton)
      for (const j of detail ? [0.63, 1] : [1]) {
        const pied = base.clone().lerp(bout, j)
        const nb = haricot ? 3 : 2
        for (let k = 0; k < nb; k++) {
          const angle = a + (k === 2 ? 0 : k ? 1 : -1) * (j === 1 ? 0.94 : 1.55)
          const inclinaison = -0.13 + t * 0.15 + 0.058 * sin(1.7 * angle)
          feuille(pied, angle, aubergine ? 0.34 : 0.24, inclinaison,
            0.067, poivron ? 0.075 : 0.113, feuilles)
        }
      }
      if (!adulte || i >= (detail ? 4 : 2)) continue
      const p = rayon(bout, a, 0.038, -0.09)
      if (haricot) {
        const fin = rayon(p, a, 0.075, -0.27)
        tige(bout, p, 0.01)
        const milieu = rayon(p, a, 0.074, -0.135)
        tige(p, milieu, 0.017, 0x86a637, 1.3)
        tige(milieu, fin, 0.022, 0x86a637, 0.19)
      } else if (poivron || aubergine) {
        const longueur = poivron ? 0.105 : 0.17
        tige(bout, p, 0.012)
        fruit(p.clone().addScaledVector(haut, -longueur), 0.084, longueur,
          aubergine ? 0x472441 : i % 2 ? 0xc12d16 : 0x678524, poivron ? 4 : 0, aubergine ? -0.41 : 0.23)
        etoile(p, 0.072, aubergine ? 0.075 : 0.027)
      }
    }
  }

  switch (modele) {
    case "poireau":
    case "oignon": allium(); break
    case "mais":
    case "ble": graminee(); break
    case "carotte": fanes(); break
    case "concombre":
    case "melon":
    case "pasteque":
    case "courge":
    case "courgette": cucurbitacee(); break
    case "fraise": fraisier(); break
    case "basilic":
    case "haricot":
    case "aubergine":
    case "poivron": buisson(); break
    case "tomate": tomate(); break
    default: rosette()
  }

  const geo = new BufferGeometry()
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3))
  geo.setAttribute("color", new Float32BufferAttribute(couleurs, 3))
  if (detail) geo.setAttribute("uv", new Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  const taille = box.getSize(new Vector3())
  const echelle = 1 / Math.max(taille.x, taille.z)
  geo.translate(0, -box.min.y, 0)
  geo.scale(echelle, echelle, echelle)
  geo.computeVertexNormals()
  return geo
}
