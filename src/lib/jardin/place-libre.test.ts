import { describe, expect, it } from "vitest"
import { cadres, placeACote } from "./place-libre"

const pose = (posX: number, posY: number, largeur: number, longueur: number, rotation2D = 0) => ({ posX, posY, largeur, longueur, rotation2D })
const taille = { largeur: 8, longueur: 12 }
const seul = (...c: Parameters<typeof cadres>) => placeACote(cadres(...c), cadres(...c), taille)

describe("place d'un bâtiment ajouté sans dessiner", () => {
  it("au coin d'un plan vide", () => {
    expect(seul([])).toEqual({ posX: 0, posY: 0 })
  })

  it("contre ce qui est dessiné, du côté où le plan reste ramassé", () => {
    // Un jardin tout en longueur se complète à droite, un jardin tout en largeur en dessous.
    expect(seul([pose(0, 0, 1, 30)])).toEqual({ posX: 2, posY: 0 })
    expect(seul([pose(5, 3, 40, 2)])).toEqual({ posX: 5, posY: 6 })
  })

  it("sans recouvrir une planche tournée, ni la couronne d'un arbre", () => {
    // 1 × 30 m tournée d'un quart de tour autour de son centre (0,5 ; 15) : elle occupe x de -14,5 à 15,5.
    expect(seul([pose(0, 0, 1, 30, 90)])).toEqual({ posX: -14.5, posY: 16.5 })
    expect(seul([], [{ posX: 4, posY: 4, envergure: 6 }])).toEqual({ posX: 8, posY: 1 })
  })

  it("jamais sur ce que porte une autre parcelle : le plan les montre toutes ensemble", () => {
    const ici = cadres([pose(0, 0, 1, 30)])
    // À droite de sa parcelle c'est pris, en dessous c'est libre.
    expect(placeACote(ici, [...ici, ...cadres([pose(5, 0, 10, 10)])], taille)).toEqual({ posX: 0, posY: 31 })
    // Pris des deux côtés : à côté de l'ensemble.
    expect(placeACote(ici, [...ici, ...cadres([pose(5, 0, 10, 10), pose(0, 32, 10, 10)])], taille)).toEqual({ posX: 16, posY: 0 })
    // Rien sur sa parcelle.
    expect(placeACote([], cadres([pose(0, 0, 8, 12)]), taille)).toEqual({ posX: 9, posY: 0 })
  })

  it("reste contre sa parcelle quand un verger est planté au loin", () => {
    const ici = cadres([pose(0, 0, 1, 30)])
    expect(placeACote(ici, [...ici, ...cadres([], [{ posX: 200, posY: 200, envergure: 8 }])], taille)).toEqual({ posX: 2, posY: 0 })
  })
})
