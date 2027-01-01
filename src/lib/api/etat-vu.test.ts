import { describe, expect, it } from 'vitest'
import { avecEtatVu, messageFicheChangee, vueLot, vueRecolte, vueTravail, vueVente } from './etat-vu'

/**
 * Revue du verger du 2026-12-31 : trois questions restées ouvertes agissaient
 * sur une fiche corrigée entre-temps, parce que l'empreinte ne portait pas le
 * champ corrigé. Chaque cas ci-dessous est une de ces corrections.
 */
describe('empreinte d’une récolte ou d’un lot de bois', () => {
  const lot = { statut: 'en_stock', reste: 10, sorties: 0 }

  it('change quand la fiche est corrigée à poids égal (autre fruit, autre parcelle)', () => {
    expect(vueLot({ ...lot, version: 1 })).not.toBe(vueLot({ ...lot, version: 0 }))
  })

  it('reste la même des deux côtés sans version (lot de bois)', () => {
    expect(vueLot(lot)).toBe(vueLot({ ...lot, version: null }))
  })
})

// Fiches du 2026-12-31 (maraîchage) : la récolte de légumes porte sa version et, vendue, sa vente.
describe('empreinte d’une récolte de légumes', () => {
  const recolte = { statut: 'en_stock', quantite: 2, stockDisponibleCommercial: null, version: 0 }
  const vendue = { ...recolte, statut: 'vendu', clientId: null, clientNom: 'A', dateVente: '2027-02-20T00:00:00.000Z', prixTotal: 4, factureId: null }

  it('change quand la date limite est corrigée à statut et poids égaux', () => {
    expect(vueRecolte({ ...recolte, version: 1 })).not.toBe(vueRecolte(recolte))
  })

  it('change quand la vente est refaite pour un autre client, sans que la version bouge', () => {
    expect(vueRecolte({ ...vendue, clientNom: 'B', prixTotal: 6 })).not.toBe(vueRecolte(vendue))
    expect(vueRecolte({ ...vendue, factureId: 7 })).not.toBe(vueRecolte(vendue))
  })

  it('se lit pareil au serveur (dates) et à l’écran (chaînes)', () => {
    expect(vueRecolte({ ...vendue, dateVente: new Date(vendue.dateVente) })).toBe(vueRecolte(vendue))
  })
})

describe('empreinte d’une opération du verger', () => {
  const traitement = {
    fait: true, cout: 120, date: '2026-09-06T10:00:00.000Z', datePrevue: null, produit: 'Bouillie', quantite: 2,
    description: null, type: 'traitement', unite: 'kg', dar: 2, natureProduit: 'phyto', notes: null,
  }

  it.each([
    ['le délai avant récolte', { dar: 14 }],
    ['la nature du produit', { natureProduit: 'biocontrole' }],
    ['le type', { type: 'taille' }],
    ['l’unité', { unite: 'L' }],
    ['les notes', { notes: 'vent fort' }],
  ])('change avec %s', (_, correction) => {
    expect(vueTravail({ ...traitement, ...correction })).not.toBe(vueTravail(traitement))
  })

  it('distingue un délai de zéro jour d’un délai non saisi', () => {
    expect(vueTravail({ ...traitement, dar: 0 })).not.toBe(vueTravail({ ...traitement, dar: null }))
  })

  it('est la même pour la ligne de l’écran (dates en texte) et celle de la base (dates)', () => {
    expect(vueTravail(traitement)).toBe(vueTravail({ ...traitement, date: new Date(traitement.date) }))
  })
})

describe('empreinte d’une vente', () => {
  const vente = { statut: 'vendu', version: 2, clientId: 4, clientNom: 'Primeur A', dateVente: '2026-09-12T10:00:00.000Z', montant: 52.75, factureId: null }

  it.each([
    ['le client', { clientId: 5, clientNom: 'Coopérative B' }],
    ['le montant', { montant: 105.5 }],
    ['le jour', { dateVente: '2026-09-17T10:00:00.000Z' }],
    ['une facture émise depuis', { factureId: 77 }],
    ['la version du lot', { version: 3 }],
  ])('change avec %s', (_, autre) => {
    expect(vueVente({ ...vente, ...autre })).not.toBe(vueVente(vente))
  })

  it('est la même pour l’écran et la base', () => {
    expect(vueVente(vente)).toBe(vueVente({ ...vente, dateVente: new Date(vente.dateVente) }))
  })
})

describe('message de refus', () => {
  it('dit « supprimé » par défaut et « annulé » pour une vente', () => {
    expect(messageFicheChangee('Cette récolte')).toContain('rien n’a été supprimé')
    expect(messageFicheChangee('Cette vente', 'annulé')).toContain('rien n’a été annulé')
  })
})

describe('long texte dans une empreinte', () => {
  const travail = { fait: true, date: '2026-09-10T00:00:00.000Z' }

  it('ne part pas en clair dans l’adresse, et reste court', () => {
    const notes = 'Traitement après la pluie, rang du haut puis rang du bas, à vérifier. '.repeat(80)
    const adresse = avecEtatVu('/api/arbres/operations/12', vueTravail({ ...travail, notes }))
    expect(adresse).not.toContain('pluie')
    expect(adresse.length).toBeLessThan(400)
  })

  it('change encore quand le texte change, même à longueur égale', () => {
    const a = 'a'.repeat(100), b = `${'a'.repeat(99)}b`
    expect(vueTravail({ ...travail, notes: a })).not.toBe(vueTravail({ ...travail, notes: b }))
    expect(vueTravail({ ...travail, notes: a })).toBe(vueTravail({ ...travail, notes: a }))
  })

  it('un texte court reste lisible', () => {
    expect(vueTravail({ ...travail, notes: 'Soufre' })).toContain('notes=Soufre')
  })
})

// Fiche du 2026-12-31 : une pesée faite au champ pendant que la question de suppression restait ouverte au
// bureau partait avec la culture. La version d'une culture n'avance qu'à sa première récolte.
describe('empreinte d’une culture et de ses récoltes', () => {
  it('change avec une pesée de plus, un poids corrigé ou la version, pas avec l’ordre des lots', async () => {
    const { vueCulture } = await import('./etat-vu')
    const base = vueCulture({ version: 1, recoltes: [{ id: 7, quantite: 2 }] })
    expect(vueCulture({ version: 1, recoltes: [{ id: 7, quantite: 2 }, { id: 9, quantite: 2.875 }] })).not.toBe(base)
    expect(vueCulture({ version: 1, recoltes: [{ id: 7, quantite: 2.5 }] })).not.toBe(base)
    expect(vueCulture({ version: 2, recoltes: [{ id: 7, quantite: 2 }] })).not.toBe(base)
    expect(vueCulture({ version: 1, recoltes: [] })).not.toBe(base)
    const deux = [{ id: 7, quantite: 2 }, { id: 9, quantite: 2.875 }]
    expect(vueCulture({ version: 1, recoltes: [...deux].reverse() })).toBe(vueCulture({ version: 1, recoltes: deux }))
  })

  it('un écran qui n’a lu ni la version ni les récoltes ne dit rien, plutôt qu’une empreinte fausse', async () => {
    const { vueCulture, vueCultureAffichee } = await import('./etat-vu')
    expect(vueCultureAffichee({ version: 1, recoltes: [{ id: 7, quantite: 2 }] })).toBe(vueCulture({ version: 1, recoltes: [{ id: 7, quantite: 2 }] }))
    expect(vueCultureAffichee({ version: 0, recoltes: [] })).toBe(vueCulture({ version: 0, recoltes: [] }))
    for (const inconnue of [null, undefined, {}, { version: 1 }, { recoltes: [] }, { version: null, recoltes: [] }, { version: 1, recoltes: [{ quantite: 2 }] }]) {
      expect(vueCultureAffichee(inconnue as never), JSON.stringify(inconnue)).toBeNull()
    }
  })
})

