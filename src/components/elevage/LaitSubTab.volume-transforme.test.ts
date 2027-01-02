// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/elevage" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }) }))
const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: stables.confirmer }))

import { DialogueVolumeTransforme, TraitesHorsGrille } from "./LaitSubTab"

// QA-132 : la seule consigne donnée était d'annuler une fabrication qui ne s'annulait plus.
const collecte = {
  id: "collecte-1", date: "2026-11-30T00:00:00.000Z", traite: "Matin" as const, quantiteLitres: "12.5", notes: null,
  lotFromage: { id: "lot-1", numeroLot: "L-2026-W49-01", typeFromage: "Crottin", volumeLaitUtiliseL: "22.7", verrouille: true },
}
const fetchMock = vi.fn<typeof fetch>()
const rendre = (plus: Partial<typeof collecte> = {}) => {
  const onEnregistre = vi.fn(), onFermer = vi.fn()
  render(createElement(DialogueVolumeTransforme, { collecte: { ...collecte, ...plus }, onFermer, onEnregistre }))
  return { onEnregistre, onFermer }
}
const corriger = (valeur: string) => {
  fireEvent.change(screen.getByLabelText(/Volume réel/), { target: { value: valeur } })
  fireEvent.click(screen.getByRole("button", { name: "Corriger la traite et le fromage" }))
}
const corps = (i: number) => JSON.parse(String(fetchMock.mock.calls[i][1]?.body))

beforeEach(() => {
  stables.toast.mockReset(); stables.confirmer.mockReset()
  fetchMock.mockReset().mockResolvedValue(Response.json({ data: {}, fromageRectifie: { numeroLot: "L-2026-W49-01", avant: 22.7, apres: 20.2 } }))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("volume d'une traite déjà transformée", () => {
  it("explique le verrou, envoie les volumes lus et annonce le lait du fromage", async () => {
    const { onEnregistre } = rendre()
    expect(screen.getByText(/garde des ventes, même annulées/)).toBeTruthy()
    corriger("10")
    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    expect(corps(0)).toEqual({ id: "collecte-1", quantiteLitres: 10, confirmerVolumeInhabituel: false, rectifierFromage: { quantiteLitres: 12.5, volumeLaitUtiliseL: 22.7 } })
    expect(stables.toast.mock.calls[0][0].description).toBe("Lait du fromage L-2026-W49-01 : 20,2 L au lieu de 22,7 L.")
  })

  it("dit qu'une fabrication sans vente peut encore se supprimer", () => {
    rendre({ lotFromage: { ...collecte.lotFromage, verrouille: false } })
    expect(screen.getByText(/supprimez la fabrication/)).toBeTruthy()
    expect(screen.queryByText(/même annulées/)).toBeNull()
  })

  it("n'envoie ni volume illisible ni volume inchangé", () => {
    rendre()
    corriger("")
    expect(screen.getByRole("alert").textContent).toContain("volume réel")
    corriger("12,5")
    expect(screen.getByRole("alert").textContent).toContain("déjà le volume")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("demande avant un volume inhabituel, et n'enregistre rien si on refuse", async () => {
    fetchMock.mockImplementation(async (_u, init) => JSON.parse(String(init?.body)).confirmerVolumeInhabituel
      ? Response.json({ data: {} }) : Response.json({ error: "Volume inhabituel : 40 L", code: "VOLUME_LAIT_INHABITUEL" }, { status: 422 }))
    const { onEnregistre } = rendre()
    stables.confirmer.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    corriger("40")
    await waitFor(() => expect(stables.confirmer).toHaveBeenCalledTimes(1))
    await waitFor(() => expect((screen.getByRole("button", { name: /Corriger la traite/ }) as HTMLButtonElement).disabled).toBe(false))
    expect([fetchMock.mock.calls.length, onEnregistre.mock.calls.length]).toEqual([1, 0])
    corriger("40")
    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    expect(corps(2).confirmerVolumeInhabituel).toBe(true)
  })

  it("relit la grille quand la traite a changé ailleurs, et garde la saisie sur un autre refus", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Exercice clos", code: "AUTRE" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ error: "Cette traite a changé", code: "FICHE_CHANGEE" }, { status: 409 }))
    const { onEnregistre } = rendre()
    corriger("10")
    expect((await screen.findByRole("alert")).textContent).toContain("Exercice clos")
    expect(onEnregistre).not.toHaveBeenCalled()
    corriger("10")
    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    expect(stables.toast.mock.calls[0][0]).toMatchObject({ variant: "destructive", description: "Cette traite a changé" })
  })
})

// Contre-relecture du 2027-01-01 : le refus renvoie au bouton sous la traite, que la grille ne montrait pas pour celles-ci.
it("liste les traites transformées absentes de la grille, avec leur correction", () => {
  const onRectifier = vi.fn()
  const traite = (id: string, plus: object) => ({ ...collecte, id, animalId: 1, lotId: null, animal: { id: 1, nom: "Biquette", identifiant: null }, lot: null, ...plus })
  render(createElement(TraitesHorsGrille, {
    collectes: [
      traite("grille", {}),
      traite("libre", { traite: "Unique", lotFromage: null }),
      traite("unique", { traite: "Unique" }),
      traite("sortie", { animalId: 9, animal: { id: 9, nom: "Réformée", identifiant: null } }),
    ],
    animaux: [{ id: 1 }], lots: [], onRectifier,
  }))
  expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual([expect.stringContaining("Unique · Biquette"), expect.stringContaining("Matin · Réformée")])
  fireEvent.click(screen.getAllByRole("button", { name: "Corriger le volume" })[1])
  expect(onRectifier.mock.calls[0][0].id).toBe("sortie")
})
