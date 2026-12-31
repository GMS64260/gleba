import { describe, expect, it } from 'vitest'
import { disponibleDepuis, soldeMinimalDepuis } from './solde-date'

// Une sortie est positive au journal, un retour négatif ; `stockCourant` est le reste d'aujourd'hui.
const m = (quantite: number, date: string) => ({ quantite, date: new Date(`${date}T12:00:00Z`) })

describe('disponibleDepuis : le solde d’un lot à la date du bon', () => {
  it('sans mouvement postérieur, c’est le reste d’aujourd’hui', () => {
    expect(disponibleDepuis(6, [], '2026-09-24')).toBe(6)
    expect(disponibleDepuis(6, [m(4, '2026-09-10')], '2026-09-24')).toBe(6)
  })

  // Revue du 2026-12-31 : 6 kg livrés le 20 septembre, rendus le 31 décembre ;
  // un second bon daté du 24 septembre repartait avec les mêmes 6 kg.
  it('refuse le stock qu’un retour postérieur a rendu', () => {
    const journal = [m(6, '2026-09-20'), m(-6, '2026-12-31')]
    expect(disponibleDepuis(6, journal, '2026-09-24')).toBe(0)
    expect(disponibleDepuis(6, journal, '2026-12-31')).toBe(6)
    // Même avant la première sortie : le lot passerait sous zéro du 20 septembre au 31 décembre.
    expect(disponibleDepuis(6, journal, '2026-09-19')).toBe(0)
  })

  it('prend le plus petit solde entre la date du bon et aujourd’hui', () => {
    // 10 au départ ; 4 sortis le 1er octobre, 5 sortis le 1er novembre, 5 rendus le 1er décembre : reste 6.
    const journal = [m(4, '2026-10-01'), m(5, '2026-11-01'), m(-5, '2026-12-01')]
    expect(disponibleDepuis(6, journal, '2026-09-15')).toBe(1)
    expect(disponibleDepuis(6, journal, '2026-10-15')).toBe(1)
    expect(disponibleDepuis(6, journal, '2026-11-15')).toBe(1)
    expect(disponibleDepuis(6, journal, '2026-12-01')).toBe(6)
  })

  it('compte ensemble les mouvements d’un même jour', () => {
    expect(disponibleDepuis(6, [m(6, '2026-10-01'), m(-6, '2026-10-01')], '2026-09-24')).toBe(6)
  })

  it('une sortie postérieure ne retire rien au passé', () => {
    // 10 au départ, 4 sortis le 1er décembre : reste 6. Au 24 septembre, on ne peut pas livrer plus que 6 sans passer sous zéro en décembre.
    expect(disponibleDepuis(6, [m(4, '2026-12-01')], '2026-09-24')).toBe(6)
  })
})

describe('soldeMinimalDepuis : le jour où le lot manquerait', () => {
  it('nomme le premier jour du plus petit solde, pas celui du bon', () => {
    // 10 au départ ; 4 sortis le 1er octobre, 5 le 1er novembre, 5 rendus le 1er décembre : reste 6.
    const journal = [m(4, '2026-10-01'), m(5, '2026-11-01'), m(-5, '2026-12-01')]
    expect(soldeMinimalDepuis(6, journal, '2026-09-15')).toEqual({ quantite: 1, jour: '2026-11-01' })
  })

  it('un retour daté du jour de la livraison rend le stock à ce jour-là', () => {
    // Bon saisi par erreur le 20 septembre, retour noté à sa date réelle : le bon se refait au 20.
    expect(soldeMinimalDepuis(6, [m(6, '2026-09-20'), m(-6, '2026-09-20')], '2026-09-20')).toEqual({ quantite: 6, jour: '2026-09-20' })
  })
})
