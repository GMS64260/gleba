// @vitest-environment jsdom
/** Bilan de fumure dans l'onglet Historique d'une planche : quelle campagne il montre, et sous quel nom. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BilanPlancheNomme } from "@/lib/fertilisation/charger-bilan"
import { PlancheHistory } from "./PlancheHistory"

const element = { besoin: 1, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport: 0, apportsComptes: 0, apportPartiel: false, ecart: -1 }
const elements = { n: element, p2o5: element, k2o: element }
const bilan = (annee: number, espece: string): BilanPlancheNomme => ({
  plancheId: "p1", plancheNom: "Nord 1", surfaceM2: 100, annee, apports: 0, elements,
  cultures: [{ id: annee, especeNom: espece, surfaceM2: 100, rendementRef: 1, fixeAzote: false, partDeLAnnee: 1, besoin: { n: 1, p2o5: 1, k2o: 1 } }],
  cumul: { campagnes: [annee - 2, annee - 1, annee], campagnesSansNote: [], elements },
})
const ligne = (annee: number, especeNom: string) => ({ id: annee, annee, especeId: especeNom, especeNom, familleId: null, familleNom: null, familleCouleur: null, dateSemis: null, datePlantation: null, dateRecolte: null, terminee: null, etat: "Planifiée", recoltes: [], nombreRecoltes: 0, totalRecolte: 0 })
const afficher = (cultures: ReturnType<typeof ligne>[], bilans: BilanPlancheNomme[], annees: number[]) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ plancheId: "Nord 1", surfaceM2: 100, cultures, fertilisations: [], bilans, yearsAvailable: annees })))
  render(createElement(PlancheHistory, { plancheId: "p1" }))
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00.000Z") }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe("bilan de fumure dans l'historique d'une planche", () => {
  it("témoin : un plan 2028 ne masque pas la campagne 2026", async () => {
    afficher([ligne(2028, "Tomate"), ligne(2026, "Tomate")], [bilan(2028, "Tomate"), bilan(2026, "Tomate")], [2028, 2026])
    expect(await screen.findByText("Besoins et apports de la campagne 2026")).toBeTruthy()
    expect(screen.getByText(/Campagne en cours\./)).toBeTruthy()
  })
  it("planche neuve, cultures prévues en 2027 et 2029 : montre la prochaine campagne, pas « Dernière campagne connue » de 2029", async () => {
    afficher([ligne(2029, "Ail"), ligne(2027, "Tomate")], [bilan(2029, "Ail"), bilan(2027, "Tomate")], [2029, 2027])
    const titre = (await screen.findByText(/Besoins et apports de la campagne/)).textContent
    expect({ titre, derniere: screen.queryByText(/Dernière campagne connue/) !== null }).toEqual({ titre: "Besoins et apports de la campagne 2027", derniere: false })
  })
  it("fraisier planté en 2023, année 2026 choisie : l'écran ne dit pas à la fois « Aucune culture » et « Fraisier, 100 m² »", async () => {
    afficher([ligne(2023, "Fraisier")], [bilan(2026, "Fraisier"), bilan(2023, "Fraisier")], [2026, 2023])
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "2026" } })
    expect(screen.getByText("Fraisier, 100 m²")).toBeTruthy()
    expect(screen.queryByText("Aucune culture enregistrée")).toBeNull()
  })
})
