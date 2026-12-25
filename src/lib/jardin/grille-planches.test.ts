import { describe, expect, it } from 'vitest'
import { grilleDansLePlan, placerPlanches, positionsEnGrille } from './grille-planches'

describe('positionsEnGrille (D236)', () => {
  it('ne superpose pas des planches de tailles différentes', () => {
    const planches = [{ largeur: 4, longueur: 8 }, { largeur: 1, longueur: 2 }, { largeur: 1.2, longueur: 10 }]
    const positions = positionsEnGrille(planches)
    expect(positions).toEqual([{ posX: 0, posY: 0 }, { posX: 4.5, posY: 0 }, { posX: 0, posY: 8.5 }])
    // Aucune paire ne se recouvre.
    const boites = planches.map((p, i) => ({ ...positions[i], l: p.largeur, h: p.longueur }))
    for (let a = 0; a < boites.length; a++) for (let b = a + 1; b < boites.length; b++) {
      const A = boites[a], B = boites[b]
      const separees = A.posX + A.l <= B.posX || B.posX + B.l <= A.posX || A.posY + A.h <= B.posY || B.posY + B.h <= A.posY
      expect(separees).toBe(true)
    }
  })

  it('compte une planche tournée pour son emprise réelle', () => {
    // 4 × 8 m tournée de 90° : elle occupe 8 m de large et 4 m de haut autour de son centre.
    const positions = positionsEnGrille([{ largeur: 4, longueur: 8, rotation2D: 90 }, { largeur: 1, longueur: 2 }])
    // Emprise de la première : de x = 0 à 8 (coin non tourné décalé de +2), de y = 0 à 4 (décalé de −2).
    expect(positions[0]).toEqual({ posX: 2, posY: -2 })
    expect(positions[1]).toEqual({ posX: 8.5, posY: 0 })
  })

  it('garde le pas par défaut pour une planche sans dimensions', () => {
    expect(positionsEnGrille([{}, {}])).toEqual([{ posX: 0, posY: 0 }, { posX: 1.3, posY: 0 }])
  })
})

describe('grilleDansLePlan (D258)', () => {
  it('refuse une grille dont une planche partirait au-delà des 100 m du plan', () => {
    const positions = positionsEnGrille([{ largeur: 4, longueur: 8 }, { largeur: 1, longueur: 99.6 }, { largeur: 2, longueur: 3 }])
    expect(positions[2].posY).toBeCloseTo(100.1)
    expect(grilleDansLePlan(positions)).toBe(false)
  })

  it('accepte une grille ordinaire', () => {
    expect(grilleDansLePlan(positionsEnGrille([{ largeur: 4, longueur: 8 }, { largeur: 1, longueur: 2 }]))).toBe(true)
  })
})

describe("placement à l'ouverture du plan et de l'accueil", () => {
  it("conserve l'existant et place les coordonnées incomplètes sous la planche tournée, sans mutation", () => {
    const posee = { posX: 3, posY: 4, largeur: 6, longueur: 2, rotation2D: 90 }
    const aPlacer = { posX: null, posY: 8, largeur: 1, longueur: 10 }
    const { planches, placements } = placerPlanches([aPlacer, posee])
    expect(planches[0]).toEqual(posee)
    expect(placements).toEqual([{ ...aPlacer, posX: 0, posY: 8.5 }])
    expect(aPlacer.posX).toBeNull()
  })

  it("utilise le côté libre quand une planche est déjà au bord du plan", () => {
    const posee = { posX: 0, posY: 94, largeur: 1, longueur: 10 }
    const { placements } = placerPlanches([posee, { ...posee, posY: null }])
    expect(placements[0].posX).toBe(1.5)
    expect(grilleDansLePlan(placements)).toBe(true)
  })

  it("insère la grille entière avant les rangs du bord quand le bas et la droite sont occupés", () => {
    const rang = { posX: null, posY: null, largeur: 0.8, longueur: 10 }
    const bas = { ...rang, posX: 0, posY: 100 }
    const droite = { ...rang, posX: 100, posY: 0 }
    const { planches, placements } = placerPlanches([bas, droite, rang, rang])
    expect(planches.slice(0, 2)).toEqual([bas, droite])
    expect(placements).toEqual([
      { ...rang, posX: 0, posY: 89.5 },
      { ...rang, posX: 1.3, posY: 89.5 },
    ])
  })

  it("tient compte des rotations et cherche une bande verticale si aucune rangée ne tient", () => {
    const posees = [-100, -50, 0, 50, 100].map(posY => ({ posX: 100, posY, largeur: 1, longueur: 50 }))
    const tournee = { posX: null, posY: null, largeur: 2, longueur: 8, rotation2D: 90 }
    const { placements } = placerPlanches([...posees, tournee])
    // Le bord droit après rotation est à posX + 5 m.
    expect(placements[0].posX + 5).toBeCloseTo(99.5)
    expect(grilleDansLePlan(placements)).toBe(true)
  })

  it("ne superpose pas les rangs de 10 m d'une grande ferme", () => {
    const { placements } = placerPlanches(Array.from({ length: 120 }, () =>
      ({ posX: null, posY: null, largeur: 0.8, longueur: 10 })))
    expect(grilleDansLePlan(placements)).toBe(true)
    const chevauchement = placements.some((p, i) => placements.slice(i + 1).some(q =>
      Math.abs(p.posX - q.posX) < 0.8 && Math.abs(p.posY - q.posY) < 10))
    expect(chevauchement).toBe(false)
  })
})
