import { describe, expect, it } from 'vitest'

import { affectationSchema, grouperARattacher, partagerMontant, partsDeProduction, produitDe, rattacherParProduction, type LigneElevage, type Production } from './marge-atelier'

const prod = (jour: number, especeId: string | null, quantite: number, lotId: number | null = null): Production => ({ jour, especeId, lotId, quantite })
const rien = { oeufs: [], lait: [], fromage: [], ruche: [], viande: [] }

describe('d’où vient une recette de l’élevage', () => {
  it('revient à la seule espèce qui en produit, et à son lot s’il est seul', () => {
    const r = rattacherParProduction('oeufs', 100, { ...rien, oeufs: [prod(90, 'poule', 30, 4), prod(95, 'poule', 20, 4)] })
    expect(r).toMatchObject({ lien: 'deduit', parts: [{ especeId: 'poule', lotId: 4, part: 100 }] })
    expect(partsDeProduction([prod(1, 'poule', 5, 4), prod(2, 'poule', 5, 5)])).toEqual([{ especeId: 'poule', lotId: null, part: 100 }])
  })

  it('propose un partage au prorata quand deux espèces en produisent', () => {
    const r = rattacherParProduction('oeufs', 100, { ...rien, oeufs: [prod(90, 'poule', 300), prod(95, 'cane', 100), prod(101, 'oie', 900)] })
    expect(r).toMatchObject({ lien: 'propose', parts: [{ especeId: 'poule', part: 75 }, { especeId: 'cane', part: 25 }] })
  })

  it('ne déduit rien d’une production sans animal, ni d’un produit transformé sans nom', () => {
    expect(rattacherParProduction('oeufs', 100, { ...rien, oeufs: [prod(90, 'poule', 30), prod(91, null, 5)] }).lien).toBe('propose')
    expect(rattacherParProduction('transformations', 100, { ...rien, fromage: [prod(90, 'chevre', 30)] }).lien).toBe('propose')
    expect(rattacherParProduction('fromage', 100, { ...rien, fromage: [prod(90, 'chevre', 30)] }).lien).toBe('deduit')
  })

  it('propose d’après une autre période, et dit quand rien n’est noté', () => {
    expect(rattacherParProduction('oeufs', 500, { ...rien, oeufs: [prod(90, 'poule', 30)] })).toMatchObject({ lien: 'propose', parts: [{ especeId: 'poule' }] })
    expect(rattacherParProduction('miel', 500, rien)).toMatchObject({ lien: 'inconnu', parts: [] })
    expect(rattacherParProduction('service', 500, rien).lien).toBe('inconnu')
    expect(produitDe('constructor')).toBeNull()
  })
})

describe('partage d’un montant', () => {
  it('rend toujours le montant, au centime, avoir compris', () => {
    const tiers = [33.33, 33.33, 33.34].map((part, i) => ({ especeId: `e${i}`, lotId: null, part }))
    for (const montant of [100, 0.05, -19.99, 1234.57]) expect(Math.round(partagerMontant(montant, tiers).reduce((s, p) => s + p.montant, 0) * 100)).toBe(Math.round(montant * 100))
    expect(partagerMontant(1001, tiers, 0).map((p) => p.montant)).toEqual([334, 333, 334])
    expect(partagerMontant(10, [])).toEqual([])
  })
})

it('réunit les lignes d’une même proposition, malgré des prorata qui bougent', () => {
  const ligne = (cle: string, montant: number, part: number, canal = 'Boutique'): LigneElevage => ({ cle, sens: 'recette', jour: '2026-05-01', libelle: 'Œufs', canal, famille: 'Œufs', montant, valide: null, rattachement: { lien: 'propose', raison: 'Au prorata', parts: [{ especeId: 'poule', lotId: null, part }, { especeId: 'cane', lotId: null, part: 100 - part }] } })
  const compte: LigneElevage = { ...ligne('d', 5, 50), rattachement: { lien: 'deduit', raison: '', parts: [{ especeId: 'poule', lotId: null, part: 100 }] } }
  // Une vente et son avoir ont la même clé : deux lignes, un seul choix.
  expect(grouperARattacher([ligne('a', 10.1, 60), ligne('b', 5.2, 70, 'Marché'), ligne('a', -2, 60), compte])).toMatchObject([{ nb: 3, montant: 13.3, canaux: ['Boutique', 'Marché'], cles: ['a', 'b'] }])
})

it('montre pour un groupe la somme de ses lignes, pas les parts de la première', () => {
  const ligne = (cle: string, montant: number, part: number): LigneElevage => ({ cle, sens: 'recette', jour: '2026-05-01', libelle: 'Œufs', canal: 'Boutique', famille: 'Œufs', montant, valide: null, rattachement: { lien: 'propose', raison: 'Au prorata', parts: [{ especeId: 'poule', lotId: null, part }, { especeId: 'cane', lotId: null, part: 100 - part }] } })
  expect(grouperARattacher([ligne('mars', 100, 90), ligne('septembre', 100, 40)])[0].rattachement.parts).toEqual([{ especeId: 'poule', lotId: null, part: 65 }, { especeId: 'cane', lotId: null, part: 35 }])
})

it('refuse des parts qui ne font pas 100 % ou qui se répètent', () => {
  const lire = (parts: unknown) => affectationSchema.safeParse({ annee: 2026, cles: ['vente:1'], parts }).success
  expect([lire(undefined), lire(null), lire([{ especeId: 'poule', lotId: null, part: 100 }]), lire([{ especeId: null, lotId: null, part: 100 }])]).toEqual([true, true, true, true])
  expect([lire([]), lire([{ especeId: 'poule', lotId: null, part: 90 }]), lire([{ especeId: 'poule', lotId: null, part: 50 }, { especeId: 'poule', lotId: null, part: 50 }])]).toEqual([false, false, false])
})
