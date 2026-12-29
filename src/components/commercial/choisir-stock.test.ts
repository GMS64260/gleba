// @vitest-environment jsdom
/** Un produit bloqué ne prend pas de ligne, et une ligne qui le devient le dit (FB-7WSA29). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
import { FormulaireDocument } from "./FormulaireDocument"

const MOTIF = "Délai avant récolte en cours jusqu'au 20/12/2026."
const jus = { type: "transforme", id: "9", nom: "Jus fictif · L1", categorie: "Produits transformés", disponible: 40, unite: "bouteille", prixTTC: 3, tauxTVA: 5.5, statutBio: null, href: "" }
const bloque = { ...jus, avertissements: [MOTIF, "Rappel sans conséquence."], blocageDar: { blocages: [MOTIF], traitements: [] } }
/** Le blocage dépend du jour de la livraison : bloqué jusqu'au 20, libre après. */
let stockAu: (date: string) => object[]

beforeEach(() => {
  stockAu = (date) => [date <= "2026-12-20" ? bloque : jus]
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
    data: url.includes("clients") ? [{ id: 7, nom: "Client fictif", exonererTVA: false }]
      : url.includes("exploitation") ? { regimeTva: "reel-normal", devise: "EUR" }
      : stockAu(new URL(url, "http://localhost").searchParams.get("date")!),
  })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = () => {
  const onSauver = vi.fn(async () => {})
  render(createElement(FormulaireDocument, { type: "livraison", preselection: "transforme:9", onSauver, onFermer: vi.fn() }))
  return onSauver
}
const livrerLe = (date: string) => fireEvent.change(screen.getByLabelText(/Livraison prévue/), { target: { value: date } })
const liees = () => screen.queryAllByText(/Liée au stock/).length
const ajouter = () => screen.getByRole("button", { name: "Ajouter ce produit" }) as HTMLButtonElement

it("produit bloqué ouvert depuis sa fiche : motif affiché, aucune ligne, ajout fermé", async () => {
  stockAu = () => [bloque]
  ouvrir()
  await screen.findByText(/Ce produit est bloqué/)
  expect(screen.getAllByText(MOTIF)).toHaveLength(1)
  expect(screen.getByRole("option", { name: /Jus fictif.*bloqué/ })).toBeTruthy()
  expect(liees()).toBe(0)
  expect(ajouter().disabled).toBe(true)
})

it("ligne ajoutée puis date ramenée dans le délai : la ligne le dit et le bon ne part pas", async () => {
  const onSauver = ouvrir()
  await screen.findByLabelText(/Livraison prévue/)
  livrerLe("2026-12-28")
  await waitFor(() => expect(ajouter().disabled).toBe(false))
  if (!liees()) fireEvent.click(ajouter())
  expect(liees()).toBe(1)
  livrerLe("2026-12-15")
  await screen.findByText(/ce document ne peut pas être enregistré avec lui/)
  // Le produit choisi le reste, avec son motif, quand la date change.
  expect(screen.getByText(/Ce produit est bloqué/)).toBeTruthy()
  fireEvent.submit(document.querySelector("form")!)
  await screen.findByText(/^Ligne 1 : ce produit est bloqué/)
  expect(onSauver).not.toHaveBeenCalled()
  livrerLe("2026-12-28")
  await waitFor(() => expect(screen.queryByText(/ne peut pas être enregistré avec lui/)).toBeNull())
  // Seule ligne du bon : elle se retire quand même.
  fireEvent.click(screen.getByRole("button", { name: "Retirer la ligne 1" }))
  expect(liees()).toBe(0)
  expect(screen.getByText(/Ligne 1 · Ligne libre/)).toBeTruthy()
})

it("stocks illisibles à la nouvelle date : le blocage de l'ancienne ne reste pas sur la ligne", async () => {
  stockAu = (date) => { if (date === "2026-12-10") throw new Error("Stocks indisponibles"); return [date <= "2026-12-20" ? bloque : jus] }
  ouvrir()
  await screen.findByLabelText(/Livraison prévue/)
  livrerLe("2026-12-28")
  await waitFor(() => expect(ajouter().disabled).toBe(false))
  if (!liees()) fireEvent.click(ajouter())
  livrerLe("2026-12-15")
  await screen.findByText(/ce document ne peut pas être enregistré avec lui/)
  livrerLe("2026-12-10")
  await screen.findByText("Stocks indisponibles")
  expect(screen.queryByText(/ce document ne peut pas être enregistré avec lui/)).toBeNull()
})

it("un simple rappel n'empêche rien", async () => {
  stockAu = () => [{ ...jus, avertissements: ["Rappel sans conséquence."] }]
  ouvrir()
  await screen.findByText("Rappel sans conséquence.")
  expect(liees()).toBe(1)
  expect(ajouter().disabled).toBe(false)
})
