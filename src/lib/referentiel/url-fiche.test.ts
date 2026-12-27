import { describe, expect, it } from "vitest"
import { cheminFicheVegetal, decoderSegmentFiche, resoudreFicheVegetal, segmentFicheVegetal, slugFicheVegetal } from "./url-fiche"

/**
 * Search Console, 2026-12-17 : les fiches « explorées, non indexées » portaient
 * leur identifiant dans l'adresse (« Dachine (taro) », « Céleri branche »).
 * Les slugs attendus ici sont publiés : les changer casse des adresses indexées.
 */
describe("slug d'une fiche du référentiel", () => {
  it.each([
    ["Tomate", "tomate"],
    ["Céleri branche", "celeri-branche"],
    ["Céleri-rave", "celeri-rave"],
    ["Dachine (taro)", "dachine-taro"],
    ["Acérola (cerise des Antilles)", "acerola-cerise-des-antilles"],
    ["Pois d'Angole", "pois-d-angole"],
    ["Fraise d’altitude", "fraise-d-altitude"],
    ["Échalote", "echalote"],
    ["Ciboule-cébette", "ciboule-cebette"],
    ["Cœur de bœuf", "coeur-de-boeuf"],
    ["Chou  de   Bruxelles ", "chou-de-bruxelles"],
  ])("%s → %s", (id, slug) => {
    expect(slugFicheVegetal(id)).toBe(slug)
    expect(cheminFicheVegetal(id)).toBe(`/referentiel/vegetaux/${slug}`)
  })

  it("laisse intact l'identifiant d'une espèce partagée par un membre (cuid)", () => {
    expect(slugFicheVegetal("cmuu5t8mx005gk6bhtdop6pt9")).toBe("cmuu5t8mx005gk6bhtdop6pt9")
  })

  it("garde la requête et l'ancre derrière le slug", () => {
    expect(cheminFicheVegetal("Céleri branche", "?section=semis#communaute-fiche")).toBe("/referentiel/vegetaux/celeri-branche?section=semis#communaute-fiche")
  })

  it("ne rend jamais un segment vide", () => {
    expect(segmentFicheVegetal("山葵")).toBe(encodeURIComponent("山葵"))
  })

  it("décode un segment sans lever sur une séquence invalide", () => {
    expect(decoderSegmentFiche("C%C3%A9leri%20branche")).toBe("Céleri branche")
    expect(decoderSegmentFiche("100%")).toBe("100%")
  })
})

describe("résolution d'un segment d'adresse", () => {
  const publiques = [
    { id: "Tomate", userId: null },
    { id: "Céleri branche", userId: null },
    { id: "Echalote", userId: null },
    { id: "Échalote", userId: null },
    { id: "cmuu5t8mx005gk6bhtdop6pt9", userId: "membre" },
  ]
  const resoudre = (segment: string) => resoudreFicheVegetal(segment, publiques.some((e) => e.id === segment), publiques)

  it("sert le slug", () => {
    expect(resoudre("celeri-branche")).toEqual({ id: "Céleri branche", canonique: true })
    expect(resoudre("cmuu5t8mx005gk6bhtdop6pt9")).toEqual({ id: "cmuu5t8mx005gk6bhtdop6pt9", canonique: true })
  })

  it("fait rediriger l'ancienne adresse par identifiant", () => {
    expect(resoudre("Céleri branche")).toEqual({ id: "Céleri branche", canonique: false })
    expect(resoudre("Tomate")).toEqual({ id: "Tomate", canonique: false })
  })

  it("départage toujours de la même façon deux identifiants de même slug", () => {
    expect(resoudre("echalote")).toEqual({ id: "Echalote", canonique: true })
    expect(resoudreFicheVegetal("echalote", false, [...publiques].reverse())).toEqual({ id: "Echalote", canonique: true })
    expect(resoudreFicheVegetal("tomate", false, [{ id: "ctomatepartagee", userId: "membre" }, { id: "Tomate", userId: null }])).toEqual({ id: "Tomate", canonique: true })
  })

  it("sert sans redirection un identifiant sans caractère latin, à son adresse encodée", () => {
    const liste = [{ id: "山葵", userId: null }]
    // La page reçoit le segment décodé.
    expect(resoudreFicheVegetal(decoderSegmentFiche(segmentFicheVegetal("山葵")), true, liste)).toEqual({ id: "山葵", canonique: true })
  })

  it("ne résout pas un segment inconnu, ni l'identifiant d'une espèce non publique", () => {
    expect(resoudre("inconnu")).toBeNull()
    expect(resoudre("Espèce privée")).toBeNull()
  })
})
