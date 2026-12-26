// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { OperationsTab } from "./OperationsTab"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 9, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", variete: null }
const operation = (id: number, plus: object) => ({
  id, arbreId: 9, arbre, date: "2026-02-12T00:00:00.000Z", type: "taille", description: null, produit: null, quantite: null, unite: null, cout: null,
  datePrevue: null, fenetreDebut: null, dateLimite: null, abandonneeLe: null, fait: false, notes: null, ...plus,
})

beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver })
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
    url.startsWith("/api/arbres/operations") ? [operation(1, { fait: true }), operation(2, { type: "greffe", datePrevue: "2026-03-05T00:00:00.000Z" })] : url === "/api/arbres" ? [arbre] : { data: [] },
  )))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("le bouton de la colonne Fait dit l'opération et si elle est faite (FB-SDKOQN, FB-3B1WNR)", async () => {
  render(createElement(OperationsTab, { annee: 2026 }))
  expect(await screen.findByRole("button", { name: "Fait : Taille, Pommier fictif, 12/02/2026", pressed: true })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Fait : Greffe, Pommier fictif, 05/03/2026", pressed: false })).toBeTruthy()
})
