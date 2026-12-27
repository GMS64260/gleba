// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useCouchesPlan } from "./use-couches-plan"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

/** `refus` : statut rendu à la place de la liste, par début d'adresse. */
async function lire(refus: Record<string, number>, carte: unknown[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const statut = Object.entries(refus).find(([debut]) => url.startsWith(debut))?.[1]
    return statut ? new Response(null, { status: statut }) : Response.json(url === "/api/carte" ? carte : [{ id: 1 }])
  }))
  const { result } = renderHook(() => useCouchesPlan(null))
  await waitFor(() => expect(result.current.couches).not.toBeNull())
  return result
}

describe("couches de la vue 3D", () => {
  it("un membre sans accès au verger n'a pas d'arbres, et rien ne manque à son plan", async () => {
    const lu = await lire({ "/api/arbres": 403 })
    expect(lu.current.couches?.arbres).toEqual([])
    expect(lu.current.couches?.objets).toHaveLength(1)
    expect(lu.current.nonChargees).toEqual([])
  })

  it("une panne se nomme, et seul ce qui manque se relit", async () => {
    const refus: Record<string, number> = { "/api/objets-jardin": 403, "/api/arbres": 503, "/api/carte": 503 }
    const lu = await lire(refus)
    expect(lu.current.nonChargees).toEqual(["objets et bâtiments", "arbres", "contours des parcelles"])
    delete refus["/api/arbres"]
    vi.mocked(fetch).mockClear()
    await act(async () => lu.current.relireEchecs())
    expect(lu.current.nonChargees).toEqual(["objets et bâtiments", "contours des parcelles"])
    expect(fetch).toHaveBeenCalledTimes(3)
    await act(async () => lu.current.relireEchecs())
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it.each([
    ["sans contour", [], "nord", "nord"],
    ["au nord", [{ centroidLat: 46.2 }], "nord", "nord"],
    ["au sud", [{ centroidLat: null }, { centroidLat: -34.6 }], "sud", "sud"],
    // Le feuillage suit l'hémisphère ; la frise n'y montre pas quatre saisons.
    ["sous les tropiques", [{ centroidLat: -21.1 }], "sud", null],
    ["en Guadeloupe", [{ centroidLat: 16.2 }], "nord", null],
  ])("saisons d'une ferme %s", async (_, carte, hemisphere, saisons) => {
    const lu = await lire({}, carte)
    expect(lu.current.couches).toMatchObject({ hemisphere, saisons })
  })

  it("n'invente aucune saison tant que les contours ne sont pas lus", async () => {
    const lu = await lire({ "/api/carte": 503 })
    expect(lu.current.couches?.saisons).toBeNull()
  })
})
