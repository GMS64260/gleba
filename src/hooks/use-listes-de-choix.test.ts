import { afterEach, describe, expect, it, vi } from "vitest"
import { lectureRatee, lignesDe, lireListesDeChoix } from "./use-listes-de-choix"

afterEach(() => vi.unstubAllGlobals())
const repondre = (reponses: Record<string, () => Response>) => vi.stubGlobal("fetch", vi.fn(async (url: string) => reponses[url]()))

describe("listes de choix", () => {
  it("nomme la liste en panne, jamais celle d'un module fermé à ce membre", async () => {
    const recevoir = vi.fn()
    repondre({
      "/lue": () => Response.json([{ id: 1 }]),
      "/panne": () => Response.json({ error: "Indisponible" }, { status: 503 }),
      "/fermee": () => Response.json({ error: "Module fermé" }, { status: 403 }),
      "/coupure": () => { throw new TypeError("réseau") },
    })
    const nonLues = await lireListesDeChoix({
      parcelles: { url: "/lue", recevoir }, clients: { url: "/panne", recevoir }, arbres: { url: "/fermee", recevoir }, lots: { url: "/coupure", recevoir },
    })
    expect(nonLues).toEqual(["clients", "lots"])
    expect(recevoir.mock.calls).toEqual([[[{ id: 1 }]]])
    expect([200, 403, 404, 500].map((status) => lectureRatee(new Response(null, { status })))).toEqual([false, false, true, true])
  })

  it("une réponse arrivée trop tard ne remplit rien ; une forme inattendue est un échec", async () => {
    const recevoir = vi.fn()
    repondre({ "/lue": () => Response.json([]), "/autre": () => Response.json({ erreur: 1 }) })
    expect(await lireListesDeChoix({ parcelles: { url: "/lue", recevoir } }, () => false)).toEqual([])
    expect(recevoir).not.toHaveBeenCalled()
    expect(await lireListesDeChoix({ parcelles: { url: "/autre", recevoir: (json) => lignesDe(json) } })).toEqual(["parcelles"])
  })
})
