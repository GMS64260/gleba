import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { poseCopieObjet, TYPES_OBJETS } from "@/lib/jardin/objets-plan"
import type { Volume } from "../bati/atelier"
import { formeBatiment } from "../bati/batiment"
import { contient } from "../bati/coupe"
import { colorer, PHOTOS, type NomMatiere } from "../bati/matieres"
import { construire } from "../bati/ouvrages"
import { typeOuvrage } from "../visite"
import { decodeAPart } from "../bati/photos"
import { raccorder } from "../bati/raccords"
import type { Objet3D } from "../types"

const BATIS = ["batiment", "serre", "tunnel", "chassis", "mur", "cloture", "poteau", "bordure", "compost", "autre", "ruche"]
/** Décor du pied d'ouvrage, qui déborde volontiers, et descentes de gouttière. */
const DECOR = new Set<NomMatiere>(["sol", "herbe", "terre", "zinc"])
/** Parois vues des deux côtés : leur sens importe peu. */
const DOUBLES = new Set<NomMatiere>(["film", "vitrage", "grillage", "herbe"])

const triangles = (lots: ReturnType<typeof construire>) => lots.reduce((n, { geo }) => n + geo.index!.count / 3, 0)

/** Étendue de l'ouvrage près du sol, décor exclu. */
function emprise(lots: ReturnType<typeof construire>, plafond: number) {
  const r = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }
  for (const { nom, geo } of lots) {
    if (DECOR.has(nom)) continue
    const p = geo.getAttribute("position")
    for (let i = 0; i < p.count; i++) if (p.getY(i) <= plafond) {
      r.x0 = Math.min(r.x0, p.getX(i)); r.x1 = Math.max(r.x1, p.getX(i))
      r.z0 = Math.min(r.z0, p.getZ(i)); r.z1 = Math.max(r.z1, p.getZ(i))
    }
  }
  return r
}

function verifier(lots: ReturnType<typeof construire>, quoi: string) {
  expect(lots.length, quoi).toBeGreaterThan(0)
  for (const { nom, geo } of lots) {
    const n = geo.getAttribute("position").count
    for (const [cle, cote] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 4]] as const) {
      const a = geo.getAttribute(cle)
      expect(a.count, `${quoi} ${nom} ${cle}`).toBe(n)
      expect(a.itemSize).toBe(cote)
      expect((a.array as Float32Array).every(Number.isFinite), `${quoi} ${nom} ${cle} fini`).toBe(true)
    }
    expect((geo.index!.array as Uint16Array).every(i => i < n), `${quoi} ${nom} index`).toBe(true)
  }
}

describe("ouvrages bâtis", () => {
  it("couvre tous les types du plan qui ne sont ni sol, ni eau, ni haie", () => {
    const autres = ["allee", "passage", "eau", "haie"]
    for (const { value } of TYPES_OBJETS) if (!autres.includes(value)) expect(BATIS, value).toContain(value)
    expect(triangles(construire({ type: "inconnu", id: 1, l: 1, p: 1 }))).toBeGreaterThan(0)
  })

  it.each(BATIS)("%s : géométrie saine à toutes les tailles", type => {
    for (const [l, p] of [[0.01, 0.01], [0.01, 3], [3, 0.01], [0.2, 0.2], [0.35, 6], [1, 1], [2.4, 3], [4, 6], [10, 7], [60, 9], [180, 320]]) {
      for (const id of [1, 2]) verifier(construire({ type, id, l, p, couleur: id === 2 ? "#7fa08c" : null }), `${type} ${l}×${p} n°${id}`)
    }
  }, 30_000)

  it.each([["batiment", 0.09], ["serre", 0.05], ["tunnel", 0.05], ["chassis", 0.02], ["mur", 0.02], ["bordure", 0.01], ["compost", 0.01], ["autre", 0.01]] as const)("%s : l'emprise au sol est celle du plan", (type, ecart) => {
    for (const [l, p] of [[2.4, 3], [3.2, 2.1], [4, 6], [12, 5], [8, 15], [0.4, 5]]) for (const id of [1, 2, 3, 4]) {
      const e = emprise(construire({ type, id, l, p }), 0.25), quoi = `${type} ${l}×${p} n°${id}`
      for (const [vu, voulu] of [[-e.x0, l / 2], [e.x1, l / 2], [-e.z0, p / 2], [e.z1, p / 2]]) {
        expect(vu, quoi).toBeLessThan(voulu + ecart)
        expect(vu, quoi).toBeGreaterThan(voulu - Math.max(ecart, type === "tunnel" ? 0.16 : 0.07))
      }
    }
  }, 30_000)

  it("tourne avec le sens long et reste centré", () => {
    for (const type of BATIS) {
      const a = emprise(construire({ type, id: 4, l: 3, p: 9 }), 9), b = emprise(construire({ type, id: 4, l: 9, p: 3 }), 9)
      if (type === "poteau") continue
      expect(b.x1 - b.x0, type).toBeCloseTo(a.z1 - a.z0, 3)
      expect(b.z1 - b.z0, type).toBeCloseTo(a.x1 - a.x0, 3)
    }
  })

  it("tient le budget de triangles et d'appels de dessin", () => {
    for (const [l, p] of [[8, 15], [10, 20], [12, 30], [15, 50], [20, 60], [40, 90], [200, 300]]) for (const id of [1, 2, 6]) {
      const lots = construire({ type: "batiment", id, l, p })
      expect(triangles(lots), `batiment ${l}×${p} n°${id}`).toBeLessThan(25_000)
      expect(lots.length).toBeLessThanOrEqual(9)
    }
    for (const type of BATIS) for (const [l, p] of [[1, 2], [3, 8], [9, 60], [250, 400]]) {
      expect(triangles(construire({ type, id: 1, l, p })), `${type} ${l}×${p}`).toBeLessThan(25_000)
    }
  }, 30_000)

  it("oriente chaque face vers sa normale", () => {
    for (const type of BATIS) for (const id of [1, 2, 3, 4]) for (const [l, p] of [[2.4, 3], [4, 6], [9, 16]]) {
      for (const { nom, geo } of construire({ type, id, l, p })) {
        if (DOUBLES.has(nom)) continue
        const pos = geo.getAttribute("position").array, nor = geo.getAttribute("normal").array, ids = geo.index!.array
        let retournees = 0
        for (let i = 0; i < ids.length; i += 3) {
          const [a, b, c] = [ids[i] * 3, ids[i + 1] * 3, ids[i + 2] * 3]
          const u = [0, 1, 2].map(k => pos[b + k] - pos[a + k]), v = [0, 1, 2].map(k => pos[c + k] - pos[a + k])
          const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], aire = Math.hypot(...n)
          if (aire > 1e-6 && n.reduce((s, x, k) => s + x * (nor[a + k] + nor[b + k] + nor[c + k]), 0) < 0) retournees++
        }
        expect(retournees, `${type} ${l}×${p} n°${id} ${nom}`).toBe(0)
      }
    }
  }, 30_000)

  it("rend le même ouvrage pour le même identifiant", () => {
    const [a, b, c] = [7, 7, 8].map(id => construire({ type: "batiment", id, l: 4, p: 6 }))
    expect(a.map(x => x.nom)).toEqual(b.map(x => x.nom))
    a.forEach((x, i) => expect(x.geo.getAttribute("position").array).toEqual(b[i].geo.getAttribute("position").array))
    expect(c[0].geo.getAttribute("position").array).not.toEqual(a[0].geo.getAttribute("position").array)
  })

  it("garde son style quand on le redimensionne un peu", () => {
    for (const type of ["batiment", "serre"]) for (let id = 1; id < 7; id++) for (const [l, p, l2, p2] of [[2.4, 3, 2.5, 3.3], [4, 6, 4.3, 6.4], [8, 15, 8.4, 16]]) {
      const noms = (x: number, y: number) => construire({ type, id, l: x, p: y }).map(lot => lot.nom).sort()
      expect(noms(l2, p2), `${type} ${id} ${l}×${p}`).toEqual(noms(l, p))
    }
  }, 30_000)

  it("choisit la forme d'un bâtiment à ses seules dimensions", () => {
    expect(formeBatiment(2.5, 3, 0)).toBe("cabane")
    expect(formeBatiment(4, 6, 0)).toBe("dependance")
    expect(new Set([0, 0.9].map(t => formeBatiment(10, 20, t)))).toEqual(new Set(["hangar", "grange"]))
    expect(formeBatiment(20, 10, 0.9)).toBe(formeBatiment(10, 20, 0.9))
  })

  it("partage une grande serre en chapelles au lieu de la monter en cathédrale", () => {
    for (const [l, p] of [[8, 12], [12, 40], [30, 60], [70, 25]]) {
      const plafond = Math.max(...construire({ type: "serre", id: 1, l, p }).map(({ geo }) => { geo.computeBoundingBox(); return geo.boundingBox!.max.y }))
      expect(plafond, `serre ${l}×${p}`).toBeLessThan(5.2)
    }
  })

  it("donne à un objet « autre » la forme que son nom annonce", () => {
    expect(typeOuvrage({ type: "autre", nom: "Abri outils" })).toBe("batiment")
    expect(typeOuvrage({ type: "autre", nom: "Rucher" })).toBe("ruche")
    for (const nom of [null, "Abricotier", "Table de semis"]) expect(typeOuvrage({ type: "autre", nom })).toBe("autre")
    expect(typeOuvrage({ type: "mur", nom: "Mur de l'abri" })).toBe("mur")
  })

  it("adoucit la couleur du plan sans changer de teinte", () => {
    const teinte = (couleur: string) => {
      const [r, g, b] = colorer("bois", couleur, "#888888").map((v, i) => v * PHOTOS.bois.moyenne[i])
      return new THREE.Color(r, g, b).getHSL({ h: 0, s: 0, l: 0 }, THREE.LinearSRGBColorSpace)
    }
    for (const couleur of ["#f59e0b", "#a16207", "#2563eb", "#dc2626"]) {
      const vue = teinte(couleur), voulue = new THREE.Color(couleur).getHSL({ h: 0, s: 0, l: 0 }, THREE.LinearSRGBColorSpace)
      expect(Math.abs(vue.h - voulue.h), couleur).toBeLessThan(0.03)
      expect(vue.s, couleur).toBeLessThan(voulue.s * 0.85)
    }
  })
})

describe("vue prise dans un bâtiment", () => {
  it.each([[16, 8], [8, 16], [2.4, 3]])("reconnaît l'intérieur d'un bâtiment de %f × %f m, pas ses abords", (l, p) => {
    const volume = construire({ type: "batiment", id: 1, l, p })[0].geo.userData.volume as Volume, vu = (x: number, y: number, z: number) => contient(volume, new THREE.Vector3(x, y, z))
    expect(vu(0, 1, 0)).toBe(true)
    expect(vu(l / 2 - 0.1, 1, p / 2 - 0.1)).toBe(true)
    for (const [x, y, z] of [[l / 2 + 0.1, 1, 0], [0, 1, p / 2 + 0.1], [0, 30, 0]]) expect(vu(x, y, z)).toBe(false)
    // Au-dessus de l'égout, sous le faîtage : le toit suit bien le sens long.
    const bord = volume.H + 0.4
    expect(l > p ? vu(l / 2 - 0.1, bord, 0) : vu(0, bord, p / 2 - 0.1)).toBe(true)
    expect(l > p ? vu(0, bord, p / 2 - 0.05) : vu(l / 2 - 0.05, bord, 0)).toBe(false)
  })

  it("ne s'efface pas devant l'œil quand on voit à travers : une serre, un tunnel", () => {
    for (const [type, plein] of [["batiment", true], ["serre", false], ["tunnel", false]] as const) {
      expect((construire({ type, id: 1, l: 4, p: 8 })[0].geo.userData.volume as Volume).plein, type).toBe(plein)
    }
  })
})

describe("photos", () => {
  it("n'emploie le décodage à part que là où il retourne l'image", () => {
    expect(decodeAPart("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")).toBe(true)
    expect(decodeAPart("Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36")).toBe(true)
    expect(decodeAPart("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1")).toBe(true)
    expect(decodeAPart("Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1")).toBe(false)
    expect(decodeAPart("Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1")).toBe(false)
    expect(decodeAPart("Mozilla/5.0 (X11; Linux x86_64; rv:97.0) Gecko/20100101 Firefox/97.0")).toBe(false)
  })
})

describe("raccords", () => {
  const objet = (o: Partial<Objet3D>): Objet3D => ({ id: 1, nom: null, type: "mur", largeur: 0.2, longueur: 5, posX: 3, posY: 4, rotation2D: 0, couleur: null, ...o })
  const serie = (o: Partial<Objet3D>, n = 3) => Array.from({ length: n }, (_, i) => objet({ ...o, id: 40 - i, ...poseCopieObjet(objet(o), i, true) }))

  it.each([0, 30, 90, 180, 217])("reconnaît une série posée bout à bout, tournée de %i°", rotation2D => {
    for (const type of ["mur", "cloture"]) for (const longueur of [5, 3.7]) {
      const objets = serie({ type, rotation2D, longueur }), r = objets.map(o => raccorder(objets).get(o.id)!)
      expect([r[0].debut, r[2].fin]).toEqual(["libre", "libre"])
      // Un seul des deux tronçons porte le poteau commun.
      for (const [a, b] of [[r[0].fin, r[1].debut], [r[1].fin, r[2].debut]]) expect([a, b].sort()).toEqual(["porte", "suit"])
    }
  })

  it("laisse libres un angle, un écart, un mur doublé et des épaisseurs trop différentes", () => {
    for (const autre of [{ posX: 3.2, posY: 8.8, largeur: 5, longueur: 0.2 }, { posY: 9.3 }, { posX: 3, posY: 4 }, { posX: 2.9, posY: 9, largeur: 0.4 }, { posY: 9, type: "cloture" }]) {
      const r = raccorder([objet({}), objet({ id: 2, ...autre })])
      for (const { debut, fin } of r.values()) expect([debut, fin], JSON.stringify(autre)).toEqual(["libre", "libre"])
    }
  })

  it.each([[0.2, "pierre"], [0.4, "seche"], [0.1, "enduit"]] as const)("poursuit l'appareil d'un mur de %f m d'un tronçon à l'autre", (largeur, matiere) => {
    const [a, b] = serie({ largeur, longueur: 3.7 }, 2), r = raccorder([a, b])
    // Place de la photo au raccord, sur la face est, au pied du mur.
    const joint = (o: Objet3D, z: number) => {
      const { geo } = construire({ type: "mur", id: o.id, l: o.largeur, p: o.longueur, raccord: r.get(o.id) }).find(x => x.nom === matiere)!
      const [p, n, uv] = ["position", "normal", "uv"].map(cle => geo.getAttribute(cle))
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - z) < 1e-4 && Math.abs(p.getY(i)) < 1e-4 && n.getX(i) > 0.9) return [uv.getX(i), uv.getY(i)]
      throw new Error("aucun sommet au raccord")
    }
    const [ua, va] = joint(a, a.longueur / 2), [ub, vb] = joint(b, -b.longueur / 2)
    expect(ua).toBeCloseTo(ub, 3)
    expect(va).toBeCloseTo(vb, 3)
  })
})
