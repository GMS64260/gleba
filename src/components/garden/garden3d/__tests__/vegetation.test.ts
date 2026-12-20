import { describe, expect, it } from "vitest"
import { Vector3, type BufferGeometry } from "three"

import { plante } from "../botanique"
import { arbre } from "../verger"
import { portCulture } from "../gltf-map"
import { placerPlants } from "../procedural"
import type { Culture3D } from "../types"

const tomate: Culture3D = {
  id: 8, nbRangs: 2, espacement: 60, croissance: 1,
  itp: { espacement: null, espacementRangs: 50 },
  espece: { id: "Tomate", nom: "Nom modifié", etalement: 0.6, couleur: null, famille: { id: "Solanaceae", couleur: null } },
}

describe("cultures sur pied", () => {
  it("suit l'identifiant et le stade, même après renommage", () => {
    expect(portCulture(tomate)).toEqual({ modele: "tomate", adulte: true })
    expect(portCulture({ ...tomate, croissance: 0.3 })).toEqual({ modele: "tomate", adulte: false })
    expect(portCulture({ ...tomate, espece: { ...tomate.espece, id: "prive", nom: "Tomate" } }).adulte).toBe(false)
    expect(portCulture({ ...tomate, espece: { ...tomate.espece, id: "Poireau" } }).modele).toBe("poireau")
  })

  it("respecte les rangs et les espacements en centimètres sans déplacer les plants quand ils grandissent", () => {
    const semis = placerPlants(1.2, 6, 0.6, 0.12, 72, 160, tomate)
    const recolte = placerPlants(1.2, 6, 0.6, 1, 72, 160, tomate)
    expect(recolte.length).toBe(20)
    recolte.forEach(({ x, z, rotY, r }, i) => {
      expect(Math.abs(Math.abs(x) - 0.25)).toBeLessThan(0.031)
      expect(Math.abs(z - ((i % 10) - 4.5) * 0.6)).toBeLessThan(0.049)
      expect(semis[i]).toMatchObject({ x, z, rotY })
      expect(semis[i].r).toBeLessThan(r)
    })
  })

  it("répartit le budget sur la longueur entière des gros lots", () => {
    const pieds = placerPlants(1.2, 200, 0.3, 1, 1, 80, tomate)
    expect(pieds).toHaveLength(80)
    expect(pieds[0].z).toBeLessThan(-95)
    expect(pieds[79].z).toBeGreaterThan(95)
  })
})

function verifier(geo: BufferGeometry, maxTriangles: number) {
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  const taille = box.getSize(new Vector3())
  expect(Math.max(taille.x, taille.z)).toBeCloseTo(1)
  expect(box.min.y).toBeCloseTo(0)
  expect(taille.y).toBeGreaterThan(0)
  for (const attr of Object.values(geo.attributes)) {
    expect(attr.count).toBe(geo.attributes.position.count)
    expect(attr.array.every(Number.isFinite)).toBe(true)
  }
  expect(geo.index!.array.every(i => i < geo.attributes.position.count)).toBe(true)
  expect(geo.index!.count / 3).toBeLessThanOrEqual(maxTriangles)
  geo.dispose()
}

describe("géométries partagées du plan", () => {
  it.each([
    "tomate", "laitue", "chou", "poireau", "carotte", "courgette", "oignon", "betterave",
    "poivron", "aubergine", "haricot", "basilic", "mais", "fraise", "ble", "courge", "feuilles", "melon", "pasteque", "concombre",
  ])("normalise les pieds de %s aux deux niveaux de détail", modele => {
    for (const adulte of [false, true]) {
      verifier(plante(modele, adulte, false), 350)
      verifier(plante(modele, adulte, true), 4200)
    }
  })
  it.each(["fruitier", "petit_fruit", "haie", "ornement", "liane"])("normalise le port %s", type => {
    for (let variante = 0; variante < 3; variante++) {
      verifier(arbre(type, variante, false), 3200)
      verifier(arbre(type, variante, true), 19000)
    }
  })
})
