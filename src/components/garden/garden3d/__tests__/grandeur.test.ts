import { describe, expect, it } from "vitest"
import { empreintePlantMetres } from "@/lib/plan/unites-plants"
import { grandeurNature } from "../grandeur"
import { implantation } from "../implantation"
import { diametreCulture, indexer, modeleCulture } from "../modeles"
import type { Culture3D, Planche3D } from "../types"

const tailles = { levee: 0.03, plantule: 0.06, jeune: 0.12, vegetatif: 0.2, croissance: 0.3, floraison: 0.42, nouaison: 0.5, "fruit-vert": 0.55, adulte: 0.6, maturite: 0.62 }
const stades = Object.fromEntries(Object.entries(tailles).map(([nom, d], i) => [nom, [i.toString(16).padStart(24, "0") + ".glb", d, d]] as const)) as Record<string, [string, number, number]>
const catalogue = indexer({ E1: { nom: "Tomate", espece: "Tomate", groupe: "legume", base: null, variete: null, stades } })
const culture: Culture3D = {
  id: 1, croissance: 0.5, itp: null, nbRangs: 2, espacement: 50,
  espece: { id: "Tomate", nom: "Tomate", couleur: null, etalement: null, famille: null },
}
const planche = (c: Partial<Culture3D> = {}): Planche3D => ({
  id: "p1", nom: "P1", largeur: 0.8, longueur: 6, posX: 0, posY: 0, rotation2D: 0, cultures: [{ ...culture, ...c }],
})
/** Milieu de chaque étape, là où le modèle doit avoir sa taille exacte. */
const milieux: Record<keyof typeof tailles, number> = {
  levee: 0.0575, plantule: 0.125, jeune: 0.225, vegetatif: 0.32, croissance: 0.395, floraison: 0.505, nouaison: 0.645, "fruit-vert": 0.775, adulte: 0.9, maturite: 0.98,
}

describe("cultures à leur vraie taille", () => {
  it("montre chaque étape au diamètre de son modèle", () => {
    for (const [nom, t] of Object.entries(milieux)) {
      expect(modeleCulture(catalogue, culture, t)?.url, nom).toContain(stades[nom][0])
      expect(diametreCulture(catalogue, culture, t, tailles.adulte), nom).toBeCloseTo(stades[nom][1], 6)
    }
  })

  it("garde la taille du modèle tout au début et à pleine maturité, sans étape voisine", () => {
    expect(diametreCulture(catalogue, culture, 0.04, tailles.adulte)).toBeCloseTo(tailles.levee, 6)
    expect(diametreCulture(catalogue, culture, 1, tailles.adulte)).toBeCloseTo(tailles.maturite, 6)
  })

  it("grandit sans jamais rétrécir ni sauter d'une étape à l'autre", () => {
    let avant = 0
    for (let t = 0.04; t <= 1; t += 0.01) {
      const d = diametreCulture(catalogue, culture, t, tailles.adulte) ?? 0
      expect(d).toBeGreaterThanOrEqual(avant - 1e-9)
      // De la levée à la plantule, le modèle double : sans passage adouci, le saut serait de 2.
      if (avant) expect(d / avant).toBeLessThan(1.6)
      avant = d
    }
  })

  it("ne laisse l'espacement du plan jouer que de 15 % vers le bas et 25 % vers le haut", () => {
    const a = (empreinte: number) => diametreCulture(catalogue, culture, 0.9, empreinte)
    expect(a(0.05)).toBeCloseTo(0.6 * 0.85, 6)
    expect(a(0.66)).toBeCloseTo(0.66, 6)
    expect(a(5)).toBeCloseTo(0.6 * 1.25, 6)
  })

  it("agrandit les pieds sans toucher aux emprises qui servent aux contacts", () => {
    for (const croissance of [0.1, 0.5, 1]) {
      const [lot] = implantation(planche({ croissance }))
      const emprises = lot.instances.map(p => p.size)
      const pieds = grandeurNature(catalogue, lot)
      const voulu = diametreCulture(catalogue, lot.culture, lot.croissance, empreintePlantMetres(culture))
      if (!voulu) throw new Error("diamètre attendu")
      const moyenne = pieds.reduce((s, p) => s + p.size, 0) / pieds.length
      expect(moyenne / voulu).toBeGreaterThan(0.85)
      expect(moyenne / voulu).toBeLessThan(1.15)
      expect(lot.instances.map(p => p.size)).toEqual(emprises)
      expect(pieds.map(p => [p.x, p.z])).toEqual(lot.instances.map(p => [p.x, p.z]))
    }
  })

  it("garde l'emprise du plan quand l'espèce n'a pas de modèle", () => {
    const [lot] = implantation(planche())
    expect(grandeurNature(undefined, lot)).toBe(lot.instances)
  })
})
