import { describe, expect, it } from 'vitest'
import { compterDescendance } from './descendance'

describe('descendance d’une mère', () => {
  const chevrette = { dateNaissance: '2025-11-21T00:00:00.000Z', ficheNaissance: null }

  it('ajoute une fiche née d’une autre naissance aux petits de la nouvelle portée', () => {
    expect(compterDescendance([chevrette], [{ id: 7, date: '2026-12-07T00:00:00.000Z', nombreVivants: 2 }])).toBe(3)
    expect(compterDescendance([chevrette], [{ id: 7, date: '2026-12-07T00:00:00.000Z', nombreVivants: 1 }])).toBe(2)
  })

  it('ne compte pas deux fois les fiches créées depuis la portée', () => {
    const portee = { id: 7, date: '2026-12-07T00:00:00.000Z', nombreVivants: 2 }
    const fiches = [
      { dateNaissance: '2026-12-07T00:00:00.000Z', ficheNaissance: { naissanceId: 7 } },
      { dateNaissance: '2026-12-07T00:00:00.000Z', ficheNaissance: { naissanceId: 7 } },
    ]
    expect(compterDescendance(fiches, [portee])).toBe(2)
    expect(compterDescendance([...fiches, chevrette], [portee])).toBe(3)
  })

  it('rattache à sa portée une fiche saisie à la main le jour de la mise bas', () => {
    const portee = { id: 7, date: '2026-12-07T00:00:00.000Z', nombreVivants: 2 }
    const saisie = { dateNaissance: '2026-12-07T00:00:00.000Z', ficheNaissance: null }
    expect(compterDescendance([saisie], [portee])).toBe(2)
    // Plus de fiches du jour que de vivants déclarés : chaque fiche compte.
    expect(compterDescendance([saisie, saisie, saisie], [portee])).toBe(3)
  })

  it('compare les jours civils de Paris, pas les jours UTC', () => {
    // Mise bas notée le 7 décembre à 0 h 30 à Paris (23 h 30 UTC la veille).
    const portee = { id: 7, date: '2026-12-06T23:30:00.000Z', nombreVivants: 1 }
    expect(compterDescendance([{ dateNaissance: '2026-12-07T00:00:00.000Z', ficheNaissance: null }], [portee])).toBe(1)
  })

  it('compte les fiches seules et les portées seules', () => {
    expect(compterDescendance([chevrette, { dateNaissance: null }], [])).toBe(2)
    expect(compterDescendance([], [{ id: 1, date: '2026-01-02', nombreVivants: 3 }])).toBe(3)
    expect(compterDescendance([], [])).toBe(0)
  })
})
