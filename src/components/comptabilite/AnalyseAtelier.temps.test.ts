// @vitest-environment jsdom
/** Valeur d'une heure : une page restée ouverte ne remplace pas en silence la valeur donnée sur un autre appareil. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
import { ValeurDuTemps } from "./AnalyseAtelier"

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("changée ailleurs : la page le dit, garde la saisie, et un second envoi la remplace", async () => {
  const envois: object[] = [], onChange = vi.fn()
  const reponses = [Response.json({ error: "Cette valeur a changé : elle est maintenant de 18,00 €.", code: "FICHE_CHANGEE", actuel: { tauxHoraireFamilial: 18 } }, { status: 409 }), Response.json({ data: { tauxHoraireFamilial: 16 } })]
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { envois.push(JSON.parse(String(init.body))); return reponses.shift()! }))
  render(createElement(ValeurDuTemps, { taux: 15, onChange }))
  const champ = screen.getByLabelText("Valeur d’une heure de votre temps") as HTMLInputElement
  fireEvent.change(champ, { target: { value: "16" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Rien n’a été enregistré", description: expect.stringContaining("18,00 €") })))
  expect([champ.value, onChange.mock.calls.length]).toEqual(["16", 0])
  fireEvent.click(await screen.findByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce())
  expect(envois).toEqual([{ tauxHoraireFamilial: 16, vu: 15 }, { tauxHoraireFamilial: 16, vu: 18 }])
})
