import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BORNES_ESPACEMENT_CM } from './AssistantStepDates'

/** Valeurs d'espacement que l'assistant peut reprendre d'un itinéraire du catalogue. */
function espacementsDuCatalogue(): number[] {
  const csv = readFileSync('itps_enriched.csv', 'utf-8').replace(/^\uFEFF/, '').split(/\r?\n/)
  const separateur = csv[0].split(';').length > csv[0].split(',').length ? ';' : ','
  const colonnes = ['espacement_actuel', 'espacement_AI'].map((c) => csv[0].split(separateur).indexOf(c))
  // Les colonnes de nombres précèdent les notes : un séparateur dans une note ne les décale pas.
  const duCsv = csv.slice(1).flatMap((ligne) => colonnes.map((c) => ligne.split(separateur)[c]))
  const duSeed = [...readFileSync('prisma/seed-data.ts', 'utf-8').matchAll(/\bespacement:\s*([\d.]+)/g)].map((m) => m[1])
  return [...duCsv, ...duSeed].filter((v) => v && /^[\d.]+$/.test(v)).map(Number)
}

describe('assistant « Créer une culture »', () => {
  // Radis à 3 cm, phacélie à 2, ricin à 300 : « Suivant » était refusé sur la valeur du catalogue.
  it('accepte l’espacement de chaque itinéraire du catalogue', () => {
    const valeurs = espacementsDuCatalogue()
    expect(valeurs.length).toBeGreaterThan(200)
    expect(Math.min(...valeurs)).toBeLessThan(5)
    expect(valeurs.filter((v) => v < BORNES_ESPACEMENT_CM.min || v > BORNES_ESPACEMENT_CM.max)).toEqual([])
  })
})
