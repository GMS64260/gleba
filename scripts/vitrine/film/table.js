// Table de montage : pose un film image par image dans une page 1920 × 1080.
// Rien ne s'anime tout seul. `aller(t)` place chaque élément à l'instant `t` et
// attend les images utiles ; `montage.mjs` photographie la page et encode.

export const L = 1920, H = 1080

export const borne = (x) => Math.min(1, Math.max(0, x))
export const adoucir = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export const poser = (t) => 1 - (1 - t) ** 3
export const lineaire = (t) => t
export const entre = (t, a, b, courbe = adoucir) => (b <= a ? (t >= b ? 1 : 0) : courbe(borne((t - a) / (b - a))))
export const mix = (a, b, k) => a + (b - a) * k

/** Suit une liste d'étapes [instant, valeurs] ; entre deux étapes, l'interpolation est douce. */
export function suivre(t, etapes, courbe = adoucir) {
  if (t <= etapes[0][0]) return etapes[0][1]
  for (let i = 1; i < etapes.length; i++) {
    const [t0, a] = etapes[i - 1], [t1, b] = etapes[i]
    if (t > t1) continue
    const k = entre(t, t0, t1, courbe)
    if (typeof a === "number") return mix(a, b, k)
    return Object.fromEntries(Object.keys(b).map((c) => [c, mix(a[c] ?? b[c], b[c], k)]))
  }
  return etapes[etapes.length - 1][1]
}

export function el(classe = "", parent = document.body, balise = "div") {
  const e = document.createElement(balise)
  if (classe) e.className = classe
  parent.append(e)
  return e
}

const chargees = new Map()
export function image(src) {
  if (!chargees.has(src)) {
    const i = new Image()
    i.decoding = "sync"
    i.src = src
    chargees.set(src, { i, prete: i.decode().then(() => i, () => { throw new Error("image absente : " + src) }) })
  }
  return chargees.get(src)
}

/** Fond plein cadre : une image fixe parcourue lentement, ou une suite d'images. */
export class Fond {
  constructor(parent) {
    this.boite = el("fond", parent)
    this.img = el("", this.boite, "img")
    this.src = null
  }
  async montrer(src, { x = 0.5, y = 0.5, zoom = 1, flou = 0, sombre = 0 } = {}) {
    if (src !== this.src) {
      const { i, prete } = image(src)
      await prete
      this.src = src
      this.img.src = i.src
      await this.img.decode()
      this.k = Math.max(L / i.naturalWidth, H / i.naturalHeight)
      this.l = i.naturalWidth * this.k
      this.h = i.naturalHeight * this.k
      Object.assign(this.img.style, { width: this.l + "px", height: this.h + "px" })
    }
    const l = this.l * zoom, h = this.h * zoom
    this.img.style.transform = `translate(${-(l - L) * x}px, ${-(h - H) * y}px) scale(${zoom})`
    this.img.style.filter = `${flou ? `blur(${flou}px)` : ""} ${sombre ? `brightness(${1 - sombre})` : ""}`.trim() || "none"
  }
}

/**
 * Suite d'images plein cadre (prise 3D, année en accéléré). `montrer(3.4)` fond
 * l'image 3 dans la 4. Rien n'est gardé : mille images ne tiennent pas en mémoire.
 */
export class Suite {
  constructor(parent, nom, { entiere = false } = {}) {
    this.boite = el("fond", parent)
    this.nom = nom
    this.entiere = entiere
    this.couches = [0, 1].map(() => {
      const img = el("", this.boite, "img")
      Object.assign(img.style, { width: L + "px", height: H + "px", objectFit: "cover" })
      return { img, i: -1 }
    })
  }
  async montrer(position, { zoom = 1, x = 0.5, y = 0.5 } = {}) {
    const i = this.entiere ? Math.round(position) : Math.floor(position), k = this.entiere ? 0 : position - i
    const voulues = k > 0.004 ? [i, i + 1] : [i]
    // Garder la couche déjà chargée : l'image i + 1 devient l'image i du pas suivant.
    if (this.couches[1].i === i) this.couches.reverse()
    for (const [rang, n] of voulues.entries()) {
      const c = this.couches[rang]
      if (c.i === n) continue
      c.img.src = this.nom(n)
      await c.img.decode().catch(() => { throw new Error("image absente : " + this.nom(n)) })
      c.i = n
    }
    for (const [rang, c] of this.couches.entries()) {
      Object.assign(c.img.style, {
        zIndex: rang, opacity: rang === 0 ? 1 : k > 0.004 ? k : 0,
        transform: `translate(${-(zoom - 1) * L * x}px, ${-(zoom - 1) * H * y}px) scale(${zoom})`,
      })
    }
  }
}

/** Écran d'application : des captures de même taille, un cadre de visée, un pointeur. */
export class Ecran {
  constructor(parent, { largeur, hauteur, classe = "" }) {
    this.vue = { l: largeur, h: hauteur }
    this.boite = el("ecran " + classe, parent)
    this.dedans = el("dedans", this.boite)
    this.images = new Map()
    this.pointeur = el("pointeur", this.boite)
    this.onde = el("onde", this.boite)
  }
  /** Place l'écran dans l'image : coin haut gauche et largeur affichée. */
  placer({ x, y, l, tour = 0, opacite = 1 }) {
    this.k = l / this.vue.l
    this.boite.style.setProperty("--k", this.k)
    Object.assign(this.boite.style, { left: x + "px", top: y + "px", width: l + "px", height: this.vue.h * this.k + "px", transform: tour ? `rotate(${tour}deg)` : "none", opacity: opacite, visibility: opacite > 0.002 ? "visible" : "hidden" })
  }
  /**
   * `couches`, du dessous au dessus : [{ src, cle, opacite, haut, gauche, l, h, coupe }]
   * en pixels de l'application ; `coupe` est un clip-path. Une image garde son
   * élément d'un pas à l'autre : elle n'est décodée qu'une fois.
   * `visee` : { x, y, l } = centre et largeur de la zone montrée.
   */
  async montrer(couches, visee) {
    const vues = new Set()
    for (const [rang, c] of couches.entries()) {
      if (!((c.opacite ?? 1) > 0.002)) continue
      const cle = c.src + "#" + (c.cle ?? "")
      vues.add(cle)
      let img = this.images.get(cle)
      if (!img) {
        await image(c.src).prete
        img = el("", this.dedans, "img")
        img.src = c.src
        await img.decode()
        this.images.set(cle, img)
      }
      Object.assign(img.style, {
        display: "block", zIndex: rang + 1, opacity: c.opacite ?? 1, width: (c.l ?? this.vue.l) + "px", height: c.h ? c.h + "px" : "auto",
        left: (c.gauche ?? 0) + "px", top: (c.haut ?? 0) + "px", clipPath: c.coupe ?? "none",
      })
    }
    for (const [cle, img] of this.images) if (!vues.has(cle)) img.style.display = "none"
    const v = visee ?? { x: this.vue.l / 2, y: this.vue.h / 2, l: this.vue.l }
    const z = this.vue.l / v.l
    const cx = Math.min(this.vue.l - v.l / 2, Math.max(v.l / 2, v.x)), demi = this.vue.h / z / 2
    const cy = v.libre ? v.y : Math.min(this.vue.h - demi, Math.max(demi, v.y))
    this.zoom = { z, gx: cx - v.l / 2, gy: cy - demi }
    this.dedans.style.transform = `scale(${this.k * z}) translate(${-this.zoom.gx}px, ${-this.zoom.gy}px)`
  }
  /** Pointeur en pixels de l'application. `appui` de 0 à 1 joue l'enfoncement, `onde` la vague. */
  pointer(p, { appui = 0, onde = 0, opacite = 1 } = {}) {
    const { z, gx, gy } = this.zoom
    const x = (p.x - gx) * z * this.k, y = (p.y - gy) * z * this.k, e = Math.max(1, this.k * 0.85)
    Object.assign(this.pointeur.style, { opacity: opacite, transform: `translate(${x}px, ${y}px) scale(${e * (1 - 0.22 * appui)})` })
    Object.assign(this.onde.style, { opacity: onde > 0 && onde < 1 ? (1 - onde) * 0.55 : 0, transform: `translate(${x}px, ${y}px) scale(${e * (0.3 + 1.5 * onde)})` })
  }
  /** Suite de touches : [{ a: instant, x, y }]. Le doigt arrive, appuie à l'instant dit, s'efface. */
  toucher(t, gestes, avant = 0.42, apres = 0.4) {
    const g = gestes.find((x) => t > x.a - avant && t < x.a + apres + 0.15)
    if (!g) return this.pointer({ x: 0, y: 0 }, { opacite: 0 })
    const venue = entre(t, g.a - avant, g.a - 0.12, poser), depart = entre(t, g.a + 0.16, g.a + apres, lineaire)
    this.pointer({ x: g.x + (1 - venue) * 26, y: g.y + (1 - venue) * 44 }, {
      opacite: venue * (1 - depart),
      appui: entre(t, g.a - 0.09, g.a) * (1 - entre(t, g.a + 0.03, g.a + 0.16)),
      onde: entre(t, g.a, g.a + 0.55, poser),
    })
  }
}

/** Fond d'un état d'écran dans le suivant : [[instant, couches], …], couches = tableau ou fonction de t. */
export function etats(t, suite, duree = 0.22) {
  let i = 0
  while (i + 1 < suite.length && t >= suite[i + 1][0]) i++
  const lire = (c) => (typeof c === "function" ? c(t) : c)
  const k = i ? entre(t, suite[i][0], suite[i][0] + duree, lineaire) : 1
  const dessus = lire(suite[i][1]).map((c) => ({ ...c, opacite: (c.opacite ?? 1) * k }))
  return k < 1 ? [...lire(suite[i - 1][1]), ...dessus] : dessus
}

/** Tout ce qui se lit à l'écran, avec ses instants : `montage.mjs` en tire les sous-titres. */
export const paroles = new Map()

/** Texte du film : une phrase à la fois, montée d'un souffle à l'entrée. */
export class Texte {
  constructor(parent, html, classe = "") {
    this.boite = el("texte " + classe, parent)
    this.boite.innerHTML = html
    this.dit = html && html.replace(/<small>/g, "\n").replace(/<br>/g, " ").replace(/<[^>]+>/g, "").replace(/&#8239;/g, "\u202f")
  }
  jouer(t, debut, fin, { entree = 0.45, sortie = 0.3 } = {}) {
    if (this.dit) paroles.set(this.dit, { debut, fin })
    const a = entre(t, debut, debut + entree, poser), s = entre(t, fin - sortie, fin, lineaire)
    const o = t < debut || t > fin ? 0 : a * (1 - s)
    Object.assign(this.boite.style, { opacity: o, visibility: o > 0.002 ? "visible" : "hidden", transform: `translateY(${(1 - a) * 22}px)` })
  }
}

/** Section du film : visible entre deux instants, avec un fondu à chaque bout. */
export class Sequence {
  constructor(debut, fin, { entree = 0.35, sortie = 0, classe = "" } = {}) {
    Object.assign(this, { debut, fin, entree, sortie })
    this.boite = el("sequence " + classe)
  }
  jouer(t) {
    const actif = t >= this.debut - 1e-6 && t < this.fin + this.sortie
    this.boite.style.display = actif ? "block" : "none"
    if (!actif) return false
    const a = this.entree ? entre(t, this.debut, this.debut + this.entree, lineaire) : 1
    this.boite.style.opacity = a
    return true
  }
}
