import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { fermeAuJour } from "@/lib/vitrine/ferme-demo"
import type { Volume } from "../bati/atelier"
import { contient } from "../bati/coupe"
import { construire } from "../bati/ouvrages"
import type { Garden3DData, Objet3D, Planche3D } from "../types"
import {
  cleObjet, clePlanche, designer, entrer, entreVues, estOuvrable, lieux, ouvragesDe, planchesSous, typeOuvrage, visiteDePlanche, vueSur,
  VUE_ENTIERE, zoneLibre, type Point3, type Vue, type Zone,
} from "../visite"

const objet = (o: Partial<Objet3D>): Objet3D => ({ id: 1, nom: null, type: "serre", largeur: 8, longueur: 12, posX: 0, posY: 0, rotation2D: 0, couleur: null, ...o })
const planche = (p: Partial<Planche3D>): Planche3D => ({ id: "a", nom: "A", largeur: 1.2, longueur: 10, posX: 2, posY: 1, rotation2D: 0, cultures: [], ...p })
const jardin = (d: Partial<Garden3DData>): Garden3DData => ({ planches: [], objets: [], arbres: [], ...d })
const ferme = fermeAuJour(194)
const OUVRAGES = ferme.objets.filter(estOuvrable)

describe("où l'on entre", () => {
  it("dans une serre, un tunnel, un châssis ou un bâtiment, y compris un objet « autre » que son nom désigne", () => {
    for (const type of ["serre", "tunnel", "batiment", "chassis"]) expect(estOuvrable(objet({ type })), type).toBe(true)
    for (const type of ["mur", "cloture", "haie", "eau", "allee", "compost", "autre"]) expect(estOuvrable(objet({ type })), type).toBe(false)
    expect(typeOuvrage(objet({ type: "autre", nom: "Cabane à outils" }))).toBe("batiment")
    expect(estOuvrable(objet({ type: "autre", nom: "Cabane à outils", largeur: 2, longueur: 3 }))).toBe(true)
    expect(estOuvrable(objet({ type: "batiment", largeur: 0.5, longueur: 3 }))).toBe(false)
  })

  it("trouve ce qui couvre une planche, le plus grand s'ouvrant pour la montrer", () => {
    const serre = objet({ id: 1 }), chassis = objet({ id: 2, type: "chassis", largeur: 1.4, longueur: 3, posX: 1.9, posY: 4 }), loin = objet({ id: 3, posX: 20 })
    expect(ouvragesDe(planche({}), [serre, loin, chassis]).map(o => o.id)).toEqual([2, 1])
    expect(visiteDePlanche(planche({}), [serre, loin, chassis])).toEqual({ objet: 1, planche: "a", trajet: true })
    expect(visiteDePlanche(planche({ posX: 12 }), [serre, loin])).toBeNull()
  })

  it("suit la rotation d'une serre", () => {
    const serre = objet({ largeur: 3, longueur: 20, rotation2D: 90 })
    // Tournée d'un quart autour de son centre (1,5 ; 10), elle couvre 20 m d'est en ouest.
    expect(ouvragesDe(planche({ posX: 8, posY: 9.5, largeur: 1, longueur: 1 }), [serre])).toHaveLength(1)
    expect(ouvragesDe(planche({ posX: 1, posY: 1, largeur: 1, longueur: 1 }), [serre])).toHaveLength(0)
  })

  it("situe ses planches dans l'axe de l'ouvrage, tourné ou non", () => {
    const arrondir = (e: ReturnType<typeof planchesSous>) => e.map(({ x0, x1, z0, z1 }) => [x0, x1, z0, z1].map(v => +v.toFixed(6)))
    expect(arrondir(planchesSous(objet({}), [planche({}), planche({ posX: 20 })]))).toEqual([[-2, -0.8, -5, 5]])
    // Un quart de tour autour de son centre (4 ; 6) : la largeur de l'ouvrage suit l'axe nord-sud.
    expect(arrondir(planchesSous(objet({ rotation2D: 90 }), [planche({ posX: -1, posY: 5.4, largeur: 10, longueur: 1.2 })]))).toEqual([[-0.6, 0.6, -5, 5]])
  })

  it("montre la planche sous son propre tunnel quand rien d'autre ne la couvre", () => {
    expect(visiteDePlanche(planche({ type: "Tunnel" }), [])).toEqual({ objet: null, planche: "a", trajet: true })
    expect(visiteDePlanche(planche({ type: "Plein champ" }), [])).toBeNull()
  })
})

describe("ce qu'un clic désigne", () => {
  const abris = new Map([["dedans", new Set([1])], ["dehors", new Set<number>()], ["double", new Set([1, 2])]])

  it("une planche à travers sa propre serre", () => {
    expect(designer([{ ouvrage: 1 }, { planche: "dedans" }, { ouvrage: 1 }], abris)).toEqual({ planche: "dedans" })
    expect(designer([{ ouvrage: 1 }, { ouvrage: 2 }, { planche: "double" }], abris)).toEqual({ planche: "double" })
  })

  it("un bâtiment, plutôt que la planche qu'il cache", () => {
    expect(designer([{ ouvrage: 1 }, { ouvrage: 1 }, { planche: "dehors" }], abris)).toEqual({ ouvrage: 1 })
    expect(designer([{ ouvrage: 2 }, { ouvrage: 1 }, { planche: "dedans" }], abris)).toEqual({ ouvrage: 2 })
  })

  it("la planche la plus proche, et rien dans le vide", () => {
    expect(designer([{ planche: "dehors" }, { ouvrage: 1 }, { planche: "dedans" }], abris)).toEqual({ planche: "dehors" })
    expect(designer([], abris)).toBeNull()
    expect(designer([{}], abris)).toBeNull()
  })
})

describe("ouverture à l'approche", () => {
  const donnees = jardin({ objets: [objet({ id: 1 }), objet({ id: 2, posX: 9 }), objet({ id: 3, type: "chassis", posX: 40 })], planches: [planche({ id: "t", type: "Tunnel", posX: 30 }), planche({ id: "s", posX: 2 })] })
  const tous = lieux(donnees), objectif = { champ: 42, aspect: 1.6 }
  /** Vue du sud sur un point du sol, à cette distance. */
  const vers = (x: number, z: number, loin: number, hauteur = 30): Vue => {
    const h = hauteur * Math.PI / 180
    return { cible: [x, 0, z], oeil: [x, Math.sin(h) * loin, z + Math.cos(h) * loin] }
  }

  it("ne retient ni les châssis, ni les planches déjà sous une serre", () => {
    expect(tous.map(l => l.cle)).toEqual([cleObjet(1), cleObjet(2), clePlanche("t")])
  })

  it("s'ouvre quand l'ouvrage remplit la vue, se referme plus loin qu'il ne s'est ouvert", () => {
    const ouverture = Array.from({ length: 60 }, (_, i) => 60 - i).find(d => entrer(tous, vers(4, 6, d), objectif, null))!
    const fermeture = Array.from({ length: 60 }, (_, i) => 1 + i).find(d => !entrer(tous, vers(4, 6, d), objectif, cleObjet(1)))!
    expect(ouverture).toBeGreaterThan(12)
    expect(fermeture).toBeGreaterThan(ouverture + 2)
    expect(fermeture).toBeLessThan(45)
    expect(entrer(tous, vers(4, 6, ouverture), objectif, null)).toBe(cleObjet(1))
  })

  it("ne change pas d'ouvrage tant qu'on en regarde un, puis passe à l'autre", () => {
    expect(entrer(tous, vers(4, 6, 10), objectif, cleObjet(1))).toBe(cleObjet(1))
    expect(entrer(tous, vers(13, 6, 10), objectif, cleObjet(1))).toBe(cleObjet(2))
  })

  it("reste fermé si l'on regarde à côté, si proche soit-on", () => {
    expect(entrer(tous, vers(-6, 6, 8), objectif, null)).toBeNull()
    expect(entrer(tous, { oeil: [4, 1.7, 14], cible: [4, 0, 24] }, objectif, null)).toBeNull()
  })

  it("s'ouvre pour qui marche dedans, et pour une planche sous son tunnel", () => {
    expect(entrer(tous, { oeil: [4, 1.7, 8], cible: [4, 1, 4] }, objectif, null)).toBe(cleObjet(1))
    expect(entrer(tous, vers(30.6, 6, 5), objectif, null)).toBe(clePlanche("t"))
  })
})

describe("place laissée par les panneaux", () => {
  const toile = { left: 0, right: 1000, top: 0, bottom: 800 }

  it("retire la frise du bas et la fiche de droite", () => {
    const zone = zoneLibre(toile, [{ left: 100, right: 900, top: 700, bottom: 790 }, { left: 700, right: 990, top: 60, bottom: 780 }])
    expect(zone).toEqual({ gauche: -1, droite: expect.closeTo(0.4), bas: expect.closeTo(-0.75), haut: 1 })
  })

  it("ignore un panneau hors de la toile, et garde la vue entière quand il n'en reste rien", () => {
    expect(zoneLibre(toile, [])).toEqual(VUE_ENTIERE)
    expect(zoneLibre(toile, [{ left: 0, right: 1000, top: -90, bottom: 0 }])).toEqual(VUE_ENTIERE)
    expect(zoneLibre(toile, [{ left: 0, right: 1000, top: 20, bottom: 790 }])).toEqual(VUE_ENTIERE)
  })
})

describe("point de vue sur un ouvrage ouvert", () => {
  const TOUR = [0, 60, 120, 180, 240, 300].map(a => a * Math.PI / 180), RAD = Math.PI / 180
  const FICHE: Zone = { gauche: -1, droite: 0.4, bas: -0.7, haut: 0.85 }
  const appareil = ({ oeil, cible }: Vue, champ: number, aspect: number) => {
    const c = new THREE.PerspectiveCamera(champ, aspect, 0.05, 1000)
    c.position.set(...oeil)
    c.lookAt(...cible)
    c.updateMatrixWorld()
    return c
  }
  const volumes = new Map(OUVRAGES.map(o => [o.id, construire({ type: o.type, id: o.id, l: o.largeur, p: o.longueur })[0].geo.userData.volume as Volume]))
  /** L'œil est-il entre les murs de cet ouvrage, ou à moins de 30 cm ? */
  const dans = (o: Objet3D, [x, y, z]: Point3) => contient(volumes.get(o.id)!, new THREE.Vector3(x - o.posX - o.largeur / 2, y, z - o.posY - o.longueur / 2), 0.3)

  it.each(OUVRAGES.map(o => [o.nom ?? o.type, o] as const))("%s : tient dans la place libre, de tous les côtés et sur tous les écrans", (nom, o) => {
    for (const [aspect, zone] of [[1.78, VUE_ENTIERE], [1.78, FICHE], [0.46, VUE_ENTIERE], [0.46, { ...VUE_ENTIERE, bas: -0.35 }]] as const) for (const azimut of TOUR) {
      const vue = vueSur({ objet: o.id, trajet: true }, ferme, { azimut, elevation: 0.5, champ: 42, aspect, zone })!, camera = appareil(vue, 42, aspect), quoi = `${nom} à ${Math.round(azimut / RAD)}° sur ${aspect}`
      // Un très long tunnel se montre par la part qu'on en vise.
      const long = Math.min(Math.max(o.largeur, o.longueur), Math.max(14, 3.5 * Math.min(o.largeur, o.longueur))), l = o.largeur > o.longueur ? long : o.largeur, p = o.largeur > o.longueur ? o.longueur : long
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const v = new THREE.Vector3(o.posX + o.largeur / 2 + sx * l / 2, 0, o.posY + o.longueur / 2 + sz * p / 2).project(camera)
        expect(v.x, quoi).toBeGreaterThan(zone.gauche - 0.01)
        expect(v.x, quoi).toBeLessThan(zone.droite + 0.01)
        expect(v.y, quoi).toBeGreaterThan(zone.bas - 0.01)
        expect(v.y, quoi).toBeLessThan(zone.haut + 0.01)
      }
      expect(vue.oeil[1], quoi).toBeGreaterThan(1)
      expect(vue.cible[1], quoi).toBeGreaterThanOrEqual(0)
      for (const autre of OUVRAGES) expect(dans(autre, vue.oeil), `${quoi}, dans ${autre.nom ?? autre.type}`).toBe(false)
    }
  })

  it("garde son côté quand rien ne gêne, tourne quand un bâtiment barre le regard", () => {
    const seule = jardin({ objets: [objet({ id: 1 })] }), genee = jardin({ objets: [objet({ id: 1 }), objet({ id: 2, type: "batiment", posX: -2, posY: 16, largeur: 12, longueur: 6 })] })
    const regard = { azimut: 0, elevation: 0.5, champ: 42, aspect: 1.6 }, cote = ({ oeil, cible }: Vue) => Math.atan2(oeil[0] - cible[0], oeil[2] - cible[2]) / RAD
    expect(cote(vueSur({ objet: 1, trajet: true }, seule, regard)!)).toBeCloseTo(0, 3)
    expect(Math.abs(cote(vueSur({ objet: 1, trajet: true }, genee, regard)!))).toBeGreaterThan(25)
  })

  it("regarde d'assez haut pour que la coupe se lise, jamais à plat ni d'aplomb", () => {
    for (const elevation of [0.02, 0.5, 1.5]) {
      const { oeil, cible } = vueSur({ objet: 5, trajet: true }, ferme, { azimut: 1, elevation, champ: 42, aspect: 1.6 })!
      const angle = Math.atan2(oeil[1] - cible[1], Math.hypot(oeil[0] - cible[0], oeil[2] - cible[2])) / RAD
      expect(angle).toBeGreaterThan(25)
      expect(angle).toBeLessThan(41)
    }
  })

  it("vise la planche dans un long tunnel, et rien quand l'ouvrage a disparu", () => {
    const long = jardin({ objets: [objet({ type: "tunnel", largeur: 6, longueur: 80 })], planches: [planche({ id: "bout", posY: 66 })] }), regard = { azimut: 0.6, elevation: 0.5, champ: 42, aspect: 1.6 }
    const { cible, oeil } = vueSur({ objet: 1, planche: "bout", trajet: true }, long, regard)!
    expect(cible[2]).toBeGreaterThan(58)
    expect(Math.hypot(oeil[0] - cible[0], oeil[2] - cible[2])).toBeLessThan(45)
    expect(vueSur({ objet: 9, trajet: true }, long, regard)).toBeNull()
    expect(vueSur({ objet: null, trajet: true }, long, regard)).toBeNull()
  })

  it("s'y rend sans plonger vers le sol, et s'arrête au point voulu", () => {
    const de: Vue = { oeil: [-20, 18, 40], cible: [10, 0, 10] }, a: Vue = { oeil: [30, 9, -8], cible: [30, 1, 4] }
    for (const [t, vue] of [[0, de], [1, a]] as const) for (const cle of ["oeil", "cible"] as const) entreVues(de, a, t)[cle].forEach((v, i) => expect(v).toBeCloseTo(vue[cle][i], 6))
    for (let t = 0; t <= 1; t += 0.05) expect(entreVues(de, a, t).oeil[1]).toBeGreaterThan(8)
  })
})
