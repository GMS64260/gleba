import { describe, expect, it } from 'vitest'
import { ecartsStatutBio, lignesAuStatutDuJour, phraseEcartsStatutBio } from './statut-lignes'

const ligne = (description: string, statutBio: string | null, type: string | null = 'fruit', id: string | null = '7') => ({ description, statutBio, articleStockType: type, articleStockId: id })

describe('ecartsStatutBio : le statut d’une ligne face à son lot', () => {
  // Revue du 2026-12-31 : lot déclassé entre le brouillon et l'émission, le bon restait « AB ».
  it('signale la ligne dont le lot a été déclassé', () => {
    const actuels = new Map<string, string | null>([['fruit:7', 'Conventionnel']])
    expect(ecartsStatutBio([ligne('Pommes · Golden', 'AB')], actuels)).toEqual([{ description: 'Pommes · Golden', inscrit: 'AB', actuel: 'Conventionnel' }])
  })

  it('signale aussi le lot qui n’a plus aucun statut', () => {
    expect(ecartsStatutBio([ligne('Pommes', 'AB')], new Map([['fruit:7', null]]))).toEqual([{ description: 'Pommes', inscrit: 'AB', actuel: null }])
  })

  it('ne dit rien d’une ligne à jour, d’une ligne sans statut, d’une ligne libre ni d’une source disparue', () => {
    const actuels = new Map<string, string | null>([['fruit:7', 'AB'], ['recolte:7', 'Conventionnel']])
    expect(ecartsStatutBio([
      ligne('À jour', 'AB'),
      ligne('Sans statut', null),
      ligne('Ligne libre', 'AB', null, null),
      ligne('Source disparue', 'AB', 'transforme', '99'),
    ], actuels)).toEqual([])
  })

  it('distingue deux sources de même numéro par leur type', () => {
    const actuels = new Map<string, string | null>([['fruit:7', 'AB'], ['recolte:7', 'Conventionnel']])
    expect(ecartsStatutBio([ligne('Radis', 'AB', 'recolte', '7')], actuels)).toHaveLength(1)
  })

  it('nomme trois lignes au plus et compte les autres', () => {
    const ecarts = ['a', 'b', 'c', 'd', 'e'].map((description) => ({ description, inscrit: 'AB', actuel: null }))
    expect(phraseEcartsStatutBio(ecarts.slice(0, 1))).toBe('« a » : AB sur la pièce, sans statut sur le lot')
    expect(phraseEcartsStatutBio(ecarts)).toContain(' ; et 2 autres')
    expect(phraseEcartsStatutBio(ecarts.slice(0, 4))).toContain(' ; et 1 autre')
  })
})

// Facture de bons déjà livrés : le statut ne se revoit qu'à la baisse, et jamais pour un produit de la boutique.
describe('lignesAuStatutDuJour : la facture d’un bon livré', () => {
  type Tx = Parameters<typeof lignesAuStatutDuJour>[0]
  const base = (fruits: Record<number, string | null>, produits: Record<number, string | null> = {}) => ({
    recolte: { findMany: async () => [] },
    recolteArbre: { findMany: async () => Object.entries(fruits).map(([id, statutBioSnapshot]) => ({ id: Number(id), statutBioSnapshot })) },
    lotTransforme: { findMany: async () => [] },
    lotFromage: { findMany: async () => [] },
    produitBoutique: { findMany: async () => Object.entries(produits).map(([id, statutBio]) => ({ id: Number(id), statutBio })) },
  }) as unknown as Tx

  it('prend le statut du lot déclassé depuis la livraison, et le dit', async () => {
    const { lignes, trace } = await lignesAuStatutDuJour(base({ 7: 'Conventionnel' }), 'u1', [ligne('BL-1 : Pommes', 'AB')])
    expect(lignes[0].statutBio).toBe('Conventionnel')
    expect(trace).toContain('« BL-1 : Pommes » : AB sur le bon, Conventionnel sur le lot')
  })

  it('ne relève jamais un statut : livré C3, le lot passé AB reste C3 sur la facture', async () => {
    const { lignes, trace } = await lignesAuStatutDuJour(base({ 7: 'AB' }), 'u1', [ligne('BL-1 : Pommes', 'C3')])
    expect(lignes[0].statutBio).toBe('C3')
    expect(trace).toBe('')
  })

  it('ne juge pas un produit de la boutique : son statut est celui de sa fiche aujourd’hui', async () => {
    const produit = ligne('BL-1 : Confiture', 'AB', 'boutique', '3')
    const { lignes, trace } = await lignesAuStatutDuJour(base({}, { 3: 'Conventionnel' }), 'u1', [produit])
    expect(lignes[0].statutBio).toBe('AB')
    expect(trace).toBe('')
  })

  it('nomme toutes les lignes revues, même au-delà de trois', async () => {
    const lots = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, 'Conventionnel']))
    const { lignes, trace } = await lignesAuStatutDuJour(base(lots), 'u1', [1, 2, 3, 4, 5].map((id) => ligne(`Lot ${id}`, 'AB', 'fruit', String(id))))
    expect(lignes.every((l) => l.statutBio === 'Conventionnel')).toBe(true)
    for (const id of [1, 2, 3, 4, 5]) expect(trace).toContain(`« Lot ${id} »`)
    expect(trace).not.toContain('autre')
  })
})

