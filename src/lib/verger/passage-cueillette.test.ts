import { describe, expect, it } from 'vitest'
import { verdictDar, type DarResolu } from '@/lib/phyto/delai-avant-recolte'
import type { TraitementJuge } from './dar'
import { lireTraitement, resumer } from './passage-cueillette'

const jour = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime()
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const calendrier = { ajouterJours: (t: number, n: number) => t + n * 864e5, formater: iso, iso }
const traitement = (date: string, dar: DarResolu, passage: string, plus: Partial<TraitementJuge> = {}): TraitementJuge => {
  const nature = plus.nature ?? 'amm'
  return {
    source: 'operation', date: new Date(jour(date)), produit: 'Soufre', dar, nature, effectifConcerne: null,
    verdict: verdictDar({ jourTraitement: jour(date), jourRecolte: jour(passage), dar, produit: 'Soufre', nature }, calendrier), ...plus,
  }
}
const connu = (jours: number): DarResolu => ({ etat: 'connu', jours, source: 'saisi' })
const lire = (t: TraitementJuge, lot: number | null = null) => lireTraitement(t, lot)

describe('ce qu’un traitement oppose à la cueillette', () => {
  it('donne le premier jour libre, puis se tait', () => {
    expect(lire(traitement('2027-01-03', connu(14), '2027-01-16'))).toMatchObject({ etat: 'laisser', des: '2027-01-17', nom: 'Soufre, le 3 janvier', explication: 'Délai de 14 jours, terminé le 17 janvier.', puisVerifier: false })
    expect(lire(traitement('2027-01-03', connu(14), '2027-01-17'))).toBeNull()
  })
  it('un délai inconnu bloque trois jours, reste à vérifier ensuite, jamais libre', () => {
    const inconnu: DarResolu = { etat: 'inconnu', indicatifJours: 21 }
    expect(lire(traitement('2027-01-01', inconnu, '2027-01-02'))).toMatchObject({ etat: 'laisser', des: '2027-01-04', nom: 'Soufre, le 1er janvier', puisVerifier: true, explication: 'Délai non renseigné : 3 jours au moins. À partir du 4 janvier, vérifiez l’étiquette. Le catalogue indique 21 jours, sans garantie.' })
    expect(lire(traitement('2027-01-01', { etat: 'inconnu' }, '2027-01-10'))).toMatchObject({ etat: 'verifier', des: null, explication: expect.stringContaining('lisez l’étiquette') })
  })
  it('un délai très court se vérifie sur l’étiquette ; celui d’un geste se rappelle', () => {
    expect(lire(traitement('2027-01-10', connu(1), '2027-01-11'))).toMatchObject({ etat: 'verifier', explication: expect.stringContaining('1 jour, plus court') })
    expect(lire(traitement('2027-01-10', connu(5), '2027-01-11', { nature: 'sans_produit', produit: null }))).toMatchObject({ etat: 'verifier', nom: 'Traitement sans produit nommé, le 10 janvier', explication: 'Délai de 5 jours, terminé le 15 janvier.' })
  })
  it('un traitement fait sur une partie du lot le dit, et fait attendre tout le lot', () => {
    const partiel = traitement('2027-01-10', connu(7), '2027-01-11', { effectifConcerne: 12 })
    expect(lire(partiel, 40)).toMatchObject({ etat: 'laisser', portee: 'Traité sur 12 arbres sur 40, sans dire lesquels : laissez tout le lot.' })
    expect(lire({ ...partiel, dansSonLot: true })).toMatchObject({ portee: 'Traité sur 12 arbres de son ancien lot, sans dire lesquels.' })
    expect(lire(partiel, 12)).toMatchObject({ portee: null })
  })
})

// Recette du 2026-12-27 : deux traitements du même lot, fins de délai au 14 et au 17 janvier.
it('garde la date la plus contraignante et montre les deux traitements', () => {
  const lus = (passage: string) => resumer([traitement('2027-01-07', connu(7), passage), traitement('2027-01-03', connu(14), passage)].flatMap((t) => lire(t) ?? []))
  expect(lus('2027-01-10')).toMatchObject({ etat: 'laisser', des: '2027-01-17', traitements: [{ des: '2027-01-17' }, { des: '2027-01-14' }] })
  expect(lus('2027-01-15')).toMatchObject({ etat: 'laisser', des: '2027-01-17', traitements: [{ des: '2027-01-17' }] })
  expect(lus('2027-01-17')).toEqual({ etat: 'sans_delai', des: null, puisVerifier: false, traitements: [] })
})

// Revue du 2026-12-28.
describe('l’inconnu ne devient jamais libre', () => {
  const inconnu: DarResolu = { etat: 'inconnu' }
  it('un délai connu puis une étiquette à lire : la date ne promet pas la cueillette', () => {
    const lus = [traitement('2027-01-10', inconnu, '2027-01-11'), traitement('2027-01-08', connu(7), '2027-01-11')].map((t) => lire(t)!)
    expect(resumer(lus)).toMatchObject({ etat: 'laisser', des: '2027-01-15', puisVerifier: true })
    expect(resumer(lus.slice(1))).toMatchObject({ des: '2027-01-15', puisVerifier: false })
  })
  it('appliqué sur la parcelle depuis un autre arbre : à vérifier, sans date', () => {
    expect(lire(traitement('2027-01-03', connu(21), '2027-01-10', { voisin: { nom: 'Reinette 1', surfaceHa: 0.5 } }))).toMatchObject({
      etat: 'verifier', des: null, explication: 'Noté sur « Reinette 1 », appliqué sur 0,5 ha de cette parcelle : vérifiez si ces arbres l’ont reçu. Délai de 21 jours, terminé le 24 janvier.',
    })
    expect(lire(traitement('2027-01-03', connu(2), '2027-01-10', { voisin: { nom: null, surfaceHa: null } }))).toBeNull()
  })
  it('un geste écrit en toutes lettres, sans produit, se vérifie', () => {
    const geste = traitement('2027-01-10', inconnu, '2027-01-11', { nature: 'sans_produit', produit: null })
    expect(lire(geste)).toBeNull()
    expect(lire({ ...geste, gesteAPreciser: 'Pulvérisation de soufre' })).toMatchObject({ etat: 'verifier', nom: '« Pulvérisation de soufre », le 10 janvier' })
  })
})
