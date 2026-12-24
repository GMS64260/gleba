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

function etape(age: number, debut: number, fin: number) {
  const t = Math.max(0, Math.min(1, (age - debut) / (fin - debut)))
  return t * t * (3 - 2 * t)
}

function degrade(depart: number, arrivee: number, t: number) {
  return new Color(depart).lerp(new Color(arrivee), t).getHex()
}

type Limbe = "ovale" | "frise" | "chou" | "palme" | "ruban" | "decoupe"

/**
 * Un seul maillage indexé par modèle, partagé par tous les pieds du rang.
 * Les coordonnées des organes sont relatives au pied (Y vertical). La largeur
 * est ramenée à 1 à la fin, pour appliquer l'étalement en mètres à l'instance.
 */
export function plante(modele: string, croissance: number, detail: boolean, fructification = true): BufferGeometry {
  const stade = (debut: number, fin: number) => etape(croissance, debut, fin)
  // Les feuilles basses se déploient avant le sommet. Chaque nouvel
  // organe garde sa position et sa direction d'un jour à l'autre.
  const pousse = (rang: number) => stade(0.085 + rang * 0.61, 0.205 + rang * 0.68)
  const adulte = stade(0.15, 0.76)
  // Les premiers entre-nœuds s'allongent avant la sortie des feuilles hautes.
  const noeud = (rang: number) => Math.min(1, rang / (0.25 + 0.75 * stade(0.05, 0.73)))
  let niveau = 0
  const positions: number[] = []
  const uv: number[] = []
  const couleurs: number[] = []
  const indices: number[] = []

  function sommet(p: Vector3, couleur: Color, lumiere: number, u = 0, v = 0) {
    if (detail) uv.push(u, v)
    positions.push(p.x, p.y + niveau, p.z)
    couleurs.push(Math.min(1, couleur.r * lumiere), Math.min(1, couleur.g * lumiere), Math.min(1, couleur.b * lumiere))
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

  // Six tronçons sur la nervure et deux fois plus de points en bordure.
  // Les dents avancent vers la pointe, avec des sinus décalés de chaque côté.
  function foliole(base: Vector3, angle: number, longueur: number, hauteur: number, arc: number, largeur: number, ton: number) {
    const phase = angle * 9.3 + base.x * 17 - base.z * 13
    const directionFeuille = angle + 0.145 * sin(phase)
    const d = direction(directionFeuille), cote = direction(directionFeuille + PI / 2)
    const couleur = new Color(ton).lerp(new Color(0x325d32), 0.14 + 0.1 * sin(phase)).lerp(new Color(0x9bc946), 0.25 * (1 - adulte))
      .multiplyScalar(0.94 + 0.18 * cos(phase * 2.3))
    const longueurReelle = longueur * (0.99 + 0.14 * sin(1.7 * phase))
    const milieu = positions.length / 3

    function point(t: number, s: number, dent = false) {
      const relief = sin(PI * t)
      const bord = s !== 0
      const profil = relief ** 0.7 * (1.1 - 0.34 * t)
      const lobe = dent ? 1 + 0.12 * cos(phase + 22 * t + s) : 0.75 + 0.12 * sin(16 * t + s * phase)
      const envergure = largeur * (0.012 + profil * lobe)
      const pli = 0.17 + 0.27 * s * sin(phase + 4.5 * t) + 0.11 * cos(phase + s * 17 * t)
      const p = base.clone()
        .addScaledVector(d, longueurReelle * t)
        .addScaledVector(cote, s * envergure + largeur * (0.37 * sin(phase) * t * t + 0.09 * relief))
        .addScaledVector(haut, hauteur * t + (arc + largeur * sin(phase) * 0.14) * relief + (bord ? pli * envergure : 0))
      const lumiere = (0.48 + 0.56 * Math.sqrt(t)) * (bord ? 0.91 + 0.14 * sin(phase + s * 11 * t) : 1.14)
      sommet(p, couleur, lumiere, (1 + s) / 2, t)
    }

    for (let i = 0; i <= 6; i++) point(i / 6, 0)
    for (const sens of [-1, 1]) {
      const debut = positions.length / 3
      point(0, sens)
      for (let i = 0; i < 6; i++) {
        const a = milieu + i, b = debut + i * 2
        const avance = 0.61 + 0.15 * sin(phase + i * 2.7 + sens)
        point((i + avance) / 6, sens, true)
        point((i + 1) / 6, sens)
        if (sens > 0) indices.push(a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2)
        else indices.push(a, b + 1, b, a, a + 1, b + 1, a + 1, b + 2, b + 1)
      }
    }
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
    if (detail && decoupe && modele === "tomate") return foliole(base, angle, longueur, hauteur, arc, largeur, ton)
    const blette = detail && modele === "blette" && salade
    const ample = salade || palme
    const rangs = blette ? 17 : detail ? (ample ? 11 : ruban ? 10 : decoupe ? 5 : 7) : (ample || ruban ? 4 : 3)
    const cols = detail ? (ample ? 8 : ruban || decoupe ? 2 : 4) : (ample || ruban ? 2 : 1)
    const d = direction(angle), cote = direction(angle + PI / 2)
    const couleur = new Color(ton).lerp(new Color(0x9bc946), 0.31 * (1 - adulte)).multiplyScalar(0.94 + 0.14 * sin(13 * angle))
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
      if (blette) {
        centre.addScaledVector(cote, sin(phase) * largeur * 0.39 * sin(PI * t))
        centre.addScaledVector(d, longueur * (0.086 - 0.23 * cos(phase)) * sin(PI * t))
      }
      const profil = ruban ? (1 - t ** 3) ** 0.7
        : sin(PI * (salade ? 0.88 * t ** 1.5 : t)) ** (ample ? 0.60 : 0.78)
      const lobe = decoupe ? 0.88 - 0.12 * cos(5 * PI * t)
        : palme ? 0.82 - 0.18 * cos(8 * PI * t) : 1
      const demiLargeur = largeur * (0.023 + profil * lobe) * (detail || salade ? 1 : 1.29)
      for (let j = 0; j <= cols; j++) {
        const u = 2 * j / cols - 1
        const s = ample && abs(u) === 0.25 ? u * (blette ? 0.61 - 0.42 * t : 0.32) : u
        const bord = abs(s)
        const ondulation = sin(phase + 31 * t + s * 4) * (forme === "frise" ? 0.164 : 0.045)
        const pli = bord * (salade ? 0.25 : ruban ? 0.36 : 0.18)
          + s * 0.14 * sin(phase + 5 * t) + bord ** 2 * ondulation
        const p = centre.clone()
          .addScaledVector(cote, s * demiLargeur * (1 + bord * ondulation * 0.5))
          .addScaledVector(normale, pli * demiLargeur)
        if (salade || palme) {
          p.addScaledVector(d, -0.1 * longueur * bord * profil)
          if (blette) {
            // Le bord dépasse la nervure, se gonfle puis retombe de chaque côté.
            p.addScaledVector(normale, sin(phase + 24 * t - bord * 4) * bord * demiLargeur * 0.13)
          }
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
        const pigment = modele === "blette" && nervure ? new Color(0xe9eccb).lerp(teinte, t ** 2)
          : modele === "poireau" ? teinte.clone().lerp(nervureClaire, 0.72 * (1 - t) ** 6) : teinte
        sommet(p, pigment, (0.42 + 0.65 * Math.sqrt(t)) * (1 + 0.1 * cos(22 * t + 6 * bord)), ruban ? 0 : (1 + s) / 2, ruban ? 0 : t)
      }
      if (i) bande(cols + 1)
    }
  }

  /** Rotation d'un profil autour de l'axe du fruit. Les lobes marquent les côtes. */
  function fruit(centre: Vector3, r: number, h: number, ton: number, lobes = 0, effile = 0, inclinaison = haut) {
    const n = detail ? (lobes ? lobes * 4 : modele === "pasteque" ? 32 : 13) : 5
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
        const rayure = modele === "pasteque" ? 0.24 * sin(b * 8 + y * 1.7) : 0
        sommet(p, couleur, 0.82 + 0.27 * y + 0.1 * cote + rayure, 1, 0)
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
    if (!detail && ton === 0x46651e) return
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

  // Les cotylédons s’ouvrent avant les premières feuilles et se résorbent
  // quand le limbe adulte occupe la place. Les monocotylédones lèvent en lame.
  function levee() {
    const monocot = ["mais", "ble", "poireau", "oignon"].includes(modele)
    const reste = 1 - stade(0.13, 0.36)
    const ouvert = stade(0.025, 0.125)
    if (!reste) return
    if (monocot) {
      const oignon = modele === "oignon"
      const arc = oignon ? 0.4 * (1 - ouvert) : 0.095
      feuille(sol, 0.72, (0.279 + ouvert * 0.16) * reste,
        (oignon ? 0.16 + ouvert * 0.38 : 0.575 - ouvert * 0.16) * reste,
        arc * reste, (modele === "mais" ? 0.09 : 0.038) * reste, 0x7d9e36, "ruban")
      return
    }
    if (modele === "pomme-de-terre") {
      // Un plant issu d'un tubercule émet de petites feuilles repliées.
      const germe = axe(0.29 * reste)
      tige(sol, germe, 0.035 * reste, 0x84613d)
      for (let i = 0; i < 4; i++) {
        const k = reste * (1 - 0.14 * i)
        feuille(germe, i * ANGLE_D_OR, (0.17 + ouvert * 0.18) * k,
          (0.28 - 0.16 * ouvert) * k, 0.047 * k, 0.099 * k, 0x7d9835)
      }
      return
    }
    const large = ["courge", "courgette", "concombre", "melon", "pasteque", "haricot"].includes(modele)
    const fin = modele === "carotte" || modele === "tomate" || modele === "betterave"
    const base = axe(0.26 * reste)
    const ton = modele === "betterave" ? 0xb44962 : 0xa2b65b
    tige(sol, base, 0.022 * reste, ton)
    for (const sens of [0, PI]) {
      feuille(base, 0.27 + sens, (0.243 + 0.18 * ouvert) * reste,
        (0.31 - 0.37 * ouvert) * reste, 0.063 * reste,
        (large ? 0.15 : fin ? 0.065 : 0.103) * reste, degrade(0x97be4a, 0x99a747, 1 - reste))
    }
    // Le premier bourgeon se déploie entre les deux cotylédons.
    const coeur = 0.18 * reste * ouvert
    if (coeur > 0.005) {
      for (const sens of [0, PI]) {
        feuille(base, 1.83 + sens, coeur * 0.42, coeur, 0.01, coeur * 0.23, 0x92b843)
      }
    }
    niveau = base.y
  }

  /**
   * Horloge propre à chaque bouton. Le pédoncule est déjà formé à la
   * floraison. Les pétales tombent autour du jeune fruit qui reste attaché.
   */
  function floraison(p: Vector3, debut: number, taille: number, ton: number) {
    const ouverture = stade(debut, debut + 0.09)
    const corolle = ouverture * (1 - stade(debut + 0.11, debut + 0.18))
    const r = taille * corolle
    if (r > 0.002) {
      if (detail) {
        const couleur = new Color(ton)
        const coeur = new Color(0xf6ac1b)
        const n = modele === "fraise" ? 6 : 5
        for (let j = 0; j < n; j++) {
          const a = j * 2 * PI / n + p.x * 11
          const i = positions.length / 3
          const longueur = r * (0.28 + ouverture * 0.74)
          const pli = r * (1.13 - 0.92 * ouverture)
          sommet(p, coeur, 0.91)
          for (const sens of [1, -1]) {
            sommet(rayon(p, a + sens * 0.51, longueur * 0.63, pli * 0.73), couleur, 0.88)
            sommet(rayon(p, a + sens * 0.24, longueur, pli), couleur, 1)
          }
          indices.push(i, i + 1, i + 3, i + 1, i + 2, i + 3, i + 3, i + 2, i + 4)
        }
        tige(p, p.clone().addScaledVector(haut, 0.32 * r), 0.24 * r, 0xffc419, 0.85)
      } else {
        etoile(p, r, -0.5 * r, ton)
      }
    }
    return stade(debut + 0.105, debut + 0.375)
  }

  /** Côte charnue de la blette, élargie à la base et creusée en gouttière. */
  function coteBlette(bout: Vector3, angle: number, taille: number) {
    const d = direction(angle), cote = direction(angle + PI / 2)
    const normale = haut.clone().multiplyScalar(bout.dot(d)).addScaledVector(d, -bout.y).normalize()
    const couleur = new Color(0xe9eccb)
    const largeur = 0.044 * taille
    for (let i = 0; i <= 6; i++) {
      const t = i / 6
      const courbe = sin(PI * t) * taille
      const centre = bout.clone().multiplyScalar(t)
        .addScaledVector(normale, courbe * (0.026 + 0.012 * cos(angle)))
        .addScaledVector(cote, courbe * 0.026 * sin(3 * angle))
      for (let j = 0; j < 8; j++) {
        const a = j * PI / 4
        const p = centre.clone()
          .addScaledVector(cote, cos(a) * largeur * (1 - 0.63 * t))
          .addScaledVector(normale, (0.35 * sin(a) + 0.2 * cos(a) ** 2) * largeur * (1 - 0.46 * t))
        sommet(p, couleur, 0.57 + 0.31 * t + 0.11 * cos(2 * a))
      }
      if (i) bande(8, true)
    }
  }

  function rosette() {
    const chou = modele === "chou"
    const laitue = modele === "laitue"
    const blette = modele === "blette"
    const epinard = modele === "epinard"
    const betterave = modele === "betterave" || blette
    const n = detail ? (chou || laitue ? 19 : 14) : 13
    const pomme = stade(0.38, 0.98)
    if (chou && pomme > 0.01) fruit(axe(0.245 * pomme), 0.195 * pomme, 0.19 * pomme, 0x94b56e)
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const k = pousse(t)
      if (k < 0.015) break
      const r = k * (0.5 - t ** 1.39 * (0.27 + 0.2 * pomme)) * (1 + 0.072 * sin(a * 2))
      const h = k * ((betterave ? 0.193 : 0.055) + (betterave ? 0.63 : 0.404) * sin(t * PI * 0.69)
        + 0.18 * (1 - adulte) + (1 - k) * 0.23)
      const enroulement = k * (chou ? 0.129 : 0.076) * (1 - 2.45 * t) * (0.46 + 0.54 * pomme)
      const base = rayon(sol, a, r * 0.3, h * (blette ? 0.49 : 0.41))
      if (blette && detail) coteBlette(base, a, k)
      else if (betterave) tige(sol, base, (blette ? 0.033 : 0.018) * k, blette ? 0xe9eccb : 0xbc2349)
      const ton = chou ? (t < 0.55 ? 0x578358 : 0x8cac61)
        : laitue ? (t < 0.37 ? 0x619132 : t < 0.7 ? 0x8cb838 : 0xb7d64b)
        : blette ? 0x548039 : epinard ? 0x477333 : betterave ? 0x568040 : 0x689439
      feuille(betterave ? base : sol, a, betterave ? r * 0.7 : r, blette ? h * 0.89 : betterave ? h * 0.59 : epinard ? h * 0.78 : h,
        enroulement, (chou || laitue ? 0.289 : 0.15) * (1 - 0.58 * t) * k * (0.57 + 0.43 * adulte),
        ton, chou ? "chou" : laitue || blette ? "frise" : "ovale")
    }
  }

  function tomate() {
    const h = 0.11 + 1.74 * stade(0.065, 0.91)
    tige(sol, axe(h), 0.012 + 0.007 * adulte, 0x768c37, 0.23)
    const branches = detail ? 14 : 8
    for (let i = 0; i < branches; i++) {
      const t = i / branches, a = i * ANGLE_D_OR
      const k = pousse(t)
      if (k < 0.015) break
      const depart = axe(h * (0.09 + 0.88 * noeud(t)))
      const r = k * (0.36 + 0.035 * sin(6 * a)) * (1 - 0.59 * t ** 3)
      const bout = rayon(depart, a, r, k * (0.028 + 0.15 * t + 0.036 * sin(2 * a) + 0.17 * (1 - adulte)))
      tige(depart, bout, 0.009 * k, 0x728734, 0.21)
      const ton = t < 0.6 ? degrade(0x456920, 0x8e852c, stade(0.86, 1) * (1 - 1.5 * t)) : 0x638d2d
      const paires = detail ? 3 : 1
      for (let j = 0; j < paires; j++) {
        const f = etape(k, 0.18 + j * 0.17, 0.55 + j * 0.18)
        if (f < 0.015) break
        const base = depart.clone().lerp(bout, detail ? 0.32 + j * 0.26 : 0.62)
        for (const sens of [-1, 1]) {
          feuille(base, a + (1.29 - j * 0.13) * sens, r * (detail ? 0.54 : 0.69) * f,
            k * f * (-0.11 * adulte + 0.1 * t + 0.029 * sin(a * j + sens)),
            k * f * (0.015 + 0.02 * sin(a * sens)), r * (detail ? 0.178 : 0.204) * f, ton, "decoupe")
        }
      }
      feuille(bout, a, r * 0.54, k * (-0.1 * adulte + 0.13 * t), 0.04 * k, r * (detail ? 0.21 : 0.24), ton, "decoupe")
    }
    if (detail) {
      for (let j = 0; j < 3; j++) {
        feuille(axe(h), j * 2.09, 0.084, 0.098, 0.019, 0.037, 0x7f9e38, "decoupe")
      }
    }
    if (!fructification) return
    // Les bouquets du bas sont déjà rouges quand le sommet fleurit.
    for (let i = 0; i < 4; i++) {
      const debut = 0.39 + 0.139 * i
      const croissanceGrappe = stade(debut - 0.062, debut + 0.06)
      if (croissanceGrappe < 0.01) break
      const a = 2.09 * i + 0.82
      const base = axe(h * (0.3 + i * 0.18))
      const grappe = rayon(base, a, (0.312 - i * 0.029) * croissanceGrappe, 0.049 * croissanceGrappe)
      tige(base, grappe, 0.01 * croissanceGrappe)
      for (let j = 0; j < (detail ? 3 : 1); j++) {
        const date = debut + j * 0.042
        const t = stade(date - 0.04, date + 0.07)
        if (t < 0.01) break
        const p = rayon(grappe, a + 2.09 * j, 0.091 * t, (-0.041 - j * 0.053) * t)
        tige(grappe, p, 0.006 * t)
        const k = floraison(p, date, 0.058, 0xffdb21)
        if (k < 0.01) continue
        const r = (0.081 - j * 0.006 - i * 0.005) * k
        etoile(p, r, 0.4 * r)
        const orange = degrade(0x93af37, 0xeb8818, stade(date + 0.31, date + 0.41))
        const ton = degrade(orange, 0xd8250d, stade(date + 0.39, date + 0.49))
        fruit(p.clone().addScaledVector(haut, -0.81 * r), r, r * 0.83, ton)
      }
    }
  }

  function allium() {
    const oignon = modele === "oignon"
    const base = (oignon ? 0.13 : 0.43) * (0.25 + 0.75 * adulte)
    const bulbe = stade(0.42, 0.95)
    if (oignon && bulbe > 0.01) {
      fruit(axe(0.055 * bulbe), 0.122 * bulbe, 0.088 * bulbe, degrade(0xbfc990, 0xd4a960, bulbe))
    }
    tige(sol, axe(base + 0.13), (oignon ? 0.036 : 0.054) * (0.4 + 0.6 * adulte), 0xb5c48d)
    const n = 12
    for (let i = 0; i < n; i++) {
      const t = i / n
      const k = pousse(t)
      if (k < 0.015) break
      const a = i * (oignon ? ANGLE_D_OR : PI + 0.108) + 0.44
      const r = (0.51 - t * 0.43) * k
      const fane = oignon ? stade(0.78 + 0.18 * t, 1 + 0.17 * t) : 0
      const h = (oignon ? 0.55 : 0.32) + 1.14 * t + 0.09 * sin(5 * a)
      const ton = degrade(i % 2 ? 0x528455 : 0x487864, 0xc3a359, fane * (1 - t))
      feuille(axe(base * (0.5 + t * 0.47)), a, r, k * (h + 0.25 * (1 - adulte) - 0.49 * fane),
        k * (oignon ? 0.21 : 0.42) * (1 - 0.85 * t), k * (oignon ? 0.023 : 0.064), ton, "ruban")
    }
  }

  function graminee() {
    const mais = modele === "mais"
    const n = mais ? 1 : detail ? 8 : 4
    for (let i = 0; i < n; i++) {
      const a = i * ANGLE_D_OR
      const k = pousse(i / n * 0.59)
      if (k < 0.01) break
      const h = k * (0.58 + ((mais ? 1.87 : 1.33) + 0.21 * sin(3 * a)) * stade(0.17, 0.75))
      const sommetTige = rayon(sol, a, mais ? 0 : k * 0.24 * (1 - i / n), h)
      const maturite = stade(0.63 + i * 0.012, 0.98)
      const ton = mais ? 0x5b892b : degrade(0x779535, 0xb19c47, maturite)
      tige(sol, sommetTige, (mais ? 0.022 : 0.009) * k, ton)
      if (mais && croissance < 0.65) {
        const coeur = k * (1 - stade(0.47, 0.65))
        if (coeur > 0.01) {
          feuille(sommetTige, 1.24, 0.098 * coeur, 0.29 * coeur, 0.039 * coeur,
            0.054 * coeur, 0x86a73d, "ruban")
        }
      }
      const feuilles = mais ? 13 : detail ? 6 : 3
      for (let j = 0; j < feuilles; j++) {
        const t = j / feuilles
        const f = k * pousse(t)
        if (f < 0.01) break
        const base = sommetTige.clone().multiplyScalar(0.08 + 0.79 * noeud(t))
        feuille(base, a + PI * j + sin(j) * 0.38, f * (mais ? 0.53 : 0.27) * (1 - 0.6 * t ** 3),
          f * (0.035 + t * 0.37 + 0.087 * cos(j * 2.71) + 0.19 * (1 - adulte)),
          f * (0.24 - t * 0.11 + 0.028 * sin(j * 6.9)), f * (mais ? 0.064 : 0.023),
          mais ? degrade(ton, 0xbca058, (1 - t) ** 2 * maturite) : ton, "ruban")
      }
      if (!fructification) continue
      const floraison = stade(0.49 + i * 0.012, 0.71 + i * 0.012)
      if (floraison < 0.01) continue
      if (mais) {
        const grain = stade(0.58, 0.96)
        if (grain > 0.01) {
          const base = axe(h * 0.39)
          const inclinaison = new Vector3(0.28, 0.96, 0)
          const centre = base.clone().addScaledVector(inclinaison, 0.23 * grain)
          fruit(centre, 0.063 * grain, 0.225 * grain, degrade(0x8eae36, 0xaaa346, grain), 0, -0.22, inclinaison)
          if (detail) {
            const pointe = centre.clone().addScaledVector(inclinaison, 0.2 * grain)
            for (let j = 0; j < 8; j++) {
              tige(pointe, rayon(pointe, j * ANGLE_D_OR, 0.03 * grain, grain * (0.1 + 0.03 * sin(j))),
                0.004 * grain, degrade(0xf4ca70, 0x874329, grain))
            }
          }
        }
        for (let j = 0; j < 5; j++) {
          tige(sommetTige, rayon(sommetTige, j * ANGLE_D_OR, j * 0.027 * floraison, (0.23 - j * 0.024) * floraison),
            0.009 * floraison, 0xb6a762)
        }
      } else {
        const epi = rayon(sommetTige, a, 0.016 * floraison, 0.12 * floraison)
        fruit(epi, 0.034 * floraison, 0.14 * floraison, degrade(0x9cad52, 0xdbb859, maturite))
        if (detail) {
          for (let j = 0; j < 7; j++) {
            const grain = rayon(epi, j * ANGLE_D_OR, 0.02 * floraison, (j - 3) * 0.029 * floraison)
            tige(grain, rayon(grain, j * ANGLE_D_OR, 0.025 * floraison, 0.13 * floraison),
              0.009 * floraison, 0xdfbb6d, 0.06)
          }
        }
      }
    }
  }

  function fanes() {
    const n = detail ? 9 : 7
    for (let i = 0; i < n; i++) {
      const k = pousse(i / n)
      if (k < 0.015) break
      const a = i * ANGLE_D_OR
      const bout = rayon(sol, a, k * ((detail ? 0.49 : 0.443) - 0.4 * i / n),
        k * (0.6 + 0.69 * i / n + 0.14 * sin(a * 2)))
      tige(sol, bout, 0.014 * k, 0x73a032, 0.28)
      if (detail) feuille(bout, a, 0.043 * k, 0.064 * k, 0.006 * k, 0.019 * k, 0x7d9835, "decoupe")
      const paires = detail ? 7 : 3
      for (let j = 0; j < paires; j++) {
        const t = j / paires
        const f = k * etape(k, 0.34 * t, 0.5 + 0.48 * t)
        if (f < 0.01) break
        const base = bout.clone().multiplyScalar(0.35 + t * 0.61)
        for (const sens of [-1, 1]) {
          feuille(base, a + sens * (1.35 - t * 0.46 + 0.18 * cos(j * 5 + a)), f * (0.17 - t * 0.1),
            f * (0.11 + 0.032 * sin(a + j)), 0.024 * f, f * (0.053 - t * 0.025),
            i % 2 ? 0x537d24 : 0x6a9735, "decoupe")
        }
      }
    }
  }

  function cucurbitacee() {
    const courge = modele === "courge"
    const melon = modele === "melon" || modele === "pasteque"
    const concombre = modele === "concombre"
    const n = detail ? 13 : 10
    for (let i = 0; i < n; i++) {
      const t = i / n
      const k = pousse(t)
      if (k < 0.015) break
      const a = i * ANGLE_D_OR
      const base = rayon(sol, a, k * (0.31 - 0.26 * t), k * (0.13 + 0.34 * t + 0.035 * sin(6 * a)))
      tige(sol, base, 0.013 * k, 0x7d9835)
      feuille(base, a, k * (0.24 - t * 0.07), k * (0.19 * t + 0.065 - 0.151 * adulte), 0.045 * k,
        k * (0.169 - 0.04 * t), i % 2 ? 0x618b40 : 0x709448, "palme")
      if (detail && (concombre || melon) && i % 3 === 1) {
        // Vrille en hélice au niveau du pétiole, sans support inventé.
        let p = base
        for (let j = 1; j <= 13; j++) {
          const q = rayon(rayon(base, a, k * j * 0.006, k * j * 0.004), j * 0.9, k * 0.014, 0)
          tige(p, q, k * 0.002, 0x8b9b42, 1)
          p = q
        }
      }
    }
    if (!fructification) return
    const nFruits = detail ? 4 : 2
    for (let i = 0; i < nFruits; i++) {
      const date = 0.385 + i * 0.132
      const u = stade(date - 0.064, date + 0.042)
      if (u < 0.01) break
      const a = 1.17 + i * 2.3
      const pedoncule = rayon(sol, a, (melon || courge ? 0.32 : 0.118) * u, 0.15 * u + 0.07 * u * (1 - stade(date + 0.06, date + 0.105)))
      const k = floraison(pedoncule, date, concombre ? 0.048 : 0.083, 0xffb400)
      if (k < 0.01) {
        tige(sol, pedoncule, 0.009 * u)
        continue
      }
      const mature = stade(date + 0.26, date + 0.48)
      if (melon || courge) {
        const r = (courge ? 0.107 : 0.104) * k
        const h = 0.089 * k
        const p = rayon(sol, a, 0.32 + r * 0.31, h + 0.15 * (1 - k) ** 3)
        const ton = courge ? 0xde7819 : modele === "melon" ? 0xb5aa6d : 0x527535
        fruit(p, r, h, degrade(0x638439, ton, mature), courge ? 8 : 0)
        pedoncule.lerp(rayon(p, a, -r * 0.28, h), k)
        tige(p, pedoncule, 0.014 * k, 0x807239)
      } else {
        const h = (concombre ? 0.143 : 0.159) * k
        const rayonFruit = (concombre ? 0.029 : 0.041) * k
        const p = rayon(sol, a, 0.117 + h * 0.42, 0.15 - k * 0.084)
        const orientation = rayon(sol, a, 1, 0.15).normalize()
        fruit(p, rayonFruit, h, degrade(0x7a9325, concombre ? 0x455b20 : 0x33551c, k), 0, 0.19, orientation)
        pedoncule.lerp(p.clone().addScaledVector(orientation, -h), k)
        tige(p, pedoncule, 0.009, 0x718433)
        const bout = p.clone().addScaledVector(orientation, h)
        tige(bout, rayon(bout, a, 0.022 * k, 0.013 * k), 0.009 * k, 0xd2912b)
      }
      tige(sol, pedoncule, 0.009 * u)
    }
  }

  function fraisier() {
    const n = detail ? 11 : 7
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const k = pousse(t)
      if (k < 0.015) break
      const base = rayon(sol, a, k * (0.3 - 0.26 * t), k * (0.17 + t * 0.29))
      tige(sol, base, 0.008 * k)
      for (const sens of [-1, 0, 1]) {
        const f = k * (sens ? etape(k, 0.12, 0.8) : 1)
        if (f < 0.01) continue
        feuille(base, a + sens * 1.21, 0.195 * f, f * (0.11 * t - 0.065 * adulte), 0.038 * f, 0.078 * f, 0x487726)
      }
    }
    if (!fructification) return
    for (let j = 0; j < (detail ? 6 : 3); j++) {
      const date = 0.325 + j * 0.105
      const f = stade(date - 0.07, date + 0.025)
      if (f < 0.01) break
      const a = ANGLE_D_OR * j + 1
      const base = rayon(sol, a, 0.2 * f, 0.22 * f)
      const chute = stade(date + 0.08, date + 0.31)
      const p = rayon(sol, a, f * (0.39 + 0.047 * sin(a)), f * (0.285 + 0.035 * cos(a) - 0.165 * chute))
      tige(sol, base, 0.006 * f)
      tige(base, p, 0.005 * f)
      const k = floraison(p, date, 0.057, 0xfffef2)
      if (k < 0.01) continue
      const blanc = degrade(0x9eae4b, 0xffe6be, stade(date + 0.15, date + 0.27))
      const ton = degrade(blanc, 0xce1712, stade(date + 0.25, date + 0.38))
      fruit(p.clone().addScaledVector(haut, -0.044 * k), 0.046 * k, 0.053 * k, ton, 0, 0.36)
      etoile(p, 0.045 * k, 0.012 * k)
    }
  }

  function pommeDeTerre() {
    // Les tiges partent directement de la butte. Les tubercules restent enfouis.
    const n = detail ? 5 : 3
    for (let i = 0; i < n; i++) {
      const k = pousse(i * 0.11)
      if (k < 0.01) break
      const angle = i * ANGLE_D_OR
      const bout = rayon(sol, angle, (0.21 - 0.037 * i) * k, (0.43 + 0.25 * adulte + 0.09 * sin(angle)) * k)
      tige(sol, bout, 0.015 * k, 0x819439, 0.46)
      const rangs = detail ? 6 : 4
      for (let j = 0; j < rangs; j++) {
        const t = j / rangs
        const f = k * pousse(t)
        if (f < 0.015) break
        const a = angle + j * ANGLE_D_OR
        const base = bout.clone().multiplyScalar(0.13 + 0.84 * noeud(t))
        const extremite = rayon(base, a, (0.27 - 0.14 * t) * f, (0.09 + 0.061 * t) * f)
        tige(base, extremite, 0.007 * f)
        const ton = degrade(0x4a7726, 0xaf912f, stade(0.82, 1) * (1 - t))
        feuille(extremite, a, 0.16 * f, -0.078 * f, 0.048 * f, 0.071 * f, ton)
        for (const sens of [-1, 1]) {
          const p = base.clone().lerp(extremite, 0.68)
          feuille(p, a + sens * 1.21, 0.144 * f, -0.049 * f, 0.041 * f, 0.059 * f, ton)
        }
      }
      if (!fructification || i > 2) continue
      for (let j = 0; j < (detail ? 4 : 1); j++) {
        const date = 0.47 + i * 0.067 + j * 0.03
        const f = stade(date - 0.043, date + 0.036) * (1 - stade(date + 0.17, date + 0.22))
        if (f < 0.01) continue
        const p = rayon(bout, angle + j * ANGLE_D_OR, 0.064 * f, 0.099 * f)
        tige(bout, p, 0.004 * f)
        floraison(p, date, 0.043, j % 2 ? 0xe9dafa : 0xfdf9ff)
      }
    }
  }

  function buisson() {
    const poivron = modele === "poivron", aubergine = modele === "aubergine"
    const haricot = modele === "haricot", basilic = modele === "basilic"
    const h = 0.105 + (poivron || aubergine ? 1.245 : 0.855) * stade(0.05, 0.79)
    const ton = aubergine ? 0x745a5e : 0x749636
    const feuilles = aubergine ? 0x526d3e : haricot ? 0x62912f : poivron ? 0x42711d : 0x69972d
    tige(sol, axe(h), 0.01 + 0.008 * adulte, ton, 0.29)
    const n = 8
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * ANGLE_D_OR
      const k = pousse(t)
      if (k < 0.015) break
      const base = axe(h * (0.12 + 0.64 * noeud(t)))
      const bout = rayon(base, a, k * (0.29 - t * 0.14), k * h * (0.31 + 0.043 * sin(2 * a)))
      tige(base, bout, 0.011 * k, ton)
      for (const j of detail ? [0.63, 1] : [1]) {
        const pied = base.clone().lerp(bout, j)
        const nb = haricot ? 3 : 2
        for (let b = 0; b < nb; b++) {
          const angle = a + (b === 2 ? 0 : b ? 1 : -1) * (j === 1 ? 0.94 : 1.55)
          const inclinaison = 0.065 - 0.195 * adulte + t * 0.15 + 0.058 * sin(1.7 * angle)
          feuille(pied, angle, k * (aubergine ? 0.34 : 0.24), k * inclinaison,
            0.067 * k, k * (poivron ? 0.075 : 0.113), feuilles)
        }
      }
      if (!fructification || i >= (detail ? 5 : 3)) continue
      if (basilic) {
        const f = stade(0.71 + i * 0.033, 0.86 + i * 0.033)
        if (f < 0.01) continue
        const pointe = rayon(bout, a, 0.043 * f, 0.226 * f)
        tige(bout, pointe, f * 0.008, ton)
        const rangs = detail ? 7 : 3
        for (let j = 0; j < rangs; j++) {
          const p = bout.clone().lerp(pointe, 0.38 + j * 0.61 / rangs)
          etoile(p, 0.045 * f * (1 - j * 0.067), -0.026 * f, j < f * rangs ? 0xeee8fb : 0x99bc5b)
        }
        continue
      }
      const date = (haricot ? 0.355 : 0.438) + i * 0.09
      const f = stade(date - 0.036, date + 0.034)
      if (f < 0.01) continue
      const p = rayon(bout, a, 0.084 * f, -0.09 * f)
      tige(bout, p, 0.012 * f)
      const taille = floraison(p, date, haricot ? 0.046 : 0.068, aubergine ? 0xaf86cd : 0xfff4e3)
      if (taille < 0.01) continue
      if (haricot) {
        const fin = rayon(p, a, 0.075 * taille, -0.27 * taille)
        const milieu = rayon(p, a, 0.074 * taille, -0.135 * taille)
        tige(p, milieu, 0.017 * taille, 0x86a637, 1.3)
        tige(milieu, fin, 0.022 * taille, 0x86a637, 0.19)
      } else {
        const longueur = (poivron ? 0.105 : 0.17) * taille
        const teinte = aubergine ? degrade(0x937989, 0x472441, taille)
          : degrade(0x698729, 0xc12d16, stade(date + 0.36, date + 0.51))
        fruit(p.clone().addScaledVector(haut, -longueur), 0.084 * taille, longueur,
          teinte, poivron ? 4 : 0, aubergine ? -0.41 : 0.23)
        etoile(p, 0.072 * taille, (aubergine ? 0.075 : 0.027) * taille)
      }
    }
  }
  levee()
  if (croissance > 0.085) {
    switch (modele) {
      case "pomme-de-terre": pommeDeTerre(); break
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
