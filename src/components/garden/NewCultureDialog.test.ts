// @vitest-environment jsdom

import { Fragment, createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NewCultureDialog } from "./NewCultureDialog"
import { Toaster } from "@/components/ui/toaster"

// Le sélecteur d'espèces et les conseils de rotation ont leurs propres tests.
vi.mock("@/components/especes/EspeceCombobox", () => ({
  EspeceCombobox: ({ options, onChange }: { options: { id: string; nom?: string | null }[]; onChange: (id: string) => void }) =>
    createElement(Fragment, null, options.map((o) =>
      createElement("button", { key: o.id, type: "button", onClick: () => onChange(o.id) }, `Choisir ${o.nom ?? o.id}`)
    )),
}))
vi.mock("@/components/especes/NouvelleEspecePersoDialog", () => ({ NouvelleEspecePersoDialog: () => null }))
vi.mock("@/components/planche", () => ({ RotationAdviceCompact: () => null }))

const ESPECES = "/api/especes?pageSize=500"
const FICHE = "/api/especes/laitue"
const itineraires = (url: string) => url.startsWith("/api/itps?especeId=laitue")

let creation: Record<string, unknown>
let refuser: (url: string) => boolean
const fetchMock = vi.fn((url: string, options?: RequestInit) => {
  if (refuser(url)) return Promise.resolve(Response.json({ error: "panne" }, { status: 500 }))
  if (url === ESPECES) return Promise.resolve(Response.json({ data: [{ id: "laitue", nom: "Laitue", type: "legume" }] }))
  if (url === FICHE) return Promise.resolve(Response.json({ varietes: [] }))
  if (itineraires(url)) return Promise.resolve(Response.json({ data: [] }))
  if (url === "/api/cultures" && options?.method === "POST") return Promise.resolve(Response.json(creation, { status: 201 }))
  throw new Error(`Requête inattendue : ${url}`)
})

beforeEach(() => {
  vi.clearAllMocks()
  creation = { id: 12 }
  refuser = () => false
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const ouvrir = (onCreated = vi.fn()) => {
  render(createElement(Fragment, null,
    createElement(NewCultureDialog, {
      open: true, onOpenChange: vi.fn(), plancheId: "p1", plancheNom: "Planche 1", plancheLongueur: 10, annee: 2027, onCreated,
    }),
    createElement(Toaster)))
  return onCreated
}
const choisirLaitue = async () => {
  const choix = await screen.findByText("Choisir Laitue")
  await act(async () => { fireEvent.click(choix) })
}
const creer = async () => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Créer" })) })
}

describe("NewCultureDialog : culture ajoutée depuis le plan", () => {
  it("crée la culture dans l'année du plan affiché", async () => {
    const onCreated = ouvrir()
    expect(screen.getByText("Nouvelle culture 2027 sur Planche 1")).toBeTruthy()
    await choisirLaitue()
    await creer()
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
    const envoi = fetchMock.mock.calls.find(([url]) => url === "/api/cultures")
    expect(JSON.parse(String(envoi?.[1]?.body))).toMatchObject({ annee: 2027, plancheId: "p1", especeId: "laitue" })
    expect(screen.getByText("Culture #12 ajoutée sur Planche 1")).toBeTruthy()
  })

  it("montre les avertissements du serveur au lieu d'une simple réussite", async () => {
    creation = { id: 12, warnings: ["Aucune date : la culture ne figurera pas au calendrier.", "Planche déjà occupée."] }
    ouvrir()
    await choisirLaitue()
    await creer()
    expect(await screen.findByText("Culture créée, à vérifier")).toBeTruthy()
    expect(screen.getByText(/ne figurera pas au calendrier\. · Planche déjà occupée\./)).toBeTruthy()
  })

  it("dit que la liste des espèces n'a pas pu être chargée, et la relit à la demande", async () => {
    refuser = (url) => url === ESPECES
    ouvrir()
    expect(await screen.findByText("La liste des espèces n'a pas pu être chargée.")).toBeTruthy()
    refuser = () => false
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Réessayer" })) })
    expect(await screen.findByText("Choisir Laitue")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("dit que les itinéraires d'une espèce n'ont pas pu être chargés", async () => {
    refuser = itineraires
    ouvrir()
    await choisirLaitue()
    expect(await screen.findByText("Les variétés et itinéraires de cette espèce n'ont pas pu être chargés.")).toBeTruthy()
    refuser = () => false
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Réessayer" })) })
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  })
})
