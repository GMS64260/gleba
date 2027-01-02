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
    expect(!resultat.ok && resultat.error).toMatch(/^La réponse n'est pas arrivée\. Une pesée de 2,375 kg figure déjà ce jour-là.*ne la ressaisissez pas.*modifiez le lot dans Récoltes.*renvoyez la même quantité sans recharger la page/)
    expect(String(reseau.mock.calls[1][0])).toBe("/api/recoltes?cultureId=12&dateFrom=2026-12-31&dateTo=2026-12-31&pageSize=50")
  })

  it("réponse perdue, lot absent ou relecture impossible : « Confirmation en attente », jamais « non enregistrée »", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reponse({ data: [{ id: 70, quantite: 1.5, unite: "kg" }] })))
    const autre = await noterRecolte(saisie, 2.375, "2026-12-31")
    expect(autre).toMatchObject({ ok: false, incertain: true, titre: "Confirmation en attente" })
    expect(!autre.ok && autre.error).toMatch(/Déjà noté ce jour-là pour cette culture : 1,5 kg\. Dans le doute, renvoyez la même quantité sans recharger la page/)

    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(reponse({ data: [] })))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toMatchObject({ incertain: true, titre: "Confirmation en attente", error: expect.stringContaining("Aucune pesée n'apparaît encore") })

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toMatchObject({ incertain: true, titre: "Confirmation en attente", error: expect.stringContaining("la pesée est peut-être enregistrée") })
  })

  it("une erreur du serveur n'est pas un refus établi ; un refus métier le reste", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Erreur serveur" }, 500)).mockResolvedValueOnce(reponse({ data: [{ id: 77, quantite: 2.375, unite: "kg" }] })))
    const apresErreur = await noterRecolte(saisie, 2.375, "2026-12-31")
    expect(apresErreur).toMatchObject({ ok: false, incertain: true, titre: "Récolte à vérifier" })
    // Après une erreur du serveur, rien ne garantit qu'un renvoi sera reconnu : seule la vérification est conseillée.
    expect(!apresErreur.ok && apresErreur.error).toMatch(/^Le serveur a signalé une erreur après votre envoi\..*Vérifiez dans Récoltes avant de la ressaisir\.$/)
    expect(!apresErreur.ok && apresErreur.error).not.toContain("sans recharger la page")
    const reseau = vi.fn().mockResolvedValueOnce(reponse({ error: "Récolte avant la plantation" }, 400))
    vi.stubGlobal("fetch", reseau)
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toEqual({ ok: false, error: "Récolte avant la plantation" })
    expect(reseau).toHaveBeenCalledTimes(1)
  })

  // Contre-relecture du 2027-01-01 : ces deux 409 étaient titrés « Récolte non enregistrée ».
  it("premier envoi sans issue connue, ou déjà enregistré avec un autre poids : ni l'un ni l'autre n'est un refus", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "Votre envoi précédent a été interrompu : nous ne savons pas s’il est enregistré." }), { status: 409, headers: { "x-creation-en-cours": "1" } })))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toEqual({ ok: false, incertain: true, titre: "Récolte à vérifier", error: "Votre envoi précédent a été interrompu : nous ne savons pas s’il est enregistré." })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Votre envoi précédent avait bien été enregistré. Celui-ci ne l’est pas.", code: "DEJA_ENREGISTRE" }, 409)))
    const deja = await noterRecolte(saisie, 2.5, "2026-12-31")
    expect(deja).toMatchObject({ ok: false, titre: "Première pesée déjà enregistrée" })
    expect(!deja.ok && deja.error).toMatch(/Celui-ci ne l’est pas\. Pour corriger son poids, modifiez le lot dans Récoltes\.$/)
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Votre envoi précédent a été annulé depuis.", code: "ENVOI_ANNULE" }, 409)))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toEqual({ ok: false, titre: "Première pesée retirée depuis", error: "Votre envoi précédent a été annulé depuis." })
    // Un autre 409 (délai avant récolte, par exemple) reste un refus ordinaire.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reponse({ error: "Délai avant récolte en cours" }, 409)))
    expect(await noterRecolte(saisie, 2.375, "2026-12-31")).toEqual({ ok: false, error: "Délai avant récolte en cours" })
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

// Fiche du 2026-12-31 et contre-relecture du 2027-01-01 : la ligne dit la version lue à la composition de
// l'accueil ; semis puis plantation de la même culture, la seconde part avec la version que la première a rendue.
describe("étapes d'une culture cochées à la suite depuis l'accueil", () => {
  it("la seconde ligne part avec la version rendue par la première, pas avec celle de la composition", async () => {
    const corps: unknown[] = []
    vi.stubGlobal("fetch", vi.fn(async (...appel: [string, RequestInit?]) => {
      corps.push(JSON.parse(String(appel[1]?.body)))
      return reponse({ id: 77, version: corps.length === 1 ? 5 : 6 }, 200)
    }))
    const ligne = (champ: string) => ({ url: "/api/cultures/77", corps: { [champ]: true, versionLue: 4 }, inverse: { [champ]: false }, titre: "", detail: "" })
    expect(await executerMutation(ligne("semisFait"))).toEqual({ ok: true })
    expect(await executerMutation(ligne("plantationFaite"))).toEqual({ ok: true })
    expect(corps).toEqual([{ semisFait: true, versionLue: 4 }, { plantationFaite: true, versionLue: 5 }])
  })

  it("cochées sans attendre la réponse, elles passent l'une après l'autre : la seconde attend la version de la première", async () => {
    const corps: Array<Record<string, unknown>> = []
    let repondre!: (r: Response) => void
    vi.stubGlobal("fetch", vi.fn((...appel: [string, RequestInit?]) => {
      corps.push(JSON.parse(String(appel[1]?.body)))
      return corps.length === 1 ? new Promise<Response>((fin) => { repondre = fin }) : Promise.resolve(reponse({ id: 79, version: 9 }, 200))
    }))
    const ligne = (champ: string) => ({ url: "/api/cultures/79", corps: { [champ]: true, versionLue: 7 }, inverse: { [champ]: false }, titre: "", detail: "" })
    const semis = executerMutation(ligne("semisFait")), plantation = executerMutation(ligne("plantationFaite"))
    await new Promise((fin) => setTimeout(fin, 20))
    expect(corps).toHaveLength(1)
    repondre(reponse({ id: 79, version: 8 }, 200))
    expect(await Promise.all([semis, plantation])).toEqual([{ ok: true }, { ok: true }])
    expect(corps).toEqual([{ semisFait: true, versionLue: 7 }, { plantationFaite: true, versionLue: 8 }])
  })

  it("culture modifiée ailleurs : le refus dit de recharger, la ligne ne pouvant pas aboutir telle quelle", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reponse({ error: "Culture : cette fiche a été modifiée depuis son ouverture.", code: "MODIFIE_AILLEURS", versionActuelle: 9 }, 409)))
    const resultat = await executerMutation({ url: "/api/cultures/78", corps: { semisFait: true, versionLue: 1 }, inverse: { semisFait: false }, titre: "", detail: "" })
    expect(resultat).toEqual({ ok: false, error: "Culture : cette fiche a été modifiée depuis son ouverture. Rechargez la page pour voir la culture à jour avant de la cocher." })
  })
})

