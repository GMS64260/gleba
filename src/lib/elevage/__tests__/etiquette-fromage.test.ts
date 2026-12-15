import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { INGREDIENTS_FROMAGE_DEFAUT, listeIngredients, mentionDateLimite } from '../etiquette-fromage'

describe('date limite de l’étiquette de fromage', () => {
  const dlc = new Date('2026-11-20T00:00:00Z')
  const dluo = new Date('2027-01-15T00:00:00Z')

  it('imprime la DLC d’un lot frais, qui prime sur la DLUO', () => {
    expect(mentionDateLimite({ dlc, dluo: null })).toEqual({ libelle: "À consommer jusqu'au", date: dlc })
    expect(mentionDateLimite({ dlc, dluo })?.date).toBe(dlc)
  })

  it('imprime la DLUO à défaut, et rien sans date', () => {
    expect(mentionDateLimite({ dlc: null, dluo })).toEqual({ libelle: 'À consommer de préférence avant le', date: dluo })
    expect(mentionDateLimite({})).toBeNull()
  })
})

describe('ingrédients de l’étiquette de fromage', () => {
  it('un lot ancien garde exactement l’ancienne mention', () => {
    expect(listeIngredients({ traitementThermique: 'pasteurise', ingredients: INGREDIENTS_FROMAGE_DEFAUT, allergenes: null }))
      .toBe('LAIT pasteurisé, sel, présure, ferments lactiques')
  })

  it('imprime la recette saisie, sans sel, présure ni ferments inventés', () => {
    expect(listeIngredients({ traitementThermique: 'pasteurise', ingredients: 'jus de citron' })).toBe('LAIT pasteurisé, jus de citron')
    expect(listeIngredients({ traitementThermique: 'cru', ingredients: null })).toBe('LAIT cru')
    expect(listeIngredients({ traitementThermique: 'cru', ingredients: '  ', allergenes: 'fruits à coque' })).toBe('LAIT cru, fruits à coque')
    expect(listeIngredients({ traitementThermique: 'thermise', ingredients: 'sel' })).toBe('LAIT thermisé, sel')
  })

  it('la valeur par défaut de la base est la mention du code', () => {
    const migration = readFileSync('prisma/migrations/20261215120000_lots_fromage_ingredients/migration.sql', 'utf8')
    expect(migration).toContain(`DEFAULT '${INGREDIENTS_FROMAGE_DEFAUT}'`)
    expect(readFileSync('prisma/schema.prisma', 'utf8')).toContain(`@default("${INGREDIENTS_FROMAGE_DEFAUT}") @map("ingredients")`)
  })
})
