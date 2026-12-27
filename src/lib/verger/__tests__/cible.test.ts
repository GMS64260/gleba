import { describe, expect, it } from 'vitest'
import { cibleDe, cleCible, lireEffectifConcerne, lireRefCible, lireValeurCible, valeurCible } from '../cible'
import { lireNoterOuverture, requeteNoterSurLot } from '../noter-sur-lot'
import { corpsNouvelleOperation, dateDeReference, detailsRemplis, echeanceContradictoire, saisieOperationVierge } from '../saisie-operation'

const LOT = { id: 3, nom: 'Rang B', espece: 'Pommier', variete: 'Golden', effectif: 20, parcelleGeo: { nom: 'Verger nord' } }
const SANS_MESURE = { meteo: { temperatureC: null, ventKmh: null, hygrometriePct: null, pluie24h: null, pluie24hMm: null }, materiel: [] }

describe('cible d’un travail ou d’une récolte du verger', () => {
  it('un lot se nomme avec le nombre d’arbres concernés, un arbre par son seul nom', () => {
    expect(cibleDe({ lotArbres: LOT })).toMatchObject({ genre: 'lot', libelle: 'Rang B (20 arbres)', variete: 'Golden', parcelle: 'Verger nord', effectif: 20, href: '/verger?tab=arbres#lot-3' })
    expect(cibleDe({ lotArbres: LOT, effectifConcerne: 1 }).libelle).toBe('Rang B (1 arbre)')
    expect(cibleDe({ arbre: { id: 3, nom: 'Vieux pommier' } })).toMatchObject({ genre: 'arbre', libelle: 'Vieux pommier', effectif: 1, href: '/verger/3' })
  })

  it('l’arbre 3 et le lot 3 ne se confondent jamais', () => {
    const arbre = { arbreId: 3, lotArbresId: null }, lot = { arbreId: null, lotArbresId: 3 }
    expect([cleCible(arbre), cleCible(lot), valeurCible(arbre), valeurCible(lot)]).toEqual(['arbre-3', 'lot-3', '3', 'lot-3'])
    for (const ref of [arbre, lot]) expect(lireValeurCible(valeurCible(ref))).toEqual(ref)
    for (const faux of ['', '0', 'lot-', 'lot-3x', '-3', 'arbre-3']) expect(lireValeurCible(faux)).toBeNull()
  })

  it('une requête nomme un arbre ou un lot, jamais les deux', () => {
    expect(lireRefCible({ arbreId: '12' })).toEqual({ arbreId: 12, lotArbresId: null })
    expect(lireRefCible({ arbreId: null, lotArbresId: 3 })).toEqual({ arbreId: null, lotArbresId: 3 })
    expect(lireRefCible({})).toBeNull()
    expect(() => lireRefCible({ arbreId: 12, lotArbresId: 3 })).toThrow(/pas les deux/)
    expect(() => lireRefCible({ lotArbresId: 'trois' })).toThrow('Lot d’arbres invalide.')
  })

  it('l’effectif concerné va de 1 à l’effectif du lot, tout le lot par défaut', () => {
    expect([lireEffectifConcerne(undefined, 20), lireEffectifConcerne('', 20), lireEffectifConcerne('5', 20)]).toEqual([20, 20, 5])
    for (const faux of [0, 21, 2.5, 'x']) expect(() => lireEffectifConcerne(faux, 20)).toThrow(/de 1 à 20/)
    // Le lot a perdu des arbres depuis : l'effectif noté ce jour-là reste vrai.
    expect([lireEffectifConcerne(20, 17, 20), lireEffectifConcerne(undefined, 17, 20)]).toEqual([20, 20])
    expect(() => lireEffectifConcerne(19, 17, 20)).toThrow(/de 1 à 17/)
  })
})

describe('« Noter une récolte » depuis la carte d’un lot', () => {
  it('l’onglet s’ouvre sur le lot par son identifiant, puis l’URL est rendue propre', () => {
    const requete = requeteNoterSurLot('?tab=arbres&sub=bois&annee=2026', 'productions', 3).toString()
    // Le sous-onglet est nommé : Productions rouvrait sinon le dernier consulté, et le formulaire se perdait.
    expect(requete).toBe('tab=productions&sub=recoltes&annee=2026&noter=lot-3')
    expect(requeteNoterSurLot('?tab=arbres&sub=bois', 'operations', 3).toString()).toBe('tab=operations&noter=lot-3')
    const lu = lireNoterOuverture(`?${requete}`)
    expect([lu.valeur, lu.requete?.toString()]).toEqual(['lot-3', 'tab=productions&sub=recoltes&annee=2026'])
    expect(lireNoterOuverture('?tab=productions')).toEqual({ valeur: null, requete: null })
    expect(lireNoterOuverture('?noter=12').valeur).toBeNull()
  })
})

describe('opération planifiée ou déjà réalisée', () => {
  const greffe = { ...saisieOperationVierge('2026-12-27'), type: 'greffe', datePrevue: '2027-03-10', tempsHeures: '2', operateur: 'Camille' }

  it('planifiée : l’échéance fait foi, et le temps, la météo ou le matériel saisis avant de changer d’avis ne partent pas', () => {
    const mesures = { meteo: { ...SANS_MESURE.meteo, temperatureC: 12 }, materiel: ['Greffoir'] }
    const corps = corpsNouvelleOperation({ ...greffe, mode: 'prevue' }, { arbreId: 12, lotArbresId: null }, 40, mesures)
    expect(corps).toMatchObject({ arbreId: 12, fait: false, date: '2027-03-10', datePrevue: '2027-03-10', cout: 40, notes: 'Opérateur : Camille' })
    for (const champ of ['tempsHeures', 'temperatureC', 'materiel', 'lotArbresId', 'effectifConcerne']) expect(corps).not.toHaveProperty(champ)
    expect(dateDeReference({ ...greffe, mode: 'prevue' })).toBe('2027-03-10')
  })

  it('déjà réalisée : elle garde son ancienne échéance, et une échéance à venir se confirme', () => {
    const corps = corpsNouvelleOperation(greffe, { arbreId: 12, lotArbresId: null }, null, SANS_MESURE)
    expect(corps).toMatchObject({ fait: true, date: '2026-12-27', datePrevue: '2027-03-10', tempsHeures: '2', materiel: [] })
    expect(dateDeReference(greffe)).toBe('2026-12-27')
    expect(echeanceContradictoire(greffe, '2026-12-27')).toBe(true)
    expect(echeanceContradictoire({ ...greffe, datePrevue: '2026-12-27' }, '2026-12-27')).toBe(false)
    expect(echeanceContradictoire({ ...greffe, datePrevue: '' }, '2026-12-27')).toBe(false)
    expect(echeanceContradictoire({ ...greffe, mode: 'prevue' }, '2026-12-27')).toBe(false)
  })

  it('sur un lot : une seule ligne, et l’effectif seulement s’il a été précisé', () => {
    const lot = { arbreId: null, lotArbresId: 3 } as const
    expect(corpsNouvelleOperation(greffe, lot, null, SANS_MESURE)).toMatchObject({ lotArbresId: 3, tempsHeures: '2' })
    expect(corpsNouvelleOperation(greffe, lot, null, SANS_MESURE)).not.toHaveProperty('effectifConcerne')
    expect(corpsNouvelleOperation({ ...greffe, effectifConcerne: '5' }, lot, null, SANS_MESURE).effectifConcerne).toBe(5)
  })

  it('les détails repliés disent ce qu’ils contiennent', () => {
    const saisie = { ...greffe, produit: 'Mastic', notes: 'x' }
    expect(detailsRemplis(saisie, { meteo: true, materiel: false })).toEqual(['date prévue', 'produit', 'opérateur', 'météo', 'notes'])
    expect(detailsRemplis({ ...saisie, mode: 'prevue' }, { meteo: true, materiel: true })).toEqual(['produit', 'opérateur', 'notes'])
    expect(detailsRemplis({ ...saisie, type: 'fertilisation' }, { meteo: false, materiel: false })).not.toContain('produit')
  })
})
