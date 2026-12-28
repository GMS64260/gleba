// @vitest-environment jsdom
import { createElement, useState } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))

import { conseil, culture, JOUR, plan, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"
import { bilanArrosage, type CultureConseilPlan } from "@/lib/jardin/arrosage-plan"
import { PastilleArrosage, ResumeArrosage } from "./ResumeArrosage"

afterEach(cleanup)

function afficher(cultures: CultureConseilPlan[], vides: string[] = []) {
  const planches = [...cultures.map(c => plan(c.planche!.id, [c])), ...vides.map(id => plan(id))]
  const bilan = bilanArrosage(conseil(cultures), planches, JOUR)
  return render(createElement(ResumeArrosage, { etat: { etat: "pret", bilan }, onAujourdhui: () => {}, avecArbres: true })).container
}
function sansDimensions(id: string) {
  const c = culture(id, reserve(40))
  Object.assign(c.planche!, { largeur: null, longueur: null })
  return c
}
/** Goutte en pointillés : le signe d'un besoin inconnu. */
const pointillee = (contenant: Element) => !!contenant.querySelector("p svg path[stroke-dasharray]")

describe("résumé de l'arrosage du jour", () => {
  it("nomme à part ce qui n'est pas connu, et les arbres", () => {
    const contenu = afficher([culture("a1", reserve(24)), sansDimensions("s1"), culture("m1", null, { sansMeteo: "meteo-indisponible" })], ["v1"])
    const legende = within(screen.getByRole("list", { name: "Légende, en nombre de planches" }))
    expect(legende.getByText("Assez d'eau").nextSibling?.textContent).toBe("0")
    expect(legende.getByText("Inconnu").nextSibling?.textContent).toBe("2")
    for (const phrase of [
      "Dimensions manquantes, besoin inconnu : S1. Dans vos tâches d'arrosage du jour : S1.",
      "Météo indisponible, besoin inconnu : M1. À revoir plus tard.",
      "1 planche sans culture, non comptée.",
      "Les arbres ne sont pas calculés.",
    ]) expect(screen.getByText(phrase)).toBeTruthy()
    // La liste à arroser ne contient que ce qui est calculé.
    expect(within(screen.getByRole("list", { name: "Planches à arroser" })).getAllByRole("listitem")).toHaveLength(1)
    expect(pointillee(contenu)).toBe(false)
  })

  it("ne pose pas une goutte pleine quand la seule planche due n'a pas de dimensions", () => {
    const contenu = afficher([culture("b1", reserve(3)), sansDimensions("s1")])
    expect(contenu.textContent).toContain("Arrosage inconnu : 1 planche sans dimensions")
    expect(pointillee(contenu)).toBe(true)
  })

  it("au clavier, « Voir les autres » mène à la suite de la liste, et Échap au bouton qui déplie", () => {
    const cultures = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"].map(id => culture(id, reserve(24)))
    const bilan = bilanArrosage(conseil(cultures), cultures.map(c => plan(c.planche!.id, [c])), JOUR)
    function Pastille() {
      const [ouverte, onOuvrir] = useState(true)
      return createElement(PastilleArrosage, { etat: { etat: "pret", bilan }, ouverte, onOuvrir, onAujourdhui: () => {}, avecArbres: false })
    }
    render(createElement(Pastille))
    const plus = screen.getByRole("button", { name: "Voir les 2 autres" })
    plus.focus()
    fireEvent.click(plus)
    const lignes = within(screen.getByRole("list", { name: "Planches à arroser" })).getAllByRole("listitem")
    expect(lignes).toHaveLength(7)
    expect(document.activeElement).toBe(lignes[5])

    fireEvent.keyDown(lignes[5], { key: "Escape" })
    const bouton = screen.getByRole("button", { expanded: false })
    expect(document.activeElement).toBe(bouton)
  })
})

describe("planches que le conseil ne calcule pas", () => {
  const ail = () => {
    const planche = plan("b14", [{ ...culture("b14", null), id: 900 }])
    return bilanArrosage(conseil([]), [planche], JOUR)
  }
  const montrer = () => render(createElement(ResumeArrosage, { etat: { etat: "pret", bilan: ail() }, onAujourdhui: () => {}, avecArbres: false }))

  it("démarre le suivi sur place : la page Irriguer ne les montre pas encore (QA cmy7rpqph)", async () => {
    const envois: unknown[] = [], relu = vi.fn()
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      envois.push([url, init.method, JSON.parse(String(init.body))])
      return Response.json({ success: true, data: { semisFait: false, plantationFaite: true } })
    }))
    window.addEventListener("gleba:irrigation-updated", relu)
    const { container } = montrer()
    expect(container.textContent).not.toContain("sur la page Irriguer pour les suivre")
    fireEvent.click(screen.getByRole("button", { name: "Suivre l'arrosage : B14" }))
    await waitFor(() => expect(relu).toHaveBeenCalled())
    expect(envois).toEqual([["/api/cultures/irriguer", "PATCH", { cultureId: 900, aIrriguer: true }]])
    window.removeEventListener("gleba:irrigation-updated", relu)
    vi.unstubAllGlobals()
  })
})
