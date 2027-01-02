// @vitest-environment jsdom
/** Plants nécessaires : ce qui est planté se lit à côté de ce qui reste à commander (QA-184). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), fichiers: [] as unknown[][][] }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/maraichage/planification/plants",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("../export-csv", async (original) => ({
  ...(await original<object>()),
  telechargerCsv: (_nom: string, lignes: unknown[][]) => { m.fichiers.push(lignes) },
}))
import PlantsPage from "./page"

const besoin = (especeNom: string, plus = {}) => ({
  especeId: especeNom, especeNom, especeCouleur: null, varieteId: null, varieteNom: null, nbPlants: 20, semainePlantation: 11, stockActuel: 0, aPreciser: false, aCommander: 22, cultures: [], ...plus,
})
beforeEach(() => {
  m.fichiers.length = 0
  window.localStorage.clear()
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    data: [
      besoin("Tomate", { dejaPlantes: 20, aCommander: 0 }),
      besoin("Laitue", { nbPlants: 50, dejaPlantes: 30, stockActuel: 5, aCommander: 17 }),
      besoin("Poireau"),
      besoin("Céleri", { dejaPlantes: 20, aPreciser: true, aCommander: 0 }),
    ],
    stats: { nbEspeces: 3, totalPlants: 90, totalCultures: 4, totalACommander: 39, especesSansStock: 1, especesACompleter: 1, parSemaine: {} },
  })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("garde le besoin de la saison et nomme ce qui est planté, à l'écran comme dans le fichier", async () => {
  render(createElement(PlantsPage))
  const ligne = async (nom: string) => (await screen.findAllByText(nom))[0].closest("tr")!.textContent
  expect(await ligne("Tomate")).toMatch(/20déjà plantés.*OK/)
  expect(await ligne("Laitue")).toMatch(/50dont 30 déjà plantés.*17/)
  expect(await ligne("Poireau")).not.toMatch(/plantés|OK/)
  expect(await ligne("Céleri")).toMatch(/20déjà plantés.*À préciser/)

  fireEvent.click(screen.getByRole("button", { name: /Export/ }))
  const [titres, ...lignes] = m.fichiers[0]
  const colonnes = ["Espèce", "Nb plants", "Déjà plantés", "Stock", "À commander"].map((t) => titres.indexOf(t))
  expect(lignes.map((l) => colonnes.map((c) => l[c]))).toEqual([["Tomate", 20, 20, 0, 0], ["Laitue", 50, 30, 5, 17], ["Poireau", 20, 0, 0, 22], ["Céleri", 20, 20, 0, "à préciser"]])
})
