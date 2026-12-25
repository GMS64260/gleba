// Ce qui joue dans les films de la vitrine : téléphone, loupe, fenêtre, carton de fin.
import { el, Ecran, entre, image, lineaire, mix, poser, Texte } from "./table.js"

/** Une mesure de la musique : toutes les coupes tombent dessus. */
export const MESURE = 2.4725
export const m = (n) => n * MESURE
export const src = (nom) => `/prises/ecrans/${nom}.png`
export const prise = (nom) => (i) => `/prises/${nom}/${String(Math.max(0, i)).padStart(4, "0")}.jpg`
export const ecrans = await fetch("/prises/ecrans/ecrans.json").then((r) => r.json())
export const centre = (nom, cible) => {
  const c = ecrans[nom]?.cibles[cible]
  if (!c) throw new Error(`cible absente : ${nom} / ${cible}`)
  return { x: c.x + c.l / 2, y: c.y + c.h / 2 }
}

const SIGNES = `<svg width="66" height="14" viewBox="0 0 66 14" fill="currentColor"><rect x="0" y="9" width="3" height="4" rx="1"/><rect x="4.6" y="6.4" width="3" height="6.6" rx="1"/><rect x="9.2" y="3.6" width="3" height="9.4" rx="1"/><rect x="13.8" y="1" width="3" height="12" rx="1"/><path d="M29.5 12.6 32 10a3.6 3.6 0 0 0-5 0l2.500 2.600ZM24.300 7.300l1.700 1.700a5 5 0 0 1 7 0l1.700-1.700a7.400 7.400 0 0 0-10.400 0ZM21.600 4.600l1.700 1.700a8.800 8.800 0 0 1 12.400 0l1.700-1.700a11.200 11.200 0 0 0-15.800 0Z"/><rect x="42.600" y="1.600" width="20" height="10.800" rx="3.200" fill="none" stroke="currentColor" stroke-width="1.200"/><rect x="44.400" y="3.400" width="14" height="7.200" rx="1.600"/><rect x="63.700" y="5" width="1.600" height="4" rx=".8"/></svg>`

/** Téléphone : une barre d'état dessinée, puis l'écran filmé (390 × 797). */
export class Telephone {
  constructor(parent) {
    this.boite = el("telephone", parent)
    this.statut = el("statut", this.boite)
    this.statut.innerHTML = `<b></b><i></i>${SIGNES}`
    this.ecran = new Ecran(this.boite, { largeur: 390, hauteur: 797 })
  }
  placer({ x, y, l, heure, fond = "#F3F1EB" }) {
    const k = (this.k = l / 390)
    Object.assign(this, { x, y })
    Object.assign(this.boite.style, { left: x + "px", top: y + "px", width: l + "px", height: 844 * k + "px", borderRadius: 50 * k + "px", background: fond })
    this.statut.style.transform = `scale(${k})`
    this.statut.firstChild.textContent = heure
    this.ecran.placer({ x: 0, y: 47 * k, l })
  }
  /** Rectangle de l'écran de l'application, en pixels du film. */
  rect(z) { return { x: this.x + z.x * this.k, y: this.y + (47 + z.y) * this.k, l: z.l * this.k } }
}

/** Agrandit un morceau d'écran : il se détache du téléphone et vient sous le texte. */
export class Loupe {
  constructor(parent) {
    this.boite = el("loupe", parent)
    this.img = el("", this.boite, "img")
    this.boite.style.visibility = "hidden"
  }
  async jouer(t, { nom, zone, de, vers, debut, fin, largeur = 390 }) {
    if (t < debut || t > fin) { this.boite.style.visibility = "hidden"; return }
    const s = typeof nom === "function" ? nom(t) : nom
    if (s !== this.nom) {
      this.nom = s
      await image(src(s)).prete
      this.img.src = src(s)
      await this.img.decode()
    }
    const a = entre(t, debut, debut + 0.6, poser), o = entre(t, debut, debut + 0.18, lineaire) * (1 - entre(t, fin - 0.25, fin, lineaire))
    const r = { x: mix(de.x, vers.x, a), y: mix(de.y, vers.y, a), l: mix(de.l, vers.l, a) }, k = r.l / zone.l
    Object.assign(this.boite.style, { visibility: "visible", opacity: o, left: r.x + "px", top: r.y + "px", width: r.l + "px", height: zone.h * k + "px", borderRadius: 11 * k + "px" })
    Object.assign(this.img.style, { width: largeur * k + "px", transform: `translate(${-zone.x * k}px, ${-zone.y * k}px)` })
  }
}

/** Fenêtre d'ordinateur, 1280 × 800, posée sur la pile. */
export class Fenetre {
  constructor(parent, nom) {
    this.nom = nom
    this.ecran = new Ecran(parent, { largeur: 1280, hauteur: 800, classe: "fenetre" })
  }
  /** `couches` remplace la capture unique quand l'écran change pendant la prise. */
  async jouer({ x, y, l, opacite = 1, defile = 0, sombre = 0, couches }) {
    this.ecran.placer({ x, y, l, opacite })
    this.ecran.boite.style.filter = sombre ? `brightness(${1 - sombre})` : "none"
    if (opacite > 0.002) await this.ecran.montrer(couches ?? [{ src: src(this.nom), haut: -defile }])
  }
}

export const place = (texte, { x, y, l, taille }) => { Object.assign(texte.boite.style, { left: x + "px", top: y + "px", width: l + "px", fontSize: taille + "px" }); return texte }

/** Apparition simple d'un élément, montée d'un souffle. */
export const fondu = (e, t, a, b = 0.5) => { const k = entre(t, a, a + b, poser); Object.assign(e.style, { opacity: k, visibility: k > 0.002 ? "visible" : "hidden", transform: `translateY(${(1 - k) * 20}px)` }) }

/** Carton de fin : la marque, une phrase, l'adresse, et ce qui est inventé. */
export class Carton {
  constructor(parent, { phrase, adresse = "Visitez la ferme de démonstration sur gleba.fr", mention = "La Ferme du Bois Joli est fictive. Le paysage autour du plan est un décor." }) {
    this.marque = el("marque", parent)
    this.marque.innerHTML = `<img src="/icon-192.png" width="150" height="150" alt=""><span style="margin-left:42px">Gleba</span>`
    Object.assign(this.marque.style, { left: "120px", top: "150px", fontSize: "190px" })
    // Un voile sous le texte : la marque se lit sur un pré clair comme sur un sous-bois.
    this.voile = el("voile", parent)
    this.voile.style.background = "linear-gradient(90deg, rgba(18,30,22,.66), rgba(18,30,22,.34) 48%, rgba(18,30,22,0) 78%)"
    parent.append(this.marque)
    this.phrase = place(new Texte(parent, phrase, "clair"), { x: 124, y: 372, l: 1500, taille: 88 })
    this.adresse = el("adresse", parent)
    this.adresse.textContent = adresse
    Object.assign(this.adresse.style, { left: "124px", top: "520px" })
    this.mention = el("mention", parent)
    this.mention.textContent = mention
    Object.assign(this.mention.style, { left: "124px", bottom: "56px", width: "1500px" })
  }
  jouer(t, debut, fin) {
    this.voile.style.opacity = entre(t, debut - 0.3, debut + 0.6, lineaire)
    fondu(this.marque, t, debut, 0.6)
    this.phrase.jouer(t, debut + 0.5, fin + 1)
    fondu(this.adresse, t, debut + 2.1)
    fondu(this.mention, t, debut + 2.6)
  }
}
