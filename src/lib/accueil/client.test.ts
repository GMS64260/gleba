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

  it("signale une coupure réseau en français, sans rien créer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
    const resultat = await noterRecolte(saisie, 4.5)
    expect(resultat).toEqual({ ok: false, error: "Pas de connexion au serveur. Réessayez." })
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
