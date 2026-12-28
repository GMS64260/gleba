import { describe, expect, it } from 'vitest'
import { notesEncaissement } from './notes-tva'

const euros = (n: number) => `${n.toFixed(2)} €`
const rien = { aLEncaissement: false, enAttente: null, dejaDeclarables: null }
const vente = (n: number) => ({ libelle: `Facture F-${n}`, date: '2026-11-02', tva: 5.5 })

describe('ce que l’aide à la TVA dit de ses montants', () => {
  it('ne dit rien au réel normal', () => expect(notesEncaissement(rien, euros)).toEqual([]))
  it('après un changement de régime, ne parle que des ventes d’avant', () => {
    const [note, ...reste] = notesEncaissement({ ...rien, enAttente: { base: 80, tva: 4.4, nombre: 1 } }, euros)
    expect(note).toBe('Une vente faite au réel simplifié reste à encaisser en fin de période : 4.40 € de TVA à déclarer quand cette somme arrivera.')
    expect(reste).toEqual([])
  })
  it('nomme les ventes que l’ancienne aide avait pu compter', () => {
    const notes = notesEncaissement({ aLEncaissement: true, enAttente: { base: 0, tva: 0, nombre: 0 }, dejaDeclarables: { tva: 5.5, ventes: [vente(1)] } }, euros)
    expect(notes).toHaveLength(3)
    expect(notes[1]).toContain('5.50 € de TVA sur une vente d’avant cette période, payée pendant : Facture F-1 du 02/11/2026 (5.50 €). ')
  })
  it('abrège au-delà de dix ventes', () => {
    const notes = notesEncaissement({ ...rien, dejaDeclarables: { tva: 66, ventes: Array.from({ length: 12 }, (_, i) => vente(i)) } }, euros)
    expect(notes[0]).toContain('12 ventes d’avant cette période, payées pendant')
    expect(notes[0]).toContain('(5.50 €) et 2 autres. ')
    expect(notes[0]).not.toContain('F-10 ')
  })
})
