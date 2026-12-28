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
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const id = Number(/operations\/(\d+)/.exec(url)?.[1])
    if (init?.method) return Response.json({ ...operations.find((o) => o.id === id)!, fait: false })
    return Response.json(url.startsWith("/api/arbres/operations?") ? operations : [])
  }))
  render(createElement(VergerCalendarView, { year: jour.getFullYear() }))
  // Le jour s'ouvre par son bouton (ordinateur), le premier de la case.
  fireEvent.click((await screen.findAllByRole("button", { name: /\(2\)/ }))[0])
  const coches = () => screen.queryAllByRole("button", { name: /^Fait : / }).map((b) => b.closest("div")!.textContent)
  await waitFor(() => expect(coches()).toHaveLength(2))
  for (const nom of ["proposée", "planifié"]) {
    fireEvent.click(screen.getAllByRole("button", { name: /^Fait : / }).find((b) => b.closest("div")!.textContent!.includes(nom))!)
    await waitFor(() => expect(coches().join()).not.toContain(nom === "proposée" ? "proposée" : "introuvable"))
  }
  expect(coches()).toEqual([expect.stringContaining("Savon noir planifié")])
})
