// @vitest-environment jsdom
/** Fiche d'un arbre : une saisie en cours et une panne de lecture ne se perdent pas en silence. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import DetailArbrePage from "./page"

const etat = vi.hoisted(() => ({ session: null as unknown, push: vi.fn(), toast: vi.fn() }))
const routeur = vi.hoisted(() => ({ push: etat.push }))
vi.mock("next/navigation", () => ({ useRouter: () => routeur, useParams: () => ({ id: "71" }), usePathname: () => "/verger/71", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: etat.session, status: "authenticated" }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: etat.toast }) }))
vi.mock("@/components/gps/GpsMapPickerDialog", () => ({ GpsMapPickerDialog: () => null }))

const nouvelleSession = () => ({ user: { id: "acteur-fictif" } })
const arbre = { id: 71, nom: "Pêcher témoin", type: "fruitier", espece: "Pêcher des vignes", variete: null, productif: true, etat: "bon" }
let panne: { url: string; statut: number } | null
const lectures = (url: string) => vi.mocked(fetch).mock.calls.filter(([u]) => u === url).length

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  vi.clearAllMocks()
  // L'onglet ouvert est mémorisé dans l'adresse (#recoltes) : un test ne commence pas sur l'onglet du précédent.
  window.history.replaceState(null, "", "/verger/71")
  localStorage.clear()
  etat.session = nouvelleSession()
  panne = null
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (panne && url === panne.url) return Response.json({ error: "Indisponible" }, { status: panne.statut })
    if (url === "/api/arbres/71") return Response.json(arbre)
    if (url.startsWith("/api/especes")) return Response.json({ data: [
      { id: "perso-pecher-1", nom: "Pêcher des vignes", userId: "acteur-fictif", type: "arbre_fruitier" },
      { id: "Pommier", nom: null, userId: null, type: "arbre_fruitier" },
    ] })
    if (url.startsWith("/api/varietes")) return Response.json({ data: [
      { id: "perso-variete-1", nom: "Sanguine témoin", especeId: "perso-pecher-1" },
      { id: "Reinette témoin", nom: null, especeId: "Pommier" },
    ] })
    return Response.json([])
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("revenir sur la page garde la saisie non enregistrée", async () => {
  const vue = render(createElement(DetailArbrePage))
  const nom = await screen.findByDisplayValue("Pêcher témoin")
  fireEvent.change(nom, { target: { value: "Pêcher du talus" } })
  // La session relue au retour sur l'onglet est un nouvel objet, pour la même personne.
  etat.session = nouvelleSession()
  vue.rerender(createElement(DetailArbrePage))
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.queryByDisplayValue("Pêcher du talus")).toBeTruthy()
  expect(lectures("/api/arbres/71")).toBe(1)
})

it("une panne du serveur se dit et se relance, sans renvoi muet vers la liste", async () => {
  panne = { url: "/api/arbres/71", statut: 500 }
  render(createElement(DetailArbrePage))
  expect((await screen.findByRole("alert")).textContent).toContain("n’a pas pu être chargée")
  expect(etat.push).not.toHaveBeenCalled()
  panne = null
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
  expect(await screen.findByDisplayValue("Pêcher témoin")).toBeTruthy()
})

it("un arbre introuvable renvoie toujours à la liste", async () => {
  panne = { url: "/api/arbres/71", statut: 404 }
  render(createElement(DetailArbrePage))
  await waitFor(() => expect(etat.push).toHaveBeenCalledWith("/verger?tab=arbres"))
})

it("des récoltes illisibles ne se lisent pas « aucune récolte »", async () => {
  panne = { url: "/api/arbres/recoltes?arbreId=71", statut: 500 }
  render(createElement(DetailArbrePage))
  const onglet = await screen.findByRole("tab", { name: /récoltes/i })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
  expect((await screen.findByRole("alert")).textContent).toContain("récoltes de cet arbre n’ont pas pu être chargées")
  expect(screen.queryByText(/Aucune récolte/)).toBeNull()
})

it("les variétés d'une espèce personnelle sont proposées", async () => {
  render(createElement(DetailArbrePage))
  await screen.findByDisplayValue("Pêcher témoin")
  fireEvent.focus(screen.getByPlaceholderText("Ex: Golden"))
  expect(await screen.findByText("Sanguine témoin")).toBeTruthy()
  expect(screen.queryByText("Reinette témoin")).toBeNull()
})
