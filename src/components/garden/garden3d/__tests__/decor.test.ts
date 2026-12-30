import { describe, expect, it, vi } from "vitest"
import * as THREE from "three"

vi.mock("@react-three/fiber", () => ({ useLoader: vi.fn(), useThree: vi.fn(), useFrame: vi.fn() }))

import { ambiance, avecNuages, calculerCiel, cielPour, clarte } from "../ciel"
import { ecartEmprise, emprises } from "../emprises"
import { semer } from "../Herbe"
import { ETAPES, etapeRive, mare } from "../Mare"
import { cadreProche, creerRythme, poserOmbre } from "../ombres"
import { directionSoleil } from "../soleil"
import { matierePrairie, pre } from "../prairie"
import { atmosphere } from "../voute"

const planche = { id: "p", nom: "P", largeur: 1.2, longueur: 8, posX: 2, posY: 3, rotation2D: 0, cultures: [] }
const objet = { id: 1, nom: null, type: "allee", largeur: 4, longueur: 1, posX: 0, posY: 0, rotation2D: 0, couleur: null }

describe("ciel", () => {
  it.each([-1, -0.2, -0.05, 0, 0.02, 0.17, 0.57, 0.9, 1])("reste fini et lisible pour un soleil de sinus %s", haut => {
    const ciel = calculerCiel(haut)
    for (const v of [...ciel.diffus, ...ciel.mie, ...ciel.soleil, ...ciel.voute, ...ciel.sol, ...ciel.brume]) {
      expect(Number.isFinite(v) && v >= 0).toBe(true)
    }
    // Même le soleil couché, l'ombre garde assez de lumière pour lire le jardin.
    expect(clarte(ciel.voute) / Math.PI).toBeGreaterThan(0.1)
    expect(clarte(ciel.brume)).toBeGreaterThan(0.05)
  })
  it("n'éclaire plus en direct sous l'horizon", () => {
    expect(calculerCiel(-0.01).soleil).toEqual([0, 0, 0])
  })
  it("rougit le soleil bas et garde le zénith plus bleu que l'horizon", () => {
    const bas = calculerCiel(0.08), haut = calculerCiel(0.8)
    expect(bas.soleil[0] / bas.soleil[2]).toBeGreaterThan(2 * haut.soleil[0] / haut.soleil[2])
    const n = haut.diffus.length
    expect(haut.diffus[n - 1] / haut.diffus[n - 3]).toBeGreaterThan(haut.brume[2] / haut.brume[0])
  })
  it("donne aux harmoniques la lumière calculée pour un sol horizontal", () => {
    const direction = directionSoleil(33, 16.5)
    const ciel = calculerCiel(direction[1])
    const sonde = new THREE.LightProbe()
    ambiance(ciel, direction).forEach((c, i) => sonde.sh.coefficients[i].set(...c))
    const vers = (y: number) => sonde.sh.getIrradianceAt(new THREE.Vector3(0, y, 0), new THREE.Vector3())
    for (const c of [0, 1, 2]) expect(vers(1).getComponent(c) / ciel.voute[c]).toBeCloseTo(1, 0)
    expect(vers(-1).y).toBeLessThan(vers(1).y)
  })
  it("tourne la lumière d'ambiance avec le soleil", () => {
    const ciel = calculerCiel(0.3), s = Math.sqrt(1 - 0.09)
    const recue = (vers: [number, number, number], [x, z]: [number, number]) => {
      const sonde = new THREE.LightProbe()
      ambiance(ciel, vers).forEach((c, i) => sonde.sh.coefficients[i].set(...c))
      return sonde.sh.getIrradianceAt(new THREE.Vector3(x, 0, z), new THREE.Vector3()).x
    }
    const face = recue([s, 0.3, 0], [1, 0])
    expect(recue([0, 0.3, s], [0, 1])).toBeCloseTo(face, 4)
    expect(recue([-s * Math.SQRT1_2, 0.3, s * Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2])).toBeCloseTo(face, 4)
    expect(recue([s, 0.3, 0], [-1, 0])).toBeLessThan(face)
  })
  it.each([-0.4, -0.03, 0, 0.004, 0.1, 0.27, 0.63, 1])("donne sans le recalculer le ciel d'un soleil de sinus %s", haut => {
    const exact = calculerCiel(haut), rapide = cielPour(haut)
    expect(cielPour(haut).brume).toEqual(rapide.brume)
    for (const c of [0, 1, 2]) {
      expect(rapide.voute[c] / exact.voute[c]).toBeCloseTo(1, 1)
      expect(rapide.brume[c] / exact.brume[c]).toBeCloseTo(1, 0)
    }
    if (haut <= 0) expect(rapide.soleil).toEqual([0, 0, 0])
  })
  it("blanchit l'ombre sans changer le blanc", () => {
    const [r, v, b] = avecNuages([1, 2, 4])
    expect(b / r).toBeLessThan(4)
    expect(Math.min(r, v, b)).toBeGreaterThan(1)
  })
})

describe("ombres du soleil", () => {
  it("laissent passer quelques images quand l’année défile, mais suivent l’heure qu’on fait glisser", () => {
    const refaire = creerRythme(), midi = new THREE.Vector3(0, 1, 0), lendemain = new THREE.Vector3(0, 1, 0.004).normalize()
    expect(refaire(midi, true, 1000)).toBe(true)
    expect([1016, 1033, 1050, 1090].map(t => refaire(lendemain, true, t))).toEqual([false, false, false, false])
    expect(refaire(lendemain, true, 1091)).toBe(true)
    const uneHeureApres = new THREE.Vector3(0.26, 0.97, 0).normalize()
    expect(refaire(uneHeureApres, true, 1095)).toBe(true)
    // Vue en mouvement : le jardin ne change pas, les ombres attendent davantage.
    expect([1200, 1495].map(t => refaire(uneHeureApres, false, t))).toEqual([false, false])
    expect(refaire(uneHeureApres, false, 1496)).toBe(true)
  })

  const vue = (x: number, y: number, z: number) => {
    const c = new THREE.PerspectiveCamera(42, 1.6, 0.05, 3000)
    c.position.set(x, y, z)
    c.lookAt(0, 0, 0)
    c.updateMatrixWorld()
    return c
  }
  const cadre = () => ({ centre: new THREE.Vector3(), cote: 0 })
  it("serre la carte fine quand la caméra approche, sans dépasser le jardin", () => {
    const pres = cadreProche(vue(1, 1.6, 3), 250, cadre()).cote, loin = cadreProche(vue(60, 90, 100), 250, cadre()).cote
    expect(pres).toBeLessThan(loin)
    expect(loin).toBeLessThanOrEqual(250)
    expect(cadreProche(vue(1, 1.6, 3), 6, cadre()).cote).toBeLessThanOrEqual(6)
  })
  it("ne bouge pas quand la caméra glisse à peine : les bords d'ombre ne tremblent pas", () => {
    const lumiere = new THREE.DirectionalLight()
    lumiere.shadow.mapSize.set(2048, 2048)
    const soleil = new THREE.Vector3(...directionSoleil(33, 16))
    const c = { centre: new THREE.Vector3(3, 0, 4), cote: 16 }
    expect(poserOmbre(lumiere, soleil, c)).toBe(true)
    const place = lumiere.target.position.clone()
    expect(poserOmbre(lumiere, soleil, { ...c, centre: new THREE.Vector3(3.002, 0, 4.001) })).toBe(false)
    expect(lumiere.target.position.equals(place)).toBe(true)
  })
  it("suit le soleil qui tourne à la même hauteur, jardin centré sur l'origine", () => {
    const lumiere = new THREE.DirectionalLight(), c = { centre: new THREE.Vector3(), cote: 40 }
    poserOmbre(lumiere, new THREE.Vector3(0.8, 0.6, 0), c)
    expect(poserOmbre(lumiere, new THREE.Vector3(0, 0.6, 0.8), c)).toBe(true)
    const rayon = lumiere.position.clone().sub(lumiere.target.position).normalize()
    expect(rayon.z).toBeCloseTo(0.8, 5)
  })
  it.each([0.001, -0.3, 1])("accepte un soleil de sinus %s", haut => {
    const lumiere = new THREE.DirectionalLight()
    poserOmbre(lumiere, new THREE.Vector3(Math.sqrt(1 - haut * haut), haut, 0), { centre: new THREE.Vector3(), cote: 30 })
    const o = lumiere.shadow.camera
    expect([...lumiere.position, ...lumiere.target.position, o.top, o.far].every(Number.isFinite)).toBe(true)
  })
})

describe("herbe", () => {
  it("ne pousse ni sur une planche tournée, ni dans l'allée, ni sur l'image satellite", () => {
    const fond = { image: "", imageWidth: 100, imageHeight: 50, opacity: 1, scale: 0.1, offsetX: 8, offsetY: 0, rotation: 30 }
    const places = emprises({ planches: [{ ...planche, rotation2D: 37 }], objets: [objet] }, fond, 3, 5)
    let n = 0
    for (let i = -6; i < 8; i++) for (let j = -6; j < 8; j++) {
      const t = semer(i, j, places, 40)
      for (let k = 0; k < t.length; k += 5) {
        n++
        for (const e of places) expect(ecartEmprise(e, t[k], t[k + 1])).toBeGreaterThan(0)
      }
    }
    expect(n).toBeGreaterThan(3000)
  })
  it("traverse une clôture et garde la même place d'une fois sur l'autre", () => {
    const places = emprises({ planches: [], objets: [{ ...objet, type: "cloture", largeur: 0.1, longueur: 9 }] }, null, 0, 0)
    expect(semer(0, 1, places, 60).length).toBe(60 * 5)
    expect(semer(0, 1, places, 60)).toEqual(semer(0, 1, places, 60))
  })
})

describe("mare", () => {
  const demi = (g: THREE.BufferGeometry) => {
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    expect(Number.isFinite(max.y)).toBe(true)
    return [Math.max(max.x, -min.x), Math.max(max.z, -min.z)]
  }
  it.each([[0.4, 0.3], [4.4, 3.2], [60, 2], [24, 16]])("tient toute l'année dans son gabarit de %s × %s m", (l, p) => {
    const { bassin, rives, planter } = mare(l, p)
    for (const g of [bassin, rives, ...ETAPES.map((_, etape) => planter(etape))]) {
      const [x, z] = demi(g)
      expect(x).toBeLessThanOrEqual(l / 2 + 1e-6)
      expect(z).toBeLessThanOrEqual(p / 2 + 1e-6)
    }
  })
  it("suit l'année : rien sur l'eau en janvier, iris en juin seulement, massettes en août", () => {
    const { planter } = mare(4.4, 3.2)
    const jaunes = (etape: number) => {
      const { color } = planter(etape).attributes, iris = new THREE.Color(0xf0b92c)
      let n = 0
      for (let i = 0; i < color.count; i++) {
        const [r, v, b] = [color.getX(i), color.getY(i), color.getZ(i)]
        if (Math.abs(v / r - iris.g / iris.r) < 1e-3 && Math.abs(b / r - iris.b / iris.r) < 1e-3) n++
      }
      return n
    }
    expect([3, 24, 33, 43].map(semaine => jaunes(etapeRive(semaine)) > 0)).toEqual([false, true, false, false])
    expect([1, 9, 10, 16, 20, 26, 38, 46, 47, 53].map(etapeRive)).toEqual([0, 0, 1, 1, 2, 3, 4, 5, 0, 0])
    expect(ETAPES.map(e => e.nenuphars > 0)).toEqual([false, false, true, true, true, true])
    // Aucune feuille d'hiver ne perce le sol vers le bas.
    const sous = planter(0).attributes.position
    for (let i = 0; i < sous.count; i++) expect(sous.getY(i)).toBeGreaterThan(-0.05)
  })
})

/** Ces ajouts remplacent des lignes de three : une mise à jour pourrait les faire disparaître sans erreur. */
describe("programmes de three", () => {
  it("contiennent la double carte d'ombre, la lumière du ciel et la courbe de rendu", () => {
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toContain("float ombreSoleil()")
    expect(THREE.ShaderChunk.lights_fragment_begin).toContain("directLight.color *= ombreSoleil()")
    expect(THREE.ShaderChunk.lights_fragment_maps).toContain("#if ! defined( USE_LIGHT_PROBES )")
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain("const mat3 entree")
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).not.toMatch(/CONTRASTE|SATURATION/)
  })
  it("ne voilent l'horizon que si le pré y va seul, sans refaire le programme à chaque taille de jardin", () => {
    const scene = new THREE.Scene(), prairie = (jardin?: number) => matierePrairie(atmosphere(scene), pre(scene), false, undefined, jardin)
    expect(prairie().defines).toEqual({})
    expect(prairie(12).defines).toEqual({ HORIZON: "" })
    expect(prairie(250).defines).toEqual(prairie(12).defines)
  })
  it("reçoivent la matière de l'herbe en entier", () => {
    const scene = new THREE.Scene()
    for (const photos of [undefined, { herbe: new THREE.Texture(), normales: new THREE.Texture(), sec: new THREE.Texture() }]) {
      const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert
      const programme = { uniforms: {}, vertexShader, fragmentShader } as THREE.WebGLProgramParametersWithUniforms
      matierePrairie(atmosphere(scene), pre(scene), false, photos).onBeforeCompile(programme, null as unknown as THREE.WebGLRenderer)
      expect(programme.vertexShader).toContain("vBrume = brumeVers")
      for (const morceau of ["nuancer( vMonde.xz )", "#define RE_Direct RE_Direct_Herbe", "epaisseurAir( length( vVersPoint ) )", "uniform float uJardin"]) {
        expect(programme.fragmentShader).toContain(morceau)
      }
    }
  })
})
