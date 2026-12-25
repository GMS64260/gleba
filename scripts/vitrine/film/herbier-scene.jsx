// Herbier en 3D : dessine une espèce à plusieurs stades, sur fond transparent,
// avec les modèles que le plan 3D de l'application utilise.
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"

const DOSSIER = "/dl/plan-3d/modeles/"
const chargeur = new GLTFLoader()
let rendu, scene, soleil, sol

function installer() {
  rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  rendu.setPixelRatio(1)
  rendu.setClearColor(0, 0)
  rendu.toneMapping = THREE.ACESFilmicToneMapping
  rendu.toneMappingExposure = 1.45
  rendu.shadowMap.enabled = true
  rendu.shadowMap.type = THREE.PCFSoftShadowMap
  scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight("#f4f8ff", "#c9b892", 2.1))
  soleil = new THREE.DirectionalLight("#fff2da", 3.1)
  soleil.castShadow = true
  soleil.shadow.mapSize.set(2048, 2048)
  soleil.shadow.bias = -0.0004
  soleil.shadow.normalBias = 0.004
  scene.add(soleil, soleil.target)
  sol = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.24, color: "#2a2114" }))
  sol.rotation.x = -Math.PI / 2
  sol.receiveShadow = true
  scene.add(sol)
}

async function modele(fichier) {
  const reponse = await fetch(DOSSIER + fichier)
  if (!reponse.ok) throw new Error("modèle absent : " + fichier)
  const { scene: objet } = await chargeur.parseAsync(await reponse.arrayBuffer(), "")
  objet.updateWorldMatrix(true, true)
  objet.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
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

/**
 * `stades` : [{ fichier }]. Chaque stade occupe une case de même largeur. La
 * taille affichée croît moins vite que la taille réelle, sinon une levée de
 * 5 cm serait invisible à côté d'un plant d'un mètre.
 */
async function dessiner(stades, { caseL, caseH, sur = 2, qualite = 0.8, exposant = 0.5 }) {
  const charges = []
  for (const s of stades) charges.push(await modele(s.fichier))
  const n = charges.length
  const L = n * caseL, H = caseH
  const proportion = caseH / caseL
  const mesure = ({ taille }) => Math.max(taille.y / (proportion * 0.84), Math.max(taille.x, taille.z) / 0.94)
  const max = Math.max(...charges.map(mesure))
  const groupe = new THREE.Group()
  charges.forEach((c, i) => {
    const m = mesure(c)
    const echelle = (Math.max(0.24, (m / max) ** exposant)) / m
    const support = new THREE.Group()
    const centre = c.boite.getCenter(new THREE.Vector3())
    c.objet.position.sub(new THREE.Vector3(centre.x, c.boite.min.y, centre.z))
    support.add(c.objet)
    support.scale.setScalar(echelle)
    support.position.x = i + 0.5 - n / 2
    support.rotation.y = 0.5
    groupe.add(support)
  })
  scene.add(groupe)
  const demi = n / 2 + 0.6
  Object.assign(soleil.shadow.camera, { left: -demi, right: demi, top: 1.9, bottom: -1.2, near: 0.1, far: 16 })
  soleil.shadow.camera.updateProjectionMatrix()
  soleil.position.set(-3.1, 6.2, 4.4)
  // Longue focale : les cases des bords ne partent pas en perspective.
  const haut = proportion, distance = 30
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(haut / 2 / distance) * 180) / Math.PI, n / haut, 1, 60)
  const pente = 0.17
  const vise = haut / 2 - 0.05
  camera.position.set(0, vise + Math.sin(pente) * distance, Math.cos(pente) * distance)
  camera.lookAt(0, vise, 0)
  rendu.setSize(L * sur, H * sur, false)
  rendu.render(scene, camera)
  const toile = document.createElement("canvas")
  toile.width = L
  toile.height = H
  const ctx = toile.getContext("2d")
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(rendu.domElement, 0, 0, L, H)
  const image = toile.toDataURL("image/webp", qualite)
  scene.remove(groupe)
  charges.forEach((c) => jeter(c.objet))
  return image
}

window.film = { pret: () => !!rendu, preparer: () => {}, dessiner }
installer()
