// @vitest-environment jsdom
/** Fiches du 2026-12-27 : l'import réécrivait la fiche d'une autre espèce, et complétait deux fois le même animal masqué. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
import { ImportAnimauxCsv } from "./ImportAnimauxCsv"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const especes = [{ id: "chevre_laitiere", nom: "Chèvre laitière" }, { id: "brebis", nom: "Brebis" }]

async function charger(cheptel: object[], csv: string) {
  const envoi = vi.fn(async () => Response.json({ data: cheptel }))
  vi.stubGlobal("fetch", envoi)
  render(createElement(ImportAnimauxCsv, { especes, animauxExistants: cheptel as never, onImported: vi.fn() }))
  fireEvent.click(screen.getByRole("button", { name: "Importer CSV" }))
  fireEvent.click(await screen.findByRole("checkbox"))
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [{ name: "t.csv", text: async () => csv }] } })
}
const bouton = async () => (await screen.findByRole("button", { name: /^Importer \d/ })) as HTMLButtonElement
const brebis = { id: "brebis", nom: "Brebis" }

it("une chèvre au numéro d'une brebis est bloquée", async () => {
  await charger([{ id: 1, identifiant: "FR64123561234", especeAnimale: brebis }], "espece;identifiant;nom\nchevre_laitiere;FR64123561234;Céleste\n")
  expect(await screen.findByText(/animal d'une autre espèce \(Brebis\)/)).toBeTruthy()
  expect((await bouton()).disabled).toBe(true)
})

it("deux numéros complets pour une fiche masquée sont bloqués, un seul passe", async () => {
  const masquee = [{ id: 1, identifiant: "XXXXXX61234", especeAnimale: brebis }]
  await charger(masquee, "espece;identifiant;nom\nbrebis;FR64123461234;Bréha\nbrebis;FR64123561234;Bergamote\n")
  expect(await screen.findAllByText(/correspondent à la même fiche « XXXXXX61234 »/)).toHaveLength(2)
  expect((await bouton()).disabled).toBe(true)
  cleanup()
  await charger(masquee, "espece;identifiant;nom\nbrebis;FR64123461234;Bréha\n")
  expect((await bouton()).disabled).toBe(false)
})
