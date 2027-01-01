// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : sans boutique (édition publique), l'adresse des commandes à préciser n'existe pas,
 * et le rapport de TVA affichait « Les commandes à préciser ne peuvent pas être chargées » sous des montants justes.
 */
import { createElement } from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

// Objets stables : un objet neuf à chaque rendu relancerait les effets.
const m = vi.hoisted(() => ({
  session: { data: { user: { id: "exploitant-fictif" } }, status: "authenticated" },
  exploitation: { contexte: { peutEcrire: true }, contexteConfirme: true, chargement: false },
}))
vi.mock("next-auth/react", () => ({ useSession: () => m.session }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => m.exploitation }))
import { TvaAPreciser } from "./TvaAPreciser"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("adresse absente (404) : rien à préciser, le panneau ne s'affiche pas", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })))
  const { container } = render(createElement(TvaAPreciser))
  await waitFor(() => expect(container.querySelector("section")).toBeNull())
  expect(screen.queryByRole("alert")).toBeNull()
  expect(screen.queryByText("Taux de TVA à préciser")).toBeNull()
})

it("une vraie panne reste dite, avec de quoi réessayer", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Erreur du serveur" }, { status: 500 })))
  render(createElement(TvaAPreciser))
  expect((await screen.findByRole("alert")).textContent).toBeTruthy()
  expect(screen.getByText("Taux de TVA à préciser")).toBeTruthy()
})
