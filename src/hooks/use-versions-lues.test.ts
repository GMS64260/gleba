// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useVersionsLues } from "./use-versions-lues"

describe("versions des fiches affichées", () => {
  it("joint la version lue, adopte celle que le serveur rend, et n'avance jamais à reculons", () => {
    const { result } = renderHook(() => useVersionsLues())
    const v = result.current
    expect(v.joindre(5)).toEqual({})
    v.retenir([{ id: 5, version: 1 }, { id: 6, version: null }, { id: 7 }])
    expect([v.joindre(5), v.joindre(6), v.joindre(7)]).toEqual([{ versionLue: 1 }, {}, {}])
    v.adopter(5, 3)
    // Une lecture partie avant le geste ne remplace pas ce qu'il a rendu.
    v.retenir([{ id: 5, version: 2 }])
    expect(v.joindre(5)).toEqual({ versionLue: 3 })
    v.adopter(5, "illisible")
    expect(v.joindre(5)).toEqual({ versionLue: 3 })
    v.oublier(5)
    expect(v.joindre(5)).toEqual({})
    v.retenir(null)
  })

  // Contre-relecture du 2027-01-01 : changer de mois retenait la version des navets, et la ligne « radis » de la semaine les validait.
  it("la ligne d'une liste garde sa version quand l'autre liste se relit ; seuls les gestes d'ici la font avancer", () => {
    const v = renderHook(() => useVersionsLues()).result.current
    v.retenir([{ id: 5, version: 4 }])
    v.retenir([{ id: 5, version: 6 }])
    expect([v.joindre(5, 4), v.joindre(5, 6)]).toEqual([{ versionLue: 4 }, { versionLue: 6 }])
    // Deux gestes d'ici, avant toute relecture : la ligne suit ce qu'ils ont rendu.
    v.adopter(8, 2, 1); v.adopter(8, 3, 2)
    expect(v.joindre(8, 1)).toEqual({ versionLue: 3 })
    // Réponse perdue : rien n'est dit jusqu'à la relecture.
    v.oublier(8)
    expect(v.joindre(8, 1)).toEqual({})
    v.retenir([{ id: 8, version: 3 }])
    expect(v.joindre(8, 3)).toEqual({ versionLue: 3 })
  })

  it("passe un geste à la fois par fiche, sans retenir ceux des autres", async () => {
    const { result } = renderHook(() => useVersionsLues())
    const v = result.current, ordre: string[] = []
    let finirPremier!: () => void
    const premier = v.enFile(5, () => new Promise<void>((fin) => { ordre.push("a-début"); finirPremier = () => { ordre.push("a-fin"); fin() } }))
    const second = v.enFile(5, async () => { ordre.push("b") })
    const autre = v.enFile(6, async () => { ordre.push("autre") })
    await autre
    expect(ordre).toEqual(["a-début", "autre"])
    finirPremier()
    await Promise.all([premier, second])
    expect(ordre).toEqual(["a-début", "autre", "a-fin", "b"])
    // Un geste qui échoue ne bloque pas le suivant.
    await v.enFile(5, async () => { throw new Error("panne") }).catch(() => undefined)
    await v.enFile(5, async () => { ordre.push("après la panne") })
    expect(ordre.at(-1)).toBe("après la panne")
  })
})
