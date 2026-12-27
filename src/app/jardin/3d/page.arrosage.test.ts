// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const etat = vi.hoisted(() => ({
  recherche: new URLSearchParams("parcelle=all"),
  fond: { fond: null, loading: false },
  peutEcrire: true,
  sansWebgl: false,
}))
vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => etat.recherche }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: etat.peutEcrire }) }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => etat.fond }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({
  PluviometriePlanche: ({ sansCumul7j }: { sansCumul7j?: boolean }) => createElement("p", null, sansCumul7j ? "sans cumul" : "avec cumul"),
}))
vi.mock("@/components/garden/garden3d", async () => {
  const React = await import("react")
  return {
    Garden3DView: ({ data, eau, onSelectPlanche, onIndisponible }: Garden3DViewProps) => {
      React.useEffect(() => { if (etat.sansWebgl) onIndisponible?.() }, [onIndisponible])
      return createElement("div", { "data-testid": "scene", "data-eau": eau ? [...eau.values()].map(e => e.niveau ?? e.inconnu).join(",") : "" },
        data.planches.map(p => createElement("button", { key: p.id, onClick: () => onSelectPlanche?.(p) }, `Toucher ${p.nom}`)))
    },
  }
})

import Jardin3DPage from "./page"
import type { Garden3DViewProps } from "@/components/garden/garden3d"
import { conseil, culture, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"

const seche = culture("a1", reserve(40)), fraiche = culture("b1", reserve(3), { espece: { nom: "Chou" } })
const conseils = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith("/api/cultures/irriguer"))
let reponseConseil: () => Response

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2027, 6, 14, 10, 0, 0))
  localStorage.clear()
  Object.assign(etat, { recherche: new URLSearchParams("parcelle=all"), peutEcrire: true, sansWebgl: false })
  window.history.replaceState(null, "", "/jardin/3d?parcelle=all")
  reponseConseil = () => Response.json(conseil([seche, fraiche]))
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/cultures/irriguer")) return reponseConseil()
    if (!url.startsWith("/api/jardin")) return Response.json([])
    const planche = (id: string, cultures: typeof seche[]) => ({
      id, nom: id.toUpperCase(), largeur: 0.8, longueur: 10, posX: 0, posY: 0, cultures: cultures.map(c => ({ id: c.id, datePlantation: c.datePlantation, espece: c.espece })),
    })
    return Response.json([planche("a1", [seche]), planche("b1", [fraiche]), planche("c1", [])])
  }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const bouton = () => screen.findByRole("button", { name: "Arrosage" })
const scene = () => screen.getByTestId("scene").dataset.eau
const annonces = () => screen.getAllByRole("status").map(zone => zone.textContent)
const memorise = () => JSON.parse(localStorage.getItem("gleba_jardin_calques:ferme") ?? "{}").arrosage

describe("vue 3D : manque d'arrosage", () => {
  it("se voit dès l'ouverture, et reste éteint une fois éteint", async () => {
    const page = render(createElement(Jardin3DPage))
    await waitFor(() => expect(scene()).toBe("critique,bien,sans-culture"))
    expect((await bouton()).getAttribute("aria-pressed")).toBe("true")
    // Allumé d'office : ni l'adresse ni le lien ne prétendent qu'on l'a demandé.
    expect(screen.getByRole("link", { name: "Plan 2D" }).getAttribute("href")).not.toContain("arrosage")

    fireEvent.click(await bouton())
    expect((await bouton()).getAttribute("aria-pressed")).toBe("false")
    expect(scene()).toBe("")
    expect(memorise()).toBe(false)
    const demandes = conseils().length
    page.unmount()
    render(createElement(Jardin3DPage))
    expect((await bouton()).getAttribute("aria-pressed")).toBe("false")
    await screen.findByRole("button", { name: "Toucher A1" })
    expect(scene()).toBe("")
    expect(conseils()).toHaveLength(demandes)
  })

  it("montre l'état des planches et le total, et garde le choix pour le plan 2D", async () => {
    render(createElement(Jardin3DPage))
    await waitFor(() => expect(scene()).toBe("critique,bien,sans-culture"))
    fireEvent.click(await bouton())
    fireEvent.click(await bouton())
    const resume = await screen.findByRole("button", { name: /1 planche à arroser\s· 200\sL/ })
    expect(annonces()).toContain("1 planche à arroser\u00a0· 200\u00a0L")
    expect(screen.getByRole("link", { name: "Plan 2D" }).getAttribute("href")).toMatch(/&arrosage=1$/)
    await waitFor(() => expect(window.location.search).toBe("?parcelle=all&annee=2027&arrosage=1"))
    expect(memorise()).toBe(true)

    fireEvent.click(resume)
    fireEvent.click(within(screen.getByRole("list", { name: "Planches à arroser" })).getByRole("button", { name: /A1/ }))
    expect(resume.getAttribute("aria-expanded")).toBe("false")
    const fiche = await screen.findByRole("region", { name: "Arrosage de la planche" })
    expect(fiche.textContent).toContain("Apporter 200\u00a0L")
    expect(fiche.textContent).toContain("Manque dans le sol40\u00a0mm")
    expect(fiche.textContent).toContain("Dernier arrosageIl y a 9 jours")
    expect(fiche.textContent).toContain("Pluie en 7 jours1,2\u00a0mm")
    expect(within(fiche).getByRole("link", { name: /Ouvrir Irriguer/ }).getAttribute("href")).toBe("/maraichage/cultures/irriguer")
    expect(within(fiche).getByRole("button", { name: "Noter un arrosage" })).toBeTruthy()
    // Un seul cumul de 7 jours à l'écran.
    expect(screen.getByText("sans cumul")).toBeTruthy()
  })

  it("ne dit rien de l'eau d'une planche sans culture, ni dans la légende ni dans sa fiche", async () => {
    etat.recherche = new URLSearchParams("parcelle=all&arrosage=1")
    render(createElement(Jardin3DPage))
    fireEvent.click(await screen.findByRole("button", { name: /1 planche à arroser\s· 200\sL$/ }))
    expect(within(screen.getByRole("list", { name: "Légende, en nombre de planches" })).queryByText("Inconnu")).toBeNull()
    expect(screen.getByText("1 planche sans culture, non comptée.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Toucher A1" }))
    await screen.findByRole("region", { name: "Arrosage de la planche" })
    fireEvent.click(screen.getByRole("button", { name: "Toucher C1" }))
    await waitFor(() => expect(screen.queryByRole("region", { name: "Arrosage de la planche" })).toBeNull())
    // Le sélecteur montre le nom seul : l'état d'eau y serait coupé au téléphone.
    expect(screen.getByRole("combobox", { name: /Choisir une planche/ }).textContent).toBe("C1")
  })

  it("rouvre le réglage reçu du plan 2D et ne propose pas de noter en consultation", async () => {
    etat.recherche = new URLSearchParams("parcelle=all&arrosage=1")
    etat.peutEcrire = false
    render(createElement(Jardin3DPage))
    await screen.findByRole("button", { name: /1 planche à arroser/ })
    fireEvent.click(screen.getByRole("button", { name: "Toucher A1" }))
    const fiche = await screen.findByRole("region", { name: "Arrosage de la planche" })
    expect(within(fiche).queryByRole("button", { name: "Noter un arrosage" })).toBeNull()
    expect(within(fiche).getByRole("link", { name: /Ouvrir Irriguer/ })).toBeTruthy()
  })

  it("s'efface et le dit à une autre date, puis revient à aujourd'hui", async () => {
    etat.recherche = new URLSearchParams("parcelle=all&arrosage=1")
    render(createElement(Jardin3DPage))
    await screen.findByRole("button", { name: /1 planche à arroser/ })
    fireEvent.click(screen.getByRole("button", { name: "Toucher A1" }))
    await screen.findByRole("region", { name: "Arrosage de la planche" })

    fireEvent.change(screen.getByLabelText("Choisir la date du plan"), { target: { value: "2027-08-14" } })
    expect(scene()).toBe("")
    expect(screen.queryByRole("region", { name: "Arrosage de la planche" })).toBeNull()
    expect(annonces()).toContain("L'arrosage est calculé pour aujourd'hui seulement.")
    expect(screen.getByText("avec cumul")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Revenir à aujourd'hui" }))
    await waitFor(() => expect(scene()).toBe("critique,bien,sans-culture"))
  })

  it("garde le résumé quand l'appareil ne dessine pas la 3D", async () => {
    etat.recherche = new URLSearchParams("parcelle=all&arrosage=1")
    etat.sansWebgl = true
    render(createElement(Jardin3DPage))
    const resume = await screen.findByRole("region", { name: "Arrosage du jour" })
    await waitFor(() => expect(resume.textContent).toContain("1 planche à arroser\u00a0· 200\u00a0L"))
    expect(within(resume).getByRole("list", { name: "Planches à arroser" }).textContent).toContain("A1")
    expect((await bouton()).getAttribute("aria-pressed")).toBe("true")
  })

  it("tait l'accès manquant tant qu'on n'appuie pas sur le bouton, puis l'explique", async () => {
    reponseConseil = () => Response.json({ error: "La météo demande une autre formule.", code: "FORMULE_INSUFFISANTE", abonnementUrl: "/parametres?section=abonnement" }, { status: 403 })
    render(createElement(Jardin3DPage))
    await waitFor(() => expect(conseils()).toHaveLength(1))
    await act(async () => {})
    expect((await bouton()).getAttribute("aria-pressed")).toBe("false")
    expect(screen.queryByText("La météo demande une autre formule.")).toBeNull()
    expect(screen.queryByRole("link", { name: "Voir l'abonnement" })).toBeNull()
    fireEvent.click(await bouton())
    expect((await screen.findByRole("link", { name: "Voir l'abonnement" })).getAttribute("href")).toBe("/parametres?section=abonnement")
    expect(screen.getAllByText("La météo demande une autre formule.")).toHaveLength(2)
    expect(scene()).toBe("")
  })
})
