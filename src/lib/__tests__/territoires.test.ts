import { describe, it, expect } from "vitest"
import {
  getTerritoire,
  factureSansTaxe,
  mentionFiscale,
  identifiantLegalAffichage,
  tauxReduitAlimentaire,
} from "../territoires"

describe("territoires", () => {
  // Revue du 2026-12-31 : des oranges vendues en Guadeloupe étaient taxées à 5,5 %.
  it("taux réduit alimentaire : 2,1 % en Guadeloupe, en Martinique et à La Réunion, 5,5 % ailleurs", () => {
    for (const code of ["GUADELOUPE", "MARTINIQUE", "REUNION"]) expect(tauxReduitAlimentaire(code)).toBe(2.1)
    for (const code of ["METROPOLE", "GUYANE", "MAYOTTE", "NOUVELLE_CALEDONIE", "INEXISTANT", null, undefined]) expect(tauxReduitAlimentaire(code)).toBe(5.5)
  })

  it("repli sur la métropole pour un code inconnu ou absent", () => {
    expect(getTerritoire(undefined).code).toBe("METROPOLE")
    expect(getTerritoire(null).code).toBe("METROPOLE")
    expect(getTerritoire("INEXISTANT").code).toBe("METROPOLE")
  })

  it("Nouvelle-Calédonie : RIDET, XPF, TGC, hors FEC", () => {
    const nc = getTerritoire("NOUVELLE_CALEDONIE")
    expect(nc.typeIdentifiant).toBe("RIDET")
    expect(nc.devise).toBe("XPF")
    expect(nc.libelleTaxe).toBe("TGC")
    expect(nc.fecApplicable).toBe(false)
  })

  it("métropole : SIRET, EUR, TVA, FEC applicable", () => {
    const m = getTerritoire("METROPOLE")
    expect(m.typeIdentifiant).toBe("SIRET")
    expect(m.devise).toBe("EUR")
    expect(m.fecApplicable).toBe(true)
  })

  it("factureSansTaxe : vrai sauf régimes réels (TVA française collectée)", () => {
    expect(factureSansTaxe("franchise-293b")).toBe(true)
    expect(factureSansTaxe("non-assujetti")).toBe(true)
    // TGC (Nouvelle-Calédonie) n'est pas de la TVA française → facture sans TVA.
    expect(factureSansTaxe("tgc")).toBe(true)
    expect(factureSansTaxe("reel-simplifie")).toBe(false)
    expect(factureSansTaxe("reel-normal")).toBe(false)
    expect(factureSansTaxe(null)).toBe(true)
  })

  it("mentionFiscale selon le régime", () => {
    expect(mentionFiscale("franchise-293b")).toMatch(/293 B/)
    expect(mentionFiscale("non-assujetti")).toBe("TVA non applicable")
    expect(mentionFiscale("reel-normal")).toBeNull()
  })

  it("identifiantLegalAffichage : SIRET en métropole, RIDET en NC", () => {
    expect(
      identifiantLegalAffichage({ territoire: "METROPOLE", siret: "73282932000074" })
    ).toEqual({ label: "SIRET", valeur: "732 829 320 00074" })

    expect(
      identifiantLegalAffichage({ territoire: "NOUVELLE_CALEDONIE", identifiantLegal: "0858878004" })
    ).toEqual({ label: "RIDET", valeur: "0858878.004" })
  })

  it("identifiantLegalAffichage : null si aucun identifiant", () => {
    expect(identifiantLegalAffichage({ territoire: "METROPOLE", siret: null })).toBeNull()
    expect(
      identifiantLegalAffichage({ territoire: "NOUVELLE_CALEDONIE", identifiantLegal: null })
    ).toBeNull()
  })
})
