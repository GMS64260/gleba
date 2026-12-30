import * as THREE from "three"

/** Hauteur des arbres et des bâtiments, au-delà de laquelle une ombre peut manquer. */
const HAUTEUR = 14

/** Temps laissé entre deux dessins des ombres (ms), selon que la vue bouge ou est posée sur un jardin qui change. */
const RYTHME = { mouvement: 400, pose: 90 }
/** Écart de soleil (radians) qui se voit : l'heure qu'on fait glisser est suivie à chaque image. */
const ECART = 0.01

/** Dit, image après image, s'il est temps de redessiner toutes les ombres. */
export function creerRythme() {
  let dernier = -Infinity
  const pose = new THREE.Vector3()
  return (soleil: THREE.Vector3, immobile: boolean, maintenant: number) => {
    const attendre = maintenant - dernier <= (immobile ? RYTHME.pose : RYTHME.mouvement)
    if (attendre && pose.distanceTo(soleil) <= ECART) return false
    dernier = maintenant
    pose.copy(soleil)
    return true
  }
}

export interface Cadre {
  centre: THREE.Vector3
  /** Côté du carré de sol couvert, en mètres. */
  cote: number
}

/**
 * Morceau de sol que la carte d'ombre fine doit couvrir. Il part du bord bas de
 * l'image et s'étend assez loin pour que le passage à la carte du jardin entier
 * se fasse à netteté égale. `jardin` est le côté couvert par cette dernière.
 */
export function cadreProche(camera: THREE.PerspectiveCamera, jardin: number, cadre: Cadre) {
  const oeil = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
  const viser = (y: number) => {
    const d = new THREE.Vector3(0, y, 0.5).unproject(camera).sub(oeil).normalize()
    // Un rayon qui passe au-dessus de l'horizon s'arrête au bord du jardin.
    const t = d.y < -0.01 ? Math.min(jardin, Math.max(0.3, oeil.y) / -d.y) : jardin
    return { point: oeil.clone().addScaledVector(d, t).setY(0), distance: t }
  }
  const bas = viser(-1), milieu = viser(0)
  const cote = Math.min(jardin, Math.max(3, Math.sqrt(bas.distance * jardin * 1.25)))
  // Paliers : la finesse ne change pas à chaque cran de molette.
  cadre.cote = Math.min(jardin, 2 ** (Math.ceil(Math.log2(cote) * 2) / 2))
  const vers = milieu.point.sub(bas.point)
  const portee = vers.length()
  cadre.centre.copy(bas.point)
  if (portee > 1e-3) cadre.centre.addScaledVector(vers, Math.min(1, cadre.cote * 0.42 / portee))
  return cadre
}

/**
 * Oriente la caméra d'ombre du soleil sur un carré de sol. Elle se déplace par
 * pas entiers de seize points : les ombres ne tremblent pas quand la vue glisse.
 */
export function poserOmbre(lumiere: THREE.DirectionalLight, soleil: THREE.Vector3, { centre, cote }: Cadre) {
  const { shadow, target } = lumiere
  const points = shadow.mapSize.x
  const haut = Math.max(0.05, soleil.y), plat = Math.sqrt(1 - Math.min(1, haut * haut))
  // Vu du soleil, le sol est raccourci et les hauteurs s'y ajoutent.
  const relief = Math.min(HAUTEUR, cote * 0.5)
  const large = cote / 2
  const long = Math.min(large * 1.2, large * haut + relief / 2 * plat)
  const droite = new THREE.Vector3(soleil.z, 0, -soleil.x).normalize()
  const montant = new THREE.Vector3().crossVectors(soleil, droite)
  const vise = new THREE.Vector3(centre.x, relief * 0.4, centre.z)
  const pasX = 2 * large / points * 16, pasY = 2 * long / points * 16
  // Dans l'axe du soleil, l'image ne dépend pas de la distance : de grands pas suffisent.
  const pasZ = cote / 6
  const cran = (axe: THREE.Vector3, pas: number) => Math.round(vise.dot(axe) / pas) * pas
  const place = new THREE.Vector3()
    .addScaledVector(droite, cran(droite, pasX)).addScaledVector(montant, cran(montant, pasY)).addScaledVector(soleil, cran(soleil, pasZ))
  // Assez de recul pour qu'un arbre hors champ porte son ombre dans l'image.
  const recul = cote + pasZ + HAUTEUR / Math.max(0.12, haut)
  const o = shadow.camera
  const source = place.clone().addScaledVector(soleil, recul)
  const change = place.distanceToSquared(target.position) > 1e-8 || source.distanceToSquared(lumiere.position) > 1e-8
    || o.right !== large || o.top !== long
  if (!change) return false
  target.position.copy(place)
  lumiere.position.copy(source)
  o.left = -large; o.right = large; o.top = long; o.bottom = -long
  o.near = 0.1; o.far = 2 * recul
  o.updateProjectionMatrix()
  const texel = 2 * large / points
  shadow.normalBias = 1.15 * texel
  shadow.bias = -0.35 * texel / o.far
  return true
}
