import { describe, expect, it } from "vitest"

import { DELAI_DEPASSE, fetchEnFrancais, PAS_DE_CONNEXION } from "./reseau-fr"

const enEchec = (e: unknown) => fetchEnFrancais(async () => { throw e })("/api/x").then(() => null, (r: unknown) => r)

describe("panne de réseau dite en français", () => {
  it.each(["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])("« %s »", async (message) => {
    const originale = new TypeError(message)
    const recue = await enEchec(originale)
    expect(recue).toBeInstanceOf(TypeError)
    expect(recue).toMatchObject({ message: PAS_DE_CONNEXION, cause: originale })
  })

  it("délai dépassé", async () => {
    expect(await enEchec(new DOMException("signal timed out", "TimeoutError"))).toMatchObject({ name: "TimeoutError", message: DELAI_DEPASSE })
  })

  it("laisse passer une annulation et une réponse, même en erreur", async () => {
    const annulation = new DOMException("aborted", "AbortError")
    expect(await enEchec(annulation)).toBe(annulation)
    const refus = Response.json({ error: "non" }, { status: 409 })
    expect(await fetchEnFrancais(async () => refus)("/api/x")).toBe(refus)
  })
})
