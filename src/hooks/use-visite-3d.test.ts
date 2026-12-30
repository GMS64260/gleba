// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { Objet3D, Planche3D } from "@/components/garden/garden3d/types"
import { nommerOuvrage } from "@/lib/jardin/ouvrages-plan"
import { useVisite3D } from "./use-visite-3d"

const objet = (o: Partial<Objet3D>): Objet3D => ({ id: 1, nom: null, type: "serre", largeur: 8, longueur: 12, posX: 0, posY: 0, rotation2D: 0, couleur: null, ...o })
const planche = (id: string, posX: number, type: string | null = null): Planche3D => ({ id, nom: id, largeur: 1, longueur: 10, posX, posY: 1, rotation2D: 0, type, cultures: [] })
const SERRE = objet({ id: 1 }), HANGAR = objet({ id: 2, type: "batiment", nom: " Hangar ", posX: 30 }), MUR = objet({ id: 3, type: "mur", largeur: 0.2 })

const ouvrir = (objets: Objet3D[] | undefined = [MUR, SERRE, HANGAR]) => {
  const { result, rerender } = renderHook((liste: Objet3D[] | undefined) => useVisite3D(liste), { initialProps: objets })
  return { lire: () => result.current, faire: (f: (v: ReturnType<typeof useVisite3D>) => void) => act(() => f(result.current)), devenir: rerender }
}
afterEach(cleanup)

describe("visite des ouvrages en coupe", () => {
  it("liste ce qu'on peut ouvrir, par nom, et nomme le reste par ses mesures", () => {
    expect(ouvrir().lire().ouvrages.map(nommerOuvrage)).toEqual(["Hangar", "Serre 8\u00a0×\u00a012\u00a0m"])
    expect(ouvrir([]).lire()).toMatchObject({ ouvrages: [], ouvert: null, visite: null })
  })

  it("s'y rend, puis revient d'où l'on venait", () => {
    const v = ouvrir()
    v.faire(({ entrer }) => entrer(HANGAR))
    expect(v.lire()).toMatchObject({ visite: { objet: 2, trajet: true }, ouvert: HANGAR })
    v.faire(({ refermer }) => refermer())
    expect(v.lire()).toMatchObject({ visite: { objet: null, trajet: true }, ouvert: null })
  })

  it("ouvre la serre d'une planche, et ne bouge plus pour ses voisines", () => {
    const v = ouvrir()
    v.faire(({ montrer }) => montrer(planche("a", 2)))
    const premiere = v.lire().visite
    expect(premiere).toEqual({ objet: 1, planche: "a", trajet: true })
    v.faire(({ montrer }) => montrer(planche("b", 5), true))
    expect(v.lire().visite).toBe(premiere)
  })

  it("en plein air, referme : sur place si l'on a touché la planche, en reculant si elle vient d'une liste", () => {
    for (const [surPlace, trajet] of [[true, false], [false, true]]) {
      const v = ouvrir()
      v.faire(({ entrer }) => entrer(SERRE))
      v.faire(({ montrer }) => montrer(planche("c", 20), surPlace))
      expect(v.lire().visite).toEqual({ objet: null, trajet })
    }
    // Rien n'était ouvert : la vue reste où elle est.
    const v = ouvrir()
    v.faire(({ montrer }) => montrer(planche("c", 20)))
    expect(v.lire().visite).toBeNull()
  })

  it("oublie un ouvrage retiré du plan", () => {
    const v = ouvrir()
    v.faire(({ entrer }) => entrer(HANGAR))
    v.devenir([SERRE])
    expect(v.lire().ouvert).toBeNull()
  })

  it("part de l'ouvrage qu'une adresse demande, une fois le plan lu", () => {
    const { result, rerender } = renderHook((objets: Objet3D[] | undefined) => useVisite3D(objets, 2), { initialProps: undefined as Objet3D[] | undefined })
    expect(result.current).toMatchObject({ visite: { objet: 2, trajet: true }, ouvert: null })
    rerender([SERRE, HANGAR])
    expect(result.current.ouvert).toBe(HANGAR)
    act(() => result.current.refermer())
    expect(result.current).toMatchObject({ visite: { objet: null, trajet: true }, ouvert: null })
  })
})
