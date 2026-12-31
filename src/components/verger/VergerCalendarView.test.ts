// @vitest-environment jsdom
/** Une proposition cochée puis décochée redevient une proposition : elle quitte la grille des travaux prévus. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, expect, it, vi } from "vitest"
import { VergerCalendarView } from "./VergerCalendarView"

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }))
beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("décochée, elle quitte la grille ; un travail planifié y reste", async () => {
  const jour = new Date(); jour.setHours(12, 0, 0, 0)
  const operation = (id: number, description: string, aConfirmer: boolean) => ({
    id, arbreId: 9, type: "traitement", description, date: jour.toISOString(), datePrevue: jour.toISOString(), fait: true, aConfirmer, produit: null, quantite: null, unite: null, notes: null, cout: null,
    arbre: { id: 9, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", parcelleGeo: null },
  })
  const operations = [operation(1, "Bouillie proposée", true), operation(2, "Savon noir planifié", false)]
  const modifications: object[] = []
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const id = Number(/operations\/(\d+)/.exec(url)?.[1])
    if (init?.method) {
      const corps = JSON.parse(String(init.body))
      modifications.push({ url, methode: init.method, corps })
      return Response.json({ ...operations.find((o) => o.id === id), ...corps })
    }
    return Response.json(url.startsWith("/api/arbres/operations?") ? operations : [])
  }))
  render(createElement(VergerCalendarView, { year: jour.getFullYear() }))
  // Le jour s'ouvre par son bouton (ordinateur), le premier de la case.
  fireEvent.click((await screen.findAllByRole("button", { name: /\(2\)/ }))[0])
  const coches = () => screen.queryAllByRole("button", { name: /^Fait : / }).map((b) => b.closest("div")!.textContent)
  const faits = () => screen.getAllByRole("button", { name: /^Fait : /, pressed: true })
  expect(faits()).toHaveLength(2)
  fireEvent.click(faits().find((b) => b.closest("div")!.textContent!.includes("Bouillie proposée"))!)
  await waitFor(() => expect(coches()).toEqual([expect.stringContaining("Savon noir planifié")]))
  fireEvent.click(screen.getByRole("button", { name: /^Fait : /, pressed: true }))
  await screen.findByRole("button", { name: /^Fait : /, pressed: false })
  expect(coches()).toEqual([expect.stringContaining("Savon noir planifié")])
  expect(modifications).toEqual([
    { url: "/api/arbres/operations/1", methode: "PUT", corps: { fait: false } },
    { url: "/api/arbres/operations/2", methode: "PUT", corps: { fait: false } },
  ])
})

it("la légende n’affiche que les types choisis, puis tout de nouveau (ticket du 2026-08-16)", async () => {
  const jour = new Date(); jour.setHours(12, 0, 0, 0)
  const operation = (id: number, type: string) => ({
    id, arbreId: 9, type, description: null, date: jour.toISOString(), datePrevue: jour.toISOString(), fait: false, aConfirmer: false, produit: null, quantite: null, unite: null, notes: null, cout: null,
    arbre: { id: 9, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", parcelleGeo: null },
  })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([operation(1, "taille"), operation(2, "taille"), operation(3, "traitement"), operation(4, "type_ancien")])))
  render(createElement(VergerCalendarView, { year: jour.getFullYear() }))
  const compte = () => screen.queryByText(/à faire \//)?.textContent
  const type = (nom: string) => screen.getByRole("button", { name: nom })
  await waitFor(() => expect(compte()).toBe("4 à faire / 4"))
  expect(screen.queryByRole("button", { name: "Tout afficher" })).toBeNull()

  fireEvent.click(type("Taille"))
  expect(type("Taille").getAttribute("aria-pressed")).toBe("true")
  expect(compte()).toBe("2 à faire / 2")
  fireEvent.click(type("Traitement"))
  expect(compte()).toBe("3 à faire / 3")
  fireEvent.click(type("Taille")); fireEvent.click(type("Traitement")); fireEvent.click(type("Autre"))
  expect(compte()).toBe("1 à faire / 1")

  fireEvent.click(type("Autre")); fireEvent.click(type("Greffe"))
  expect(screen.getByRole("status").textContent).toMatch(/^Aucun travail de ce type en /)
  fireEvent.click(screen.getByRole("button", { name: "Tout afficher" }))
  expect(compte()).toBe("4 à faire / 4")
})
