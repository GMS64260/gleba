import { describe, expect, it } from "vitest"

import { chercher, lireCatalogue } from "../catalogue"
import { ecrireAdresse, graduer, lireAdresse, lotRegle, monter, passerA, regler, stadesDe } from "../choix"
import { CATALOGUE } from "./catalogue-essai"

const collection = lireCatalogue(CATALOGUE)
const ouvrir = (adresse = "") => lireAdresse(collection, new URLSearchParams(adresse))
const noms = (pieces: { espece: string; place?: number }[]) => pieces.map(p => p.espece)

describe("catalogue des champignons", () => {
  it("reconnaît une forme à son nom courant, sans accent ni pluriel", () => {
    expect(["Pleurote", "pleurotes", "criniere de lion", "Hydne hérisson", "shiitaké"].map(n => chercher(collection, n)?.espece))
      .toEqual(["pleurote-gris", "pleurote-gris", "hydne-herisson", "hydne-herisson", "shiitake"])
    expect(chercher(collection, "Tomate")).toBeUndefined()
  })

  it("refuse un fichier hors du dossier et une attache manquante", () => {
    const sans = structuredClone(CATALOGUE) as typeof CATALOGUE
    sans.shiitake.stades.maturite[0] = "../../etc/passwd"
    expect(() => lireCatalogue(sans)).toThrow("shiitake")
    const incomplet = structuredClone(CATALOGUE) as typeof CATALOGUE
    delete (incomplet["support-buche"] as { emplacements: Record<string, unknown> }).emplacements.haut
    expect(() => lireCatalogue(incomplet)).toThrow("buche")
  })
})

describe("ce que la galerie montre", () => {
  it("s'ouvre sur un bouquet mûr, même avec une adresse retouchée", () => {
    for (const adresse of ["", "lot=licorne.sac.maturite", "vue=toupie&lot=..", "lot=pleurote-rose.buche.vieux"])
      expect(ouvrir(adresse)).toMatchObject({ vue: "culture", lot: { espece: "pleurote-rose", support: "sac", stade: "maturite" } })
  })

  it("retrouve la même vue depuis son adresse", () => {
    let choix = regler(collection, ouvrir(), { espece: "shiitake", stade: "jeune" })
    expect(ouvrir(ecrireAdresse(choix))).toEqual(choix)
    choix = regler(collection, { ...passerA(choix, "etagere"), place: 2 }, { espece: "pleurote-gris", support: "paille" })
    const relu = ouvrir(ecrireAdresse(choix))
    expect(relu.etagere).toEqual(choix.etagere)
    expect(relu).toMatchObject({ vue: "etagere", place: 2 })
  })

  it("garde le support d'une forme à l'autre quand elle l'emploie", () => {
    const paille = regler(collection, ouvrir(), { support: "paille" })
    expect(regler(collection, paille, { espece: "pleurote-jaune" }).lot.support).toBe("paille")
    expect(regler(collection, paille, { espece: "shiitake" }).lot.support).toBe("buche")
  })

  it("ne règle que la place choisie de l'étagère", () => {
    const avant = ouvrir("vue=etagere&place=1"), apres = regler(collection, avant, { stade: "nu" })
    expect(lotRegle(apres).stade).toBe("nu")
    expect(apres.etagere.slice(1)).toEqual(avant.etagere.slice(1))
    expect(apres.lot).toEqual(avant.lot)
  })

  it("ne propose pas un bouquet sans champignon", () => {
    expect(stadesDe("bouquet")).not.toContain("nu")
    expect(passerA(regler(collection, ouvrir(), { stade: "nu" }), "bouquet").lot.stade).toBe("maturite")
  })
})

describe("montage", () => {
  it("pose chaque bouquet sur son support, et six lots sur l'étagère", () => {
    expect(noms(monter(collection, regler(collection, ouvrir(), { support: "paille" })).fines)).toEqual(["support-paille", "pleurote-rose", "pleurote-rose"])
    const { fines } = monter(collection, ouvrir("vue=etagere"))
    expect(noms(fines)[0]).toBe("support-etagere")
    expect(new Set(fines.slice(1).map(p => p.place))).toEqual(new Set([0, 1, 2, 3, 4, 5]))
  })

  it("garde le cadre de la maturité d'un stade à l'autre", () => {
    const mur = monter(collection, ouvrir()), jeune = monter(collection, regler(collection, ouvrir(), { stade: "boutons" }))
    expect(jeune.cadre).toBe(mur.cadre)
    expect(mur.repere).toBeUndefined()
    expect(jeune.repere?.map(p => p.stade)).toEqual(["nu", "maturite"])
    expect(monter(collection, regler(collection, ouvrir(), { espece: "shiitake" })).cadre).not.toBe(mur.cadre)
  })

  it("sur un téléphone, ne charge en détail que la place réglée", () => {
    const { fines } = monter(collection, ouvrir("vue=etagere&place=2"), true)
    expect(new Set(fines.filter(p => !p.loin).map(p => p.place))).toEqual(new Set([undefined, 1]))
  })
})

describe("règle graduée", () => {
  it("prend la plus longue mesure ronde qui tient", () => {
    expect(graduer(0.001, 84)).toEqual({ pixels: 50, libelle: "5 cm" })
    expect(graduer(0.0001, 84)).toMatchObject({ libelle: "5 mm" })
    expect(graduer(0.02, 84)).toMatchObject({ pixels: 50, libelle: "1 m" })
    for (let m = 0.00002; m < 0.05; m *= 1.13) {
      const { pixels } = graduer(m, 84)
      expect(pixels).toBeGreaterThan(84 / 2.51)
      expect(pixels).toBeLessThanOrEqual(84.001)
    }
  })
})
