import { describe, expect, it } from 'vitest'
import { effectifAu, jourEffectifNegatif } from '../mouvements-lot'

const m = (type: string, quantite: number, jour: string) => ({ type, quantite, date: new Date(`${jour}T00:00:00Z`) })

describe('effectifAu : l’effectif d’un lot un jour donné', () => {
  // Revue du 2026-12-31 : 20 arbres en septembre, 5 perdus en octobre ; la
  // récolte de septembre se voyait refuser 20 arbres « pour un lot de 15 ».
  it('rend les arbres perdus après le jour demandé', () => {
    const mouvements = [m('perte', 5, '2026-10-12')]
    expect(effectifAu(15, mouvements, '2026-09-20')).toBe(20)
    expect(effectifAu(15, mouvements, '2026-10-13')).toBe(15)
  })

  it('le jour même d’une perte, garde l’effectif d’avant elle', () => {
    expect(effectifAu(15, [m('perte', 5, '2026-10-12')], '2026-10-12')).toBe(20)
  })

  it('ne compte pas les plants ajoutés après le jour demandé', () => {
    const mouvements = [m('ajout', 15, '2026-10-10')]
    expect(effectifAu(20, mouvements, '2026-09-25')).toBe(5)
    expect(effectifAu(20, mouvements, '2026-10-10')).toBe(20)
  })

  it('tient une correction pour vraie dès le départ, dans les deux sens', () => {
    expect(effectifAu(22, [m('correction', 2, '2026-11-01')], '2026-09-20')).toBe(22)
    expect(effectifAu(18, [m('correction', -2, '2026-11-01')], '2026-09-20')).toBe(18)
    // Lot saisi à 200 par faute de frappe, corrigé à 20 : il n'a jamais compté 200 arbres.
    expect(effectifAu(20, [m('correction', -180, '2026-12-31')], '2026-09-20')).toBe(20)
    // Une perte datée entre-temps garde sa date.
    expect(effectifAu(13, [m('perte', 5, '2026-10-12'), m('correction', -2, '2026-11-01')], '2026-09-20')).toBe(18)
  })

  it('compte à sa date la correction qui redonne des arbres à un lot vidé', () => {
    const mouvements = [m('perte', 20, '2026-10-01'), m('correction', 20, '2026-11-15')]
    expect(effectifAu(20, mouvements, '2026-09-15')).toBe(20)
    expect(effectifAu(20, mouvements, '2026-10-20')).toBe(0)
    expect(effectifAu(20, mouvements, '2026-11-20')).toBe(20)
  })

  it('sans jour, rend le solde ; jamais sous zéro', () => {
    expect(effectifAu(15, [m('perte', 5, '2026-10-12')], null)).toBe(15)
    expect(effectifAu(3, [m('ajout', 10, '2026-10-10')], '2026-09-01')).toBe(0)
  })
})

describe('jourEffectifNegatif : une perte antidatée ne prend pas des arbres arrivés après elle', () => {
  // 5 arbres, 15 ajoutés le 10 octobre, perte de 12 le 25 septembre : 8 à la fin, −7 en septembre.
  it('nomme le premier jour où le solde passerait sous zéro', () => {
    expect(jourEffectifNegatif(5, [m('ajout', 15, '2026-10-10'), m('perte', 12, '2026-09-25')])).toBe('2026-09-25')
  })

  it('accepte la même perte une fois les plants arrivés', () => {
    expect(jourEffectifNegatif(5, [m('ajout', 15, '2026-10-10'), m('perte', 12, '2026-10-11')])).toBeNull()
  })

  it('le même jour, compte les entrées avant les sorties', () => {
    expect(jourEffectifNegatif(5, [m('perte', 12, '2026-10-10'), m('ajout', 15, '2026-10-10')])).toBeNull()
  })

  it('une correction positive vaut dès le départ', () => {
    expect(jourEffectifNegatif(5, [m('correction', 10, '2026-12-01'), m('perte', 12, '2026-09-25')])).toBeNull()
  })

  it('ne juge que les jours à partir de la borne donnée', () => {
    const mouvements = [m('perte', 8, '2026-09-01'), m('ajout', 10, '2026-09-15')]
    expect(jourEffectifNegatif(5, mouvements)).toBe('2026-09-01')
    expect(jourEffectifNegatif(5, mouvements, '2026-09-10')).toBeNull()
  })
})
