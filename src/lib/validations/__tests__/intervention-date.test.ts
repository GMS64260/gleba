import { describe, expect, it } from 'vitest'
import { createInterventionSchema, updateInterventionSchema } from '../intervention'
import { MESSAGE_DATE_ATTENDUE, MESSAGE_JOUR_INEXISTANT, jourCivilInexistant } from '../jour-reel'

/**
 * Fiche du 2026-12-31 : un binage du « 29 février 2026 » était accepté et
 * inscrit au 1er mars, à la création comme à la correction.
 */
describe('date d’une intervention', () => {
  const binage = (date: unknown) => createInterventionSchema.safeParse({ date, type: 'binage', dureeMinutes: 30, nbPersonnes: 2, coutMainOeuvre: 12.5 })

  it('refuse un jour qui n’existe pas, avec l’erreur sur le champ date', () => {
    for (const date of ['2026-02-29', '2026-04-31', '2026-02-30T10:00:00.000Z', '2025-13-01']) {
      const resultat = binage(date)
      expect(resultat.success, date).toBe(false)
      if (!resultat.success) expect(resultat.error.flatten().fieldErrors.date?.length, date).toBeGreaterThan(0)
    }
    const fevrier = binage('2026-02-29')
    if (!fevrier.success) expect(fevrier.error.flatten().fieldErrors.date).toContain(MESSAGE_JOUR_INEXISTANT)
  })

  it('accepte le 29 février d’une année bissextile et les formes déjà acceptées', () => {
    expect(binage('2028-02-29').success).toBe(true)
    const jour = binage('2026-02-28')
    expect(jour.success && jour.data.date.toISOString()).toBe('2026-02-28T00:00:00.000Z')
    expect(binage('2026-02-28T09:30:00.000Z').success).toBe(true)
    expect(binage(new Date('2026-02-28T00:00:00.000Z')).success).toBe(true)
    expect(binage('pas une date').success).toBe(false)
  })

  it('la correction refuse aussi le jour inexistant, et laisse une correction sans date', () => {
    const corrige = updateInterventionSchema.safeParse({ id: 4, date: '2026-02-29' })
    expect(corrige.success).toBe(false)
    if (!corrige.success) expect(corrige.error.flatten().fieldErrors.date).toContain(MESSAGE_JOUR_INEXISTANT)
    expect(updateInterventionSchema.safeParse({ id: 4, dureeMinutes: 45 }).success).toBe(true)
    expect(updateInterventionSchema.safeParse({ id: 4, datePrevue: null }).success).toBe(true)
    expect(updateInterventionSchema.safeParse({ id: 4, datePrevue: '2026-06-31' }).success).toBe(false)
  })

  // Contre-relecture : le moteur lit aussi « 2026-2-29 » et « 2026/02/29 », et les décale de même.
  it('refuse aussi le jour inexistant écrit sans zéro ou avec des barres', () => {
    for (const date of ['2026-2-29', '2026/02/29', '2026/2/30']) expect(binage(date).success, date).toBe(false)
    const fevrier = binage('2026-2-9')
    expect(fevrier.success && fevrier.data.date.getDate()).toBe(9)
  })

  it('une date obligatoire laissée vide n’est pas enregistrée au 1er janvier 1970', () => {
    for (const date of [null, 0, false, '', undefined]) expect(binage(date).success, String(date)).toBe(false)
    const vide = binage(null)
    if (!vide.success) expect(vide.error.flatten().fieldErrors.date).toContain(MESSAGE_DATE_ATTENDUE)
    expect(updateInterventionSchema.safeParse({ id: 4, date: null }).success).toBe(false)
    // Un champ facultatif se vide toujours.
    expect(updateInterventionSchema.safeParse({ id: 4, datePrevue: null, certiphytoValidite: null }).success).toBe(true)
  })

  it('ne juge que les jours écrits AAAA-MM-JJ', () => {
    expect(jourCivilInexistant('2026-02-29')).toBe(true)
    expect(jourCivilInexistant('2028-02-29')).toBe(false)
    expect(jourCivilInexistant('29/02/2026')).toBe(false)
    expect(jourCivilInexistant(new Date())).toBe(false)
    expect(jourCivilInexistant(null)).toBe(false)
  })
})
