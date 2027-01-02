// @vitest-environment jsdom
/** Verger : le coût d'une opération dit ce qu'il attend. Un traitement est un achat : l'aide sur le travail ne le concerne pas. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, expect, it, vi } from "vitest"
import { CoutOperationDialog } from "./CoutOperationDialog"
import { OperationsTab } from "./OperationsTab"

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))

const AIDE = "Salaires versés. Votre propre temps n’est pas une dépense : la durée suffit. Facture d’un prestataire : saisissez-la dans Comptabilité, avec sa TVA."
const textes = (champ: HTMLElement) => (champ.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)?.textContent)

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("formulaire d’une opération : l’aide suit le type choisi", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])))
  render(createElement(OperationsTab, { annee: 2026 }))
  fireEvent.click(await screen.findByRole("button", { name: /Ajouter/ }))
  expect(textes(await screen.findByLabelText("Coût (€)"))).toEqual([AIDE])
  fireEvent.change(screen.getByLabelText("Type *"), { target: { value: "traitement" } })
  expect(textes(screen.getByLabelText("Coût (€)"))).toEqual([])
  expect(screen.queryByText(AIDE)).toBeNull()
})

it("correction du coût depuis la liste : même aide, avec l’erreur s’il y en a une", () => {
  const operation = (type: string) => ({ id: 1, type, fait: true, cout: null, arbre: { id: 9, nom: "Pommier fictif" } })
  const vue = (type: string) => createElement(CoutOperationDialog, { operation: operation(type), symbole: "€", onClose: () => {}, onSaved: () => {} })
  const { rerender } = render(vue("taille"))
  const champ = screen.getByLabelText("Coût (€)")
  expect(textes(champ)).toEqual([AIDE])
  fireEvent.change(champ, { target: { value: "-5" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  expect(textes(champ)).toEqual([expect.stringContaining("ne peut pas être négatif"), AIDE])
  rerender(vue("traitement"))
  expect(textes(screen.getByLabelText("Coût (€)"))).toEqual([])
})

it("un coût illisible n’efface pas la dépense enregistrée, et la fenêtre fermée rend sa place au clavier", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({}))
  vi.stubGlobal("fetch", fetchMock)
  const bouton = document.body.appendChild(document.createElement("button"))
  bouton.focus()
  const vue = (ouverte: boolean) => createElement(CoutOperationDialog, { operation: ouverte ? { id: 1, type: "taille", fait: true, cout: 48.2, arbre: { id: 9, nom: "Pommier fictif" } } : null, symbole: "€", onClose: () => {}, onSaved: () => {} })
  const { rerender } = render(vue(true))
  const champ = screen.getByLabelText<HTMLInputElement>("Coût (€)")
  fireEvent.change(champ, { target: { value: "52,50." } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  expect([champ.validationMessage, champ.getAttribute("aria-invalid")]).toEqual(["Indiquez un nombre.", "true"])
  expect(fetchMock).not.toHaveBeenCalled()
  fireEvent.change(champ, { target: { value: "1 052,50" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(fetchMock.mock.calls.map(([, init]) => init?.body)).toEqual(['{"cout":1052.5,"vu":{"cout":48.2}}']))
  rerender(vue(false))
  await waitFor(() => expect(document.activeElement).toBe(bouton))
  bouton.remove()
})
