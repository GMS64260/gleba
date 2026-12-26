// @vitest-environment jsdom
/** Vu en service le 2026-12-26 : « Nouvelle saillie » proposait un chien à une chatte. */
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("sub=saillies"), usePathname: () => "/elevage" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
// La liste à recherche a ses propres tests ; ici compte ce que le formulaire lui propose et en retient.
vi.mock("./AnimalCombobox", () => ({
  AnimalCombobox: ({ animaux, value, onChange, emptyLabel }: { animaux: { id: number; nom: string }[]; value: string; onChange: (v: string) => void; emptyLabel: string }) =>
    createElement("select", { "aria-label": emptyLabel, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) },
      createElement("option", { value: "" }, "Aucun"), ...animaux.map((a) => createElement("option", { key: a.id, value: a.id }, a.nom))),
}))
import { ReproductionTab } from "./ReproductionTab"

const animal = (id: number, nom: string, sexe: string, espece: string) => ({ id, nom, identifiant: null, sexe, race: null, statut: "actif", especeAnimale: { id: espece, nom: espece, filiere: "compagnie" } })
const ANIMAUX = [animal(1, "Chatte", "femelle", "chat"), animal(2, "Chat", "male", "chat_siamois"), animal(3, "Chienne", "femelle", "chien"), animal(4, "Chien", "male", "chien")]

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ data: String(url).startsWith("/api/elevage/animaux") ? ANIMAUX : [] })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("ne propose que les mâles de l'espèce de la femelle, et retire celui d'une autre", async () => {
  render(createElement(ReproductionTab))
  fireEvent.click(await screen.findByRole("button", { name: "Nouvelle saillie" }))
  const dialogue = within(await screen.findByRole("dialog"))
  const femelle = () => dialogue.getByLabelText<HTMLSelectElement>("— Sélectionner —")
  const male = () => dialogue.getByLabelText<HTMLSelectElement>("— Aucun (saillie externe) —")
  const noms = () => [...male().options].map((o) => o.textContent)
  await dialogue.findByRole("option", { name: "Chatte" })
  expect(noms()).toEqual(["Aucun", "Chat", "Chien"])
  fireEvent.change(femelle(), { target: { value: "3" } })
  fireEvent.change(male(), { target: { value: "4" } })
  fireEvent.change(femelle(), { target: { value: "1" } })
  expect(noms()).toEqual(["Aucun", "Chat"])
  expect(male().value).toBe("")
})
