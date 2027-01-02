import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { Lots, Volume } from "../bati/atelier"
import { contient, Coupe, enveloppe } from "../bati/coupe"
import { interieur } from "../bati/interieur"
import type { NomMatiere } from "../bati/matieres"
import { usageBatiment, type Usage } from "../bati/mobilier"
import { construire } from "../bati/ouvrages"

/** Au sol, rien ne cache l'intérieur ; les fers d'une serre ou d'un tunnel se laissent traverser du regard. */
const SOL: NomMatiere[] = ["sol", "herbe", "terre"], FERS: NomMatiere[] = ["zinc", "tole"]
const TOUR = [0, 45, 90, 135, 180, 225, 270, 315]
/** Une dimension par forme de bâtiment, dans les deux sens. */
const BATIMENTS = [[2.4, 3], [4, 6], [6, 4], [8, 12], [16, 8], [10, 24]] as const
const ABRIS = [["serre", 3, 5], ["serre", 8, 12], ["serre", 20, 24], ["tunnel", 1.2, 6], ["tunnel", 8, 25], ["tunnel", 12, 6]] as const

function ouvrage(type: string, id: number, l: number, p: number, usage: Usage = "reserve") {
  const dehors = construire({ type, id, l, p }), volume = dehors[0].geo.userData.volume as Volume
  const dedans = type === "batiment" ? interieur(volume, id, usage) : []
  return { volume, dehors, dedans, lots: [...dehors, ...dedans], coupe: new Coupe(volume), quoi: `${type} ${l}×${p} n°${id}` }
}

/** Point de vue d'où l'ouvrage tient à l'écran : azimut et hauteur en degrés. */
function oeil(l: number, p: number, azimut: number, hauteur = 34) {
  const loin = 1.6 * Math.hypot(l, p) + 3, a = azimut * Math.PI / 180, h = hauteur * Math.PI / 180
  return new THREE.Vector3(Math.sin(a) * Math.cos(h) * loin, Math.sin(h) * loin, Math.cos(a) * Math.cos(h) * loin)
}

/** Laisse la coupe aller au bout de son mouvement. */
function mener({ coupe, lots }: ReturnType<typeof ouvrage>, vue: THREE.Vector3, ouverte: boolean) {
  for (let i = 0; i < 120; i++) coupe.suivre(vue, ouverte, 1 / 30)
  for (const { geo } of lots) coupe.decouper(geo)
}

/** Part du sol que l'œil voit, rien ne passant devant. */
function solVisible({ lots, volume }: ReturnType<typeof ouvrage>, l: number, p: number, vue: THREE.Vector3) {
  const ignorees = volume.plein ? SOL : [...SOL, ...FERS], matiere = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), rayon = new THREE.Raycaster()
  const objets = lots.filter(({ nom }) => !ignorees.includes(nom)).map(({ geo }) => new THREE.Mesh(geo, matiere))
  let vus = 0
  for (const u of [-0.3, 0, 0.3]) for (const v of [-0.3, 0, 0.3]) {
    const point = new THREE.Vector3(u * l, 0.5, v * p), dir = point.clone().sub(vue)
    rayon.set(vue, dir.clone().normalize())
    rayon.far = dir.length()
    if (!rayon.intersectObjects(objets, false).length) vus++
  }
  return vus / 9
}

const positions = (lots: Lots) => lots.map(({ geo }) => (geo.getAttribute("position").array as Float32Array).slice())
const triangles = (lots: Lots) => lots.reduce((n, { geo }) => n + geo.index!.count / 3, 0)

describe("coupe d'un ouvrage", () => {
  it.each([...BATIMENTS.map(([l, p]) => ["batiment", l, p] as const), ...ABRIS])("%s de %f × %f m : fermé il cache son sol, ouvert il le montre de tous les côtés", (type, l, p) => {
    const o = ouvrage(type, 3, l, p)
    expect(solVisible(o, l, p, oeil(l, p, 45)), "fermé").toBe(0)
    let total = 0
    for (const azimut of TOUR) {
      const vue = oeil(l, p, azimut)
      mener(o, vue, true)
      const part = solVisible(o, l, p, vue)
      total += part
      // Un meuble cache un point du sol, jamais la pièce.
      expect(part, `${o.quoi} vu à ${azimut}°`).toBeGreaterThan(0.6)
    }
    expect(total / TOUR.length, o.quoi).toBeGreaterThan(0.8)
  }, 30_000)

  it("garde les parois du fond : on voit toujours un bâtiment", () => {
    const o = ouvrage("batiment", 3, 8, 12), haut = (x: (p: THREE.Vector3) => boolean) => {
      let max = 0
      for (const { geo } of o.dehors) { const pos = geo.getAttribute("position"), v = new THREE.Vector3(); for (let i = 0; i < pos.count; i++) if (x(v.fromBufferAttribute(pos, i))) max = Math.max(max, v.y) }
      return max
    }
    mener(o, oeil(8, 12, 45), true)
    const { H, arase, X, Z } = o.volume
    // Vu du sud-est : murs est et sud arasés, murs ouest et nord entiers.
    expect(haut(v => v.x > X - 0.05 && Math.abs(v.z) < Z - 1)).toBeLessThan(arase + 0.1)
    // Du côté du versant retiré : l'autre, resté en place, déborde au-dessus de ce pignon.
    expect(haut(v => v.z > Z - 0.05 && v.x > 0.5 && v.x < X - 1)).toBeLessThan(arase + 0.1)
    expect(haut(v => v.x < -X + 0.05)).toBeGreaterThan(H - 0.2)
    expect(haut(v => v.z < -Z + 0.05)).toBeGreaterThan(H)
  })

  it("rend chaque ouvrage tel qu'il était en se refermant", () => {
    for (const [type, l, p] of [["batiment", 4, 6], ["batiment", 16, 8], ["serre", 8, 12], ["tunnel", 8, 25], ["chassis", 1.2, 3]] as const) {
      const o = ouvrage(type, 5, l, p), avant = positions(o.lots)
      for (const azimut of [30, 160, 290]) mener(o, oeil(l, p, azimut), true)
      expect(positions(o.lots), o.quoi).not.toEqual(avant)
      mener(o, oeil(l, p, 290), false)
      expect(o.coupe.fermee, o.quoi).toBe(true)
      expect(positions(o.lots), o.quoi).toEqual(avant)
    }
  }, 30_000)

  it("ne touche à rien tant que tout est fermé", () => {
    const o = ouvrage("batiment", 1, 8, 12)
    expect(o.coupe.suivre(oeil(8, 12, 45), false, 0.1)).toBe(false)
    for (const { geo } of o.lots) o.coupe.decouper(geo)
    for (const { geo } of o.lots) {
      expect((geo.getAttribute("position") as THREE.BufferAttribute).version).toBe(0)
      expect(geo.boundingSphere).toBeNull()
    }
  })

  it("ouvre le toit avant les murs, et finit par s'arrêter", () => {
    const o = ouvrage("batiment", 3, 8, 12), vue = oeil(8, 12, 45), [mur, toit] = [1, 10]
    for (let i = 0; i < 9; i++) o.coupe.suivre(vue, true, 1 / 30)
    expect(o.coupe.etat[toit]).toBeGreaterThan(o.coupe.etat[mur] + 0.1)
    let images = 9
    while (o.coupe.suivre(vue, true, 1 / 30) && images < 200) images++
    expect(images).toBeLessThan(75)
    // La vue posée, plus rien à redessiner.
    expect(o.coupe.suivre(vue, true, 1 / 30)).toBe(false)
  })

  it("ne découpe plus rien quand l'œil est dedans : on y est entré", () => {
    for (const [type, l, p] of [["batiment", 8, 12], ["serre", 8, 12], ["tunnel", 8, 25]] as const) {
      const o = ouvrage(type, 3, l, p), avant = positions(o.lots)
      mener(o, new THREE.Vector3(0.3, 1.6, 0.5), true)
      expect(positions(o.lots), o.quoi).toEqual(avant)
    }
  })

  it("offre au clic le pourtour de l'ouvrage, touché de chaque côté", () => {
    for (const [type, l, p] of [["batiment", 16, 8], ["serre", 20, 24], ["tunnel", 8, 25]] as const) {
      const { volume } = ouvrage(type, 1, l, p), cible = new THREE.Mesh(enveloppe(volume), new THREE.MeshBasicMaterial())
      for (const azimut of TOUR) {
        const vue = oeil(l, p, azimut), rayon = new THREE.Raycaster(vue, new THREE.Vector3(0, 1, 0).sub(vue).normalize())
        const touche = rayon.intersectObject(cible)[0]
        expect(touche, `${type} à ${azimut}°`).toBeDefined()
        expect(contient(volume, touche.point, 0.2), `${type} à ${azimut}°`).toBe(true)
      }
      // De dedans aussi, pour qu'on puisse toucher ce qu'on visite.
      expect(new THREE.Raycaster(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).intersectObject(cible)).not.toHaveLength(0)
    }
  })
})

describe("intérieur d'un bâtiment", () => {
  const USAGES: Usage[] = ["volailles", "betail", "clapier", "logis", "froid", "reserve"]

  it("tient entre ses murs, quel que soit son usage", () => {
    for (const [l, p] of BATIMENTS) for (const usage of USAGES) for (const id of [1, 2]) {
      const { volume, dedans, quoi } = ouvrage("batiment", id, l, p, usage), { X, Z, debord, quart } = volume
      expect(dedans.length, quoi).toBeGreaterThan(0)
      for (const { nom, geo } of dedans) {
        geo.computeBoundingBox()
        const { min, max } = geo.boundingBox!, [x, z] = quart ? [Z, X] : [X, Z]
        expect(Number.isFinite(max.y), `${quoi} ${usage} ${nom}`).toBe(true)
        for (const [vu, voulu] of [[-min.x, x], [max.x, x], [-min.z, z], [max.z, z]]) expect(vu, `${quoi} ${usage} ${nom}`).toBeLessThan(voulu + debord + 0.25)
        expect(min.y, `${quoi} ${usage} ${nom}`).toBeGreaterThan(-0.1)
      }
    }
  }, 30_000)

  it("reste léger, même dans un très grand bâtiment", () => {
    for (const [l, p] of [...BATIMENTS, [15, 50], [40, 90]] as const) for (const usage of USAGES) {
      const { dedans, quoi } = ouvrage("batiment", 2, l, p, usage)
      // Un très grand bâtiment n'en demande pas plus dedans que dehors.
      expect(triangles(dedans), `${quoi} ${usage}`).toBeLessThan(p > 24 ? 25_000 : 16_000)
      expect(dedans.length, `${quoi} ${usage}`).toBeLessThanOrEqual(8)
    }
  }, 30_000)

  it("est le même pour la même fiche, et n'existe pas dans un bâtiment trop petit", () => {
    const [a, b] = [1, 2].map(() => positions(ouvrage("batiment", 7, 8, 12).dedans))
    expect(a).toEqual(b)
    expect(ouvrage("batiment", 7, 0.5, 0.6).dedans).toHaveLength(0)
  })

  it("se meuble d'après le nom du bâtiment", () => {
    const attendus: [string | null, Usage][] = [
      ["Poulailler", "volailles"], ["Poulailler mobile n° 2", "volailles"], ["Abri des oies", "volailles"],
      ["Chèvrerie", "betail"], ["Écurie", "betail"], ["Clapier", "clapier"], ["Lapins et cobayes", "clapier"], ["Étable", "betail"],
      ["Hangar et chambre froide", "froid"], ["Maison", "logis"], ["Gîte du verger", "logis"],
      ["Hangar", "reserve"], ["Abri outils", "reserve"], ["Grange", "reserve"], [null, "reserve"], ["", "reserve"],
    ]
    for (const [nom, usage] of attendus) expect(usageBatiment(nom), String(nom)).toBe(usage)
  })
})
