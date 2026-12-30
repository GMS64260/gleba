/**
 * Atmosphère de la scène : couleurs du ciel, du soleil et de la brume pour une
 * hauteur de soleil donnée. Diffusion de Rayleigh et de Mie, absorption par
 * l'ozone et diffusions multiples (méthode de S. Hillaire, 2020). Le calcul se
 * fait une fois par position du soleil, sans carte graphique : il est testable
 * et donne les mêmes teintes au ciel, à la lumière d'ambiance et à la brume.
 */

type RVB = [number, number, number]

/** Distances en kilomètres. */
const TERRE = 6371
const PLAFOND = 90
const OBSERVATEUR = 0.15
/** Coefficients de diffusion ou d'absorption par kilomètre, au sol. */
const RAYLEIGH: RVB = [5.802e-3, 13.558e-3, 33.1e-3]
const OZONE: RVB = [0.65e-3, 1.881e-3, 0.085e-3]
/** Aérosols d'une campagne en été, épaisseur optique de 0,1 : on voit à une quarantaine de kilomètres. */
const MIE = 0.075
const MIE_EXTINCTION = MIE / 0.9
export const FORME_MIE = 0.76
/** Pré en fin d'après-midi : ce que le sol renvoie vers le ciel et les feuilles. */
export const REFLET_SOL: RVB = [0.105, 0.125, 0.052]

const NH = 24, NM = 64
const MH = 10, MM = 16

const horizon = (h: number) => {
  const r = TERRE / (TERRE + h)
  return -Math.sqrt(1 - r * r)
}

/** Densités de l'air, des aérosols et de l'ozone à une altitude. */
const air = (h: number) => Math.exp(-h / 8)
const aerosols = (h: number) => Math.exp(-h / 1.2)
const ozone = (h: number) => Math.max(0, 1 - Math.abs(h - 25) / 15)

function longueur(h: number, mu: number) {
  const r = TERRE + h, haut = TERRE + PLAFOND
  return -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + haut * haut))
}
const altitude = (h: number, mu: number, t: number) => {
  const r = TERRE + h
  return Math.sqrt(Math.max(1, r * r + t * t + 2 * r * mu * t)) - TERRE
}

/** Part de lumière qui traverse l'air depuis l'espace, par altitude et par angle. */
function tableTransmission() {
  const table = new Float32Array(NH * NM * 3)
  for (let i = 0; i < NH; i++) {
    const h = PLAFOND * (i / (NH - 1)) ** 2
    const bas = horizon(h)
    for (let j = 0; j < NM; j++) {
      const mu = bas + (1 - bas) * (j / (NM - 1)) ** 2
      const l = longueur(h, mu), n = 40
      let a = 0, m = 0, o = 0
      for (let k = 0; k < n; k++) {
        const y = Math.max(0, altitude(h, mu, l * (k + 0.5) / n))
        a += air(y); m += aerosols(y); o += ozone(y)
      }
      for (let c = 0; c < 3; c++) {
        table[(i * NM + j) * 3 + c] = Math.exp(-(RAYLEIGH[c] * a + MIE_EXTINCTION * m + OZONE[c] * o) * l / n)
      }
    }
  }
  return table
}

let transmissions: Float32Array | undefined

function transmission(h: number, mu: number, sortie: RVB) {
  transmissions ??= tableTransmission()
  const bas = horizon(h)
  // Le disque solaire mesure un demi-degré : il ne disparaît pas d'un coup.
  const visible = Math.min(1, Math.max(0, (mu - bas) / 0.009 + 0.5))
  if (visible <= 0) { sortie[0] = sortie[1] = sortie[2] = 0; return }
  const x = Math.sqrt(Math.min(1, Math.max(0, h / PLAFOND))) * (NH - 1)
  const y = Math.sqrt(Math.min(1, Math.max(0, (mu - bas) / (1 - bas)))) * (NM - 1)
  const i = Math.min(NH - 2, Math.floor(x)), j = Math.min(NM - 2, Math.floor(y))
  const u = x - i, v = y - j
  for (let c = 0; c < 3; c++) {
    const a = transmissions[(i * NM + j) * 3 + c], b = transmissions[(i * NM + j + 1) * 3 + c]
    const d = transmissions[((i + 1) * NM + j) * 3 + c], e = transmissions[((i + 1) * NM + j + 1) * 3 + c]
    sortie[c] = visible * ((a * (1 - v) + b * v) * (1 - u) + (d * (1 - v) + e * v) * u)
  }
}

const EPAISSEUR = 4 * Math.PI

/** Lumière diffusée plusieurs fois, supposée égale dans toutes les directions. */
function tableMultiple() {
  const table = new Float32Array(MH * MM * 3)
  const t: RVB = [0, 0, 0]
  const directions = 48, pas = 14
  for (let i = 0; i < MH; i++) {
    const h0 = 0.01 + PLAFOND * 0.5 * (i / (MH - 1)) ** 2
    for (let j = 0; j < MM; j++) {
      const muSoleil = -0.25 + 1.25 * j / (MM - 1)
      const sinSoleil = Math.sqrt(Math.max(0, 1 - muSoleil * muSoleil))
      const lum: RVB = [0, 0, 0], part: RVB = [0, 0, 0]
      for (let d = 0; d < directions; d++) {
        // Directions réparties sur la sphère en spirale.
        const mu = 1 - 2 * (d + 0.5) / directions
        const s = Math.sqrt(1 - mu * mu), phi = d * 2.399963
        const sol = mu < horizon(h0)
        const r = TERRE + h0
        const l = sol ? -r * mu - Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TERRE * TERRE)) : longueur(h0, mu)
        const vue: RVB = [1, 1, 1]
        for (let k = 0; k < pas; k++) {
          const a = (k / pas) ** 2 * l, b = ((k + 1) / pas) ** 2 * l
          const x = (a + b) / 2, dl = b - a
          const h = Math.max(0, altitude(h0, mu, x))
          const ra = air(h), ma = aerosols(h), oz = ozone(h)
          // Angle du soleil vu du point, la Terre étant ronde.
          const px = s * Math.cos(phi) * x, py = r + mu * x, pz = s * Math.sin(phi) * x
          transmission(h, (px * sinSoleil + py * muSoleil) / Math.hypot(px, py, pz), t)
          for (let c = 0; c < 3; c++) {
            const diffusion = RAYLEIGH[c] * ra + MIE * ma
            const extinction = RAYLEIGH[c] * ra + MIE_EXTINCTION * ma + OZONE[c] * oz
            const passe = Math.exp(-extinction * dl)
            const integre = vue[c] * (1 - passe) / Math.max(1e-9, extinction)
            lum[c] += integre * diffusion * t[c] / EPAISSEUR
            part[c] += integre * diffusion
            vue[c] *= passe
          }
        }
        if (sol && muSoleil > 0) {
          transmission(0, muSoleil, t)
          for (let c = 0; c < 3; c++) lum[c] += vue[c] * t[c] * muSoleil * 0.2 / Math.PI
        }
      }
      for (let c = 0; c < 3; c++) {
        table[(i * MM + j) * 3 + c] = lum[c] / directions / (1 - part[c] / directions)
      }
    }
  }
  return table
}

let multiples: Float32Array | undefined

function multiple(h: number, mu: number, c: number) {
  multiples ??= tableMultiple()
  const x = Math.min(1, Math.sqrt(h / (PLAFOND * 0.5))) * (MH - 1)
  const y = Math.min(1, Math.max(0, (mu + 0.25) / 1.25)) * (MM - 1)
  const i = Math.min(MH - 2, Math.floor(x)), j = Math.min(MM - 2, Math.floor(y))
  const u = x - i, v = y - j
  return (multiples[(i * MM + j) * 3 + c] * (1 - v) + multiples[(i * MM + j + 1) * 3 + c] * v) * (1 - u)
    + (multiples[((i + 1) * MM + j) * 3 + c] * (1 - v) + multiples[((i + 1) * MM + j + 1) * 3 + c] * v) * u
}

/** Table du ciel : azimut depuis le soleil en largeur, hauteur (racine carrée) en lignes. */
export const LARGEUR = 32, HAUTEUR = 48

export interface Ciel {
  /** Rayleigh et diffusions multiples, puis aérosols sans leur auréole. RVB par case. */
  diffus: Float32Array
  mie: Float32Array
  /** Lumière du soleil reçue de face, au sol. */
  soleil: RVB
  /** Lumière du ciel seul reçue par un sol horizontal. */
  voute: RVB
  /** Lueur de l'herbe éclairée, vue d'en haut. */
  sol: RVB
  /** Couleur moyenne du ciel au ras de l'horizon. */
  brume: RVB
  /** Ciel et sol dans le repère du soleil (a vers lui, y en haut, b de côté) : intégrales de 1, y, a, ay, a² et b². */
  moments: RVB[]
}

/** Des cumulus au soleil éclairent l'ombre en blanc, en plus du ciel bleu. */
export const avecNuages = (c: readonly number[]): RVB => {
  const blanc = 0.55 * (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])
  return [c[0] + 1.04 * blanc, c[1] + blanc, c[2] + 0.92 * blanc]
}

export const clarte = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** Auréole des aérosols autour du soleil (Cornette-Shanks). */
export function aureole(cos: number) {
  const g = FORME_MIE, g2 = g * g
  return 3 / (8 * Math.PI) * (1 - g2) / (2 + g2) * (1 + cos * cos) / Math.pow(1 + g2 - 2 * g * cos, 1.5)
}

/** Réglage de l'appareil photo : lumière du jour, soleil à 45° rendu blanc. */
function balance(): RVB {
  const t: RVB = [0, 0, 0]
  transmission(OBSERVATEUR, Math.SQRT1_2, t)
  const l = clarte(t)
  return [l / t[0], l / t[1], l / t[2]]
}

/** Hauteur sur l'horizon d'une ligne de la table, en radians. */
export const elevation = (j: number) => (Math.min(HAUTEUR - 1, Math.max(0, j)) / (HAUTEUR - 1)) ** 2 * Math.PI / 2

/** Cosinus de l'angle au soleil, pour une case de la table. */
const ecart = (i: number, sin: number, haut: number) =>
  Math.sqrt(Math.max(0, (1 - sin * sin) * (1 - haut * haut))) * Math.cos(Math.PI * i / (LARGEUR - 1)) + sin * haut

/** Parcourt la voûte par cases d'angle solide connu, de part et d'autre du soleil. */
function parcourir(faire: (i: number, j: number, sin: number, angle: number) => void) {
  for (let j = 0; j < HAUTEUR; j++) {
    const bas = Math.sin(elevation(j - 0.5)), haut = Math.sin(elevation(j + 0.5))
    for (let i = 0; i < LARGEUR; i++) {
      const bord = i && i < LARGEUR - 1 ? 1 : 0.5
      faire(i, j, (bas + haut) / 2, (haut - bas) * 2 * Math.PI / (LARGEUR - 1) * bord)
    }
  }
}

function lire({ diffus, mie }: Pick<Ciel, "diffus" | "mie">, i: number, j: number, c: number, cos: number) {
  const o = (j * LARGEUR + i) * 3 + c
  return diffus[o] + mie[o] * aureole(cos)
}

/** Le ciel pour un sinus de hauteur de soleil, en unités de la scène. */
export function calculerCiel(hauteur: number): Ciel {
  // Le soleil couché, la scène reste au crépuscule : un jardin noir ne sert à personne.
  const haut = Math.max(-0.05, hauteur)
  const diffus = new Float32Array(LARGEUR * HAUTEUR * 3)
  const mie = new Float32Array(LARGEUR * HAUTEUR * 3)
  const horizontal = Math.sqrt(Math.max(0, 1 - haut * haut))
  const t: RVB = [0, 0, 0]
  const n = 26, r = TERRE + OBSERVATEUR
  for (let j = 0; j < HAUTEUR; j++) {
    const mu = Math.max(0.0012, Math.sin(elevation(j))), s = Math.sqrt(1 - mu * mu)
    const l = longueur(OBSERVATEUR, mu)
    for (let i = 0; i < LARGEUR; i++) {
      const azimut = Math.PI * i / (LARGEUR - 1)
      const dx = s * Math.cos(azimut), dz = s * Math.sin(azimut)
      const cos = dx * horizontal + mu * haut
      const phase = 3 / (16 * Math.PI) * (1 + cos * cos)
      const vue: RVB = [1, 1, 1]
      const o = (j * LARGEUR + i) * 3
      for (let k = 0; k < n; k++) {
        const a = (k / n) ** 2 * l, b = ((k + 1) / n) ** 2 * l
        const x = (a + b) / 2, dl = b - a
        const h = Math.max(0, altitude(OBSERVATEUR, mu, x))
        const ra = air(h), ma = aerosols(h), oz = ozone(h)
        const px = dx * x, py = r + mu * x, pz = dz * x
        const muSoleil = (px * horizontal + py * haut) / Math.hypot(px, py, pz)
        transmission(h, muSoleil, t)
        for (let c = 0; c < 3; c++) {
          const extinction = RAYLEIGH[c] * ra + MIE_EXTINCTION * ma + OZONE[c] * oz
          const passe = Math.exp(-extinction * dl)
          const integre = vue[c] * (1 - passe) / Math.max(1e-9, extinction)
          diffus[o + c] += integre * (RAYLEIGH[c] * ra * phase * t[c] + (RAYLEIGH[c] * ra + MIE * ma) * multiple(h, muSoleil, c))
          mie[o + c] += integre * MIE * ma * t[c]
          vue[c] *= passe
        }
      }
    }
  }

  const soleil: RVB = [0, 0, 0]
  if (hauteur > 0) transmission(OBSERVATEUR, haut, soleil)
  const voute: RVB = [0, 0, 0], brume: RVB = [0, 0, 0]
  const table = { diffus, mie }
  parcourir((i, j, sin, angle) => {
    for (let c = 0; c < 3; c++) voute[c] += lire(table, i, j, c, ecart(i, sin, haut)) * sin * angle
  })
  // L'appareil s'adapte à la lumière du moment, mais laisse le soir s'assombrir.
  const mesure = clarte(voute) + clarte(soleil) * (0.42 + 0.58 * Math.max(0, haut))
  const pose = 2.35 * Math.PI / 0.62 * Math.pow(0.62 / Math.max(0.004, mesure), 0.86)
  const blanc = balance()
  for (let i = 0; i < diffus.length; i++) {
    diffus[i] *= pose * blanc[i % 3]
    mie[i] *= pose * blanc[i % 3]
  }
  for (let c = 0; c < 3; c++) {
    soleil[c] *= pose * blanc[c]
    voute[c] *= pose * blanc[c]
    // Le voisinage du soleil ne colore pas toute la brume.
    for (let i = 0; i < LARGEUR; i++) brume[c] += lire(table, i, 6, c, Math.min(0.9, ecart(i, 0.03, haut))) / LARGEUR
  }
  const sol = [0, 1, 2].map(c => REFLET_SOL[c] * (voute[c] + soleil[c] * Math.max(0, haut)) / Math.PI) as RVB
  const moments = Array.from({ length: 6 }, (): RVB => [0, 0, 0])
  parcourir((i, j, y, angle) => {
    const s = Math.sqrt(1 - y * y), azimut = Math.PI * i / (LARGEUR - 1)
    const a = s * Math.cos(azimut), b = s * Math.sin(azimut)
    const cos = Math.min(0.94, ecart(i, y, haut))
    for (let c = 0; c < 3; c++) {
      const ciel = lire(table, i, j, c, cos) * angle, bas = sol[c] * angle
      const tout = ciel + bas, montant = y * (ciel - bas)
      moments[0][c] += tout
      moments[1][c] += montant
      moments[2][c] += a * tout
      moments[3][c] += a * montant
      moments[4][c] += a * a * tout
      moments[5][c] += b * b * tout
    }
  })
  return { diffus, mie, soleil, voute, sol, brume, moments }
}

/**
 * Lumière d'ambiance venue du ciel et du sol, sur neuf harmoniques sphériques
 * (Ramamoorthi, 2001), dans l'ordre de `THREE.LightProbe`. Le ciel étant
 * symétrique de part et d'autre du soleil, ses moments suffisent : tourner avec
 * l'heure ne demande plus de reparcourir la voûte.
 */
export function ambiance({ moments: [un, y, a, ay, aa, bb] }: Pick<Ciel, "moments">, [est, , sud]: RVB): RVB[] {
  const plat = Math.hypot(est, sud) || 1, cx = est / plat, cz = sud / plat
  const canaux = (f: (c: number) => number): RVB => [f(0), f(1), f(2)]
  return [
    canaux(c => 0.282095 * un[c]),
    canaux(c => 0.488603 * y[c]),
    canaux(c => 0.488603 * cz * a[c]),
    canaux(c => 0.488603 * cx * a[c]),
    canaux(c => 1.092548 * cx * ay[c]),
    canaux(c => 1.092548 * cz * ay[c]),
    canaux(c => 0.315392 * (3 * (cz * cz * aa[c] + cx * cx * bb[c]) - un[c])),
    canaux(c => 1.092548 * cx * cz * (aa[c] - bb[c])),
    canaux(c => 0.546274 * (cx * cx * aa[c] + cz * cz * bb[c] - (un[c] - aa[c] - bb[c]))),
  ]
}

/** Hauteurs de soleil calculées une fois pour toutes, plus serrées près de l'horizon où tout change vite. */
const REPERES = 25
const repere = (k: number) => k < 0 ? k * 0.025 : (k / REPERES) ** 2
const reperes = new Map<number, Ciel>()

function cielRepere(k: number) {
  let ciel = reperes.get(k)
  if (!ciel) reperes.set(k, ciel = calculerCiel(repere(k)))
  return ciel
}

/**
 * Le ciel d'une date quelconque, entre deux hauteurs déjà calculées. La frise
 * parcourt l'année sans refaire à chaque semaine un calcul de dix millisecondes,
 * cinq fois plus sur un téléphone.
 */
export function cielPour(hauteur: number): Ciel {
  const h = Math.min(1, Math.max(-0.05, hauteur))
  const rang = h < 0 ? h / 0.025 : Math.sqrt(h) * REPERES
  const k = Math.min(REPERES - 1, Math.floor(rang)), t = (h - repere(k)) / (repere(k + 1) - repere(k))
  const bas = cielRepere(k)
  if (t < 1e-6) return bas
  const haut = cielRepere(k + 1)
  const entre = (u: Float32Array, v: Float32Array) => {
    const m = new Float32Array(u.length)
    for (let i = 0; i < m.length; i++) m[i] = u[i] + (v[i] - u[i]) * t
    return m
  }
  const rvb = (u: RVB, v: RVB): RVB => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]
  return {
    diffus: entre(bas.diffus, haut.diffus), mie: entre(bas.mie, haut.mie),
    soleil: rvb(bas.soleil, haut.soleil), voute: rvb(bas.voute, haut.voute), sol: rvb(bas.sol, haut.sol), brume: rvb(bas.brume, haut.brume),
    moments: bas.moments.map((m, i) => rvb(m, haut.moments[i])),
  }
}
