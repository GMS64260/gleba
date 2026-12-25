// Scène de tournage : le plan 3D de l'application, piloté image par image.
// La page n'anime rien d'elle-même : `window.film.image(...)` pose la date, le
// soleil et la caméra, attend les modèles, dessine, puis rend le JPEG.
import React from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { useThree } from "@react-three/fiber"
import * as THREE from "three"

import Garden3DScene from "../../../src/components/garden/garden3d/Garden3DScene"
import { useCatalogue3D } from "../../../src/components/garden/garden3d/modeles"
import { directionSoleil } from "../../../src/components/garden/garden3d/soleil"
import { Decor } from "../../../src/components/vitrine/Decor"
import { fermeAuJour } from "../../../src/lib/vitrine/ferme-demo"

const requetes = { enCours: 0 }
const fetchNatif = window.fetch.bind(window)
window.fetch = async (...args) => {
  requetes.enCours++
  try {
    const r = await fetchNatif(...args)
    const tampon = r.arrayBuffer.bind(r)
    r.arrayBuffer = () => {
      requetes.enCours++
      return tampon().finally(() => setTimeout(() => requetes.enCours--, 60))
    }
    return r
  } finally {
    requetes.enCours--
  }
}

let etat3D = null
function Prise() {
  etat3D = useThree()
  return null
}

let poser = null
function Plateau() {
  const [vue, setVue] = React.useState({ jour: 195, heure: 14, cadrage: undefined, paysage: false, decor: true, etiquettes: false, planche: null })
  poser = setVue
  const catalogue = useCatalogue3D(true)
  const jour = Math.floor(vue.jour)
  // `semaine` impose la végétation d'une autre semaine (fondu entre deux stades
  // des arbres) sans toucher ni aux cultures, ni au soleil du jour.
  const data = React.useMemo(() => {
    const ferme = fermeAuJour(jour)
    return vue.semaine ? { ...ferme, semaine: vue.semaine } : ferme
  }, [jour, vue.semaine])
  return (
    <Garden3DScene
      data={data}
      paysage={vue.paysage}
      heureSolaire={vue.heure}
      cadrage={vue.cadrage}
      showLabels={vue.etiquettes}
      selectedPlancheId={vue.planche}
    >
      <Prise />
      {vue.decor && catalogue && (
        <Decor semaine={data.semaine} soleil={directionSoleil(data.semaine, vue.heure, 46.5, data.jourAnnee)[1]} ciels={60} />
      )}
    </Garden3DScene>
  )
}
createRoot(document.getElementById("plateau")).render(<Plateau />)

const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const chargement = { actif: false }
THREE.DefaultLoadingManager.onStart = () => { chargement.actif = true }
THREE.DefaultLoadingManager.onLoad = () => { chargement.actif = false }
const occupe = () => requetes.enCours > 0 || chargement.actif

// Les niveaux de détail se décident pendant l'image : on joue les calculs sans
// dessiner jusqu'à ce que plus aucun modèle ne soit demandé, puis on dessine
// une seule fois. Le dessin logiciel est de loin l'étape la plus lente.
async function stabiliser() {
  const { gl, scene, camera } = etat3D
  const dessiner = gl.render
  gl.render = () => {}
  try {
    let calmes = 0
    for (let i = 0; i < 600 && calmes < 3; i++) {
      if (occupe()) { calmes = 0; await pause(20); continue }
      camera.updateMatrixWorld()
      scene.updateMatrixWorld()
      flushSync(() => etat3D.advance(performance.now() / 1000))
      await pause(0)
      calmes = occupe() ? 0 : calmes + 1
    }
  } finally {
    gl.render = dessiner
  }
}

const dessinerScene = () => etat3D.gl.render(etat3D.scene, etat3D.camera)

/**
 * Lumière du film, à l'aube et au soir : l'application éclaire de 9 h à 15 h.
 * `soleil` et `ciel` = { couleur, force } ; `brume` = { couleur, pres, loin }.
 */
function eclairer(l) {
  if (!l) return
  const { scene } = etat3D
  scene.traverse((o) => {
    const r = o.isDirectionalLight ? l.soleil : o.isHemisphereLight ? l.ciel : null
    if (!r) return
    o.color.set(r.couleur)
    if (r.sol) o.groundColor.set(r.sol)
    o.intensity = r.force
  })
  if (l.brume && scene.fog) {
    scene.fog.color.set(l.brume.couleur)
    scene.fog.near = l.brume.pres
    scene.fog.far = l.brume.loin
  }
}

let toile = null
function surToile(alpha) {
  const source = etat3D.gl.domElement
  toile ??= document.createElement("canvas")
  if (toile.width !== source.width || toile.height !== source.height) Object.assign(toile, { width: source.width, height: source.height })
  const ctx = toile.getContext("2d")
  ctx.globalAlpha = alpha
  ctx.drawImage(source, 0, 0)
}

window.film = {
  pret: () => !!etat3D && !!poser,
  triangles: () => etat3D.gl.info.render.triangles,
  async preparer({ largeur, hauteur, ratio = 1 }) {
    etat3D.setFrameloop("never")
    etat3D.setDpr(ratio)
    etat3D.setSize(largeur, hauteur)
  },
  /** `fondu` : { semaine, poids } mélange la même vue avec la végétation d'une autre semaine. */
  async image(vue, { type = "image/jpeg", qualite = 0.95, champ, exposition, complet = true, ombres = true, fondu, lumiere, proche } = {}) {
    flushSync(() => poser((v) => ({ ...v, semaine: undefined, ...vue })))
    if (champ || proche) {
      if (champ) etat3D.camera.fov = champ
      // De très haut, le plan proche de l'application (3,5 cm) confond l'eau de la mare et le pré.
      if (proche) etat3D.camera.near = proche
      etat3D.camera.updateProjectionMatrix()
    }
    if (exposition) etat3D.gl.toneMappingExposure = exposition
    const t0 = performance.now()
    if (complet) await stabiliser()
    const t1 = performance.now()
    // Après les calculs : un changement de jour ou d'heure recrée les lampes.
    if (exposition) etat3D.gl.toneMappingExposure = exposition
    eclairer(lumiere)
    etat3D.gl.shadowMap.autoUpdate = ombres
    dessinerScene()
    let source = etat3D.gl.domElement
    if (fondu && fondu.poids > 0) {
      surToile(1)
      flushSync(() => poser((v) => ({ ...v, semaine: fondu.semaine })))
      await stabiliser()
      dessinerScene()
      surToile(fondu.poids)
      source = toile
    }
    const image = source.toDataURL(type, qualite)
    window.film.temps = [Math.round(t1 - t0), Math.round(performance.now() - t1)]
    return image
  },
}
