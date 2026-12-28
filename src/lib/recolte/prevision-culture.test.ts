import { describe, expect, it } from 'vitest'
import { dateDuReste, resteARecolter, surfaceOccupeeCulture, surfacePrevisionCulture, type OccupantPlanche } from './prevision-culture'

const planche = { surface: 10, largeur: 1, longueur: 10 }
const d = (jour: string) => new Date(`${jour}T12:00:00`)
const c = (id: number, o: Partial<OccupantPlanche> = {}): OccupantPlanche & { planche: typeof planche } =>
  ({ id, plancheId: 'p1', longueur: null, annee: 2026, dateSemis: d('2026-04-01'), datePlantation: null, dateRecolte: d('2026-06-15'), finRecolte: null, terminee: null, planche, ...o })

describe('reste à récolter', () => {
  it('retire le réalisé de la même unité, jamais sous zéro', () => {
    expect(resteARecolter({ quantite: 20, unite: 'kg' }, [{ quantite: 1, unite: 'kg' }])).toBe(19)
    expect(resteARecolter({ quantite: 20, unite: 'kg' }, [{ quantite: 1, unite: null }, { quantite: 4, unite: 'kg' }])).toBe(15)
    expect(resteARecolter({ quantite: 20, unite: 'kg' }, [{ quantite: 25, unite: 'kg' }])).toBe(0)
    expect(resteARecolter({ quantite: 20, unite: 'kg' }, [{ quantite: 30, unite: 'tige' }])).toBe(20)
  })
  it('range le reste aujourd’hui tant que la fenêtre est ouverte, et n’attend plus rien ensuite', () => {
    const fenetre = { dateRecolte: d('2026-06-01'), finRecolte: d('2026-08-31') }
    expect(dateDuReste(fenetre, d('2026-05-20'))).toEqual(d('2026-06-01'))
    expect(dateDuReste(fenetre, d('2026-07-15'))).toEqual(d('2026-07-15'))
    expect(dateDuReste(fenetre, new Date('2026-08-31T23:00:00'))).not.toBeNull()
    expect(dateDuReste(fenetre, d('2026-09-01'))).toBeNull()
    expect(dateDuReste({ dateRecolte: d('2026-06-01'), finRecolte: null }, d('2026-06-10'))).toBeNull()
    expect(dateDuReste({ dateRecolte: null, finRecolte: null }, d('2026-07-15'))).toBeNull()
  })
})

describe('relais et surface occupée (revue du 2026-12-28)', () => {
  // Radis arrachés le 17 juin, haricots plantés le 15 : deux jours ensemble.
  const radis = c(1, { dateSemis: d('2026-04-01'), dateRecolte: d('2026-06-17') })
  const haricot = c(2, { dateSemis: d('2026-06-15'), dateRecolte: d('2026-09-15') })
  it('deux jours de relais ne coupent pas la planche en deux', () => {
    for (const x of [radis, haricot]) {
      expect(surfacePrevisionCulture(x, [radis, haricot])).toBe(10)
      expect(surfaceOccupeeCulture(x, [radis, haricot])).toBe(10)
    }
  })
  it('un vrai partage compte le temps qu’il dure', () => {
    const longue = c(1, { dateSemis: d('2026-04-01'), dateRecolte: d('2026-09-28') })
    const courte = c(2, { dateSemis: d('2026-07-01'), dateRecolte: d('2026-09-28') })
    // 91 jours seule, 89 jours à deux : 7,5 m² en moyenne ; la prévision garde le moment le plus chargé.
    expect(surfaceOccupeeCulture(longue, [longue, courte])).toBeCloseTo(7.53, 1)
    expect(surfaceOccupeeCulture(courte, [longue, courte])).toBe(5)
    expect(surfacePrevisionCulture(longue, [longue, courte])).toBe(5)
  })
  it('une culture très courte au milieu d’une longue partage bien la planche', () => {
    const tomate = c(1, { dateSemis: d('2026-04-01'), dateRecolte: d('2026-09-28') })
    const cresson = c(2, { dateSemis: d('2026-05-01'), dateRecolte: d('2026-05-15') })
    expect(surfaceOccupeeCulture(cresson, [tomate, cresson])).toBe(5)
    expect(surfaceOccupeeCulture(tomate, [tomate, cresson])).toBeGreaterThan(9.5)
  })
})

describe('surface d’une culture sur une planche partagée', () => {
  it('partage la planche entre deux cultures simultanées sans longueur', () => {
    const a = c(1), b = c(2)
    expect(surfacePrevisionCulture(a, [a, b])).toBe(5)
    expect(surfacePrevisionCulture(b, [a, b])).toBe(5)
  })
  it('laisse la planche entière à des cultures successives', () => {
    const a = c(1), b = c(2, { dateSemis: null, datePlantation: d('2026-06-15'), dateRecolte: d('2026-09-01') })
    expect(surfacePrevisionCulture(a, [a, b])).toBe(10)
    expect(surfacePrevisionCulture(b, [a, b])).toBe(10)
  })
  it('retire d’abord la culture à longueur propre, qui garde la sienne', () => {
    const a = c(1, { longueur: 4 }), b = c(2)
    expect(surfacePrevisionCulture(a, [a, b])).toBe(4)
    expect(surfacePrevisionCulture(b, [a, b])).toBe(6)
  })
  it('compte le moment le plus chargé, pas toutes les voisines croisées', () => {
    const a = c(1, { dateSemis: d('2026-03-01'), dateRecolte: d('2026-05-31') })
    const b = c(2, { dateSemis: d('2026-04-01'), dateRecolte: d('2026-08-31') })
    const troisieme = c(3, { dateSemis: d('2026-06-01'), dateRecolte: d('2026-08-31') })
    for (const x of [a, b, troisieme]) expect(surfacePrevisionCulture(x, [a, b, troisieme])).toBe(5)
  })
  it('donne la planche entière à celle qui succède à deux cultures simultanées', () => {
    const a = c(1), b = c(2), suivante = c(3, { dateSemis: d('2026-07-01'), dateRecolte: d('2026-09-30') })
    expect(surfacePrevisionCulture(suivante, [a, b, suivante])).toBe(10)
    expect(surfacePrevisionCulture(a, [a, b, suivante])).toBe(5)
  })
  it('reste prudente sans dates, mais ignore une voisine terminée sans dates', () => {
    const sansDates = { dateSemis: null, datePlantation: null, dateRecolte: null, finRecolte: null }
    const a = c(1, sansDates), b = c(2, sansDates), close = c(3, { ...sansDates, terminee: 'x' })
    expect(surfacePrevisionCulture(a, [a, b])).toBe(5)
    expect(surfacePrevisionCulture(a, [a, close])).toBe(10)
  })
  it('ne laisse pas une vieille culture sans dates, jamais terminée, réduire les années suivantes', () => {
    const vieille = c(9, { annee: 2024, dateSemis: d('2024-04-01'), dateRecolte: null, finRecolte: null })
    const a = c(1), sansFenetre = c(2, { dateRecolte: null, finRecolte: null, dateSemis: null })
    expect(surfacePrevisionCulture(a, [vieille, a])).toBe(10)
    expect(surfacePrevisionCulture(sansFenetre, [vieille, c(8, { annee: 2025 }), sansFenetre])).toBe(10)
  })
  it('ne descend pas sous zéro quand une longueur propre dépasse la planche', () => {
    const a = c(1, { longueur: 12 }), b = c(2)
    expect(surfacePrevisionCulture(b, [a, b])).toBe(0)
  })
  it('seule sur sa planche, garde la surface habituelle', () => {
    const a = c(1)
    expect(surfacePrevisionCulture(a, [a])).toBe(10)
    expect(surfacePrevisionCulture(a, [])).toBe(10)
  })
})
