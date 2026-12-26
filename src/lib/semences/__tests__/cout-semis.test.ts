import { describe, expect, it } from 'vitest'
import { calculerBesoin, doseDeSemis } from '../calcul'
import { coutSemis, texteSemencesAPreciser, valeurGraines } from '../cout-semis'

const carotte = { nom: 'Carotte', modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 100, margeSecuritePct: 0 }
const choux = { ...carotte, nom: 'Chou', modeSemis: 'plant_repique', doseSemis: 2, uniteDose: 'graines_plant' }
const auKilo = { prixGraine: 100, unitePrixGraine: 'kg', nbGrainesG: null }
const aux1000 = { prixGraine: 3, unitePrixGraine: 'mille_graines', nbGrainesG: 100 }
const dixM2 = { surfaceM2: 10, nbPlants: 0 }

describe('coût de semis (FB-X7RLIX)', () => {
  it('vaut la quantité de l’écran Semences au prix de la variété', () => {
    expect(calculerBesoin({ mode: 'graine_directe', doseGParM2: 2, uniteDose: 'g_m2', surfaceM2: 10, nbPlants: 0, margeSecuritePct: 0, tauxGerminationPct: 100 }).besoinGrammes).toBe(20)
    expect(coutSemis({ espece: carotte, variete: auKilo, mesure: dixM2 })).toEqual({ cout: 2, aPreciser: null })
    // La dose de l'itinéraire prime, la marge de l'espèce s'ajoute.
    expect(coutSemis({ espece: { ...carotte, margeSecuritePct: 10 }, itp: { doseSemis: 5 }, variete: auKilo, mesure: dixM2 }).cout).toBe(5.5)
  })

  it('convertit un prix aux 1 000 graines par les graines par gramme, jamais sans elles', () => {
    expect(coutSemis({ espece: carotte, variete: aux1000, mesure: dixM2 })).toEqual({ cout: 6, aPreciser: null })
    // « Carotte » a des graines par gramme indicatives : elles ne font pas un prix.
    expect(coutSemis({ espece: carotte, variete: { ...aux1000, nbGrainesG: null }, mesure: dixM2 })).toEqual({ cout: 0, aPreciser: { etat: 'inconnu', raison: 'graines_par_gramme' } })
  })

  it('compte directement les graines d’un plant repiqué vendues par 1 000', () => {
    expect(coutSemis({ espece: choux, variete: { ...aux1000, nbGrainesG: null }, mesure: { surfaceM2: 10, nbPlants: 500 } })).toEqual({ cout: 3, aPreciser: null })
  })

  it('sans unité, se lit au kilo et se dit estimé', () => {
    const { cout, aPreciser } = coutSemis({ espece: carotte, variete: { ...auKilo, unitePrixGraine: null }, mesure: dixM2 })
    expect(cout).toBe(2)
    expect(texteSemencesAPreciser(aPreciser!)).toBe('estimation (unité du prix non précisée)')
  })

  it.each([
    ['dose absente', { ...carotte, doseSemis: null }, auKilo, dixM2, 'dose'],
    ['surface absente', carotte, auKilo, { surfaceM2: 0, nbPlants: 0 }, 'surface'],
    ['plants absents', choux, auKilo, dixM2, 'surface'],
    ['graines par gramme absentes', { ...choux, nom: 'Physalis' }, auKilo, { surfaceM2: 10, nbPlants: 50 }, 'graines_par_gramme'],
    ['caïeux comptés à l’unité', { ...carotte, nom: 'Ail', modeSemis: 'bulbe_caieu', uniteDose: 'caieux_m2' }, auKilo, { surfaceM2: 10, nbPlants: 200 }, 'a_l_unite'],
    ['bulbes sans dose ni plants', { ...carotte, nom: 'Ail', modeSemis: 'bulbe_caieu', uniteDose: null }, auKilo, dixM2, 'dose'],
  ])('inconnu et signalé : %s', (_cas, espece, variete, mesure, raison) => {
    expect(coutSemis({ espece, variete, mesure })).toEqual({ cout: 0, aPreciser: { etat: 'inconnu', raison } })
  })

  it('sans prix, il n’y a rien à estimer ni à signaler', () => {
    expect(coutSemis({ espece: { ...carotte, doseSemis: null }, variete: { prixGraine: null }, mesure: dixM2 })).toEqual({ cout: 0, aPreciser: null })
  })
})

describe('valeur d’un poids de graines', () => {
  it('suit l’unité du prix, au kilo quand elle manque', () => {
    expect(valeurGraines(250, auKilo)).toEqual({ valeur: 25, aPreciser: null })
    expect(valeurGraines(250, { ...auKilo, unitePrixGraine: null })).toEqual({ valeur: 25, aPreciser: { etat: 'estimation', raison: 'unite_prix' } })
    expect(valeurGraines(250, aux1000)).toEqual({ valeur: 75, aPreciser: null })
    expect(valeurGraines(250, { ...aux1000, nbGrainesG: null })).toEqual({ valeur: null, aPreciser: { etat: 'inconnu', raison: 'graines_par_gramme' } })
    expect(valeurGraines(250, { prixGraine: null })).toEqual({ valeur: null, aPreciser: null })
  })
})

describe('dose de semis', () => {
  it('l’itinéraire ne supplée l’espèce que dans une unité qu’il sait exprimer', () => {
    const itp = { doseSemis: 5, nbGrainesPlant: 3 }
    expect(doseDeSemis(carotte, itp)).toEqual({ dose: 5, uniteDose: 'g_m2', deLItineraire: true })
    expect(doseDeSemis({ ...carotte, uniteDose: null }, itp)).toEqual({ dose: 5, uniteDose: 'g_m2', deLItineraire: true })
    expect(doseDeSemis(choux, itp)).toEqual({ dose: 3, uniteDose: 'graines_plant', deLItineraire: true })
    expect(doseDeSemis({ ...carotte, uniteDose: 'pieces_m2', doseSemis: 40 }, itp)).toEqual({ dose: 40, uniteDose: 'pieces_m2', deLItineraire: false })
    // Un godet reçoit au moins une graine.
    expect(doseDeSemis({ ...choux, doseSemis: null }, null)).toEqual({ dose: 1, uniteDose: 'graines_plant', deLItineraire: false })
  })
})
