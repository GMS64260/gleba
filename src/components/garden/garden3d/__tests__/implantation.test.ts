import { describe, expect, it } from "vitest"

import { contacts, implantation } from "../implantation"
import type { Culture3D, Planche3D } from "../types"

const tomate: Culture3D = {
  id: 12, nbRangs: 1, espacement: 100, croissance: 1, itp: null,
  espece: { id: "Tomate", nom: "Tomate", etalement: 1.1, couleur: null, famille: null },
}
const laitue: Culture3D = {
  ...tomate, id: 21,
  espece: { id: "Laitue", nom: "Laitue", etalement: 0.36, couleur: null, famille: null },
}
const mixte: Planche3D = {
  id: "p1", nom: "Mixte", largeur: 1, longueur: 6, posX: 0, posY: 0, rotation2D: 0,
  cultures: [tomate, laitue],
}

function aCroissance(croissance: number, planche = mixte) {
  return implantation({ ...planche, cultures: planche.cultures.map(c => ({ ...c, croissance })) })
}

describe("implantation des cultures en 3D", () => {
  it("ne dessine aucun feuillage au semis et avant la levée", () => {
    expect(aCroissance(0)).toEqual([])
    expect(aCroissance(0.02)).toEqual([])
    expect(aCroissance(0.06)).toHaveLength(2)
  })

  it("garde les mêmes emplacements et orientations de la levée à la maturité, même en plusieurs lots", () => {
    const planche = { ...mixte, longueur: 16 }
    const pieds = (croissance: number) => aCroissance(croissance, planche)
      .flatMap(lot => lot.instances.map(p => ({ ...p, culture: lot.culture.id })))

    const jeunes = pieds(0.06)
    const adultes = pieds(1)
    expect(jeunes).toHaveLength(32)
    expect(adultes).toHaveLength(jeunes.length)
    adultes.forEach(({ x, z, rotY, culture, size }, i) => {
      expect(jeunes[i]).toMatchObject({ x, z, rotY, culture })
      expect(jeunes[i].size).toBeLessThan(size)
    })
  })

  it("laisse les feuilles dépasser la bande de 50 cm sans déplacer le rang", () => {
    const pieds = aCroissance(1).find(lot => lot.culture.id === tomate.id)!.instances
    expect(pieds).toHaveLength(6)
    for (const { x, size } of pieds) {
      expect(Math.abs(x + 0.25)).toBeLessThanOrEqual(0.03)
      expect(size).toBeGreaterThan(0.5)
      expect(x + size / 2).toBeGreaterThan(0)
    }
  })
})

describe("contacts de feuillage sur une planche mixte", () => {
  it("détecte les six paires de voisins à maturité, aucune à la levée", () => {
    expect(contacts(aCroissance(0.06))).toEqual([])
    const recouvrements = contacts(aCroissance(1))
    expect(recouvrements).toHaveLength(6)
    const rangs = recouvrements.map(({ a, b, distance, recouvrement, cultures }) => {
      expect(new Set(cultures)).toEqual(new Set([tomate.id, laitue.id]))
      expect(Math.abs(a.z - b.z)).toBeLessThan(0.17)
      expect(distance).toBeCloseTo(Math.hypot(a.x - b.x, a.z - b.z))
      expect(recouvrement).toBeGreaterThan(0)
      return Math.round(a.z + 2.5)
    })
    expect(new Set(rangs)).toEqual(new Set([0, 1, 2, 3, 4, 5]))
  })

  const [lotA, lotB] = aCroissance(1)
  const pied = (x: number, z: number, size: number) => ({ x, z, size, rotY: 0 })

  it("ignore les chevauchements entre lots d'une même culture et les simples tangences", () => {
    const a = { ...lotA, instances: [pied(0, 0, 1)] }
    const b = { ...lotA, id: "autre-lot", instances: [pied(0.25, 0, 1)] }
    const tangent = { ...lotB, instances: [pied(1.25, 0, 1)] }
    expect(contacts([a, b])).toEqual([])
    expect(contacts([a, tangent, b])).toEqual([])
  })

  it("mesure le chevauchement en mètres et le borne au petit diamètre en cas d'inclusion", () => {
    const grand = pied(0, 0, 2)
    const inclus = pied(0.1, 0, 0.4)
    const partiel = pied(0.6, 0.8, 0.4)
    const resultat = contacts([
      { ...lotA, instances: [grand] },
      { ...lotB, instances: [partiel, pied(0, 5, 1), inclus] },
    ])
    expect(resultat).toHaveLength(2)
    const inclusion = resultat.find(c => c.b === inclus)
    const bord = resultat.find(c => c.b === partiel)
    expect(inclusion).toMatchObject({ a: grand, recouvrement: 0.4 })
    expect(bord).toMatchObject({ a: grand, distance: 1 })
    expect(bord?.recouvrement).toBeCloseTo(0.2)
  })
})
