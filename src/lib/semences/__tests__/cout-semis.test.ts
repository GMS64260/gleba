import { describe, expect, it } from 'vitest'
import { calculerBesoin, doseDeSemis } from '../calcul'
import { coutSemis, texteSemencesAPreciser, valeurGraines, valeurStockGraines } from '../cout-semis'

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

  it('C50 : 41 graines à 100 € le mille font 4,10 €, avec ou sans graines par gramme ; au poids, le calcul reste au poids', () => {
    const laitue = { nom: 'Laitue fictive', modeSemis: 'plant_repique', doseSemis: null, uniteDose: null, tauxGermination: 100, margeSecuritePct: 15 }
    const mesure = { surfaceM2: 2, nbPlants: 35 }
    for (const nbGrainesG of [800, null]) {
      expect(coutSemis({ espece: laitue, variete: { prixGraine: 100, unitePrixGraine: 'mille_graines', nbGrainesG }, mesure })).toEqual({ cout: 4.1, aPreciser: null })
    }
    expect(coutSemis({ espece: laitue, variete: { prixGraine: 1000, unitePrixGraine: 'kg', nbGrainesG: 800 }, mesure }).cout).toBeCloseTo(0.05, 2)
    expect(coutSemis({ espece: laitue, variete: { prixGraine: 100, unitePrixGraine: 'mille_graines', nbGrainesG: null }, mesure: { surfaceM2: 0, nbPlants: 0 } }).aPreciser).toEqual({ etat: 'inconnu', raison: 'surface' })
  })
})

// Demande du 2026-12-27 : 35 graines sans poids, à 20 € les 1 000, valent 0,70 €.
describe('valeur d’un stock pesé, compté, ou les deux', () => {
  const aux20 = { prixGraine: 20, unitePrixGraine: 'mille_graines', nbGrainesG: null }
  it('un prix aux 1 000 graines se lit sur le nombre, sans poids de mille grains', () => {
    expect(valeurStockGraines({ nombre: 35 }, aux20)).toEqual({ poids: { valeur: null, methode: null }, nombre: { valeur: 0.7, methode: null } })
  })
  it('poids et nombre décrivent le même stock : une seule des deux lignes porte la valeur', () => {
    const converti = valeurStockGraines({ grammes: 2, nombre: 200 }, { ...aux20, nbGrainesG: 100 })
    expect(converti.poids.valeur).toBe(4)
    expect(converti.nombre).toEqual({ valeur: null, methode: 'comptée avec le poids' })
    const compte = valeurStockGraines({ grammes: 2, nombre: 200 }, aux20)
    expect(compte).toEqual({ poids: { valeur: null, methode: 'comptée avec le nombre de graines' }, nombre: { valeur: 4, methode: null } })
  })
  it('le prix au kilo reste au poids, et rien n’est deviné sans prix ni unité', () => {
    expect(valeurStockGraines({ grammes: 250, nombre: 35 }, auKilo)).toEqual({ poids: { valeur: 25, methode: null }, nombre: { valeur: null, methode: 'comptée avec le poids' } })
    expect(valeurStockGraines({ nombre: 35 }, auKilo).nombre).toEqual({ valeur: null, methode: null })
    expect(valeurStockGraines({ nombre: 35 }, { ...aux20, unitePrixGraine: null }).nombre).toEqual({ valeur: null, methode: null })
    expect(valeurStockGraines({ nombre: 35 }, { ...aux20, prixGraine: null }).nombre).toEqual({ valeur: null, methode: null })
  })
})
