/**
 * BUG-07 — tests : un statut « vendu » exige prix + date + client.
 */

import { describe, it, expect } from 'vitest'
import { recoltePatchSchema, recolteSchema, updateRecolteSchema } from '../recolte'
import { MESSAGE_JOUR_INEXISTANT } from '../jour-reel'

describe('recoltePatchSchema (BUG-07 vendu = prix + date + client)', () => {
  const validVendu = {
    statut: 'vendu' as const,
    prixKg: 5,
    dateVente: new Date('2026-05-14'),
    clientNom: 'Marché du village',
  }

  it('accepte une vente complète', () => {
    const r = recoltePatchSchema.safeParse(validVendu)
    expect(r.success).toBe(true)
  })

  it('refuse statut=vendu sans prix', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, prixKg: null, prixTotal: null })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issues = r.error.flatten().fieldErrors
      expect(issues.prixKg?.[0]).toMatch(/prix/i)
    }
  })

  it('refuse statut=vendu avec prixKg=0', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, prixKg: 0 })
    expect(r.success).toBe(false)
  })

  it('accepte vendu si prixTotal présent même sans prixKg', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, prixKg: null, prixTotal: 25 })
    expect(r.success).toBe(true)
  })

  it('refuse statut=vendu sans date de vente', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, dateVente: null })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.flatten().fieldErrors.dateVente).toBeDefined()
    }
  })

  it('refuse statut=vendu sans client (id ni nom)', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, clientNom: null, clientId: null })
    expect(r.success).toBe(false)
  })

  it('accepte vendu si clientId présent mais clientNom null', () => {
    // Recolte.clientId est un Int en base — le front envoie un number.
    const r = recoltePatchSchema.safeParse({ ...validVendu, clientNom: null, clientId: 123 })
    expect(r.success).toBe(true)
  })

  it('refuse un clientId string (FK Int en base)', () => {
    const r = recoltePatchSchema.safeParse({ ...validVendu, clientId: 'cl_123' })
    expect(r.success).toBe(false)
  })

  it('accepte une vente partielle (quantiteVendue > 0) et refuse 0', () => {
    expect(recoltePatchSchema.safeParse({ ...validVendu, quantiteVendue: 2.5 }).success).toBe(true)
    expect(recoltePatchSchema.safeParse({ ...validVendu, quantiteVendue: 0 }).success).toBe(false)
  })

  it('accepte autres statuts (en_stock, perte) sans contrainte prix/date', () => {
    expect(recoltePatchSchema.safeParse({ statut: 'en_stock' }).success).toBe(true)
    expect(recoltePatchSchema.safeParse({ statut: 'perte' }).success).toBe(true)
    expect(recoltePatchSchema.safeParse({ statut: 'consomme' }).success).toBe(true)
  })

  it('accepte un patch sans champ statut (édition de notes par exemple)', () => {
    const r = recoltePatchSchema.safeParse({ notes: 'oublié de peser' })
    expect(r.success).toBe(true)
  })
})

/**
 * Campagne du 2026-12-31 : `z.coerce.date()` lisait « 2026-02-29 » comme le 1er mars. La pesée, sa
 * correction, la vente et la sortie refusent maintenant un jour qui n'existe pas (`jour-reel.ts`).
 */
describe('jour inexistant dans les schémas de récolte', () => {
  it('la pesée et sa correction le refusent, sur le champ date', () => {
    const pesee = recolteSchema.safeParse({ especeId: 'carotte', cultureId: 5, quantite: 2, date: '2026-02-29' })
    expect(pesee.success).toBe(false)
    // Seule erreur de la saisie : le reste de la pesée est valide.
    if (!pesee.success) expect(pesee.error.flatten().fieldErrors).toEqual({ date: [MESSAGE_JOUR_INEXISTANT] })
    expect(updateRecolteSchema.safeParse({ date: '2026-04-31' }).success).toBe(false)
    expect(updateRecolteSchema.safeParse({ datePeremption: '2026-02-30' }).success).toBe(false)
  })

  it('la vente et la sortie le refusent aussi', () => {
    expect(recoltePatchSchema.safeParse({ statut: 'vendu', prixKg: 2, clientNom: 'Marché fictif', dateVente: '2026-02-29' }).success).toBe(false)
    expect(recoltePatchSchema.safeParse({ statut: 'don', quantiteSortie: 1, dateSortie: '2026-02-29' }).success).toBe(false)
  })

  it('les formes déjà acceptées le restent : jour réel, instant, date absente ou vidée', () => {
    const pesee = recolteSchema.safeParse({ especeId: 'carotte', cultureId: 5, quantite: 2, date: '2028-02-29' })
    expect(pesee.success && pesee.data.date.toISOString()).toBe('2028-02-29T00:00:00.000Z')
    expect(recolteSchema.safeParse({ especeId: 'carotte', cultureId: 5, quantite: 2 }).success).toBe(true)
    expect(recoltePatchSchema.safeParse({ statut: 'vendu', prixKg: 2, clientNom: 'Marché fictif', dateVente: '2026-02-28T09:00:00.000Z' }).success).toBe(true)
    expect(recoltePatchSchema.safeParse({ datePeremption: null }).success).toBe(true)
  })
})

