import { describe, expect, it } from 'vitest'
import { anneeIso, besoinsParSemaine, etalerRecolte, lundiDe, lundiDeSemaineIso, type Apport, type Engagement } from './couverture'

const S1 = '2027-05-03', S2 = '2027-05-10', S3 = '2027-05-17'
const commande = (lundi: string, quantite: number, plus: Partial<Engagement> = {}): Engagement => ({ especeId: 'Carotte', unite: 'kg', lundi, quantite, confirmee: true, ...plus })
const recolte = (lundi: string, quantite: number, plus: Partial<Apport> = {}): Apport => ({ especeId: 'Carotte', unite: 'kg', lundi, quantite, ...plus })

describe('semaines', () => {
  it('range chaque jour sous son lundi, dimanche compris', () => {
    expect(['2027-05-03', '2027-05-09', '2027-05-10'].map(lundiDe)).toEqual([S1, S1, S2])
  })
  it('suit l’année ISO autour du Nouvel An et de la semaine 53', () => {
    expect(lundiDeSemaineIso(2027, 1)).toBe('2027-01-04')
    expect(lundiDeSemaineIso(2026, 53)).toBe('2026-12-28')
    expect(anneeIso('2026-12-28')).toBe(2026)
    expect(anneeIso(lundiDe('2027-01-03'))).toBe(2026)
    expect(anneeIso('2024-12-30')).toBe(2025)
  })
})

describe('commandes contre récoltes', () => {
  it('annonce ce qui manque, commandes à confirmer comprises', () => {
    const semaine = besoinsParSemaine([commande(S2, 15), commande(S2, 5, { confirmee: false })], [recolte(S2, 12)], [], S1).get(S2)
    expect(semaine).toEqual([{ especeId: 'Carotte', unite: 'kg', commande: 20, aConfirmer: 5, prevu: 12, stock: 0, garde: 0, manque: 8, verdict: 'manque' }])
  })

  it('le stock du jour compte dans la semaine en cours, son reste ensuite', () => {
    const r = besoinsParSemaine([commande(S1, 4), commande(S3, 5)], [], [{ especeId: 'Carotte', unite: 'kg', quantite: 10 }], S1)
    expect(r.get(S1)![0]).toMatchObject({ stock: 10, manque: 0, verdict: 'couvert' })
    expect(r.get(S3)![0]).toMatchObject({ stock: 0, garde: 6, manque: 0, verdict: 'si_garde' })
  })

  it('un même kilo ne sert pas deux commandes', () => {
    const r = besoinsParSemaine([commande(S1, 8), commande(S2, 8)], [recolte(S1, 10)], [], S1)
    expect(r.get(S2)![0]).toMatchObject({ garde: 2, manque: 6, verdict: 'manque' })
  })

  it('une récolte à venir ne couvre pas une commande d’avant', () => {
    expect(besoinsParSemaine([commande(S1, 5)], [recolte(S2, 50)], [], S1).get(S1)![0]).toMatchObject({ manque: 5 })
  })

  it('des bottes ne couvrent pas des kilos', () => {
    const r = besoinsParSemaine([commande(S1, 5)], [recolte(S1, 50, { unite: 'botte' })], [], S1).get(S1)!
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ unite: 'kg', prevu: 0, manque: 5 })
  })

  it('une commande en retard pèse sur cette semaine, une récolte passée ne compte plus', () => {
    const r = besoinsParSemaine([commande(S1, 5)], [recolte(S1, 9)], [], S2)
    expect([...r.keys()]).toEqual([S2])
    expect(r.get(S2)![0]).toMatchObject({ prevu: 0, manque: 5 })
  })

  it('une récolte de trois semaines ne promet pas tout la première', () => {
    const etalee = etalerRecolte(recolte(S1, 30), '2027-05-23')
    expect(etalee.map((a) => [a.lundi, a.quantite])).toEqual([[S1, 10], [S2, 10], [S3, 10]])
    const r = besoinsParSemaine([commande(S1, 25), commande(S3, 15)], etalee, [], S1)
    expect(r.get(S1)![0]).toMatchObject({ prevu: 10, manque: 15 })
    expect(r.get(S3)![0]).toMatchObject({ prevu: 10, garde: 10, manque: 0, verdict: 'si_garde' })
  })

  it('une récolte sans fin, finie la même semaine ou avant son début reste entière', () => {
    for (const fin of [null, '2027-05-09', '2027-04-01']) expect(etalerRecolte(recolte(S1, 30), fin)).toEqual([recolte(S1, 30)])
  })

  // Fiches du 2026-12-27 : 1,154 kg demandés sur 1,150 kg en stock s'annonçaient « Couvert ».
  it('un manque de quelques grammes se dit', () => {
    const stock = [{ especeId: 'Carotte', unite: 'kg' as const, quantite: 1.15 }]
    expect(besoinsParSemaine([commande(S1, 1.154)], [], stock, S1).get(S1)![0]).toMatchObject({ commande: 1.154, stock: 1.15, manque: 0.004, verdict: 'manque' })
    expect(besoinsParSemaine([commande(S1, 1.151)], [], stock, S1).get(S1)![0]).toMatchObject({ manque: 0.001, verdict: 'manque' })
    expect(besoinsParSemaine([commande(S1, 1.15)], [], stock, S1).get(S1)![0]).toMatchObject({ manque: 0, verdict: 'couvert' })
  })

  it('une demi-salade prévue n’en fait pas une', () => {
    const r = besoinsParSemaine([commande(S1, 34, { unite: 'piece' })], [recolte(S1, 33.6, { unite: 'piece' })], [], S1).get(S1)![0]
    expect(r).toMatchObject({ prevu: 33, manque: 1, verdict: 'manque' })
    // Cent laitues sur trois semaines : la dernière est servie par le reste des deux premières.
    const etalee = etalerRecolte(recolte(S1, 100, { unite: 'piece' }), '2027-05-23')
    const semaines = besoinsParSemaine([commande(S1, 33, { unite: 'piece' }), commande(S2, 33, { unite: 'piece' }), commande(S3, 34, { unite: 'piece' })], etalee, [], S1)
    expect(semaines.get(S3)![0]).toMatchObject({ manque: 0, verdict: 'si_garde' })
  })

  it('des dixièmes ne laissent pas un manque de poussière', () => {
    const r = besoinsParSemaine([commande(S1, 0.1), commande(S1, 0.2)], [recolte(S1, 0.3)], [], S1).get(S1)![0]
    expect(r).toMatchObject({ manque: 0, verdict: 'couvert' })
  })
})
