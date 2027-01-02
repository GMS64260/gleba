import { describe, expect, it } from 'vitest'
import { vueConsigne } from './consigne-tournee'

// Fiche du 2026-12-31 : « cuve nord » cochée hors connexion validait « cuve sud », qui l'avait remplacée.
describe('ce que la consigne disait quand « Fait » a été coché', () => {
  const nord = { titre: 'Cuve nord', description: 'Vérifier le flotteur', categorie: 'controle', animalId: null, lotId: null }

  it('change avec le titre, la description, la catégorie ou la cible', () => {
    const vues = [
      vueConsigne(nord),
      vueConsigne({ ...nord, titre: 'Cuve sud' }),
      vueConsigne({ ...nord, description: 'Vérifier la vanne' }),
      vueConsigne({ ...nord, description: null }),
      vueConsigne({ ...nord, categorie: 'soin' }),
      vueConsigne({ ...nord, lotId: 3 }),
      vueConsigne({ ...nord, animalId: 3 }),
    ]
    expect(new Set(vues).size).toBe(vues.length)
  })

  it('ne change ni avec la priorité, ni avec l’échéance, ni avec le nom affiché de la cible', () => {
    const lue = { ...nord, priorite: 'haute', prochaineEcheance: '2026-12-31T08:00:00.000Z', recurrenceJours: 7, cible: 'Lot fictif' }
    expect(vueConsigne(lue)).toBe(vueConsigne(nord))
    // Une longue description part condensée, et reste comparable.
    const longue = { ...nord, description: 'Vérifier le flotteur, puis le niveau, puis la purge. '.repeat(20) }
    expect(vueConsigne(longue)).toBe(vueConsigne({ ...longue }))
    expect(vueConsigne(longue).length).toBeLessThan(200)
    expect(vueConsigne({ ...longue, description: `${longue.description}!` })).not.toBe(vueConsigne(longue))
  })
})
