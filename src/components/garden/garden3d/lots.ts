import * as THREE from "three"
import { pieces, PRIORITE, tirer, triangles, type CacheGlb, type GltfInstance, type Modele, type Part } from "./GltfModels"
import type { Modele3D } from "./modeles"
import { coderFondu, preparerFondu } from "./fondu"
import { rnd } from "./procedural"

/** Forme locale au diamètre unitaire, montrée en attendant un modèle ou à défaut. */
export interface Forme {
  cle: string
  parts: Part[]
  /** Garde la géométrie en mémoire tant qu'elle est affichée. */
  tenir: () => () => void
}

/** Ce qu'un lot dessine à la date affichée. */
export interface Plantation {
  instances: GltfInstance[]
  baseY: number
  /** Modèle du catalogue ; absent, la forme locale sert à toute distance. */
  modele?: Modele3D
  /** Le catalogue n'est pas encore lu : un modèle peut venir. */
  attente?: boolean
  /** Versions légères des stades voisins, chargées d'avance pour la frise. */
  voisins?: string[]
  forme: (detail: boolean) => Forme
  /** Hauteur de la forme locale, rapportée à son port ordinaire. */
  hauteurForme?: number
  ligneux?: boolean
  /** Palier de flétrissement, 0 à 1. */
  fletri?: number
  /** Autres pièces à tirer du modèle que ses pièces d'origine : une haie taillée. */
  tirage?: { cle: string; faire: (m: Modele, proche: boolean) => Part[]; triangles: number }
  /** Ni inclinaison ni écart de taille d'un pied à l'autre. */
  regulier?: boolean
}

interface Source {
  cle: string
  parts: Part[]
  /** Diamètre de la géométrie auquel se rapporte la taille d'un pied. */
  unite: number
  /** Point de la géométrie posé au sol. */
  bas: number
  haut: number
  locale: boolean
  tenir: () => () => void
}

// ---- Un peu de vie : aucun pied n'est la copie de son voisin -----------------

const DEGRE = Math.PI / 180
const hasard = ({ x, z, rotY }: GltfInstance, k: number) => rnd(x * 7.31 + z * 3.17 + rotY + k * 1.7)

/** Nuances d'un pied, par matière : le feuillage varie plus que l'écorce ou les fruits. */
function teinter(nature: string, p: GltfInstance, locale: boolean): [number, number, number] {
  if (locale) {
    const v = rnd(p.rotY * 73)
    return [0.84 + v * 0.32, 0.87 + rnd(p.rotY) * 0.25, 0.74 + v * 0.42]
  }
  const clarte = 2 * hasard(p, 1) - 1, chaleur = 2 * hasard(p, 2) - 1
  // Deux bêtes d'une même race se ressemblent plus que deux salades.
  if (/^(Corps|Franges|Plumes)/.test(nature)) return [1 + 0.04 * clarte + 0.015 * chaleur, 1 + 0.04 * clarte, 1 + 0.04 * clarte - 0.015 * chaleur]
  if (/^(Bois|Axes|Tiges)/.test(nature)) return [1 + 0.08 * clarte, 1 + 0.08 * clarte, 1 + 0.08 * clarte]
  if (/^(Fruits|Baies)/.test(nature)) return [1 + 0.05 * clarte, 1 + 0.03 * chaleur, 1 + 0.03 * clarte]
  return [1 + 0.07 * clarte + 0.06 * chaleur, 1 + 0.07 * clarte + 0.01 * chaleur, 1 + 0.06 * clarte - 0.07 * chaleur]
}

const place = new THREE.Vector3(), taille = new THREE.Vector3(), axe = new THREE.Vector3()
const tour = new THREE.Quaternion(), penche = new THREE.Quaternion(), HAUT = new THREE.Vector3(0, 1, 0)

/** Pose d'un pied, la même quel que soit le modèle qui le dessine. */
export function poserPied(p: GltfInstance, { unite, bas, haut }: Pick<Source, "unite" | "bas" | "haut">, baseY: number, regulier: boolean, sortie: THREE.Matrix4) {
  // Le diamètre est une donnée du plan : seule la hauteur varie.
  const s = p.size / unite, sy = s * haut * (regulier ? 1 : 0.92 + 0.16 * hasard(p, 3))
  tour.setFromAxisAngle(HAUT, p.rotY)
  if (!regulier) {
    const vers = hasard(p, 4) * Math.PI * 2
    tour.premultiply(penche.setFromAxisAngle(axe.set(Math.cos(vers), 0, Math.sin(vers)), Math.sqrt(hasard(p, 5)) * 3 * DEGRE))
  }
  return sortie.compose(place.set(p.x, baseY + (p.y ?? 0) - bas * sy, p.z), tour, taille.set(s, sy, s))
}

/** Les pieds d'un lot dessinés avec une même source : un appel de dessin par matière. */
class Rang {
  readonly pieces: { mesh: THREE.InstancedMesh; poses: Float32Array; tons: Float32Array }[]
  /** Part de chaque pied déjà apparue, de 0 (absent) à 1 (entier). */
  readonly presence: Float32Array
  /** 1 pour les pieds que cette source doit dessiner. */
  readonly voulus: Uint8Array
  private plan?: Plantation
  private readonly rendre: () => void

  constructor(readonly source: Source, readonly nombre: number) {
    this.rendre = source.tenir()
    this.presence = new Float32Array(nombre)
    this.voulus = new Uint8Array(nombre)
    this.pieces = source.parts.map(({ geometry, material }) => {
      for (const m of [material].flat()) preparerFondu(m)
      const mesh = new THREE.InstancedMesh(geometry, material, nombre)
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * nombre), 3)
      mesh.castShadow = mesh.receiveShadow = true
      return { mesh, poses: new Float32Array(16 * nombre), tons: new Float32Array(3 * nombre) }
    })
  }

  poser(plan: Plantation) {
    if (plan === this.plan) return
    this.plan = plan
    const { instances, baseY, regulier } = plan
    const pose = new THREE.Matrix4(), produit = new THREE.Matrix4()
    this.pieces.forEach(({ mesh, poses, tons }, i) => {
      const { matrix, material } = this.source.parts[i]
      const nature = [material].flat()[0].name
      instances.forEach((p, j) => {
        poserPied(p, this.source, baseY, !!regulier, pose)
        const m = matrix ? produit.multiplyMatrices(pose, matrix) : pose
        m.toArray(poses, 16 * j)
        mesh.setMatrixAt(j, m)
        tons.set(teinter(nature, p, this.source.locale), 3 * j)
      })
      // Le volume couvre tous les pieds : la répartition change sans le refaire.
      mesh.count = this.nombre
      mesh.boundingSphere = null
      mesh.computeBoundingSphere()
    })
  }

  /** Serre en tête les pieds présents. */
  afficher() {
    const { presence, voulus, nombre } = this
    for (const { mesh, poses, tons } of this.pieces) {
      const couleur = mesh.instanceColor!
      let n = 0
      for (let p = 0; p < nombre; p++) {
        if (!presence[p]) continue
        mesh.instanceMatrix.array.set(poses.subarray(16 * p, 16 * p + 16), 16 * n)
        couleur.array.set(tons.subarray(3 * p, 3 * p + 3), 3 * n)
        couleur.array[3 * n] += coderFondu(presence[p], voulus[p] > 0)
        n++
      }
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = couleur.needsUpdate = true
    }
  }

  liberer() {
    for (const { mesh } of this.pieces) {
      mesh.removeFromParent()
      mesh.dispose()
    }
    this.rendre()
  }
}

// ---- Niveaux ---------------------------------------------------------------

/** Taille apparente (pixels) d'où le modèle détaillé se distingue de sa version légère. */
const SEUIL = { herbe: 60, ligneux: 190 }
/** Le même, quand seule la forme locale est disponible de loin : la remplacer plus tôt. */
const SEUIL_LOCAL = { herbe: 34, ligneux: 85 }
/** Un pied plus petit n'a pas besoin de modèle. */
const VISIBLE = 3
/** Un pied détaillé le reste jusqu'à cette part du seuil : pas de va-et-vient. */
const RETENUE = 0.8
/** Au changement de stade, l'ancien reste entier le temps que le suivant arrive (ms). */
const PATIENCE = 600
/** Durée du passage d'un modèle à l'autre (ms). */
const FONDU = 260
/**
 * Au premier affichage, une planche nue vaut mieux qu'une forme grossière
 * remplacée aussitôt. La forme locale vient quand plus rien n'arrive depuis
 * `ATTENTE`, ou en tout cas après `ATTENTE_MAX` (ms).
 */
const ATTENTE = 12_000
const ATTENTE_MAX = 30_000
/** Le quart d'octave : pas de réglage du seuil quand la scène est trop chargée. */
const QUART = 4

export interface Vue {
  oeil: THREE.Vector3
  /** Projection et vue multipliées. */
  projection: THREE.Matrix4
  /** Pixels d'un objet d'un mètre placé à un mètre. */
  echelle: number
}

/** Un écart plus grand viendrait d'une fiche fausse : ne pas écraser le modèle pour autant. */
const borner = (rapport: number) => THREE.MathUtils.clamp(rapport || 1, 0.5, 2)

const local = new THREE.Matrix4(), oeil = new THREE.Vector3(), centre = new THREE.Vector3(), champ = new THREE.Frustum()

/**
 * Des pieds identiques à la variation près, au même stade. Le lot choisit pour
 * chacun le modèle détaillé, la version légère ou la forme locale ; il se met à
 * jour sur place, sans repasser par React à chaque mouvement de caméra.
 */
export class Lot {
  readonly groupe = new THREE.Group()
  private plan?: Plantation
  private regie?: Regie
  private readonly boite = new THREE.Box3()
  /** Taille apparente de chaque pied rapportée au seuil ; 0 hors du champ. */
  private rapports = new Float32Array(0)
  private detailles = new Uint8Array(0)
  private nbDetailles = 0
  private aComposer = true
  private derniereImage = 0
  private visible = false
  private echeance = 0
  /** Depuis quand ce lot, visible et encore vide, attend ses modèles. */
  private depuis?: number
  /** Modèles affichés, gardés tant que ceux du nouveau stade ne sont pas là. */
  private pres?: Source
  private fond?: Source
  private readonly rangs = new Map<string, Rang>()
  /** Le rang qui dessine, ou va dessiner, chaque pied. */
  private porteurs: (Rang | undefined)[] = []
  private readonly prises = new Map<string, () => void>()

  definir(plan: Plantation) {
    if (this.plan?.modele && plan.modele?.url !== this.plan.modele.url && (this.pres || this.fond)) {
      this.echeance = performance.now() + PATIENCE
    }
    const n = plan.instances.length
    if (n !== this.detailles.length) {
      this.rapports = new Float32Array(n)
      this.detailles = new Uint8Array(n)
      this.nbDetailles = 0
      this.porteurs = []
    }
    this.plan = plan
    this.boite.makeEmpty()
    for (const { x, y = 0, z, size } of plan.instances) {
      this.boite.expandByPoint(centre.set(x - size / 2, plan.baseY + y, z - size / 2))
      this.boite.expandByPoint(centre.set(x + size / 2, plan.baseY + y + size * this.elancement, z + size / 2))
    }
    this.aComposer = true
    this.regie?.demander()
  }

  private get elancement() {
    const { modele } = this.plan!
    return modele?.reference ? modele.hauteur / modele.reference : 1
  }

  /** Le lot dessine d'un seul tenant : une forme locale et un modèle détaillé ne se mêlent pas. */
  private get entier() {
    const { modele } = this.plan!
    return !!modele && !modele.loin
  }

  get voisins() {
    return this.visible ? this.plan?.voisins ?? [] : []
  }

  entrer(regie: Regie) {
    this.regie = regie
    this.aComposer = true
  }

  /** Rend tout ; le lot peut resservir (React monte deux fois en développement). */
  sortir() {
    this.rangs.forEach(r => r.liberer())
    this.rangs.clear()
    this.porteurs = []
    this.prises.forEach(rendre => rendre())
    this.prises.clear()
    this.pres = this.fond = this.regie = this.depuis = undefined
  }

  recomposer() {
    this.aComposer = true
  }

  /** Vrai quand rien de ce qui se voit du lot ne manque à l'image. */
  get garni() {
    return !this.visible || !this.plan?.instances.length || this.rangs.size > 0
  }

  /** Taille apparente de chaque pied, et ce que coûterait leur détail à chaque hauteur de seuil. */
  mesurer(vue: Vue, charge: Float64Array) {
    const { plan, rapports, boite } = this
    if (!plan?.instances.length) return
    this.groupe.updateWorldMatrix(true, false)
    const { matrixWorld } = this.groupe
    champ.setFromProjectionMatrix(local.multiplyMatrices(vue.projection, matrixWorld))
    oeil.copy(vue.oeil).applyMatrix4(local.copy(matrixWorld).invert())
    const port = plan.ligneux ? "ligneux" : "herbe"
    const seuil = (plan.modele && !this.entier ? SEUIL : SEUIL_LOCAL)[port]
    const { elancement, entier, detailles } = this
    const plusGrand = plan.instances.reduce((m, p) => Math.max(m, p.size), 0) * Math.max(1, elancement)
    const auMieux = plusGrand * vue.echelle / Math.max(0.05, boite.distanceToPoint(oeil))
    const dansLeChamp = champ.intersectsBox(boite)
    if (auMieux > VISIBLE && dansLeChamp && !this.visible) this.visible = this.aComposer = true
    if (auMieux < seuil * RETENUE) return void rapports.fill(0)

    let meilleur = 0
    plan.instances.forEach((p, i) => {
      const h = p.size * elancement, rayon = Math.max(p.size, h) / 2
      centre.set(p.x, plan.baseY + (p.y ?? 0) + h / 2, p.z)
      const distance = centre.distanceTo(oeil)
      // Un peu au-delà du cadre : le détail est en place quand la vue tourne. Et il
      // reste à ceux qui en sortent, tant qu'ils sont proches.
      const utile = detailles[i] || champ.planes.every(plan => plan.distanceToPoint(centre) > -1.2 * rayon - 0.12 * distance)
      rapports[i] = utile ? 2 * rayon * vue.echelle / Math.max(0.05, distance - rayon) / seuil : 0
      meilleur = Math.max(meilleur, rapports[i])
    })
    if (entier) {
      // Un lot très dense passe en détail de plus près, pour limiter le coût du zoom.
      return void rapports.fill(meilleur / Math.sqrt(Math.max(1, rapports.length / (plan.ligneux ? 10 : 55))))
    }
    if (!dansLeChamp) return
    const cout = this.coutDetail()
    for (const r of rapports) if (r >= 1) charge[Math.min(charge.length - 1, Math.floor(Math.log2(r) * QUART))] += cout
  }

  private coutDetail() {
    const { modele, ligneux, tirage } = this.plan!
    if (tirage) return tirage.triangles
    const charge = modele && this.regie!.cache.lire(modele.url)
    return charge ? triangles(charge.parts) : ligneux ? 25000 : 8000
  }

  choisir(exigence: number) {
    const { rapports, detailles } = this
    const limite = this.plan && this.entier ? 1 : exigence
    this.nbDetailles = 0
    for (let i = 0; i < rapports.length; i++) {
      const oui = rapports[i] >= limite * (detailles[i] ? RETENUE : 1) ? 1 : 0
      if (oui !== detailles[i]) {
        detailles[i] = oui
        this.aComposer = true
      }
      this.nbDetailles += oui
    }
  }

  composer(maintenant: number) {
    const { plan, regie, nbDetailles } = this
    if (!this.aComposer || !plan || !regie) return
    this.aComposer = false
    const { cache } = regie, { modele } = plan, n = plan.instances.length
    this.demanderModeles()

    // Tirer une haie ou un port flétri coûte : seulement ce qui sera montré.
    const detaille = modele && nbDetailles ? this.source(modele.url, true) : undefined
    const leger = modele?.loin && (nbDetailles < n || !detaille) ? this.source(modele.loin, false) : undefined
    const attendu = (url?: string) => url ? !cache.lire(url) && !cache.enEchec(url) : !!plan.attente
    const vientDetaille = attendu(modele?.url), vientLeger = attendu(modele?.loin)
    const avantPres = this.pres ?? this.fond, avantFond = this.fond ?? this.pres
    let pres: Source | undefined, fond: Source | undefined
    if (maintenant < this.echeance && avantPres && ((nbDetailles > 0 && vientDetaille) || (nbDetailles < n && vientLeger))) {
      pres = avantPres
      fond = avantFond
      regie.reveiller(this.echeance - maintenant)
    } else {
      fond = leger ?? (vientLeger ? avantFond : undefined)
      pres = detaille ?? leger ?? (vientDetaille ? avantPres : undefined)
    }

    // Au premier affichage, attendre le modèle ; hors du champ, rien ne presse.
    const vide = !this.rangs.size && n > 0 && ((nbDetailles < n && !fond && vientLeger) || (nbDetailles > 0 && !pres && vientDetaille))
    if (vide && this.visible) this.depuis ??= maintenant
    const debut = this.depuis ?? maintenant
    const limite = Math.min(Math.max(debut, regie.arrivage) + ATTENTE, debut + ATTENTE_MAX)
    const patienter = vide && maintenant < limite
    if (patienter && this.visible) regie.reveiller(limite - maintenant)

    // Une forme locale coûte à construire : seulement si des pieds l'attendent.
    const locale = (detail: boolean) => patienter ? undefined : this.locale(detail)
    const sources = [nbDetailles < n ? fond ?? locale(false) : undefined, nbDetailles ? pres ?? locale(!vientDetaille) : undefined]
    this.fond = sources[0]?.locale ? undefined : sources[0]
    this.pres = sources[1]?.locale ? undefined : sources[1]
    const [lointain, proche] = sources.map(source => {
      if (!source) return
      let rang = this.rangs.get(source.cle)
      if (rang?.nombre !== n) {
        rang?.liberer()
        this.rangs.set(source.cle, rang = new Rang(source, n))
        for (const { mesh } of rang.pieces) this.groupe.add(mesh)
      }
      rang.poser(plan)
      return rang
    })
    this.rangs.forEach(r => { if (r.nombre !== n) r.presence.fill(0) })
    this.detailles.forEach((d, i) => {
      const rang = d ? proche : lointain
      if (rang) this.confier(i, rang)
    })
    // Ceux qui partent restent à leur place le temps du fondu.
    this.derniereImage = maintenant
    this.rafraichir()
  }

  /** Un pied passe d'un modèle à l'autre sans jamais disparaître : l'un se retire quand l'autre se montre. */
  private confier(pied: number, rang: Rang) {
    const ancien = this.porteurs[pied]
    if (ancien === rang) return
    this.porteurs[pied] = rang
    const visible = ancien && ancien.presence[pied] > 0 && ancien.nombre === rang.nombre
    this.rangs.forEach(r => {
      if (r === rang) return
      r.voulus[pied] = 0
      r.presence[pied] = r === ancien && visible ? 1 - rang.presence[pied] : 0
    })
    rang.voulus[pied] = 1
    rang.presence[pied] = visible ? Math.max(rang.presence[pied], 0.001) : 1
  }

  /** Fait avancer les fondus en cours ; rend vrai tant qu'il en reste. */
  avancer(maintenant: number) {
    // Une image lente ne doit pas escamoter le passage.
    const pas = Math.min(0.34, (maintenant - this.derniereImage) / FONDU)
    this.derniereImage = maintenant
    let bouge = false
    for (const { presence, voulus } of this.rangs.values()) {
      for (let i = 0; i < presence.length; i++) {
        const but = voulus[i]
        if (presence[i] === but) continue
        presence[i] = but ? Math.min(1, presence[i] + pas) : Math.max(0, presence[i] - pas)
        bouge = true
      }
    }
    if (bouge) this.rafraichir()
    return bouge
  }

  private rafraichir() {
    for (const [cle, rang] of this.rangs) {
      if (rang.presence.some(p => p > 0)) {
        rang.afficher()
        continue
      }
      rang.liberer()
      this.rangs.delete(cle)
    }
  }

  /** Le détail n'est demandé que pour des pieds proches et visibles ; le léger pour tous, les visibles d'abord. */
  private demanderModeles() {
    const { modele } = this.plan!, { cache } = this.regie!
    const voulus = new Map<string, number>()
    if (modele?.loin && (this.visible || this.regie!.avance)) voulus.set(modele.loin, this.visible ? PRIORITE.leger : PRIORITE.horsChamp)
    if (modele && this.nbDetailles) voulus.set(modele.url, PRIORITE.detail)
    for (const [url, rendre] of this.prises) {
      if (voulus.has(url)) continue
      rendre()
      this.prises.delete(url)
    }
    for (const [url, priorite] of voulus) if (!this.prises.has(url)) this.prises.set(url, cache.tenir(url, priorite))
  }

  /** Pièces d'un fichier déjà chargé. */
  private source(url: string, proche: boolean): Source | undefined {
    const { modele, tirage, fletri = 0 } = this.plan!, { cache } = this.regie!
    const m = cache.lire(url)
    if (!m) return
    const cle = tirage ? [tirage.cle, proche ? "pres" : "loin"].join("/") : String(fletri)
    const parts = tirage ? tirer(m, cle, () => tirage.faire(m, proche)) : pieces(m, fletri)
    if (!parts.length) return
    const { reference, diametre, hauteur } = modele!
    const source = { cle: [url, cle].join("/"), parts, unite: reference, bas: 0, haut: 1, locale: false, tenir: () => cache.tenir(url) }
    // Un fichier d'essai sans fiche se mesure ; le catalogue pose le collet à l'origine.
    if (!reference) return { ...source, unite: m.baseDim, bas: m.minY }
    if (proche || tirage) return source
    // Des rameaux plus grands débordent de la couronne : la version légère reprend
    // l'emprise du modèle détaillé, pour que rien ne bouge au passage de l'une à l'autre.
    const large = borner(diametre / m.baseDim), haut = borner(hauteur / m.hauteur)
    return { ...source, unite: reference / large, haut: haut / large }
  }

  private locale(detail: boolean): Source {
    const { forme, hauteurForme = 1 } = this.plan!
    return { ...forme(detail), unite: 1, bas: 0, haut: hauteurForme, locale: true }
  }
}

/** Décide à chaque image quels pieds de la scène méritent leur modèle détaillé. */
export class Regie {
  private readonly lots = new Set<Lot>()
  private readonly charge = new Float64Array(48)
  private readonly vue: Vue = { oeil: new THREE.Vector3(), projection: new THREE.Matrix4(), echelle: 1 }
  private readonly prevus = new Set<string>()
  private invalider = () => {}
  private minuterie?: ReturnType<typeof setTimeout>
  private reveil = Infinity
  /** Dernière fois qu'un modèle est arrivé : tant que la scène se garnit, inutile de la remplir de formes grossières. */
  arrivage = -Infinity
  /** La carte graphique prépare de quoi dessiner ce qui vient d'arriver : aucune image d'ici là. */
  prepare = false
  /** Tous les lots présents ont été mesurés par une image. */
  private parcourue = false

  /**
   * `budget` : triangles des modèles détaillés affichés ensemble.
   * `avance` : stades voisins chargés d'avance, au plus. À 0, rien de ce qui
   * est hors du champ n'est téléchargé non plus.
   */
  constructor(readonly cache: CacheGlb, readonly budget: number, readonly avance = 30) {}

  /** Relie la scène ; la fonction rendue la détache. */
  brancher(invalider: () => void) {
    this.invalider = invalider
    const taire = this.cache.ecouter(() => {
      this.arrivage = performance.now()
      this.actualiser()
    })
    return () => {
      taire()
      clearTimeout(this.minuterie)
      this.reveil = Infinity
      this.invalider = () => {}
    }
  }

  ajouter(lot: Lot) {
    this.lots.add(lot)
    this.parcourue = false
    lot.entrer(this)
    this.demander()
    return () => {
      this.lots.delete(lot)
      lot.sortir()
    }
  }

  demander() {
    this.invalider()
  }

  private actualiser() {
    this.lots.forEach(l => l.recomposer())
    this.demander()
  }

  /** Redessine dans `delai` ms, même si rien ne bouge d'ici là. La plus proche échéance l'emporte. */
  reveiller(delai: number) {
    const reveil = performance.now() + delai + 20
    if (reveil >= this.reveil) return
    clearTimeout(this.minuterie)
    this.reveil = reveil
    this.minuterie = setTimeout(() => {
      this.reveil = Infinity
      this.actualiser()
    }, delai + 20)
  }

  /** Vrai quand toutes les plantes visibles sont dessinées, au moins dans leur version légère. */
  garnie() {
    return !this.prepare && this.parcourue && [...this.lots].every(l => l.garni)
  }

  /** Avant le dessin de chaque image. */
  image(camera: THREE.Camera, hauteur: number, maintenant = performance.now()) {
    const { vue, charge, lots, cache } = this
    camera.updateMatrixWorld()
    vue.oeil.setFromMatrixPosition(camera.matrixWorld)
    vue.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    vue.echelle = hauteur / 2 * camera.projectionMatrix.elements[5]
    charge.fill(0)
    lots.forEach(l => l.mesurer(vue, charge))
    const exigence = this.exigence()
    let fondu = false
    lots.forEach(l => {
      l.choisir(exigence)
      l.composer(maintenant)
      fondu = l.avancer(maintenant) || fondu
    })
    this.parcourue = true
    if (fondu) this.demander()
    if (this.avance && cache.auRepos()) this.prevoir()
  }

  /** Une seule fois par date : un voisin rendu faute de place n'est pas redemandé à chaque image. */
  private prevoir() {
    const { prevus, cache } = this
    const voulus = new Set([...new Set([...this.lots].flatMap(l => l.voisins))].slice(0, this.avance))
    for (const url of prevus) if (!voulus.has(url)) prevus.delete(url)
    for (const url of voulus) {
      if (prevus.has(url)) continue
      prevus.add(url)
      cache.prevoir(url)
    }
  }

  /** Relève le seuil, s'il le faut, pour tenir dans le budget : les plus gros à l'écran d'abord. */
  private exigence() {
    let total = 0
    for (let i = this.charge.length - 1; i >= 0; i--) {
      total += this.charge[i]
      if (total > this.budget) return 2 ** ((i + 1) / QUART)
    }
    return 1
  }
}
