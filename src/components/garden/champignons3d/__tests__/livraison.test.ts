import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { creerCacheGlb, type Modele } from "../../garden3d/GltfModels"
import { livrer } from "../livraison"

const modele = (): Modele => ({ parts: [], baseDim: 1, minY: 0, hauteur: 1, images: [], derives: new Map() })

/** Un serveur dont chaque fichier arrive, ou manque, au moment voulu. */
function serveur(delais: Record<string, number | "absent">) {
  const demandes: string[] = []
  const charger = (url: string, signal: AbortSignal) => new Promise<Modele>((rendre, refuser) => {
    demandes.push(url)
    const delai = delais[url]
    if (delai === "absent") setTimeout(() => refuser(new Error("absent")), 5)
    else setTimeout(() => signal.aborted ? refuser(new Error("abandon")) : rendre(modele()), delai)
  })
  return { demandes, reserve: creerCacheGlb({ charger }) }
}

describe("arrivée d'un montage", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  const jouer = async (delais: Record<string, number | "absent">) => {
    const { reserve } = serveur(delais), poses: string[] = []
    const fin = livrer(reserve, { fines: ["fine"], legeres: ["legere"] }, new AbortController().signal, v => poses.push(v))
    await vi.advanceTimersByTimeAsync(10_000)
    return { poses, version: await fin }
  }

  it("montre le détail d'emblée quand il arrive vite", async () => {
    expect(await jouer({ fine: 100, legere: 20 })).toEqual({ poses: ["fine"], version: "fine" })
  })
  it("montre la version légère en attendant", async () => {
    expect(await jouer({ fine: 3000, legere: 20 })).toEqual({ poses: ["legere", "fine"], version: "fine" })
    expect(await jouer({ fine: 3000, legere: 900 })).toEqual({ poses: ["legere", "fine"], version: "fine" })
  })
  it("garde la version légère quand le détail manque, et le détail quand la légère manque", async () => {
    expect(await jouer({ fine: "absent", legere: 900 })).toEqual({ poses: ["legere"], version: "legere" })
    expect(await jouer({ fine: 900, legere: "absent" })).toEqual({ poses: ["fine"], version: "fine" })
  })
  it("dit que rien n'est venu", async () => {
    expect(await jouer({ fine: "absent", legere: "absent" })).toEqual({ poses: [], version: null })
  })

  it("n'affiche plus un montage remplacé, et oublie ses téléchargements", async () => {
    const { reserve, demandes } = serveur({ a: 500, b: 500, c: 50, d: 50 }), poses: string[] = [], premier = new AbortController()
    const un = livrer(reserve, { fines: ["a"], legeres: ["b"] }, premier.signal, v => poses.push("premier " + v))
    await vi.advanceTimersByTimeAsync(100)
    premier.abort()
    const deux = livrer(reserve, { fines: ["c"], legeres: ["d"] }, new AbortController().signal, v => poses.push("second " + v))
    await vi.advanceTimersByTimeAsync(5000)
    expect([await un, await deux, poses]).toEqual([null, "fine", ["second fine"]])
    expect(demandes.slice(0, 2).sort()).toEqual(["a", "b"])
    expect([reserve.lire("a"), reserve.lire("b")]).toEqual([undefined, undefined])
  })
})
