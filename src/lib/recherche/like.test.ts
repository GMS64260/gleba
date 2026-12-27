import { describe, expect, it } from 'vitest'
import { contientLitteral, debutDeMotLitteral } from './like'

describe('contientLitteral', () => {
  it('échappe les jokers du LIKE et la barre oblique inverse', () => {
    expect(contientLitteral('100 %')).toEqual({ contains: '100 \\%', mode: 'insensitive' })
    expect(contientLitteral('a_b')).toEqual({ contains: 'a\\_b', mode: 'insensitive' })
    expect(contientLitteral('c\\d')).toEqual({ contains: 'c\\\\d', mode: 'insensitive' })
  })

  it('laisse un texte ordinaire tel quel', () => {
    expect(contientLitteral('tomate')).toEqual({ contains: 'tomate', mode: 'insensitive' })
  })
})

describe('debutDeMotLitteral', () => {
  it('cherche en tête de champ ou après un séparateur, jamais au milieu d\'un mot', () => {
    expect(debutDeMotLitteral('marma')).toEqual([
      { startsWith: 'marma', mode: 'insensitive' },
      { contains: ' marma', mode: 'insensitive' },
      { contains: '-marma', mode: 'insensitive' },
      { contains: "'marma", mode: 'insensitive' },
    ])
  })

  it('échappe les jokers LIKE saisis', () => {
    expect(debutDeMotLitteral('100 %', [' '])).toEqual([
      { startsWith: '100 \\%', mode: 'insensitive' },
      { contains: ' 100 \\%', mode: 'insensitive' },
    ])
  })
})
