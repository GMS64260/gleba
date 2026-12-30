import * as React from "react"
import { useThree } from "@react-three/fiber"
import * as THREE from "three"
import { ambiance, avecNuages, cielPour, type Ciel } from "./ciel"
import { cadreProche, creerRythme, poserOmbre, type Cadre } from "./ombres"
import { appareilLeger, atmosphere, couleurFond, coupole, poserCiel, reflets, RENDU, type Atmosphere } from "./voute"

interface LumiereProps {
  /** Côté du jardin affiché, en mètres. */
  size: number
  /** Direction unitaire du soleil (est, haut, sud). */
  soleil: [number, number, number]
}

const NUAGES = "/models/ciel/nuages.webp"

/** Nuages facultatifs : le ciel reste clair s'ils ne se chargent pas. */
function useNuages(air: Atmosphere) {
  const [prets, setPrets] = React.useState(false)
  React.useEffect(() => {
    let actif = true
    const texture = new THREE.TextureLoader().load(NUAGES, t => {
      if (!actif) return
      t.format = THREE.RedFormat
      t.wrapS = THREE.RepeatWrapping
      t.anisotropy = 2
      t.needsUpdate = true
      air.uNuages.value = t
      air.uCouvert.value = 1
      setPrets(true)
    }, undefined, () => {})
    return () => {
      actif = false
      air.uCouvert.value = 0
      texture.dispose()
    }
  }, [air])
  return prets
}

/**
 * Deux cartes d'ombre, redessinées seulement quand il le faut : pendant un
 * déplacement de la caméra, le jardin et ses ombres restent les mêmes ; pendant
 * la lecture de l'année, elles suivent d'assez près pour que rien ne se voie.
 */
function useOmbres(size: number, soleil: THREE.Vector3, leger: boolean) {
  const proche = React.useRef<THREE.DirectionalLight>(null)
  const loin = React.useRef<THREE.DirectionalLight>(null)
  const scene = useThree(s => s.scene)
  const invalidate = useThree(s => s.invalidate)
  const vers = React.useRef(soleil)
  React.useLayoutEffect(() => {
    const jardin = size * 1.58
    const fin: Cadre = { centre: new THREE.Vector3(), cote: jardin }, tout: Cadre = { centre: new THREE.Vector3(), cote: jardin }
    const vue = new THREE.Matrix4(), projection = new THREE.Matrix4()
    const refaire = creerRythme()
    const lumieres = [proche.current, loin.current].filter(l => l !== null)
    for (const l of lumieres) l.shadow.autoUpdate = false
    scene.onBeforeRender = (rendu, _, camera) => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return
      const immobile = vue.equals(camera.matrixWorld) && projection.equals(camera.projectionMatrix)
      vue.copy(camera.matrixWorld)
      projection.copy(camera.projectionMatrix)
      const toutRefaire = refaire(vers.current, immobile, performance.now()) || rendu.shadowMap.needsUpdate
      // Une image de plus, pour rattraper ce qui a changé entre-temps.
      if (!toutRefaire) invalidate()
      // Caméra posée : le soleil et le jardin attendent ensemble le prochain dessin des ombres.
      if (immobile && !toutRefaire) return
      if (lumieres.length > 1) cadreProche(camera, jardin, fin)
      lumieres.forEach((l, i) => {
        const deplacee = poserOmbre(l, vers.current, i || lumieres.length < 2 ? tout : fin)
        if (deplacee) { l.updateMatrixWorld(); l.target.updateMatrixWorld() }
        if (deplacee || toutRefaire) l.shadow.needsUpdate = true
      })
    }
    invalidate()
    return () => { scene.onBeforeRender = () => {} }
  }, [scene, size, leger, invalidate])
  React.useLayoutEffect(() => {
    vers.current = soleil
    invalidate()
  }, [soleil, invalidate])
  return { proche, loin }
}

function Soleil({ size, direction, ciel, leger }: { size: number; direction: [number, number, number]; ciel: Ciel; leger: boolean }) {
  const [est, haut, sud] = direction
  const soleil = React.useMemo(() => new THREE.Vector3(est, haut, sud), [est, haut, sud])
  const { proche, loin } = useOmbres(size, soleil, leger)
  const couleur = React.useMemo(() => new THREE.Color().setRGB(...ciel.soleil), [ciel])
  const cote = leger ? 1536 : 2048
  return (
    <>
      {/* La clé recrée la lumière avec sa carte : three garde sinon l'ancienne carte à la mauvaise taille. */}
      <directionalLight key={cote} ref={proche} castShadow color={couleur} intensity={1} shadow-mapSize-width={cote} shadow-mapSize-height={cote} />
      {!leger && <directionalLight ref={loin} castShadow color="black" intensity={0} shadow-mapSize-width={1536} shadow-mapSize-height={1536} />}
    </>
  )
}

/** Ciel, brume, lumière d'ambiance et soleil de la scène, tous tirés du même calcul. */
export function Lumiere({ size, soleil }: LumiereProps) {
  const gl = useThree(s => s.gl)
  const scene = useThree(s => s.scene)
  const invalidate = useThree(s => s.invalidate)
  const leger = useThree(s => appareilLeger(s.gl, s.size.width, s.size.height))
  const air = atmosphere(scene)
  const nuages = useNuages(air)

  // Un demi-degré de soleil ne change pas le ciel : ne pas tout refaire chaque jour de la frise.
  const cran = soleil.map(v => Math.round(v * 100) / 100).join("/")
  const { ciel, vers } = React.useMemo(() => {
    const v = cran.split("/").map(Number), n = Math.hypot(...v) || 1
    const vers = v.map(x => x / n) as [number, number, number]
    return { ciel: cielPour(vers[1]), vers }
  }, [cran])

  const dome = React.useMemo(() => coupole(air, true), [air])
  React.useEffect(() => () => { dome.geometry.dispose(); dome.material.dispose() }, [dome])
  const sonde = React.useMemo(() => new THREE.LightProbe(), [])
  React.useLayoutEffect(() => {
    poserCiel(air, ciel, vers)
    ambiance(ciel, vers).forEach((c, i) => sonde.sh.coefficients[i].set(...avecNuages(c)))
    invalidate()
  }, [air, ciel, vers, sonde, invalidate])
  React.useEffect(() => () => { air.uCielDiffus.value.dispose(); air.uCielMie.value.dispose() }, [air])

  // Même rendu partout où cette lumière sert, banc d'essai compris.
  React.useLayoutEffect(() => { gl.toneMapping = RENDU.toneMapping }, [gl])

  // Refaire les reflets compile des programmes et filtre le ciel : une fois la frise posée suffit.
  // Les premiers sont là avant la première image : arrivés après, ils feraient refaire tous les programmes.
  const environnement = React.useRef<THREE.WebGLRenderTarget | null>(null)
  const couvert = React.useRef(false)
  React.useLayoutEffect(() => {
    if (leger) return
    const refaire = () => {
      const ancien = environnement.current
      environnement.current = reflets(air, gl)
      scene.environment = environnement.current.texture
      ancien?.dispose()
      invalidate()
    }
    if (!environnement.current) { refaire(); return }
    // Les nuages arrivent pendant que la scène se garnit : leurs reflets peuvent attendre.
    const attente = setTimeout(refaire, nuages === couvert.current ? 450 : 2500)
    couvert.current = nuages
    return () => clearTimeout(attente)
  }, [leger, air, gl, scene, ciel, vers, nuages, invalidate])
  React.useEffect(() => () => {
    scene.environment = null
    environnement.current?.dispose()
    environnement.current = null
  }, [scene, leger])

  const fond = React.useMemo(() => couleurFond(ciel), [ciel])
  return (
    <>
      <color attach="background" args={[fond]} />
      <fog attach="fog" args={[fond, size, 1600 + size * 4]} />
      <primitive object={dome} />
      <primitive object={sonde} />
      <Soleil size={size} direction={soleil} ciel={ciel} leger={leger} />
    </>
  )
}
