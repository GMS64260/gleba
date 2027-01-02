/** QA-187 : un champ corrigé ailleurs se signale, un champ non touché ne part pas. */
import { describe, expect, it } from 'vitest'
import { correctionConcurrente, valeursVues } from '../travail-corrige'
import { refusArbreRetire } from '../lot-clos'

const taille = { cout: 12.5, tempsHeures: null, date: '2027-01-01T00:00:00.000Z', datePrevue: null, description: 'Taille de la cour', materiel: [] as string[], notes: null }

describe('correction d’un travail en même temps qu’un autre écran', () => {
  const enBase = { ...taille, date: new Date('2027-01-01T00:00:00Z'), cout: 18.75 }
  it('la durée seule part avec ce qu’elle remplace : le coût corrigé ailleurs ne la concerne pas', () => {
    const corps = { tempsHeures: 1.75 }
    expect(valeursVues(taille, corps)).toEqual({ tempsHeures: null })
    expect(correctionConcurrente({ tempsHeures: null }, corps, enBase)).toBeNull()
  })
  it('le même champ corrigé des deux côtés dit sa valeur du moment', () => {
    const conflit = correctionConcurrente({ cout: 12.5 }, { cout: 10 }, enBase)
    expect(conflit?.actuel).toEqual({ cout: 18.75 })
    expect(conflit?.message).toContain('coût, maintenant 18,75')
  })
  it.each([
    ['un envoi rejoué', { cout: 12.5 }, { cout: 18.75 }],
    ['un appelant qui ne dit pas ce qu’il voyait', undefined, { cout: 10 }],
    ['le même jour écrit autrement', { date: '2027-01-01' }, { date: '2027-01-03' }],
    ['vide et absent', { notes: '' }, { notes: 'À revoir' }],
  ])('%s n’est pas un conflit', (_nom, vu, corps) => {
    expect(correctionConcurrente(vu, corps, enBase)).toBeNull()
  })
  it('vidé, daté ou renoté ailleurs : chaque champ se dit dans ses mots', () => {
    const conflit = correctionConcurrente({ date: '2027-01-01', produit: 'Soufre', notes: 'a' }, { date: '2027-01-05', produit: 'Cuivre', notes: 'b' }, { date: new Date('2027-01-03T00:00:00Z'), produit: null, notes: 'c' })
    expect(conflit?.message).toContain('date, maintenant 03/01/2027 ; produit, maintenant vide ; notes.')
  })
})

describe('travail noté fait, ou remis à faire, sur un autre écran', () => {
  const corps = { date: '2027-01-08', datePrevue: '2027-01-08' }
  it('la nouvelle date prévue ne redate pas un travail fait, même à un jour passé', () => {
    const prevu = { ...taille, fait: false, datePrevue: '2027-01-01T00:00:00.000Z' }
    const vu = valeursVues(prevu, corps)
    expect(vu).toEqual({ date: taille.date, datePrevue: taille.date, fait: false })
    const conflit = correctionConcurrente(vu, corps, { ...prevu, fait: true, date: new Date('2027-01-03T00:00:00Z') })
    expect(conflit?.actuel).toEqual({ fait: true })
    expect(conflit?.message).toContain('a été noté fait le 03/01/2027')
    expect(correctionConcurrente({ ...vu, fait: true }, corps, { ...prevu, fait: false })?.message).toContain('a été remis à faire')
  })
  it('sans date dans la correction, ou en cochant, l’état ne se compare pas', () => {
    expect(valeursVues({ ...taille, fait: false }, { cout: 3 })).toEqual({ cout: 12.5 })
    expect(correctionConcurrente({ fait: false, cout: 12.5 }, { cout: 3 }, { ...taille, fait: true })).toBeNull()
    expect(correctionConcurrente({ fait: false, date: taille.date }, { fait: true, date: '2027-01-08' }, { ...taille, fait: true })).toBeNull()
  })
})

describe('arbre retiré (QA-188)', () => {
  const poirier = { nom: 'Poirier de la cour', etat: 'mort', dateSuppression: new Date('2027-01-01T00:00:00Z') }
  it('après le retrait, rien ne se note ; jusqu’à ce jour-là, tout', () => {
    expect(refusArbreRetire(poirier, '2027-01-02', true)).toContain('a été retiré le 01/01/2027')
    expect(refusArbreRetire(poirier, '2027-01-01', true)).toBeNull()
    expect(refusArbreRetire(poirier, '2026-12-20')).toBeNull()
  })
  it('noté mort sans date : seul le travail du programme est refusé', () => {
    const sansDate = { ...poirier, dateSuppression: null }
    expect(refusArbreRetire(sansDate, '2027-01-02', true)).toContain('est classé mort')
    expect(refusArbreRetire(sansDate, '2027-01-02')).toBeNull()
    expect(refusArbreRetire({ nom: 'Pommier', etat: null }, '2027-01-02', true)).toBeNull()
    expect(refusArbreRetire(null, '2027-01-02', true)).toBeNull()
  })
})
