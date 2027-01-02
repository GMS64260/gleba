// @vitest-environment jsdom
/**
 * Revue du 2026-12-19 : un soin planifié, marqué « fait » après coup, peut
 * écarter une traite déjà transformée. Le tableau de bord, le calendrier et la
 * tournée le valident tous par ce crochet : c'est lui qui ouvre l'alerte.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const alerte = vi.hoisted(() => vi.fn<(message: string, options?: { title?: string }) => Promise<void>>().mockResolvedValue(undefined))
vi.mock("@/lib/global-dialog", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/global-dialog")>(), alertDialog: alerte }))

import { useSaisieDelaisAttente } from "./SaisieDelaisAttente"

const touche = {
  data: { id: 41 },
  fromagesEcartes: { message: "Une traite de ce fromage vient d’être écartée.", lots: [{ lotFromageId: "l1", nom: "Tomme · T-1", laitEcarte: { collectes: 1, litres: 10 }, piecesRestantes: 3, sorties: [] }] },
}
let reponses: Response[] = []
const envois: Array<Record<string, unknown>> = []
let valider: ReturnType<typeof useSaisieDelaisAttente>["validerSoin"]
function Ecran() {
  const { validerSoin, dialogue } = useSaisieDelaisAttente()
  valider = validerSoin
  return dialogue
}

beforeEach(() => {
  alerte.mockClear()
  reponses = []
  envois.length = 0
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    envois.push(JSON.parse(String(init?.body)))
    return reponses.shift()!
  }))
  render(createElement(Ecran))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("validation d'un soin qui écarte un lait déjà transformé", () => {
  it("ouvre l'alerte et rend la réponse encore lisible à l'écran", async () => {
    reponses.push(Response.json(touche))
    const res = await valider("/api/elevage/soins", { id: 41, fait: true })
    expect(alerte.mock.calls).toEqual([[touche.fromagesEcartes.message, { title: "Fromage à vérifier" }]])
    expect(await res.json()).toEqual(touche)
  })

  it("aucune alerte quand rien n'est touché ou que la validation est refusée", async () => {
    reponses.push(Response.json({ data: { id: 41 } }), Response.json({ ...touche, error: "Refus" }, { status: 409 }))
    await valider("/api/elevage/soins", { id: 41, fait: true })
    await valider("/api/elevage/soins", { id: 41, fait: true })
    expect(alerte).not.toHaveBeenCalled()
  })

  it("après la question des délais d'attente, alerte une seule fois, sur la validation acceptée", async () => {
    reponses.push(Response.json({ code: "DELAIS_ATTENTE_REQUIS", delaisManquants: ["lait"] }, { status: 422 }), Response.json(touche))
    const envoi = valider("/api/elevage/soins", { id: 41, fait: true }, "Biquette")
    const champ = await screen.findByRole("textbox")
    expect(alerte).not.toHaveBeenCalled()
    fireEvent.change(champ, { target: { value: "5" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer et marquer fait" }))
    await envoi
    expect(envois).toEqual([{ id: 41, fait: true }, { id: 41, fait: true, tempsAttenteLaitJ: 5 }])
    await waitFor(() => expect(alerte).toHaveBeenCalledTimes(1))
  })

  it("une validation groupée garde les réponses et n'ouvre rien elle-même", async () => {
    reponses.push(Response.json(touche))
    const gardees: unknown[] = []
    await valider("/api/elevage/soins", { id: 41, fait: true }, undefined, (r) => { gardees.push(r) })
    expect(gardees).toEqual([touche])
    expect(alerte).not.toHaveBeenCalled()
  })
})

// Contre-relecture du 2027-01-02 : le second appui portait la version d'avant le premier et s'entendait dire « modifié ».
describe("deux appuis sur « Fait »", () => {
  const corps = { id: 41, fait: true, versionLue: 3 }
  it("pendant l'envoi : un seul enregistrement, la même réponse lisible pour les deux", async () => {
    reponses.push(Response.json({ data: { id: 41 } }))
    const [a, b] = await Promise.all([valider("/api/elevage/soins", corps), valider("/api/elevage/soins", corps)])
    expect(envois).toEqual([corps])
    expect([await a.json(), await b.json()]).toEqual([{ data: { id: 41 } }, { data: { id: 41 } }])
  })

  it("un autre soin, ou le même une fois la réponse rendue, part bien", async () => {
    reponses.push(...[1, 2, 3].map((n) => Response.json({ n })))
    await Promise.all([valider("/api/elevage/soins", corps), valider("/api/elevage/soins", { ...corps, id: 42 })])
    await valider("/api/elevage/soins", corps)
    expect(envois.map((e) => e.id)).toEqual([41, 42, 41])
  })
})
