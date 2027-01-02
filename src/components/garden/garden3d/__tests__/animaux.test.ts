import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { Allure, Stature } from "@/lib/elevage/allures"
import { indexerAnimaux, type Attitude } from "../animaux/catalogue"
import { accueilSansMeubles, MAX_BETES, memesEmprises, placer, usageHabite, type Bete } from "../animaux/placement"
import type { Accueil, Volume } from "../bati/atelier"
import { Coupe } from "../bati/coupe"
import { interieur } from "../bati/interieur"
import type { Usage } from "../bati/mobilier"
import { construire } from "../bati/ouvrages"

let suivant = 0
const fichier = () => (++suivant).toString(16).padStart(24, "0") + ".glb"
const pose = (avant: number, arriere: number, cote: number, hauteur: number) => [fichier(), fichier(), avant, arriere, cote, hauteur]
/** Mesures des vrais modèles, arrondies. */
const animaux = indexerAnimaux({
  "chevre/alpine": {
    femelle: { debout: pose(0.63, 0.65, 0.19, 1.05), broute: pose(0.6, 0.64, 0.18, 0.86), couche: pose(0.62, 0.64, 0.24, 0.7), mange: pose(0.72, 0.6, 0.18, 0.89) },
    male: { debout: pose(0.8, 0.73, 0.24, 1.32) }, petit: { debout: pose(0.27, 0.26, 0.08, 0.5), couche: pose(0.27, 0.26, 0.12, 0.27) },
  },
  "chevre/commune": { femelle: { debout: pose(0.63, 0.65, 0.19, 1.05) } },
  "bovin/normande": { femelle: { debout: pose(1.3, 1.25, 0.4, 1.5), couche: pose(1.25, 1.2, 0.55, 1.1) } },
  "poule/marans": { femelle: {
    debout: pose(0.2, 0.25, 0.12, 0.5), marche: pose(0.2, 0.25, 0.12, 0.48), picore: pose(0.24, 0.22, 0.12, 0.36), couche: pose(0.19, 0.24, 0.12, 0.3),
  } },
  "palmipede/rouen": { femelle: { debout: pose(0.27, 0.31, 0.12, 0.42), marche: pose(0.27, 0.3, 0.12, 0.42) } },
  "lapin/blanc": { femelle: { assis: pose(0.2, 0.18, 0.1, 0.36), couche: pose(0.24, 0.22, 0.12, 0.26), broute: pose(0.24, 0.2, 0.1, 0.24) }, petit: { assis: pose(0.08, 0.07, 0.04, 0.12) } },
  "rongeur/cobaye": { femelle: { assis: pose(0.14, 0.15, 0.06, 0.12), couche: pose(0.14, 0.15, 0.06, 0.12) } },
  "rampant/axolotl": { femelle: { repos: pose(0.1, 0.12, 0.05, 0.04) } },
})
const lot = (modele: string, nombre: number, stature: Stature = "femelle"): Allure => ({ modele, stature, nombre })

function batiment(l: number, p: number, usage: Usage, id = 3) {
  const volume = construire({ type: "batiment", id, l, p })[0].geo.userData.volume as Volume
  return { volume, accueil: interieur(volume, id, usage)[0].geo.userData.accueil as Accueil }
}

/** Contour d'une bête au sol, resserré d'un dixième : les disques qui la couvrent mordent un peu moins que son rectangle. */
function contour({ x, z, cap, echelle, attitude: { avant, arriere, cote } }: Bete) {
  const c = Math.cos(cap), s = Math.sin(cap), k = echelle * 0.9
  return ([[avant, 0], [avant * 0.5, cote], [-arriere * 0.5, cote], [-arriere, 0], [-arriere * 0.5, -cote], [avant * 0.5, -cote]] as const).map(([u, v]) => [x + (u * c + v * s) * k, z + (v * c - u * s) * k] as const)
}
/** Deux polygones convexes ont-ils un point commun ? */
function secoupent(p: readonly (readonly [number, number])[], q: readonly (readonly [number, number])[]) {
  return [p, q].every(poly => poly.every(([x, z], i) => {
    const [u, v] = poly[(i + 1) % poly.length], nx = v - z, nz = x - u, lire = (points: typeof p) => points.map(([a, b]) => a * nx + b * nz)
    const a = lire(p), b = lire(q)
    return Math.max(...a) > Math.min(...b) && Math.max(...b) > Math.min(...a)
  }))
}
const auSol = (betes: readonly Bete[]) => betes.filter(b => !b.pan)

describe("bêtes d'un bâtiment", () => {
  it.each([
    [4, 6, "betail", [lot("chevre/alpine", 13), lot("chevre/alpine", 1, "male"), lot("chevre/alpine", 6, "petit")]],
    [6, 4, "betail", [lot("chevre/alpine", 8)]],
    [8, 12, "betail", [lot("bovin/normande", 14)]],
    [3, 4, "volailles", [lot("poule/marans", 30)]],
    [16, 8, "volailles", [lot("poule/marans", 60), lot("palmipede/rouen", 20)]],
    [2.4, 3, "reserve", [lot("poule/marans", 12)]],
  ] as const)("%s × %s m (%s) : tiennent entre les murs, sans se chevaucher ni marcher sur les meubles", (l, p, usage, lots) => {
    for (const id of [1, 2, 3, 4, 5]) {
      const { accueil } = batiment(l, p, usage, id), betes = placer(accueil, lots, animaux, id), corps = betes.map(contour)
      expect(betes.length, "des bêtes").toBeGreaterThan(0)
      for (const [i, points] of corps.entries()) {
        for (const [x, z] of points) expect(Math.abs(x) <= accueil.x1 && Math.abs(z) <= accueil.z1, `bête ${i} dans le mur`).toBe(true)
        for (let j = 0; j < i; j++) expect(secoupent(points, corps[j]), `${betes[i].modele} sur ${betes[j].modele}`).toBe(false)
      }
      // Seules les têtes penchées sur une auge ou une trémie passent au-dessus d'un meuble.
      const surMeuble = auSol(betes).filter(b => accueil.emprises.some(e => b.x > e.x0 && b.x < e.x1 && b.z > e.z0 && b.z < e.z1))
      expect(surMeuble.map(b => b.modele)).toEqual([])
    }
  })

  it("gardent dans le chenil les quatre coins du gabarit, même avec une queue déportée", () => {
    const accueil: Accueil = { x1: 1.52, z1: 2.52, sol: 0.03, emprises: [], postes: [] }
    const catalogue = indexerAnimaux({
      "chien/patou": { femelle: { assis: pose(0.342, 0.986, 0.364, 0.89) } },
      "chat/roux": { femelle: { assis: pose(0.074, 0.281, 0.186, 0.365) } },
    })
    for (const id of [1, 2, 3, 4, 5, 91]) {
      const betes = placer(accueil, [lot("chien/patou", 2), lot("chat/roux", 6)], catalogue, id)
      expect(betes).toHaveLength(8)
      for (const { x, z, cap, echelle, attitude: { avant, arriere, cote } } of betes) {
        const c = Math.cos(cap), s = Math.sin(cap)
        for (const u of [-arriere, avant]) for (const v of [-cote, cote]) {
          // Le gabarit du catalogue ne comprend pas les petits écarts de la version de loin.
          const marge = (2 * cote > avant + arriere ? 0.048 : 0.026) * echelle
          expect(Math.abs(x + (u * c + v * s) * echelle) + marge).toBeLessThanOrEqual(accueil.x1)
          expect(Math.abs(z + (v * c - u * s) * echelle) + marge).toBeLessThanOrEqual(accueil.z1)
        }
      }
    }
  })

  it("retrouvent leur place d'une visite à l'autre, mais pas la même dans deux bâtiments", () => {
    const { accueil } = batiment(8, 12, "betail"), lots = [lot("chevre/alpine", 20)]
    expect(placer(accueil, lots, animaux, 7)).toEqual(placer(accueil, lots, animaux, 7))
    expect(placer(accueil, lots, animaux, 8)).not.toEqual(placer(accueil, lots, animaux, 7))
  })

  it("ne sont jamais plus nombreuses que le lot, et gardent les proportions quand elles sont trop", () => {
    const { accueil } = batiment(20, 40, "volailles")
    expect(placer(accueil, [lot("poule/marans", 5)], animaux, 1)).toHaveLength(5)
    const foule = placer(accueil, [lot("poule/marans", 900), lot("palmipede/rouen", 300)], animaux, 1), canes = foule.filter(b => b.modele.startsWith("palmipede"))
    expect(foule.length).toBeLessThanOrEqual(MAX_BETES)
    expect(foule.length).toBeGreaterThan(MAX_BETES * 0.9)
    expect(canes.length / foule.length).toBeCloseTo(0.25, 1)
  })

  it("se partagent entre les perchoirs, les pondoirs, la mangeoire et le sol", () => {
    const { accueil } = batiment(4, 6, "volailles"), betes = placer(accueil, [lot("poule/marans", 40)], animaux, 2)
    const hautes = betes.filter(b => b.y > accueil.sol + 0.2)
    expect(hautes.length).toBeGreaterThan(4)
    expect(auSol(betes).length).toBeGreaterThan(15)
    // Ce qui porte une bête l'emmène quand la coupe l'ôte.
    for (const b of hautes) expect(b.pan > 0 && b.haut > b.y - 0.1).toBe(true)
    for (const b of auSol(betes)) expect(b.y).toBe(accueil.sol)
  })

  it("logent dans les cases d'un clapier, sur deux étages, sans dépasser de la leur", () => {
    for (const id of [1, 2, 3, 4]) {
      const { accueil } = batiment(4, 5, "clapier", id), betes = placer(accueil, [lot("lapin/blanc", 14), lot("lapin/blanc", 4, "petit"), lot("rongeur/cobaye", 4)], animaux, id)
      const cases = accueil.postes.filter(p => p.genre === "case"), [{ emprise }] = cases, logees = betes.filter(b => b.pan)
      expect(logees.filter(b => b.modele.startsWith("rongeur")).length, "cobayes à l'abri").toBeGreaterThan(2)
      expect(new Set(logees.map(b => b.y)).size, "étages occupés").toBe(2)
      expect(auSol(betes).length).toBeGreaterThan(5)
      for (const b of logees) for (const [x, z] of contour(b)) expect(x > emprise!.x0 && x < emprise!.x1 && z > emprise!.z0 && z < emprise!.z1, b.modele).toBe(true)
      for (const [i, b] of betes.entries()) for (const autre of betes.slice(0, i)) if (Math.abs(b.y - autre.y) < 0.4) expect(secoupent(contour(b), contour(autre)), `${b.modele} sur ${autre.modele}`).toBe(false)
    }
  })

  it("mangent à l'auge, la tête au-dessus", () => {
    const { accueil } = batiment(8, 12, "betail"), auges = accueil.postes.filter(p => p.genre === "auge")
    const betes = placer(accueil, [lot("chevre/alpine", 20)], animaux, 4)
    const attablees = betes.filter(b => {
      const u = b.attitude.avant * b.echelle - 0.12, x = b.x + Math.cos(b.cap) * u, z = b.z - Math.sin(b.cap) * u
      return auges.some(({ de, a }) => new THREE.Line3(new THREE.Vector3(de[0], 0, de[2]), new THREE.Vector3(a[0], 0, a[2])).closestPointToPoint(new THREE.Vector3(x, 0, z), true, new THREE.Vector3()).distanceTo(new THREE.Vector3(x, 0, z)) < 0.01)
    })
    expect(attablees.length).toBeGreaterThan(2)
    expect(new Set(betes.filter(b => b.modele.endsWith("/mange")))).toEqual(new Set(attablees))
  })

  it("restent près de leur mère quand elles sont petites", () => {
    const { accueil } = batiment(16, 20, "betail"), betes = placer(accueil, [lot("chevre/alpine", 4), lot("chevre/alpine", 6, "petit")], animaux, 5)
    const petits = betes.filter(b => b.modele.includes("/petit/")), meres = betes.filter(b => b.modele.includes("/femelle/"))
    expect(petits).toHaveLength(6)
    for (const p of petits) expect(Math.min(...meres.map(m => Math.hypot(m.x - p.x, m.z - p.z)))).toBeLessThan(1.6)
    // Entre deux races et un mâle, c'est toujours auprès d'une femelle de la leur.
    const race = animaux.get("chevre/alpine")!, melange = new Map(animaux).set("chevre/naine", race)
    for (let graine = 1; graine <= 12; graine++) {
      const troupe = placer(accueil, [lot("chevre/naine", 2), lot("chevre/alpine", 1, "male"), lot("chevre/alpine", 1), lot("chevre/alpine", 2, "petit")], melange, graine)
      const [mere] = troupe.filter(b => b.modele.startsWith("chevre/alpine/femelle/"))
      for (const p of troupe.filter(b => b.modele.includes("/petit/"))) expect(Math.hypot(mere.x - p.x, mere.z - p.z)).toBeLessThan(1.6)
    }
  })

  it("prennent l'allure la plus proche que le catalogue connaît", () => {
    const { accueil } = batiment(8, 12, "betail"), voir = (...lots: Allure[]) => [...new Set(placer(accueil, lots, animaux, 1).map(b => b.modele.split("/").slice(0, 3).join("/")))]
    expect(voir(lot("chevre/rove", 3))).toEqual(["chevre/alpine/femelle"])
    expect(voir(lot("bovin/normande", 1, "male"))).toEqual(["bovin/normande/femelle"])
    const [veau] = placer(accueil, [lot("bovin/normande", 1, "petit")], animaux, 1)
    expect(veau.echelle).toBeLessThan(0.7)
    expect(voir(lot("equin/trait", 3), lot("rampant/axolotl", 2))).toEqual([])
  })
})

describe("sous une serre ou un tunnel", () => {
  it.each([["serre", 6, 10], ["serre", 10, 6], ["tunnel", 5, 12], ["tunnel", 12, 5]] as const)("%s %s × %s m : les bêtes évitent les planches", (type, l, p) => {
    const volume = construire({ type, id: 2, l, p })[0].geo.userData.volume as Volume
    // Deux planches dans l'axe long, données dans le repère de l'ouvrage.
    const planches = l > p ? [{ x0: -4, x1: 4, z0: -1.4, z1: -0.6 }, { x0: -4, x1: 4, z0: 0.6, z1: 1.4 }] : [{ x0: -1.4, x1: -0.6, z0: -4, z1: 4 }, { x0: 0.6, x1: 1.4, z0: -4, z1: 4 }]
    const betes = placer(accueilSansMeubles(volume, planches), [lot("poule/marans", 20)], animaux, 2)
    expect(betes.length).toBeGreaterThan(10)
    for (const b of betes) {
      const [x, z] = volume.quart ? [b.z, -b.x] : [b.x, b.z]
      expect(Math.abs(x) < l / 2 && Math.abs(z) < p / 2).toBe(true)
      expect(planches.some(e => x > e.x0 && x < e.x1 && z > e.z0 && z < e.z1)).toBe(false)
    }
  })
})

describe("planches refaites par la frise", () => {
  it("ne comptent comme nouvelles que si l'une d'elles a bougé", () => {
    const planche = { x0: -2, x1: -0.8, z0: -5, z1: 5 }
    expect(memesEmprises([planche], [{ ...planche }])).toBe(true)
    expect(memesEmprises([planche], [{ ...planche, z1: 4 }])).toBe(false)
    expect(memesEmprises([planche], [])).toBe(false)
    expect(memesEmprises([], [planche])).toBe(false)
  })
})

describe("décor d'un bâtiment habité", () => {
  it("suit ses bêtes quand le nom n'en dit rien ou se trompe", () => {
    expect(usageHabite("Bâtiment 3", [lot("chevre/alpine", 4)])).toBe("betail")
    expect(usageHabite("Abri", [lot("poule/marans", 12), lot("palmipede/rouen", 2)])).toBe("volailles")
    expect(usageHabite("Poulailler", [lot("lapin/blanc", 6)])).toBe("clapier")
    expect(usageHabite("Clapier", [lot("chevre/alpine", 2)])).toBe("betail")
  })
  it("suit son nom quand il est vide, ou qu'il y loge bien ce qu'il annonce", () => {
    expect(usageHabite("Poulailler")).toBe("volailles")
    expect(usageHabite("Chèvrerie", [lot("chevre/alpine", 3), lot("poule/marans", 20)])).toBe("betail")
    expect(usageHabite("Maison", [lot("chat/tigre", 1)])).toBe(usageHabite("Maison"))
    expect(usageHabite("Maison", [lot("rongeur/cobaye", 2)])).toBe("logis")
    expect(usageHabite("Clapier", [lot("lapin/blanc", 4), lot("poule/marans", 30)])).toBe("clapier")
  })
})

describe("meuble que la coupe retire", () => {
  it("emmène les bêtes qu'il porte, au même instant", () => {
    const { volume } = batiment(4, 6, "volailles"), coupe = new Coupe(volume), dedans = interieur(volume, 3, "volailles"), accueil = dedans[0].geo.userData.accueil as Accueil
    const perche = accueil.postes.find(p => p.genre === "perche")!, vue = new THREE.Vector3(), positions = () => dedans.flatMap(({ geo }) => {
      const { array } = geo.getAttribute("position"), coupes = array as Float32Array
      return Array.from({ length: coupes.length / 3 }, (_, i) => new THREE.Vector3().fromArray(coupes, 3 * i))
    })
    // Le perchoir du pignon nord : une barre à la hauteur de la première place.
    const barres = () => positions().filter(p => Math.abs(p.y - (perche.de[1] - 0.024)) < 0.03 && Math.abs((volume.quart ? p.x : p.z) - perche.de[2]) < 0.03).length
    expect(coupe.tient(perche.pan, perche.haut)).toBe(true)
    expect(barres()).toBeGreaterThan(0)
    let vus = 0
    for (const [x, z] of [[0, -9], [0, 9], [9, 0], [-9, 0]] as const) {
      for (let i = 0; i < 120; i++) coupe.suivre(vue.set(x, 5, z), true, 1 / 30)
      for (const { geo } of dedans) coupe.decouper(geo)
      expect(barres() > 0, `vue de ${x}, ${z}`).toBe(coupe.tient(perche.pan, perche.haut))
      vus += +coupe.tient(perche.pan, perche.haut)
    }
    expect(vus).toBe(3)
  })
})

describe("catalogue des animaux", () => {
  const lire = (...ligne: unknown[]) => indexerAnimaux({ "chevre/alpine": { femelle: { debout: ligne } } }).get("chevre/alpine")?.femelle?.debout as Attitude | undefined
  it("donne les deux versions et les mesures", () => {
    const [proche, loin] = [fichier(), fichier()]
    expect(lire(proche, loin, 0.6, 0.65, 0.2, 1)).toEqual({ url: "/dl/plan-3d/animaux/" + proche, loin: "/dl/plan-3d/animaux/" + loin, avant: 0.6, arriere: 0.65, cote: 0.2, hauteur: 1 })
  })
  it("refuse un autre serveur, un chemin libre ou une taille impossible", () => {
    const bon = fichier()
    expect(lire("https://ailleurs.example/x.glb", bon, 0.6, 0.65, 0.2, 1)).toBeUndefined()
    expect(lire("../" + bon, bon, 0.6, 0.65, 0.2, 1)).toBeUndefined()
    expect(lire(bon, bon, 0.6, 65, 0.2, 1)).toBeUndefined()
    expect(lire(bon, bon, 0.6, null, 0.2, 1)).toBeUndefined()
    expect(lire(bon, "loin.glb", 0.6, 0.65, 0.2, 1)?.loin).toBe("/dl/plan-3d/animaux/" + bon)
    expect(indexerAnimaux({ "chevre/alpine": {} }).size).toBe(0)
  })
})
