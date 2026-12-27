// Silhouettes d'arbres pour le décor lointain : chaque essence, à chaque
// saison, vue de profil sur fond transparent. Lumière neutre et sans correction
// de ton : c'est la scène d'arrivée qui éclaire.
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"

const DOSSIER = "/dl/plan-3d/modeles/"
const chargeur = new GLTFLoader()
const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
rendu.setPixelRatio(1)
rendu.setClearColor(0, 0)
rendu.toneMapping = THREE.NoToneMapping
rendu.shadowMap.enabled = true
rendu.shadowMap.type = THREE.PCFSoftShadowMap
const scene = new THREE.Scene()
scene.add(new THREE.HemisphereLight("#ffffff", "#b5ac94", 1.75))
const soleil = new THREE.DirectionalLight("#fffaf0", 2.3)
soleil.castShadow = true
soleil.shadow.mapSize.set(1024, 1024)
soleil.shadow.bias = -0.0006
soleil.shadow.normalBias = 0.01
Object.assign(soleil.shadow.camera, { left: -0.8, right: 0.8, top: 1.2, bottom: -0.6, near: 0.1, far: 12 })
soleil.position.set(-2.2, 3.9, 3.4)
soleil.target.position.set(0, 0.5, 0)
scene.add(soleil, soleil.target)

async function modele(fichier) {
  const reponse = await fetch(DOSSIER + fichier)
  if (!reponse.ok) throw new Error("modèle absent : " + fichier)
  const { scene: objet } = await chargeur.parseAsync(await reponse.arrayBuffer(), "")
  objet.updateWorldMatrix(true, true)
  objet.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true })
  const boite = new THREE.Box3().setFromObject(objet, true)
  return { objet, boite, taille: boite.getSize(new THREE.Vector3()) }
}

function jeter(objet) {
  objet.traverse((o) => {
    if (!o.isMesh) return
    o.geometry.dispose()
    for (const m of [o.material].flat()) {
      for (const v of Object.values(m)) if (v?.isTexture) { v.dispose(); v.image?.close?.() }
      m.dispose()
    }
  })
}

const planche = document.createElement("canvas")
const ctx = planche.getContext("2d")

window.film = {
  pret: () => true,
  preparer: () => {},
  commencer(largeur, hauteur) { planche.width = largeur; planche.height = hauteur },
  /** Dessine une essence dans sa colonne ; rend la part de la case occupée en hauteur par l'arbre adulte. */
  async essence(fichiers, colonne, { L, H, sur = 2 }) {
    const charges = []
    for (const f of fichiers) charges.push(await modele(f))
    const plein = charges[5]
    const largeur = Math.max(plein.taille.x, plein.taille.z), hauteur = plein.taille.y
    // Même échelle à toutes les saisons : l'arbre nu garde sa charpente en place.
    const echelle = Math.min((0.97 * L) / H / largeur, 0.965 / hauteur)
    const camera = new THREE.OrthographicCamera(-L / H / 2, L / H / 2, 1, 0, 0.1, 20)
    camera.position.set(0, 0, 8)
    rendu.setSize(L * sur, H * sur, false)
    charges.forEach((c, ligne) => {
      const support = new THREE.Group()
      const centre = c.boite.getCenter(new THREE.Vector3())
      c.objet.position.sub(new THREE.Vector3(centre.x, c.boite.min.y, centre.z))
      support.add(c.objet)
      support.scale.setScalar(echelle)
      support.rotation.y = 0.7
      scene.add(support)
      rendu.render(scene, camera)
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(rendu.domElement, colonne * L, ligne * H, L, H)
      scene.remove(support)
      jeter(c.objet)
    })
    return Math.round(echelle * hauteur * 1000) / 1000
  },
  terminer: (qualite) => planche.toDataURL("image/webp", qualite),
}
