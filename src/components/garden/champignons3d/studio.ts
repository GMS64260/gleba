import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { creerCacheGlb, type CacheGlb } from "../garden3d/GltfModels"
import { adresseModele } from "./catalogue"
import type { Montage, PieceMontree } from "./choix"
import { CHAMPIGNONS } from "./dossier"
import { livrer } from "./livraison"
import { ombrePortee } from "./ombre"

const RAD = Math.PI / 180
const vecteur = () => new THREE.Vector3()
const url = (p: PieceMontree) => adresseModele(CHAMPIGNONS, p.fichier)

/** Partie de la scène que les titres et les commandes posés dessus laissent libre, en pixels. */
export interface Zone { x: number; y: number; w: number; h: number }

interface Ecoute {
  /** Mètres par pixel, à chaque image. */
  onEchelle: (metresParPixel: number) => void
  /** La carte graphique a repris la main : il faut refaire le studio. */
  onPerte: () => void
  /** La rotation s'est arrêtée d'elle-même, parce qu'on a pris la vue en main. */
  onArret: () => void
}

/** Téléphones et tablettes : moins de mémoire graphique et souvent le réseau mobile. */
export const petitAppareil = () => window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820
const peuDeMemoire = () => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4

/** Un spécimen sur un sol transparent, éclairé comme en studio et vu sans perspective : la règle graduée vaut partout. */
export class Studio {
  readonly canvas = document.createElement("canvas")
  private readonly reserve: CacheGlb
  private readonly rendu: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.0001, 12)
  private readonly soleil = new THREE.DirectionalLight(0xffefd9, 2.68)
  private readonly ombre: ReturnType<typeof ombrePortee>
  private readonly controles: OrbitControls
  private readonly reflets: THREE.WebGLRenderTarget
  private objets = new THREE.Group()
  /** Ce sur quoi se règle le cadre ; les objets eux-mêmes, sauf mention contraire. */
  private repere = this.objets
  private readonly boite = new THREE.Box3()
  private readonly enveloppe = new THREE.Box3()
  private tenues: (() => void)[] = []
  private demande?: AbortController
  private cadre?: { cle: string; hauteur: number }
  private angle: [number, number] = [24, 19]
  private zone: Zone = { x: 0, y: 0, w: 1, h: 1 }
  private taille = { l: 0, h: 0 }
  private tour = 0

  constructor(hote: HTMLElement, private readonly ecoute: Ecoute) {
    const petit = petitAppareil(), rendu = this.rendu = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true })
    this.reserve = creerCacheGlb(petit ? { simultanes: 4, reserve: 60e6, alleger: peuDeMemoire() } : {})
    rendu.setClearColor(0, 0)
    rendu.toneMapping = THREE.ACESFilmicToneMapping
    rendu.toneMappingExposure = 0.927
    rendu.shadowMap.enabled = true
    rendu.shadowMap.type = THREE.PCFShadowMap
    rendu.shadowMap.autoUpdate = false
    const pmrem = new THREE.PMREMGenerator(rendu), piece = new RoomEnvironment()
    this.reflets = pmrem.fromScene(piece, 0.04)
    this.scene.environment = this.reflets.texture
    this.scene.environmentIntensity = 0.264
    pmrem.dispose()
    piece.dispose()
    const { soleil } = this
    soleil.castShadow = true
    soleil.shadow.mapSize.setScalar(1536)
    soleil.shadow.bias = -0.00019
    soleil.shadow.radius = 3.65
    const contre = new THREE.DirectionalLight(0xfff2dc, 1.416), doux = new THREE.DirectionalLight(0xdce9ff, 0.528)
    contre.position.set(1.48, 2.5, -2.6)
    doux.position.set(2, 0.381, 1.36)
    this.scene.add(new THREE.HemisphereLight(0xfffef9, 0xcac1b2, 1.014), soleil, soleil.target, contre, doux, this.objets)
    this.ombre = ombrePortee(rendu, this.scene)
    const o = this.controles = new OrbitControls(this.camera, this.canvas)
    Object.assign(o, { minZoom: 0.42, maxZoom: 9, zoomSpeed: 0.87, rotateSpeed: 0.765, panSpeed: 0.775, minPolarAngle: 0.014, maxPolarAngle: Math.PI - 0.014 })
    o.addEventListener("change", this.dessiner)
    o.addEventListener("start", this.prendreEnMain)
    this.canvas.addEventListener("webglcontextlost", this.perdre)
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%" })
    hote.append(this.canvas)
  }

  /** Fait venir un montage et l'affiche ; un montage demandé ensuite le remplace avant même qu'il n'arrive. */
  async montrer({ fines, legeres, repere, cadre, angle }: Montage): Promise<"fine" | "legere" | "panne" | "remplace"> {
    this.demande?.abort()
    const { signal } = this.demande = new AbortController()
    const adresses = (pieces: PieceMontree[]) => [...new Set([...pieces, ...repere ?? []].map(url))]
    const version = await livrer(this.reserve, { fines: adresses(fines), legeres: adresses(legeres) }, signal, v =>
      this.poser(v === "fine" ? fines : legeres, repere, cadre, angle))
    return version ?? (signal.aborted ? "remplace" : "panne")
  }

  private poser(pieces: PieceMontree[], repere: PieceMontree[] | undefined, cle: string, angle: [number, number]) {
    const tenues = [...new Set([...pieces, ...repere ?? []].map(url))].map(u => this.reserve.tenir(u))
    this.tenues.forEach(rendre => rendre())
    this.tenues = tenues
    this.scene.remove(this.objets)
    this.objets = this.assembler(pieces)
    this.scene.add(this.objets)
    this.repere = repere ? this.assembler(repere) : this.objets
    this.boite.setFromObject(this.objets, true)
    this.enveloppe.setFromObject(this.repere, true)
    const centre = this.boite.getCenter(vecteur()), long = this.boite.getSize(vecteur()).length(), { soleil } = this
    soleil.target.position.copy(centre)
    soleil.position.set(-2.39, 2.91, 1.74).multiplyScalar(long).add(centre)
    soleil.shadow.normalBias = long * 0.000596
    Object.assign(soleil.shadow.camera, { left: -long * 0.55, right: long * 0.55, bottom: -long * 0.55, top: long * 0.55, near: long * 2.7, far: long * 5.58 })
    soleil.shadow.camera.updateProjectionMatrix()
    this.rendu.shadowMap.needsUpdate = true
    this.ombre.projeter(this.boite, this.camera)
    this.angle = angle
    if (this.cadre?.cle === cle) this.dessiner()
    else this.cadrer(undefined, cle)
  }

  private assembler(pieces: PieceMontree[]) {
    const ensemble = new THREE.Group()
    for (const p of pieces) {
      const groupe = new THREE.Group()
      for (const { geometry, material, matrix } of this.reserve.lire(url(p))!.parts) {
        const maille = new THREE.Mesh(geometry, material)
        maille.castShadow = maille.receiveShadow = true
        maille.frustumCulled = false
        if (matrix) matrix.decompose(maille.position, maille.quaternion, maille.scale)
        groupe.add(maille)
      }
      groupe.scale.setScalar(p.echelle)
      groupe.rotation.set(0, p.angle, p.roulis, "YXZ")
      groupe.position.set(...p.position)
      groupe.userData.place = p.place
      ensemble.add(groupe)
    }
    ensemble.updateMatrixWorld(true)
    return ensemble
  }

  /** Taille du canevas et de sa zone libre, en pixels. */
  dimensionner(l: number, h: number, zone: Zone) {
    if (l < 1 || h < 1 || zone.w < 1 || zone.h < 1) return
    const pixels = Math.min(window.devicePixelRatio || 1, 2, 2240 / Math.max(l, h))
    const memes = this.taille.l === l && this.taille.h === h && this.rendu.getPixelRatio() === pixels && (["x", "y", "w", "h"] as const).every(c => zone[c] === this.zone[c])
    if (memes) return
    this.taille = { l, h }
    this.zone = zone
    this.rendu.setPixelRatio(pixels)
    this.rendu.setSize(l, h, false)
    if (this.cadre) this.cadrer()
  }

  /** Remet le spécimen entier dans la zone libre, vu sous cet angle. */
  cadrer([azimut, hauteur] = this.angle, cle = this.cadre?.cle ?? "") {
    if (!this.taille.l) { this.cadre = { cle, hauteur: 1 }; return }
    const az = azimut * RAD, el = hauteur * RAD, { zone, taille, camera } = this
    const z = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    const x = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), y = vecteur().crossVectors(z, x)
    const centre = this.enveloppe.getCenter(vecteur()), point = vecteur()
    // Les vrais contours, et non la boîte : les aiguillons de l'hydne et les brins de la botte comptent.
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity
    this.repere.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const sommets = (o.geometry as THREE.BufferGeometry).attributes.position
      for (let i = 0; i < sommets.count; i++) {
        point.fromBufferAttribute(sommets, i).applyMatrix4(o.matrixWorld).sub(centre)
        const u = point.dot(x), v = point.dot(y)
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
      }
    })
    if (u1 < u0) return
    const haut = Math.max(v1 - v0, (u1 - u0) * zone.h / zone.w) * 1.06
    centre.addScaledVector(x, (u0 + u1) / 2).addScaledVector(y, (v0 + v1) / 2)
    this.cadre = { cle, hauteur: haut }
    // Le canevas couvre toute la scène, pour ne pas couper le modèle quand on le rapproche.
    const parPixel = haut / zone.h, l = taille.l * parPixel, h = taille.h * parPixel
    const dx = l / 2 - (zone.x + zone.w / 2) * parPixel, dy = (zone.y + zone.h / 2) * parPixel - h / 2
    const distance = Math.max(this.enveloppe.getSize(vecteur()).length(), h) * 2.87
    Object.assign(camera, { left: dx - l / 2, right: dx + l / 2, top: dy + h / 2, bottom: dy - h / 2, near: distance * 0.001, far: distance * 7, zoom: 1 })
    camera.position.copy(centre).addScaledVector(z, distance)
    camera.lookAt(centre)
    camera.updateProjectionMatrix()
    this.controles.target.copy(centre)
    this.controles.update()
    this.dessiner()
  }

  zoomer(facteur: number) {
    const { camera, controles } = this
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * facteur, controles.minZoom, controles.maxZoom)
    camera.updateProjectionMatrix()
    this.dessiner()
  }

  /** Déplace la caméra autour du spécimen, en degrés. */
  tourner(azimut: number, hauteur = 0) {
    const { camera, controles: o } = this
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(o.target))
    s.theta += azimut * RAD
    s.phi = THREE.MathUtils.clamp(s.phi - hauteur * RAD, o.minPolarAngle, o.maxPolarAngle)
    camera.position.setFromSpherical(s).add(o.target)
    o.update()
  }

  /** Lance ou arrête la rotation lente. */
  pivoter(oui: boolean) {
    cancelAnimationFrame(this.tour)
    if (!oui) return
    let avant = 0
    const pas = (t: number) => {
      if (avant) this.tourner(Math.min(50, t - avant) * 0.016)
      avant = t
      this.tour = requestAnimationFrame(pas)
    }
    this.tour = requestAnimationFrame(pas)
  }

  /** Place de l'étagère dessinée à cet endroit de l'écran. */
  viser(clientX: number, clientY: number): number | undefined {
    const { left, top, width, height } = this.canvas.getBoundingClientRect(), rayon = new THREE.Raycaster()
    rayon.setFromCamera(new THREE.Vector2((clientX - left) * 2 / width - 1, 1 - (clientY - top) * 2 / height), this.camera)
    return rayon.intersectObjects(this.objets.children, true)[0]?.object.parent?.userData.place
  }

  private readonly prendreEnMain = () => this.ecoute.onArret()

  private readonly perdre = (e: Event) => {
    e.preventDefault()
    this.ecoute.onPerte()
  }

  private readonly dessiner = () => {
    const { camera, cadre } = this
    if (!cadre || !this.taille.l) return
    // Vu de dessous, le sol cacherait les lames.
    this.ombre.sol.visible = camera.position.y > this.controles.target.y
    this.rendu.render(this.scene, camera)
    this.ecoute.onEchelle((camera.top - camera.bottom) / camera.zoom / this.taille.h)
  }

  liberer() {
    this.demande?.abort()
    cancelAnimationFrame(this.tour)
    this.canvas.removeEventListener("webglcontextlost", this.perdre)
    this.controles.dispose()
    this.tenues.forEach(rendre => rendre())
    this.reserve.liberer()
    this.ombre.liberer()
    this.soleil.shadow.dispose()
    this.reflets.dispose()
    this.rendu.dispose()
    // Le navigateur ne garde qu'une poignée de contextes ouverts à la fois.
    this.rendu.forceContextLoss()
    this.canvas.remove()
  }
}
