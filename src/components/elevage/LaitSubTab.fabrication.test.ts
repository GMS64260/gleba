// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/elevage",
}))
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }),
}))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))

import { DialogCreationLot } from "./LaitSubTab"
import { jourLocalISO } from "@/lib/accueil/classement"
import { MESSAGE_FABRICATION_FUTURE } from "@/lib/interventions/date-realisee"

// Revue du 2026-12-19 : la fabrication ne proposait que la DLUO ; un fromage
// frais sortait en « à consommer de préférence » et sa vente n'était jamais bornée.
const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  // Une réponse neuve par appel : la liste des collectes est relue à chaque date.
  fetchMock.mockReset().mockImplementation(async (url) => (String(url) === "/api/elevage/lots-fromage"
    ? Response.json({ data: { numeroLot: "L-2026-W51-01" } }, { status: 201 })
    : Response.json({ data: [] })))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = () => {
  const onCreated = vi.fn()
  render(createElement(DialogCreationLot, { open: true, onOpenChange: vi.fn(), onCreated }))
  fireEvent.change(screen.getByLabelText("Date de fabrication"), { target: { value: "2026-12-19" } })
  fireEvent.change(screen.getByLabelText(/Volume de lait utilisé/), { target: { value: "40" } })
  return { onCreated }
}
const dateLimite = (type: string, jour: string) => {
  fireEvent.change(screen.getByLabelText("DLC ou DLUO"), { target: { value: type } })
  fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: jour } })
}
const creer = () => screen.getByRole("button", { name: "Créer le lot" }) as HTMLButtonElement
const corpsCreation = () => {
  const appel = fetchMock.mock.calls.find(([url, init]) => url === "/api/elevage/lots-fromage" && init?.method === "POST")
  return appel ? JSON.parse(String(appel[1]?.body)) : null
}

it("une fabrication datée de demain n'est pas envoyée, et l'écran dit pourquoi (FB-KY5BSB)", () => {
  stables.toast.mockClear()
  ouvrir()
  const demain = new Date()
  demain.setDate(demain.getDate() + 1)
  fireEvent.change(screen.getByLabelText("Date de fabrication"), { target: { value: jourLocalISO(demain) } })
  fireEvent.click(creer())
  expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: MESSAGE_FABRICATION_FUTURE }))
  expect(corpsCreation()).toBeNull()
})

describe("date limite d'une nouvelle fabrication", () => {
  it("envoie la DLC d'un fromage frais", async () => {
    const { onCreated } = ouvrir()
    dateLimite("dlc", "2027-01-02")
    fireEvent.click(creer())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(corpsCreation()).toMatchObject({ dateFabrication: "2026-12-19", dlc: "2027-01-02", dluo: null })
  })

  it("envoie la DLUO d'un fromage affiné", async () => {
    const { onCreated } = ouvrir()
    dateLimite("dluo", "2027-03-15")
    fireEvent.click(creer())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(corpsCreation()).toMatchObject({ dlc: null, dluo: "2027-03-15" })
  })

  it("sans date limite, les deux restent vides", async () => {
    const { onCreated } = ouvrir()
    fireEvent.click(creer())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(corpsCreation()).toMatchObject({ dlc: null, dluo: null })
  })

  it("une date sans sa nature n'est pas envoyée", () => {
    ouvrir()
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "2027-01-02" } })
    expect(screen.getByText("Précisez s’il s’agit d’une DLC ou d’une DLUO.")).toBeTruthy()
    expect(creer().disabled).toBe(true)
    fireEvent.click(creer())
    expect(corpsCreation()).toBeNull()
  })

  it("une date limite antérieure à la fabrication n'est pas envoyée", () => {
    ouvrir()
    dateLimite("dlc", "2026-12-18")
    expect(screen.getByText("La date limite précède la date de fabrication.")).toBeTruthy()
    expect(creer().disabled).toBe(true)
  })
})

describe("traite bloquée (QA cmy7nbox1)", () => {
  const traite = (id: string, plus: object = {}) => ({ id, date: "2026-12-18T00:00:00.000Z", traite: "Matin", quantiteLitres: 10, animal: { id: 1, nom: `Bique ${id}`, identifiant: null }, lot: null, lotFromageId: null, ...plus })
  const ouvrirAvec = async (collectes: object[]) => {
    fetchMock.mockImplementation(async (url) => Response.json({ data: String(url).startsWith("/api/elevage/collectes-lait") ? collectes : [] }))
    ouvrir()
    await screen.findByText("Bique saine")
  }

  it("se montre avec son motif, sans se choisir ni se compter", async () => {
    await ouvrirAvec([traite("saine"), traite("suspecte", { blocage: { date: "2026-12-18", motif: "Odeur suspecte" } })])
    expect(screen.getByText("Collectes disponibles (1)")).toBeTruthy()
    const [saine, suspecte] = screen.getAllByRole("checkbox") as HTMLInputElement[]
    expect([saine.disabled, suspecte.disabled]).toEqual([false, true])
    expect(document.getElementById(suspecte.getAttribute("aria-describedby")!)!.textContent).toContain("Bloquée depuis le 18/12/2026 : Odeur suspecte")
  })

  it("reste disponible pour une fabrication d'avant le blocage", async () => {
    await ouvrirAvec([traite("saine"), traite("suspecte", { blocage: { date: "2026-12-20", motif: "Odeur suspecte" } })])
    expect(screen.getByText("Collectes disponibles (2)")).toBeTruthy()
    expect(screen.queryByText(/Bloquée depuis/)).toBeNull()
  })
})
