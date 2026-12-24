import { describe, expect, it } from "vitest"
import { Vector3, type BufferGeometry } from "three"

import { plante } from "../botanique"
import { arbre } from "../verger"
import { portCulture } from "../gltf-map"
import { placerPlants } from "../procedural"
import { etalementRelatif, saisonArbre } from "../saisons"
import type { Arbre3D, Culture3D } from "../types"

const tomate: Culture3D = {
  id: 8, nbRangs: 2, espacement: 60, croissance: 1,
  itp: { espacement: null, espacementRangs: 50 },
  espece: { id: "Tomate", nom: "Nom modifié", etalement: 0.6, couleur: null, famille: { id: "Solanaceae", couleur: null } },
}

describe("cultures sur pied", () => {
  it.each([
    ["Tomate", "tomate"], ["Poireau", "poireau"], ["Pomme de terre", "pomme-de-terre"],
    ["Épinard", "epinard"], ["Blette", "blette"], ["Concombre", "concombre"],
    ["Courgette", "courgette"], ["Melon", "melon"], ["Pastèque", "pasteque"],
  ])("conserve le port de %s après renommage, dès la levée", (id, modele) => {
    for (const croissance of [0.06, 0.5, 1]) {
      const culture = { ...tomate, croissance, espece: { ...tomate.espece, id } }
      expect(portCulture(culture)).toEqual({ modele, fructification: true })
    }
  })

  it("utilise le port de la famille sans inventer des fruits sur une espèce inconnue", () => {
    const espece = { ...tomate.espece, id: "prive", nom: "Tomate" }
    expect(portCulture({ ...tomate, espece })).toEqual({ modele: "poivron", fructification: false })
    expect(portCulture({ ...tomate, espece: { ...espece, famille: null } }))
      .toEqual({ modele: "feuilles", fructification: false })
  })

  it("élargit le feuillage progressivement, plus tôt pour la tomate que pour la laitue", () => {
    for (const modele of ["tomate", "laitue"]) {
      const levee = etalementRelatif(modele, 0)
      expect(levee).toBeGreaterThan(0)
      expect(etalementRelatif(modele, -1)).toBe(levee)
      expect(etalementRelatif(modele, 2)).toBe(1)
      let precedent = levee
      for (let i = 1; i <= 25; i++) {
        const largeur = etalementRelatif(modele, i / 25)
        expect(largeur).toBeGreaterThanOrEqual(precedent)
        expect(largeur).toBeLessThanOrEqual(1)
        precedent = largeur
      }
    }
    expect(etalementRelatif("tomate", 0.85)).toBe(1)
    expect(etalementRelatif("laitue", 0.85)).toBeLessThan(1)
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

describe("saisons du verger", () => {
  const pommier: Arbre3D = {
    id: 8, type: "fruitier", nom: "Arbre nord", especeId: "Pommier",
    envergure: 3, posX: 0, posY: 0, couleur: null,
  }

  it("passe par les sept stades du pommier et revient au repos hivernal", () => {
    expect([11, 12, 16, 18, 21, 37, 42, 48].map(semaine => saisonArbre(semaine, pommier).saison))
      .toEqual([0, 1, 2, 3, 4, 5, 6, 0])
    expect(saisonArbre(23, { ...pommier, especeId: "Cerisier" })).toEqual({ saison: 5, espece: "Cerisier" })
    expect(saisonArbre(23, pommier)).toEqual({ saison: 4, espece: "Pommier" })
  })

  it("respecte la fenêtre de la variété et retire les fruits à la fin de la récolte", () => {
    const precoce = { ...pommier, periodeRecolteVariete: { semaineRecolte: 31, dureeRecolte: 2 } }
    expect(saisonArbre(30, precoce)).toEqual({ saison: 4, espece: "Pommier" })
    expect(saisonArbre(31, precoce)).toEqual({ saison: 5, espece: "Pommier" })
    expect(saisonArbre(32, precoce).espece).toBe("Pommier")
    expect(saisonArbre(33, precoce).espece).toBe("")
  })

  it("ne dessine pas de fruits sur un arbre non productif ou sans espèce reconnue", () => {
    expect(saisonArbre(37, { ...pommier, productif: false }).espece).toBe("")
    expect(saisonArbre(37, { ...pommier, especeId: null, nom: "Pommier" }).espece).toBe("")
  })
})

function verifier(geo: BufferGeometry, maxTriangles: number, pleineLargeur = true) {
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  const taille = box.getSize(new Vector3())
  const diametre = Math.max(taille.x, taille.z)
  if (pleineLargeur) expect(diametre).toBeCloseTo(1)
  else {
    // Une couronne dégarnie garde le même repère que le feuillage d'été.
    expect(diametre).toBeGreaterThan(0.8)
    expect(diametre).toBeLessThanOrEqual(1.01)
  }
  expect(box.min.y).toBeCloseTo(0)
  expect(taille.y).toBeGreaterThan(0)
  expect(geo.hasAttribute("normal")).toBe(true)
  expect(geo.hasAttribute("color")).toBe(true)
  for (const attr of Object.values(geo.attributes)) {
    expect(attr.count).toBe(geo.attributes.position.count)
    expect(attr.array.every(Number.isFinite)).toBe(true)
  }
  expect(geo.index!.count).toBeGreaterThan(0)
  expect(geo.index!.array.every(i => i < geo.attributes.position.count)).toBe(true)
  expect(geo.index!.count / 3).toBeLessThanOrEqual(maxTriangles)
  geo.dispose()
}

describe("géométries partagées du plan", () => {
  it.each([
    "tomate", "laitue", "chou", "poireau", "carotte", "courgette", "oignon", "betterave",
    "poivron", "aubergine", "haricot", "basilic", "mais", "fraise", "ble", "courge", "feuilles", "melon", "pasteque", "concombre",
    "pomme-de-terre", "epinard", "blette",
  ])("normalise les pieds de %s aux deux niveaux de détail", modele => {
    for (const croissance of [0.06, 0.16, 0.35, 0.55, 0.71, 0.87, 1]) {
      const proche = plante(modele, croissance, true)
      expect(proche.hasAttribute("uv")).toBe(true)
      verifier(proche, 6000)
      verifier(plante(modele, croissance, false), 450)
    }
  })

  it("ajoute les fleurs puis les grappes de tomates seulement après le déploiement des feuilles", () => {
    const compte = (age: number, fructification: boolean) => {
      const geo = plante("tomate", age, true, fructification)
      const n = geo.index!.count
      geo.dispose()
      return n
    }
    const supplement = (age: number) => compte(age, true) - compte(age, false)
    expect(compte(0.3, false)).toBeGreaterThan(compte(0.06, false))
    expect(supplement(0.3)).toBe(0)
    expect(supplement(0.48)).toBeGreaterThan(0)
    expect(supplement(1)).toBeGreaterThan(supplement(0.48))
  })

  it.each(["fruitier", "petit_fruit", "haie", "ornement", "liane"])("normalise le port %s", type => {
    for (let variante = 0; variante < 3; variante++) {
      verifier(arbre(type, variante, false), 3500)
      verifier(arbre(type, variante, true), type === "fruitier" ? 30000 : 20000)
    }
  })

  it.each(["Pommier", "Poirier", "Cerisier", "Abricotier", "Pêcher", "Prunier"])(
    "conserve le tronc du %s aux sept stades, de l'hiver à la chute des feuilles", espece => {
      for (const detail of [false, true]) {
        let tronc: number[] | undefined
        let maturite = 0
        for (let saison = 0; saison <= 6; saison++) {
          const geo = arbre("fruitier", 1, detail, saison, espece)
          // Les dix premiers sommets appartiennent à la base du tronc.
          const base = Array.from(geo.attributes.position.array.slice(0, 30))
          if (saison === 5) maturite = geo.index!.count
          if (saison === 0) tronc = base
          else expect(base).toEqual(tronc)
          expect(geo.hasAttribute("uv")).toBe(detail)
          verifier(geo, detail ? 40000 : 4200, saison === 4 || saison === 5)
        }
        const apresRecolte = arbre("fruitier", 1, detail, 5, "")
        expect(apresRecolte.index!.count).toBeLessThan(maturite)
        apresRecolte.dispose()
      }
    },
  )
})
