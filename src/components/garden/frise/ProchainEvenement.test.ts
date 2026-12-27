// @vitest-environment jsdom
import { createElement, useState } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { EvenementPlan, JourPlan } from "@/lib/jardin/evenements-plan"
import { ProchainEvenement, type ProchainEvenementProps } from "./ProchainEvenement"

function evenement(jour: string, planche: string, type: EvenementPlan["type"], nom: string, cultureId: number): EvenementPlan {
  return { jour, type, plancheId: planche, plancheNom: planche.toUpperCase(), cultureId, nom, etat: "prevu" }
}
function jourPlan(...evenements: EvenementPlan[]): JourPlan {
  return { jour: evenements[0].jour, evenements, plancheIds: [...new Set(evenements.map(e => e.plancheId))] }
}

const mai = jourPlan(
  evenement("2026-05-12", "a1", "plantation", "Tomate", 1),
  evenement("2026-05-12", "a1", "fin-recolte", "Radis", 2),
  evenement("2026-05-12", "b7", "plantation", "Courge", 3),
)
const juin = jourPlan(evenement("2026-06-03", "b7", "semis", "Haricot", 4))
const JOURS = [mai, juin]

const gestes = { onAller: vi.fn(), onAnneeSuivante: vi.fn(), onChoisirPlanche: vi.fn(), onEffacer: vi.fn() }

/** Tient la date, les repères et la planche choisie, comme la page. */
function Page(initial: Partial<ProchainEvenementProps>) {
  const [jour, setJour] = useState(initial.jour ?? "2026-04-15")
  const [repere, setRepere] = useState<JourPlan | null>(null)
  const [planche, setPlanche] = useState(initial.planche ?? null)
  const annee = Number(jour.slice(0, 4))
  return createElement(ProchainEvenement, {
    jours: annee === 2026 ? JOURS : [], aujourdhui: "2026-04-15", repere, ...initial, annee, jour, planche,
    onAller: j => { gestes.onAller(j); setJour(j.jour); setRepere(j) },
    onAnneeSuivante: initial.onAnneeSuivante === null ? null : () => { gestes.onAnneeSuivante(); setRepere(null); setJour(`${annee + 1}-01-01`) },
    onChoisirPlanche: id => { gestes.onChoisirPlanche(id); setPlanche({ id, nom: id.toUpperCase() }) },
    onEffacer: () => { gestes.onEffacer(); setRepere(null) },
  })
}
/** Échap, dans la carte de la frise, replie ses réglages. */
const toucheRecueParLaCarte = vi.fn()
const ouvrir = (props: Partial<ProchainEvenementProps> = {}) =>
  render(createElement("div", { onKeyDown: toucheRecueParLaCarte }, createElement(Page, props)))
const principal = () => screen.getAllByRole("button")[0]
const lire = (element: HTMLElement) => element.textContent!.replaceAll("\u00a0", " ")
const appuyer = (bouton: HTMLElement) => { act(() => bouton.focus()); fireEvent.click(bouton) }
const voir = () => screen.getByRole("button", { name: /^Voir / })

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

describe("prochain événement", () => {
  it("donne la date et le résumé avant l'appui, puis mène d'un événement au suivant sans perdre le focus", () => {
    ouvrir()
    const bouton = principal()
    expect(lire(bouton)).toBe("Prochain événement : 12 mai · 2 plantations prévues et 1 fin de récolte prévue")
    expect(screen.queryByRole("button", { name: /^Voir / })).toBeNull()

    appuyer(bouton)
    expect(gestes.onAller).toHaveBeenLastCalledWith(mai)
    expect(document.activeElement).toBe(bouton)
    expect(lire(bouton)).toBe("Prochain événement : 3 juin · 1 semis prévu (Haricot, B7)")
    expect(lire(screen.getByRole("status"))).toBe("2 plantations prévues et 1 fin de récolte prévue. 2 planches repérées sur le plan.")

    appuyer(bouton)
    expect(lire(voir())).toBe("Voir la planche repérée")
    expect(lire(bouton)).toBe("Aller à 2027 · Plus aucune date en 2026")
  })

  it("propose d'abord ce qui se passe au jour affiché, une seule fois", () => {
    ouvrir({ jour: "2026-05-12", aujourdhui: "2026-05-12" })
    expect(lire(principal())).toMatch(/^Prochain événement : aujourd'hui · 2 plantations/)
    appuyer(principal())
    expect(lire(principal())).toMatch(/^Prochain événement : 3 juin/)
  })

  it("mène à l'année suivante sur appui seulement, puis attend ses cultures", () => {
    ouvrir({ jour: "2026-12-01" })
    expect(lire(principal())).toBe("Aller à 2027 · Plus aucune date en 2026")
    appuyer(principal())
    expect(gestes.onAnneeSuivante).toHaveBeenCalledOnce()
    expect(lire(principal())).toBe("Aller à 2028 · Aucune date en 2027")
    expect(gestes.onAller).not.toHaveBeenCalled()
  })

  it("ne prend jamais une lecture en cours ou en échec pour une année sans date", () => {
    const { rerender } = ouvrir({ jours: null })
    expect(lire(principal())).toBe("Prochain événement · Lecture des cultures…")
    appuyer(principal())
    expect(document.activeElement).toBe(principal())
    rerender(createElement("div", null, createElement(Page, { jours: null, echec: true })))
    expect(lire(principal())).toBe("Prochain événement · Cultures de 2026 non lues")
    expect(Object.values(gestes).some(geste => geste.mock.calls.length)).toBe(false)
  })

  it("s'arrête à la dernière année du plan", () => {
    ouvrir({ jour: "2200-02-01", onAnneeSuivante: null })
    expect(lire(principal())).toBe("Prochain événement · Aucune date en 2200")
    expect(principal().getAttribute("aria-disabled")).toBe("true")
  })
})

describe("dans la planche choisie", () => {
  it("se limite à ses dates", () => {
    ouvrir({ planche: { id: "b7", nom: "B7" } })
    expect(lire(principal())).toBe("Prochain événement dans B7 : 12 mai · 1 plantation prévue (Courge)")
    appuyer(principal())
    expect(gestes.onAller.mock.lastCall![0].plancheIds).toEqual(["b7"])
    // Sa fiche est déjà ouverte.
    expect(screen.queryByRole("button", { name: /^Voir / })).toBeNull()
  })

  it("dit quand elle n'a plus de date, et propose le reste du plan", () => {
    ouvrir({ jour: "2026-05-20", planche: { id: "a1", nom: "A1" } })
    expect(lire(principal())).toBe("Rien d'autre en A1. Ailleurs : 3 juin · 1 semis prévu (Haricot, B7)")
    appuyer(principal())
    expect(gestes.onAller).toHaveBeenLastCalledWith(juin)
  })
})

describe("liste des planches repérées", () => {
  const ouvrirListe = () => {
    ouvrir()
    appuyer(principal())
    appuyer(voir())
    return screen.getByRole("dialog", { name: "Planches du 12\u00a0mai" })
  }

  it("donne une planche par bouton avec ce qui s'y passe, et y mène le focus", async () => {
    const [a1, b7] = within(ouvrirListe()).getAllByRole("button")
    expect(lire(a1)).toBe("A1 Plantation prévue · TomateFin de récolte prévue · Radis")
    expect(lire(b7)).toBe("B7 Plantation prévue · Courge")
    await waitFor(() => expect(document.activeElement).toBe(a1))

    fireEvent.keyDown(a1, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(toucheRecueParLaCarte).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(voir()))
  })

  it("ouvre la fiche de la planche choisie, sans lui reprendre le focus", async () => {
    const fiche = document.body.appendChild(document.createElement("h2"))
    fiche.tabIndex = -1
    fireEvent.click(within(ouvrirListe()).getByRole("button", { name: /^B7/ }))
    expect(gestes.onChoisirPlanche.mock.calls).toEqual([["b7"]])
    expect(screen.queryByRole("dialog")).toBeNull()
    fiche.focus()
    await act(() => new Promise(fin => setTimeout(fin, 20)))
    expect(document.activeElement).toBe(fiche)
    fiche.remove()
  })

  it("efface les repères et rend le focus au bouton principal", async () => {
    fireEvent.click(within(ouvrirListe()).getByRole("button", { name: "Effacer les repères du plan" }))
    expect(gestes.onEffacer).toHaveBeenCalledOnce()
    await waitFor(() => expect(document.activeElement).toBe(principal()))
    // Le jour déjà vu n'est pas proposé une seconde fois.
    expect(lire(principal())).toMatch(/^Prochain événement : 3 juin/)
  })

  it("se referme quand la date change", () => {
    ouvrirListe()
    fireEvent.click(principal())
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
