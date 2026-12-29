/**
 * Retour d'un animal vendu, payé puis remboursé en entier (FB-0GSK8S).
 * Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { chargerJournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { DELETE, POST } from './route'

const V = 'elevage/ventes'
const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)

async function supprimer(id: number, suite = '') {
  const r = await DELETE(new NextRequest(`http://localhost/api/${V}?id=${id}${suite}`, { method: 'DELETE' }))
  return { statut: r.status, corps: await r.json() }
}

describe.skipIf(!BASE_JETABLE)('retour d’un animal remboursé', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function vendre() {
    const userId = await creerFerme()
    const especeAnimaleId = (await prisma.especeAnimale.create({ data: { id: `chevre_${randomUUID().slice(0, 8)}`, nom: 'Chèvre', type: 'mammifere_petit', production: 'lait' } })).id
    const animal = await prisma.animal.create({ data: { userId, especeAnimaleId, nom: 'Bruyère', sexe: 'femelle', dateNaissance: jour('2024-03-01') } })
    const vente = (await appeler(POST, V, 'POST', {
      date: '2026-11-10', type: 'animal_vivant', description: 'Chèvre', quantite: 1, unite: 'unite', prixUnitaire: 318.45,
      client: 'Client fictif', paye: false, modeReglement: 'À crédit', tauxTVA: 5.5, validationVente: true, animalId: animal.id,
    })).data as { id: number }
    const verser = (montant: string, date: string, modeReglement: 'Chèque' | 'Virement', remboursement = false) =>
      enregistrerReglement(userId, userId, { type: 'VenteProduit', id: vente.id, montant, date: jour(date), modeReglement, remboursement, cleIdempotence: randomUUID() } as never)
    await verser('100.15', '2026-11-12', 'Chèque')
    await verser('218.30', '2026-11-20', 'Virement')
    const statut = async () => (await prisma.animal.findUniqueOrThrow({ where: { id: animal.id } })).statut
    expect(await statut()).toBe('vendu')
    return { userId, vente, verser, statut }
  }

  it('sans remboursement complet, la vente reste, même en confirmant un retour', async () => {
    const { vente, verser, statut } = await vendre()
    for (const suite of ['', '&retour=1']) {
      const refus = await supprimer(vente.id, suite)
      expect([refus.statut, refus.corps.code]).toEqual([409, undefined])
      expect(refus.corps.error).toContain('remboursement')
    }
    await verser('318.44', '2026-12-05', 'Virement', true)
    expect((await supprimer(vente.id, '&retour=1')).statut).toBe(409)
    expect(await statut()).toBe('vendu')
  })

  it('remboursée en entier, elle demande la confirmation du retour, puis rend l’animal et garde les trois mouvements', async () => {
    const { userId, vente, verser, statut } = await vendre()
    await verser('318.45', '2026-12-05', 'Virement', true)

    const question = await supprimer(vente.id)
    expect([question.statut, question.corps.code]).toEqual([409, 'RETOUR_A_CONFIRMER'])
    expect(await statut()).toBe('vendu')

    expect((await supprimer(vente.id, '&retour=1')).statut).toBe(200)
    expect(await statut()).toBe('actif')
    expect((await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente.id } })).annule).toBe(true)
    expect(await prisma.venteManuelle.count({ where: { userId } })).toBe(0)
    const versements = await prisma.reglement.findMany({ where: { userId, annuleLe: null }, orderBy: { date: 'asc' } })
    expect(versements.map((r) => Number(r.montantCentimes))).toEqual([10015, 21830, -31845])

    // Ni créance, ni recette, et la banque retombe à zéro.
    expect(Object.values(await soldesFec()).filter((s) => s !== 0)).toEqual([])
    const { mouvements } = await chargerJournalEncaissements(userId, jour('2026-01-01'), jour('2026-12-31'))
    expect(mouvements.map((m) => [m.ttc, m.origine, m.etatTaxe])).toEqual([
      [10015, 'Vente d’élevage annulée', 'connue'], [21830, 'Vente d’élevage annulée', 'connue'], [-31845, 'Vente d’élevage annulée', 'connue'],
    ])
    expect(mouvements.reduce((n, m) => n + (m.taxe ?? 0), 0)).toBe(0)
    expect(mouvements.every((m) => m.ateliers.every((a) => a.module === 'elevage'))).toBe(true)
  })

  it('au réel simplifié, la TVA du paiement reste dans son année et se reprend à l’annulation', async () => {
    const userId = await creerFerme('reel-simplifie')
    const vente = (await appeler(POST, V, 'POST', {
      date: '2025-07-10', type: 'autre', description: 'Fumier', quantite: 1, unite: 'unite', prixUnitaire: 105.5, client: 'Client fictif', paye: false, modeReglement: 'À crédit', tauxTVA: 5.5,
    })).data as { id: number }
    const verser = (date: string, remboursement: boolean) => enregistrerReglement(userId, userId, { type: 'VenteProduit', id: vente.id, montant: '105.50', date: jour(date), modeReglement: 'Virement', remboursement, cleIdempotence: randomUUID() } as never)
    await verser('2025-08-01', false)
    await verser('2026-01-15', true)
    const tva = async () => {
      const lue = async (du: string, au: Date) => (await computeTvaPeriode(userId, jour(du), au)).collectee.total
      return [await lue('2025-01-01', new Date('2025-12-31T23:59:59Z')), await lue('2026-01-01', new Date(Date.now() + 86_400_000))]
    }
    expect(await tva()).toEqual([5.5, -5.5])
    expect((await supprimer(vente.id, '&retour=1')).statut).toBe(200)
    expect(await tva()).toEqual([5.5, -5.5])
  })
})
