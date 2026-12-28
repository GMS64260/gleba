import { describe, expect, it } from 'vitest'
import { prochaineOccurrence } from './recurrence-tache'

const suivante = (echeance: string, jours: number, fuseau: string, maintenant: string) =>
  prochaineOccurrence(new Date(echeance), jours, fuseau, new Date(maintenant)).toISOString()

describe('prochaine occurrence d’une tâche terrain', () => {
  it('garde l’heure de la montre aux deux changements d’heure', () => {
    expect(suivante('2026-10-20T05:30:00Z', 7, 'Europe/Paris', '2026-10-20T06:00:00Z')).toBe('2026-10-27T06:30:00.000Z')
    expect(suivante('2026-03-24T06:30:00Z', 7, 'Europe/Paris', '2026-03-24T07:00:00Z')).toBe('2026-03-31T05:30:00.000Z')
    expect(suivante('2026-10-20T11:30:00Z', 7, 'America/Martinique', '2026-10-20T12:00:00Z')).toBe('2026-10-27T11:30:00.000Z')
  })

  it('saute les occurrences passées, même oubliées des années, sans changer de rythme', () => {
    expect(suivante('2026-12-01T06:30:00Z', 7, 'Europe/Paris', '2026-12-20T10:00:00Z')).toBe('2026-12-22T06:30:00.000Z')
    expect(suivante('2016-12-01T06:30:00Z', 1, 'Europe/Paris', '2026-12-20T10:00:00Z')).toBe('2026-12-21T06:30:00.000Z')
    expect(suivante('2026-12-20T06:30:00Z', 7, 'Europe/Paris', '2026-12-10T10:00:00Z')).toBe('2026-12-27T06:30:00.000Z')
  })

  it('décale une heure qui n’existe pas au printemps', () => {
    // 2 h 30 le 29 mars 2026 n'existe pas à Paris : 3 h 30, soit 1 h 30 UTC.
    expect(suivante('2026-03-22T01:30:00Z', 7, 'Europe/Paris', '2026-03-22T02:00:00Z')).toBe('2026-03-29T01:30:00.000Z')
  })
})
