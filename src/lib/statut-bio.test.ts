import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { labelMentionAB, ligneJugeeBio, mentionABFacture, snapshotStatutBio, statutBioCourant } from "./statut-bio"

/**
 * MAR-02 (revue Codex du 2026-11-12) : la progression C1 → C2 → C3 → AB se
 * fait au jour anniversaire du début de conversion, pas au changement de mois.
 * Les seuils restent ceux de ce code (12, 24 et 36 mois) ; seul le jour change.
 */

// Fuseau de la production : dates stockées à minuit de Paris.
beforeAll(() => { vi.stubEnv("TZ", "Europe/Paris") })
afterAll(() => { vi.unstubAllEnvs() })

// Minuit local (Paris), comme les dates saisies dans l'application.
const jour = (iso: string) => {
  const [a, m, j] = iso.split("-").map(Number)
  return new Date(a, m - 1, j)
}

describe("statutBioCourant — anniversaire au jour civil", () => {
  it("conversion du 2023-11-30 : C3 le 2026-11-01, la veille et le jour de l'anniversaire", () => {
    expect(statutBioCourant("C1", jour("2023-11-30"), jour("2026-11-01"))).toBe("C3")
    expect(statutBioCourant("C1", jour("2023-11-30"), jour("2026-11-29"))).toBe("C3")
    expect(statutBioCourant("C1", jour("2023-11-30"), jour("2026-11-30"))).toBe("AB")
  })

  it("reproduit le banc de Codex (dates ISO à minuit UTC) sans qualification prématurée", () => {
    expect(snapshotStatutBio("C1", "2023-11-30T00:00:00Z", new Date("2026-11-01T12:00:00Z"))).toBe("C3")
  })

  it("seuils de 12 et 24 mois au jour près", () => {
    const debut = jour("2023-11-30")
    expect(statutBioCourant("C1", debut, jour("2024-11-01"))).toBe("C1")
    expect(statutBioCourant("C1", debut, jour("2024-11-29"))).toBe("C1")
    expect(statutBioCourant("C1", debut, jour("2024-11-30"))).toBe("C2")
    expect(statutBioCourant("C1", debut, jour("2025-11-01"))).toBe("C2")
    expect(statutBioCourant("C1", debut, jour("2025-11-30"))).toBe("C3")
  })

  it("le jour même du début : C1 ; avant le début : statut nominal", () => {
    expect(statutBioCourant("C2", jour("2023-11-30"), jour("2023-11-30"))).toBe("C1")
    expect(statutBioCourant("C2", jour("2023-11-30"), jour("2023-11-29"))).toBe("C2")
  })

  it("le jour du début compte en entier, quelle que soit l'heure de la récolte", () => {
    // Début saisi à 18 h, récolte du même jour à 8 h : déjà en C1.
    expect(statutBioCourant("C3", new Date(2023, 10, 30, 18), new Date(2023, 10, 30, 8))).toBe("C1")
  })

  it("29 février : l'anniversaire d'une année non bissextile tombe le 1er mars, jamais avant", () => {
    const debut = jour("2024-02-29")
    expect(statutBioCourant("C1", debut, jour("2025-02-28"))).toBe("C1")
    expect(statutBioCourant("C1", debut, jour("2025-03-01"))).toBe("C2")
    expect(statutBioCourant("C1", debut, jour("2027-02-28"))).toBe("C3")
    expect(statutBioCourant("C1", debut, jour("2027-03-01"))).toBe("AB")
  })

  it("fin de mois : un début au 31 garde son jour aux anniversaires annuels", () => {
    const debut = jour("2023-12-31")
    expect(statutBioCourant("C1", debut, jour("2026-12-30"))).toBe("C3")
    expect(statutBioCourant("C1", debut, jour("2026-12-31"))).toBe("AB")
  })

  it("AB et Conventionnel ne progressent pas ; sans date, le nominal reste", () => {
    expect(statutBioCourant("AB", jour("2026-01-01"), jour("2026-02-01"))).toBe("AB")
    expect(statutBioCourant("Conventionnel", jour("2020-01-01"), jour("2026-02-01"))).toBe("Conventionnel")
    expect(statutBioCourant("C2", null, jour("2026-02-01"))).toBe("C2")
    expect(statutBioCourant(null, null)).toBe("Conventionnel")
    expect(statutBioCourant("C1", "pas une date", jour("2026-02-01"))).toBe("C1")
  })
})

// Revue du 2026-12-31 (PDF) : la mention globale vaut pour toutes les lignes de produit.
describe("mentionABFacture : une ligne sans statut compte", () => {
  it("garde la mention bio d'une pièce entièrement AB", () => {
    expect(mentionABFacture(["AB", "AB"])).toEqual({ mode: "ab" })
  })

  it("ne dit plus « bio » quand un produit n'a pas de statut", () => {
    const mention = mentionABFacture(["AB", null])
    expect(mention).toMatchObject({ mode: "mixte", nbAb: 1, nbAutre: 1, total: 2 })
    expect(labelMentionAB(mention)).toBe("Lot mixte : voir statut Bio par ligne ci-dessus")
  })

  it("ne dit plus « en conversion » quand un produit n'a pas de statut", () => {
    expect(mentionABFacture(["C2", undefined])).toMatchObject({ mode: "mixte", nbConv2: 1, nbAutre: 1, total: 2 })
    expect(mentionABFacture(["C2", "C2"])).toEqual({ mode: "conversion", niveau: "C2" })
  })

  it("ne qualifie pas de mixte une pièce sans rien de bio", () => {
    expect(labelMentionAB(mentionABFacture(["Conventionnel", "Conventionnel"]))).toBeNull()
    expect(labelMentionAB(mentionABFacture(["Conventionnel", null]))).toBeNull()
    expect(mentionABFacture([null, undefined, ""])).toEqual({ mode: "absente" })
    expect(mentionABFacture([])).toEqual({ mode: "absente" })
  })

  it("reste mixte entre bio et conventionnel", () => {
    expect(mentionABFacture(["AB", "Conventionnel"])).toMatchObject({ mode: "mixte", nbAb: 1, nbAutre: 1, total: 2 })
  })
})

describe("ligneJugeeBio : quelles lignes d'une facture comptent pour la mention", () => {
  it("compte une ligne liée à un stock ou portant un statut, quelle que soit son unité", () => {
    expect(ligneJugeeBio({ articleStockType: "fruit", statutBio: null, unite: "kg" })).toBe(true)
    expect(ligneJugeeBio({ statutBio: "AB", unite: "forfait" })).toBe(true)
  })

  it("compte des poires saisies à la main, même laissées à « unité » ; pas un port ni une prestation au forfait", () => {
    expect(ligneJugeeBio({ statutBio: null, unite: "kg" })).toBe(true)
    expect(ligneJugeeBio({ statutBio: null, unite: "pièce" })).toBe(true)
    // « unité » est l'unité par défaut du formulaire : un produit tapé à la main la garde.
    expect(ligneJugeeBio({ statutBio: null, unite: "unité" })).toBe(true)
    expect(ligneJugeeBio({})).toBe(true)
    expect(ligneJugeeBio({ statutBio: null, unite: "forfait" })).toBe(false)
    expect(ligneJugeeBio({ statutBio: null, unite: "Heure" })).toBe(false)
    // Les bons laissent l'unité en saisie libre : le pluriel est la même prestation.
    expect(ligneJugeeBio({ statutBio: null, unite: " heures " })).toBe(false)
    expect(ligneJugeeBio({ statutBio: null, unite: "jours" })).toBe(false)
  })

  it("des pommes AB et des poires sans statut, à « unité » : la facture n'est pas « bio »", () => {
    const lignes = [{ statutBio: "AB", articleStockType: "fruit", unite: "kg" }, { statutBio: null, unite: "unité" }, { statutBio: null, unite: "forfait" }]
    expect(mentionABFacture(lignes.filter(ligneJugeeBio).map((l) => l.statutBio))).toMatchObject({ mode: "mixte", nbAb: 1, nbAutre: 1, total: 2 })
  })
})
