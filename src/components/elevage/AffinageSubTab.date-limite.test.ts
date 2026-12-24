// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))

import { DialogueDateLimiteLot } from "./AffinageSubTab"

// Revue du 2026-12-19 : aucun écran ne permettait de saisir ou de corriger la
// date limite d'un lot ; la cave la corrige maintenant par le crayon de la
// colonne Échéance.
type Lot = Parameters<typeof DialogueDateLimiteLot>[0]["lot"]
const affine = { id: "lot-1", numeroLot: "L-2026-W50-01", dateFabrication: "2026-12-10T00:00:00.000Z", dlc: null, dluo: "2027-03-15T00:00:00.000Z" }
const fetchMock = vi.fn<typeof fetch>()
const rendre = (lot: Lot = affine) => {
  const onEnregistre = vi.fn()
  const onFermer = vi.fn()
  render(createElement(DialogueDateLimiteLot, { lot, onFermer, onEnregistre }))
  return { onEnregistre, onFermer }
}
const enregistrer = () => screen.getByRole("button", { name: "Enregistrer la date limite" }) as HTMLButtonElement
const corps = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body))

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => Response.json({ data: {} }))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("date limite d'un lot en cave", () => {
  it("reprend la date du lot et passe d'une DLUO à une DLC", async () => {
    const { onEnregistre } = rendre()
    expect((screen.getByLabelText("DLC ou DLUO") as HTMLSelectElement).value).toBe("dluo")
    expect((screen.getByLabelText("Date limite") as HTMLInputElement).value).toBe("2027-03-15")
    fireEvent.change(screen.getByLabelText("DLC ou DLUO"), { target: { value: "dlc" } })
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "2026-12-24" } })
    fireEvent.click(enregistrer())
    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe("/api/elevage/affinage")
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PATCH")
    expect(corps()).toEqual({ id: "lot-1", dlc: "2026-12-24", dluo: null })
  })

  it("une date vidée retire la date limite", async () => {
    const { onEnregistre } = rendre()
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "" } })
    fireEvent.click(enregistrer())
    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    expect(corps()).toEqual({ id: "lot-1", dlc: null, dluo: null })
  })

  it("sans changement, rien n'est envoyé", async () => {
    const { onFermer } = rendre({ ...affine, dlc: "2026-12-24T07:00:00.000Z", dluo: null })
    expect((screen.getByLabelText("Date limite") as HTMLInputElement).value).toBe("2026-12-24")
    fireEvent.click(enregistrer())
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("refuse une date antérieure à la fabrication ou sans nature", () => {
    rendre({ ...affine, dluo: null })
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "2026-12-24" } })
    expect(screen.getByText("Précisez s’il s’agit d’une DLC ou d’une DLUO.")).toBeTruthy()
    expect(enregistrer().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText("DLC ou DLUO"), { target: { value: "dlc" } })
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "2026-12-09" } })
    expect(screen.getByText("La date limite précède la date de fabrication.")).toBeTruthy()
    expect(enregistrer().disabled).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("prévient qu'une DLUO cachée derrière la DLC sera retirée", () => {
    rendre({ ...affine, dlc: "2026-12-24T00:00:00.000Z" })
    expect(screen.getByText(/porte aussi une DLUO du 15\/03\/2027/)).toBeTruthy()
  })

  it("montre le refus du serveur et laisse la fenêtre ouverte", async () => {
    fetchMock.mockImplementation(async () => Response.json({
      error: "Ce lot est au marché : son état et ses dates limites (DLC, DLUO) restent figés tant que la caisse n’est pas clôturée. Clôturez la caisse du marché, puis modifiez le lot.",
      code: "LOT_EMPORTE_MARCHE",
    }, { status: 409 }))
    const { onEnregistre } = rendre()
    fireEvent.change(screen.getByLabelText("Date limite"), { target: { value: "2027-03-20" } })
    fireEvent.click(enregistrer())
    expect((await screen.findByRole("alert")).textContent).toContain("Ce lot est au marché")
    expect(onEnregistre).not.toHaveBeenCalled()
  })
})
