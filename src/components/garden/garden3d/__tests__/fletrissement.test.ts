import { BoxGeometry, BufferAttribute, Matrix4, type BufferGeometry } from "three"
import { describe, expect, it } from "vitest"

import { plante } from "../botanique"
import { fletrir, fletrirPiece, palierFletrissement } from "../fletrissement"

function mesurer(geo: BufferGeometry) {
  const { position, color } = geo.attributes
  let haut = 0, bas = 0, large = 0, jaune = 0
  for (let i = 0; i < position.count; i++) {
    haut += position.getY(i) / position.count
    bas = Math.min(bas, position.getY(i))
    large = Math.max(large, Math.hypot(position.getX(i), position.getZ(i)))
    jaune += (color.getX(i) - color.getY(i)) / position.count
  }
  return { haut, bas, large, jaune }
}

/** Écart entre les sommets confondus au départ : une fente ouverte dans la plante. */
function fentes(avant: BufferGeometry, apres: BufferGeometry) {
  const premiers = new Map<string, number>()
  let pire = 0
  const { position } = avant.attributes
  for (let i = 0; i < position.count; i++) {
    const cle = [position.getX(i), position.getY(i), position.getZ(i)].map(v => v.toFixed(5)).join("/")
    const jumeau = premiers.get(cle)
    if (jumeau === undefined) { premiers.set(cle, i); continue }
    const p = apres.attributes.position
    pire = Math.max(pire, Math.hypot(p.getX(i) - p.getX(jumeau), p.getY(i) - p.getY(jumeau), p.getZ(i) - p.getZ(jumeau)))
  }
  return pire
}

const MODELES = ["tomate", "laitue", "chou", "poireau", "carotte", "courgette", "haricot", "mais", "fraise", "blette", "pomme-de-terre"]

describe("feuillage qui manque d'eau", () => {
  it("n'a que quelques paliers, et rien ne change sans manque d'eau", () => {
    expect([0, 0.09, 0.12, 0.5, 0.93, 1, 4].map(palierFletrissement)).toEqual([0, 0, 0.2, 0.6, 1, 1, 1])
    const saine = plante("tomate", 1, false)
    const positions = saine.attributes.position.array.slice()
    expect(fletrir(saine, 0)).toBe(saine)
    expect(saine.attributes.position.array).toEqual(positions)
  })

  it.each(MODELES)("%s s'affaisse et jaunit peu à peu, sans s'enfoncer ni s'étaler", (modele) => {
    for (const detail of [true, false]) {
      let precedent = mesurer(plante(modele, 0.8, detail))
      const sol = precedent.bas, largeur = precedent.large
      for (const force of [0.4, 0.8, 1]) {
        const geo = fletrir(plante(modele, 0.8, detail), force)
        const mesure = mesurer(geo)
        expect(mesure.haut).toBeLessThan(precedent.haut)
        expect(mesure.jaune).toBeGreaterThan(precedent.jaune)
        expect(mesure.bas).toBeGreaterThan(sol - 0.02)
        expect(mesure.large).toBeLessThanOrEqual(largeur + 0.02)
        for (const attribut of Object.values(geo.attributes)) expect(attribut.array.every(Number.isFinite)).toBe(true)
        precedent = mesure
      }
    }
  })

  it("garde le rouge des tomates et leur forme", () => {
    const saine = plante("tomate", 1, true), fanee = fletrir(plante("tomate", 1, true), 1)
    const uv = saine.attributes.uv
    let fruits = 0
    for (let i = 0; i + 1 < uv.count; i++) {
      if (uv.getX(i) !== 1 || uv.getY(i) !== 0 || uv.getX(i + 1) !== 1 || uv.getY(i + 1) !== 0) continue
      fruits++
      expect(fanee.attributes.color.getX(i)).toBe(saine.attributes.color.getX(i))
      expect(fanee.attributes.color.getY(i)).toBe(saine.attributes.color.getY(i))
    }
    expect(fruits).toBeGreaterThan(50)
  })

  it.each(["tomate", "courgette", "fraise"])("n'ouvre pas de fente dans %s", (modele) => {
    expect(fentes(plante(modele, 1, true), fletrir(plante(modele, 1, true), 1))).toBeLessThan(0.12)
  })
})

describe("modèle GLB", () => {
  it("ploie une copie dans le repère de la plante, même en coordonnées compressées", () => {
    const boite = new BoxGeometry(2, 2, 2)
    // Comme KHR_mesh_quantization : des entiers normalisés entre -1 et 1.
    const entiers = Int16Array.from(boite.attributes.position.array, v => v * 32767)
    boite.setAttribute("position", new BufferAttribute(entiers, 3, true))
    const pose = new Matrix4().makeScale(3, 1, 3).setPosition(0, 1, 0)
    const ployee = fletrirPiece(boite, pose, 1, { rayon: 3, sol: 0, hauteur: 2 })
    expect(boite.attributes.position.array).toBe(entiers)
    const demiLargeur = (enHaut: boolean) => {
      const { position } = ployee.attributes
      let large = 0
      for (let i = 0; i < position.count; i++) if (boite.attributes.position.getY(i) > 0 === enHaut) large = Math.max(large, Math.abs(position.getX(i)))
      return large
    }
    // Le haut retombe vers la tige ; ce qui est déjà au sol y reste, sans raccourcir.
    expect(demiLargeur(true)).toBeGreaterThan(0.75)
    expect(demiLargeur(true)).toBeLessThan(2.9)
    expect(demiLargeur(false)).toBeCloseTo(3)
    expect(ployee.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6)
    expect(ployee.boundingBox!.max.y).toBeLessThan(2)
    const { normal, fane } = ployee.attributes
    for (let i = 0; i < normal.count; i++) expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1)
    // Le bas de la plante jaunit avant le haut.
    const haut = [], bas = []
    for (let i = 0; i < fane.count; i++) (boite.attributes.position.getY(i) > 0 ? haut : bas).push(fane.getX(i))
    expect(Math.max(...haut)).toBeLessThan(Math.min(...bas))
    expect(Math.min(...haut)).toBeGreaterThan(0)
  })
})
