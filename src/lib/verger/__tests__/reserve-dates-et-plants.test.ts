import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ default: {} }))

import { sortieDuPlant } from '../materiel-vegetal'
import { exigerJourDuLot } from '../materiel-vegetal.server'

const jour = (j: string) => new Date(`${j}T00:00:00Z`)

// Revue du 2026-12-31 (RACINE) : deux sorties de porte-greffes, une seule a
// créé des plants ; annuler l'autre ne devait pas buter sur eux, et annuler la
// première ne devait pas rendre à la réserve des porte-greffes plantés.
describe('sortieDuPlant : chaque plant se rattache à la sortie qui l’a créé', () => {
  const sorties = [
    { id: 1, createdAt: new Date('2026-03-01T09:00:00.000Z') },
    { id: 2, createdAt: new Date('2026-03-01T09:05:00.000Z') },
  ]

  it('prend la sortie écrite au même instant', () => {
    expect(sortieDuPlant({ createdAt: new Date('2026-03-01T09:05:00.000Z') }, sorties)?.id).toBe(2)
    expect(sortieDuPlant({ createdAt: '2026-03-01T09:00:00.000Z' }, sorties)?.id).toBe(1)
  })

  it('à défaut, la plus proche ; à égalité, la plus ancienne', () => {
    expect(sortieDuPlant({ createdAt: new Date('2026-03-01T09:04:00.000Z') }, sorties)?.id).toBe(2)
    expect(sortieDuPlant({ createdAt: new Date('2026-03-01T09:02:30.000Z') }, sorties)?.id).toBe(1)
  })

  it('sans sortie, aucun rattachement', () => {
    expect(sortieDuPlant({ createdAt: new Date() }, [])).toBeNull()
  })
})

// GREFFE et FIN : un geste se date entre le prélèvement du lot et sa clôture.
describe('exigerJourDuLot', () => {
  const greffons = { nom: 'Greffons fictifs', nature: 'greffon', datePrelevement: jour('2026-02-10'), closLe: jour('2026-03-20') }

  it('refuse un geste avant le prélèvement, en nommant le champ demandé', () => {
    expect(() => exigerJourDuLot(greffons, jour('2026-02-09'))).toThrow(/prélevés le 10\/02\/2026/)
    try { exigerJourDuLot({ ...greffons, nature: 'porte_greffe' }, jour('2026-02-09'), 'porteGreffeLotId') } catch (e) {
      expect(e).toMatchObject({ status: 400, champ: 'porteGreffeLotId' })
    }
  })

  it('refuse un geste après la clôture, accepte les deux jours bornes', () => {
    expect(() => exigerJourDuLot(greffons, jour('2026-03-21'))).toThrow(/terminé depuis le 20\/03\/2026/)
    expect(() => exigerJourDuLot(greffons, jour('2026-02-10'))).not.toThrow()
    expect(() => exigerJourDuLot(greffons, jour('2026-03-20'))).not.toThrow()
  })

  it('sans clôture, aucune borne haute', () => {
    expect(() => exigerJourDuLot({ ...greffons, closLe: null }, jour('2026-12-31'))).not.toThrow()
  })
})
