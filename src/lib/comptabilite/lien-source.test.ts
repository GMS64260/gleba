import { describe, expect, it } from "vitest"
import { lienSource } from "./lien-source"

describe("lienSource (D342)", () => {
  it("ouvre l'atelier sur l'année de l'écriture", () => {
    expect(lienSource("VenteProduit", "2026-11-30T00:00:00.000Z")).toBe("/elevage?tab=production&sub=ventes&annee=2026")
    expect(lienSource("Abattage", "2025-03-02T00:00:00.000Z")).toBe("/elevage?tab=production&sub=abattages&annee=2025")
    expect(lienSource("RecolteArbre", "2026-09-01T00:00:00.000Z")).toBe("/verger?tab=productions&sub=recoltes&annee=2026")
    expect(lienSource("ProductionBois", "2026-09-01T00:00:00.000Z")).toBe("/verger?tab=productions&sub=bois&annee=2026")
  })
  it("compte l'année civile de Paris : le 31 décembre à 23 h UTC est déjà l'année suivante", () => {
    expect(lienSource("PaieLait", "2025-12-31T23:00:00.000Z")).toBe("/elevage?tab=production&sub=livraisons&annee=2026")
  })
  it("laisse sans année les écrans qui ne filtrent pas par exercice, et rend null sans écran", () => {
    // eslint-disable-next-line no-restricted-syntax -- nom de modèle Prisma
    expect(lienSource("Recolte", "2026-06-01T00:00:00.000Z")).toBe("/maraichage/recoltes")
    expect(lienSource("VenteProduit", "pas une date")).toBe("/elevage?tab=production&sub=ventes")
    expect(lienSource("Inconnue", "2026-06-01")).toBeNull()
  })
})
