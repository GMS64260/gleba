import { describe, expect, it } from 'vitest'
import {
  filtrerSaisieDecimale,
  lireNombreSaisi,
  nombreSaisiValide,
  versChampNombre,
} from './nombre'

describe('versChampNombre', () => {
  it('garde le zéro, qui n’est pas une absence (D58)', () => {
    expect(versChampNombre(0)).toBe('0')
    expect(versChampNombre(12.5)).toBe('12.5')
  })
  it('rend un champ vide pour une valeur absente', () => {
    expect(versChampNombre(null)).toBe('')
    expect(versChampNombre(undefined)).toBe('')
    expect(versChampNombre(NaN)).toBe('')
  })
})

describe('lireNombreSaisi', () => {
  it('lit la virgule décimale comme le point (D72)', () => {
    expect(lireNombreSaisi('2,50')).toBe(2.5)
    expect(lireNombreSaisi('2.50')).toBe(2.5)
    expect(lireNombreSaisi('0,04')).toBe(0.04)
    expect(lireNombreSaisi(',5')).toBe(0.5)
    expect(lireNombreSaisi('2,')).toBe(2)
  })
  it('ignore les espaces de milliers', () => {
    expect(lireNombreSaisi('1 200,5')).toBe(1200.5)
    expect(lireNombreSaisi('1 200')).toBe(1200)
  })
  it('lit un séparateur de milliers quand point et virgule sont tous deux présents, et refuse l’ambigu', () => {
    expect(lireNombreSaisi('1.234,56')).toBe(1234.56)
    expect(lireNombreSaisi('1,234.56')).toBe(1234.56)
    expect(lireNombreSaisi('12.345.678,9')).toBe(12345678.9)
    expect(lireNombreSaisi('1.23,45')).toBeNaN()
    expect(lireNombreSaisi('1,2.3,4')).toBeNaN()
  })

  it('distingue le champ vide de la saisie illisible', () => {
    expect(lireNombreSaisi('')).toBeNull()
    expect(lireNombreSaisi('   ')).toBeNull()
    expect(lireNombreSaisi(null)).toBeNull()
    expect(lireNombreSaisi('abc')).toBeNaN()
    expect(lireNombreSaisi('1,2,3')).toBeNaN()
    expect(lireNombreSaisi('2e3')).toBeNaN()
  })
  it('lit un zéro et un négatif', () => {
    expect(lireNombreSaisi('0')).toBe(0)
    expect(lireNombreSaisi('-3,5')).toBe(-3.5)
  })
})

describe('nombreSaisiValide', () => {
  it('accepte le vide et applique les bornes', () => {
    expect(nombreSaisiValide('')).toBe(true)
    expect(nombreSaisiValide('abc')).toBe(false)
    expect(nombreSaisiValide('-2', { min: 0 })).toBe(false)
    expect(nombreSaisiValide('0', { min: 0 })).toBe(true)
    expect(nombreSaisiValide('0', { min: 0, strict: true })).toBe(false)
    expect(nombreSaisiValide('11', { max: 10 })).toBe(false)
  })
})

describe('filtrerSaisieDecimale', () => {
  it('ne garde que chiffres, espaces et séparateurs, sans en retirer un en silence', () => {
    expect(filtrerSaisieDecimale('2,50')).toBe('2,50')
    expect(filtrerSaisieDecimale('12 kg')).toBe('12 ')
    expect(filtrerSaisieDecimale('1.234,56')).toBe('1.234,56')
    // Le signe reste visible, pour que le formulaire refuse au lieu d'enregistrer 4 (D114).
    expect(filtrerSaisieDecimale('-4')).toBe('-4')
    expect(filtrerSaisieDecimale('4-2')).toBe('42')
  })
})

describe('champ numérique en texte (ChampNombre)', () => {
  it('transmet le nombre en notation à point, vide pour un champ vide ou illisible', async () => {
    const { valeurDeSaisie } = await import('./nombre')
    expect(valeurDeSaisie('2,50')).toBe('2.5')
    expect(valeurDeSaisie('2,')).toBe('2')
    expect(valeurDeSaisie('1 200,5')).toBe('1200.5')
    expect(valeurDeSaisie('0')).toBe('0')
    expect(valeurDeSaisie('')).toBe('')
    expect(valeurDeSaisie('1,2,3')).toBe('')
    expect(valeurDeSaisie('-')).toBe('')
  })

  it('affiche la valeur de l’état avec la virgule, zéro compris, et laisse tout autre texte', async () => {
    const { versSaisieNombre } = await import('./nombre')
    expect(versSaisieNombre(0)).toBe('0')
    expect(versSaisieNombre(2.5)).toBe('2,5')
    expect(versSaisieNombre('2.50')).toBe('2,50')
    expect(versSaisieNombre('-0.37')).toBe('-0,37')
    expect(versSaisieNombre('2,')).toBe('2,')
    expect(versSaisieNombre('1.234,56')).toBe('1.234,56')
    expect(versSaisieNombre(null)).toBe('')
    expect(versSaisieNombre(NaN)).toBe('')
  })

  it('applique les bornes d’un champ numérique natif, en français', async () => {
    const { motifRefusNombre } = await import('./nombre')
    expect(motifRefusNombre('', { min: 1 })).toBe('')
    expect(motifRefusNombre('2,5', { min: '0', step: '0.1' })).toBe('')
    expect(motifRefusNombre('0,3', { min: '0', step: '0.1' })).toBe('')
    expect(motifRefusNombre('-2', { min: '0' })).toBe('La valeur doit être supérieure ou égale à 0.')
    expect(motifRefusNombre('2,5', { max: 2 })).toBe('La valeur doit être inférieure ou égale à 2.')
    expect(motifRefusNombre('0,2', { min: '0.3' })).toBe('La valeur doit être supérieure ou égale à 0,3.')
    expect(motifRefusNombre('2,5', { min: '0', step: '1' })).toBe('Indiquez un nombre entier.')
    expect(motifRefusNombre('2,5', { entier: true })).toBe('Indiquez un nombre entier.')
    expect(motifRefusNombre('25', { entier: true })).toBe('')
    expect(motifRefusNombre('0,25', { min: 0, step: '0.1' })).toBe('Indiquez une décimale au plus.')
    expect(motifRefusNombre('2,505', { min: '0', step: '0.01' })).toBe('Indiquez deux décimales au plus.')
    expect(motifRefusNombre('1,2345', { min: '0', step: '0.001' })).toBe('Indiquez trois décimales au plus.')
    expect(motifRefusNombre('0,3', { min: '0', step: '0.25' })).toBe('Valeur non admise : le pas est de 0,25.')
    expect(motifRefusNombre('0,25', { min: 0, step: 'any' })).toBe('')
    // Sans min, le pas ne refuse rien : dose de 0,075 au pas de 0,01, température de 12,3 au pas de 0,5.
    expect(motifRefusNombre('0,075', { step: '0.01' })).toBe('')
    expect(motifRefusNombre('12,3', { step: '0.5' })).toBe('')
    expect(motifRefusNombre('2,5', {})).toBe('')
    expect(motifRefusNombre('1,2,3', {})).toBe('Indiquez un nombre.')
  })
})
