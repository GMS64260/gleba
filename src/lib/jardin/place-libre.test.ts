import { describe, expect, it } from "vitest"
import { placeACote } from "./place-libre"

const pose = (posX: number, posY: number, largeur: number, longueur: number, rotation2D = 0) => ({ posX, posY, largeur, longueur, rotation2D })
const taille = { largeur: 8, longueur: 12 }

describe("place d'un bâtiment ajouté sans dessiner", () => {
  it("au coin d'un plan vide", () => {
    expect(placeACote([], [], taille)).toEqual({ posX: 0, posY: 0 })
  })

  it("contre ce qui est dessiné, du côté où le plan reste ramassé", () => {
    // Un jardin tout en longueur se complète à droite, un jardin tout en largeur en dessous.
    expect(placeACote([pose(0, 0, 1, 30)], [], taille)).toEqual({ posX: 2, posY: 0 })
    expect(placeACote([pose(5, 3, 40, 2)], [], taille)).toEqual({ posX: 5, posY: 6 })
  })

  it("sans recouvrir une planche tournée, ni la couronne d'un arbre", () => {
    // 1 × 30 m tournée d'un quart de tour autour de son centre (0,5 ; 15) : elle occupe x de -14,5 à 15,5.
    expect(placeACote([pose(0, 0, 1, 30, 90)], [], taille)).toEqual({ posX: -14.5, posY: 16.5 })
    expect(placeACote([], [{ posX: 4, posY: 4, envergure: 6 }], taille)).toEqual({ posX: 8, posY: 1 })
  })

  it("lit une planche jamais posée comme le plan la montre, dans le coin", () => {
    expect(placeACote([{ posX: null, posY: null, largeur: null, longueur: null }], [], taille)).toEqual({ posX: 1.8, posY: 0 })
  })
})
