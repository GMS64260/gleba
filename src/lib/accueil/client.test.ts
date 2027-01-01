import { afterEach, describe, expect, it, vi } from "vitest"

import { executerMutation, noterRecolte } from "./client"
import type { SaisieRecolte } from "./types"

const saisie: SaisieRecolte = { cultureId: 12, especeId: "Tomate", especeNom: "Tomate", plancheNom: "P1", unite: "kg" }
const reponse = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status })

afterEach(() => vi.unstubAllGlobals())

describe("noterRecolte", () => {
  it("ne dit pas la récolte refusée quand seule la culture n'a pas pu être marquée", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(reponse({ data: { id: 77 } }, 201))
      .mockRejectedValueOnce(new TypeError("Failed to fetch")))
    const resultat = await noterRecolte(saisie, 4.5)
    expect(resultat).toMatchObject({ ok: true, recolteId: 77 })
    expect(resultat.ok && resultat.avertissement).toContain("Ne la saisissez pas une seconde fois")
  })

  // Fiche du 2026-12-31 : « Récolte non enregistrée, réessayez » alors que le lot de 2,375 kg existait déjà.
  it("réponse perdue, lot déjà noté : « Récolte à vérifier », à corriger sur le lot, pas à ressaisir", async () => {
    const reseau = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reponse({ data: [{ id: 77, quantite: 2.375, unite: "kg" }] }))
    vi.stubGlobal("fetch", reseau)
    const resultat = await noterRecolte(saisie, 2.375, "2026-12-31")
    expect(resultat).toMatchObject({ ok: false, incertain: true, titre: "Récolte à vérifier" })
    expect(!resultat.ok && resultat.error).toMatch(/pesée de 2,375 est déjà notée.*Ne la ressaisissez pas.*modifiez le lot dans Récoltes/)
    expect(String(reseau.mock.calls[1][0])).toBe("/api/recoltes?cultureId=12&dateFrom=2026-12-31&dateTo=2026-12-31&pageSize=50")
  })

  it("réponse perdue, lot absent ou relecture impossible : « Confirmation en attente », jamais « non enregistrée »", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reponse({ data: [{ id: 70, quantite: 1.5, unite: "kg" }] })))
    const autre = await noterRecolte(saisie, 2.375, "2026-12-31")
    expect(autre).toMatchObject({ ok: false, incertain: true, titre: "Confirmation en attente" })
    expect(!autre.ok && autre.error).toMatch(/Déjà noté ce jour-là pour cette culture : 1,5 kg\. Si votre pesée n'y est pas, réessayez avec la même quantité/)

    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(reponse({ data: [] })))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toMatchObject({ incertain: true, titre: "Confirmation en attente", error: expect.stringContaining("aucune pesée n'apparaît encore") })

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toMatchObject({ incertain: true, titre: "Confirmation en attente", error: expect.stringContaining("la pesée est peut-être enregistrée") })
  })

  it("une erreur du serveur n'est pas un refus établi ; un refus métier le reste", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Erreur serveur" }, 500)).mockResolvedValueOnce(reponse({ data: [{ id: 77, quantite: 2.375, unite: "kg" }] })))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toMatchObject({ ok: false, incertain: true, titre: "Récolte à vérifier" })
    const reseau = vi.fn().mockResolvedValueOnce(reponse({ error: "Récolte avant la plantation" }, 400))
    vi.stubGlobal("fetch", reseau)
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toEqual({ ok: false, error: "Récolte avant la plantation" })
    expect(reseau).toHaveBeenCalledTimes(1)
  })
})

describe("executerMutation", () => {
  it("garde le refus du serveur et traduit la coupure réseau", async () => {
    const mutation = { url: "/api/cultures/12", corps: {}, inverse: {}, titre: "", detail: "" }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Semis non fait" }, 409)).mockRejectedValueOnce(new TypeError("Failed to fetch")))
    expect(await executerMutation(mutation)).toEqual({ ok: false, error: "Semis non fait" })
    expect(await executerMutation(mutation)).toEqual({ ok: false, error: "Pas de connexion au serveur. Réessayez." })
  })
})
