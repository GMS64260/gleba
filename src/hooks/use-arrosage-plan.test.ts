// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))

import { conseil, culture, JOUR, plan, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"
import { arrosageEnfonce, ATTENTE_DITE_MS, useArrosagePlan } from "./use-arrosage-plan"

const seche = culture("a1", reserve(40))
const planches = [plan("a1", [seche])]
/** Réglage retrouvé, choisi lors d'une visite précédente. */
const choisi = { allume: true, choisi: true, clique: false }
const dOffice = { allume: true, choisi: false, clique: false }
const demande = { reglage: choisi, jour: JOUR, aujourdhui: true, planches }
const refuser = () => route.mockImplementation(async () => Response.json(
  { error: "La météo demande une autre formule.", code: "FORMULE_INSUFFISANTE", abonnementUrl: "/parametres?section=abonnement" }, { status: 403 },
))
const route = vi.fn<typeof fetch>()

beforeEach(() => {
  route.mockReset().mockImplementation(async () => Response.json(conseil([seche])))
  vi.stubGlobal("fetch", route)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const suivre = (props = demande) => renderHook(useArrosagePlan, { initialProps: props })

describe("arrosage du plan", () => {
  it("ne demande rien quand le calque est éteint ou que le plan montre un autre jour", () => {
    const page = suivre({ ...demande, reglage: { ...choisi, allume: false } })
    expect(page.result.current).toEqual({ etat: "inactif" })
    page.rerender({ ...demande, aujourdhui: false, jour: "2027-08-01" })
    expect(page.result.current).toEqual({ etat: "autre-jour" })
    expect(route).not.toHaveBeenCalled()
  })

  it("efface le résultat dès que la date change", async () => {
    const page = suivre()
    await waitFor(() => expect(page.result.current.etat).toBe("pret"))
    expect(route.mock.calls[0][0]).toBe("/api/cultures/irriguer?annee=2027")
    page.rerender({ ...demande, aujourdhui: false, jour: "2027-07-15" })
    expect(page.result.current).toEqual({ etat: "autre-jour" })
  })

  it("retrouve le conseil lu au retour à aujourd'hui, et le redemande le lendemain", async () => {
    const page = suivre()
    await waitFor(() => expect(page.result.current.etat).toBe("pret"))
    for (const jour of ["2027-07-15", "2028-02-01", "2027-07-13"]) {
      page.rerender({ ...demande, aujourdhui: false, jour })
      page.rerender(demande)
      expect(page.result.current).toMatchObject({ etat: "pret", bilan: { totalLitres: 200 } })
    }
    expect(route).toHaveBeenCalledTimes(1)
    page.rerender({ ...demande, jour: "2027-07-15" })
    expect(page.result.current.etat).not.toBe("pret")
    expect(route).toHaveBeenCalledTimes(2)
  })

  it("attend les planches avant de conclure", async () => {
    const page = suivre({ ...demande, reglage: { ...choisi, clique: true }, planches: null as never })
    await waitFor(() => expect(route).toHaveBeenCalled())
    await act(async () => {})
    expect(page.result.current).toEqual({ etat: "chargement" })
    page.rerender(demande)
    expect(page.result.current).toMatchObject({ etat: "pret", bilan: { totalLitres: 200 } })
  })

  it("relit le conseil quand un arrosage est noté sur un autre écran", async () => {
    const page = suivre()
    await waitFor(() => expect(page.result.current.etat).toBe("pret"))
    route.mockImplementation(async () => Response.json(conseil([{ ...seche, urgence: "aucune", reserve: reserve(0), joursSansEau: 0 }])))
    await act(async () => { window.dispatchEvent(new CustomEvent("gleba:irrigation-updated")) })
    await waitFor(() => expect(page.result.current).toMatchObject({ bilan: { aArroser: [], comptes: { bien: 1 } } }))
  })

  it("mène à l'abonnement seulement quand il débloque la météo", async () => {
    refuser()
    const page = suivre()
    await waitFor(() => expect(page.result.current).toEqual({
      etat: "refus", message: "La météo demande une autre formule.", abonnementUrl: "/parametres?section=abonnement",
    }))
    cleanup()
    route.mockImplementation(async () => Response.json({ error: "Module non activé." }, { status: 403 }))
    const sansModule = suivre()
    await waitFor(() => expect(sansModule.result.current).toEqual({ etat: "refus", message: "Module non activé.", abonnementUrl: null }))
  })

  it("n'ouvre jamais une adresse d'abonnement venue d'un autre site", async () => {
    route.mockImplementation(async () => Response.json(
      { error: "Refusé.", code: "FORMULE_INSUFFISANTE", abonnementUrl: "//exemple.invalid" }, { status: 403 },
    ))
    const page = suivre()
    await waitFor(() => expect(page.result.current).toMatchObject({ abonnementUrl: "/parametres?section=abonnement" }))
  })

  it("dit la panne et réessaie, sans jamais la prendre pour une planche arrosée", async () => {
    route.mockImplementation(async () => new Response("<html>", { status: 502 }))
    const page = suivre()
    await waitFor(() => expect(page.result.current.etat).toBe("erreur"))
    route.mockImplementation(async () => Response.json(conseil([seche])))
    await act(async () => {
      const etat = page.result.current
      if (etat.etat === "erreur") etat.recharger()
    })
    await waitFor(() => expect(page.result.current.etat).toBe("pret"))
  })
})

describe("arrosage allumé d'office", () => {
  const office = { ...demande, reglage: dOffice }
  const enfonce = (page: ReturnType<typeof suivre>, reglage = dOffice) => arrosageEnfonce(reglage, page.result.current)
  /** Laisse passer la réponse sans attendre un état : rien ne doit s'afficher. */
  const repondu = async () => { await waitFor(() => expect(route).toHaveBeenCalled()); await act(async () => {}) }

  it("montre le manque d'eau sans qu'on le demande", async () => {
    const page = suivre(office)
    await waitFor(() => expect(page.result.current).toMatchObject({ etat: "pret", bilan: { totalLitres: 200 } }))
    expect(enfonce(page)).toBe(true)
  })

  it("tait un accès refusé, puis le dit dès qu'on appuie sur le bouton", async () => {
    refuser()
    const page = suivre(office)
    await repondu()
    expect(page.result.current).toEqual({ etat: "inactif" })
    expect(enfonce(page)).toBe(false)
    page.rerender({ ...office, aujourdhui: false, jour: "2027-08-01" })
    expect(page.result.current).toEqual({ etat: "inactif" })

    const clic = { allume: true, choisi: true, clique: true }
    page.rerender({ ...office, reglage: clic })
    await waitFor(() => expect(page.result.current).toMatchObject({ etat: "refus", message: "La météo demande une autre formule." }))
    expect(enfonce(page, clic)).toBe(true)
  })

  it("ne demande et ne dit rien quand aucune planche affichée ne porte de culture", async () => {
    const page = suivre({ ...office, planches: [plan("a1"), plan("b1")] })
    await act(async () => {})
    expect(route).not.toHaveBeenCalled()
    expect(page.result.current).toEqual({ etat: "inactif" })
    expect(enfonce(page)).toBe(false)
  })

  it("dit la panne : sans elle, des planches sans couleur passeraient pour assez arrosées", async () => {
    route.mockImplementation(async () => new Response("<html>", { status: 502 }))
    const page = suivre(office)
    await waitFor(() => expect(page.result.current.etat).toBe("erreur"))
  })

  it("dit que le calcul s'efface à une autre date, seulement s'il était à l'écran", async () => {
    const autreJour = { ...office, aujourdhui: false, jour: "2027-08-01" }
    const page = suivre(autreJour)
    expect(page.result.current).toEqual({ etat: "inactif" })
    expect(route).not.toHaveBeenCalled()
    page.rerender(office)
    await waitFor(() => expect(page.result.current.etat).toBe("pret"))
    page.rerender(autreJour)
    expect(page.result.current).toEqual({ etat: "autre-jour" })
  })

  it("n'annonce le calcul qu'après deux secondes, ou tout de suite après un clic", async () => {
    vi.useFakeTimers()
    try {
      let repondre!: (reponse: Response) => void
      route.mockImplementation(() => new Promise(resoudre => { repondre = resoudre }))
      const page = suivre(office)
      await act(async () => { vi.advanceTimersByTime(ATTENTE_DITE_MS - 1) })
      expect(page.result.current).toEqual({ etat: "inactif" })
      await act(async () => { vi.advanceTimersByTime(1) })
      expect(page.result.current).toEqual({ etat: "chargement" })
      await act(async () => { repondre(Response.json(conseil([seche]))); await vi.advanceTimersByTimeAsync(0) })
      expect(page.result.current.etat).toBe("pret")
      cleanup()
      expect(suivre({ ...office, reglage: { allume: true, choisi: true, clique: true } }).result.current).toEqual({ etat: "chargement" })
    } finally {
      vi.useRealTimers()
    }
  })
})
