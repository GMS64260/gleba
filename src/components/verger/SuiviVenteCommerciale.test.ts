// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { VenteCommercialeVerger } from "@/lib/verger/suivi-commercial-types"
import { RevenusProductions, totauxRevenus, type VenteDirecte } from "./SuiviVenteCommerciale"

const ferme = vi.hoisted(() => ({ devise: "XPF" as "EUR" | "XPF" | null }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => ferme.devise }))
afterEach(cleanup)

const lignes = (direct: number | VenteDirecte[], commercial: object[] = []) => {
  const { container } = render(createElement(RevenusProductions, { direct: typeof direct === "number" ? [{ montant: direct }] : direct, commercial: commercial as VenteCommercialeVerger[] }))
  return [...container.querySelectorAll("p")].map((p) => p.textContent!.replace(/\s/g, " "))
}

it("les ventes directes comptent dans la monnaie de la ferme, une pièce dans la sienne", () => {
  expect(lignes(3031)).toEqual(["3 031 F CA"])
  expect(lignes(3000, [{ revenuTTC: 500, devise: "XPF" }, { revenuTTC: 12, devise: "EUR" }])).toEqual(["3 500 F CA", "12,00 € CA"])
})

// Revue du 2026-12-31 (« € / F ») : 100 € vendus avant le passage aux francs s'affichaient « 1 100 F ».
it("une vente directe garde la devise de sa pièce : euros et francs ne s'additionnent pas", () => {
  ferme.devise = "XPF"
  expect(lignes([{ montant: 100, devise: "EUR" }, { montant: 1000, devise: "XPF" }])).toEqual(["1 000 F CA", "100,00 € CA"])
})

// Revue du 2026-12-31 (CA) : le montant servi est net des avoirs, la carte tombe à zéro avec la facture.
it("une vente ramenée à zéro par ses avoirs laisse un chiffre d'affaires nul", () => {
  ferme.devise = "EUR"
  expect(lignes([{ montant: 105.5 - 21.1, devise: "EUR" }])).toEqual(["84,40 € CA"])
  expect(lignes([{ montant: 0, devise: "EUR" }])).toEqual(["0,00 € CA"])
})

it("une vente dont la devise est inconnue sort du total et se signale", () => {
  const { montants, aVerifier } = totauxRevenus([{ montant: 50, devise: null }, { montant: 20 }], [], "EUR")
  expect([...montants]).toEqual([["EUR", 20]])
  expect(aVerifier).toBe(1)
})

it("monnaie pas encore lue : aucun montant annoncé", () => {
  ferme.devise = null
  expect(lignes(3031)).toEqual([])
})

it("tout à zéro dans une autre devise que celle de la ferme : la carte affiche quand même un montant", () => {
  // Ferme passée aux francs, seule vente en euros entièrement couverte par un avoir.
  ferme.devise = "XPF"
  expect(lignes(0, [{ revenuTTC: 0, devise: "EUR" }])).toEqual(["0 F CA"])
})

it("une pièce à devise illisible ne crée pas de ligne de total : elle se signale", () => {
  ferme.devise = "XPF"
  const vues = lignes(0, [{ revenuTTC: 0, devise: "" }])
  expect(vues[0]).toBe("0 F CA identifié")
  expect(vues[1]).toContain("1 vente(s) à vérifier")
})

