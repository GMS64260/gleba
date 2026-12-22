/**
 * Revue du 2026-10-29 : une pièce dont l'unique versement a été annulé restait
 * « suivie » (son dossier existe toujours) ; elle ne pouvait plus être
 * supprimée, ramenée à 0, ni sa source repassée en planifiée. Un dossier sans
 * versement actif se comporte désormais comme une pièce non suivie pour ces
 * gestes ; un dossier qui porte un versement actif reste protégé.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import {
  rattacherReglementsFacture,
  suiviReglementActif,
  synchroniserReglementSource,
  verifierSuppressionSourceReglee,
} from '../suivi-reglement-source'

function base(actifs: number, regle = 0) {
  const dossierUpdate = vi.fn()
  const db = {
    $queryRaw: vi.fn(async () => [{ dossier_id: 'dossier-qa', regle: BigInt(regle), actifs: BigInt(actifs) }]),
    cibleReglement: { findFirst: vi.fn(async () => null) },
    dossierReglement: { update: dossierUpdate },
  }
  return { db: db as unknown as Prisma.TransactionClient, dossierUpdate }
}

describe('dossier de règlements sans versement actif', () => {
  it('laisse supprimer la pièce quand tous ses versements sont annulés', async () => {
    await expect(verifierSuppressionSourceReglee(base(0).db, 'u1', 'cle-qa')).resolves.toBeUndefined()
  })
  it('refuse toujours la suppression d’une pièce qui porte un versement actif', async () => {
    await expect(verifierSuppressionSourceReglee(base(1, 5000).db, 'u1', 'cle-qa')).rejects.toMatchObject({ status: 409 })
  })
  it('laisse ramener la pièce à 0 (source repassée en planifiée) sans toucher au dossier', async () => {
    const { db, dossierUpdate } = base(0)
    await expect(synchroniserReglementSource(db, 'u1', 'cle-qa', 0)).resolves.toEqual({})
    expect(dossierUpdate).not.toHaveBeenCalled()
  })
  it('refuse d’effacer le montant d’une pièce réglée, même par un versement et son remboursement', async () => {
    await expect(synchroniserReglementSource(base(2, 0).db, 'u1', 'cle-qa', 0)).rejects.toMatchObject({ status: 409 })
  })
  it('ne présente comme suivi qu’un dossier qui porte un versement actif', async () => {
    expect(await suiviReglementActif(base(0).db, 'u1', 'cle-qa')).toBeNull()
    expect(await suiviReglementActif(base(1, 100).db, 'u1', 'cle-qa')).toMatchObject({ dossierId: 'dossier-qa', regle: 100, actifs: 1 })
  })
})

// Revue du 2026-12-19 : des fruits vendus le 1er juin et réglés en détail le 20
// donnaient une facture « Payée le 01/06 », déclarée payée à l'émission dans
// son Factur-X.
describe('date de paiement d’une facture née d’une vente réglée en détail', () => {
  const vente = new Date('2026-06-01T10:00:00Z'), versement = new Date('2026-06-20T10:00:00Z')
  function rattacher({ regle = 1200, deja = null as { dossierId: string } | null, dernier = { date: versement } as { date: Date } | null } = {}) {
    const factureUpdate = vi.fn(), findFirst = vi.fn<(args: object) => Promise<{ date: Date } | null>>().mockResolvedValue(dernier)
    const db = {
      $queryRaw: vi.fn(async () => [{ dossier_id: 'dossier-qa', regle: BigInt(regle), actifs: BigInt(1) }]),
      $executeRaw: vi.fn(async () => 0),
      facture: {
        findFirst: vi.fn(async () => ({ id: 5, type: 'facture', statut: 'payee', numero: 'FA-2026-005', date: vente, datePaiement: vente, totalTTC: 12, clientNom: 'Client fictif', objet: null, emetteurSnapshot: { devise: 'EUR' } })),
        update: factureUpdate,
      },
      dossierReglement: { findFirst: vi.fn(async () => ({ devise: 'EUR' })), update: vi.fn() },
      cibleReglement: { findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => deja), upsert: vi.fn() },
      reglement: { findFirst },
    }
    return { factureUpdate, findFirst, fait: rattacherReglementsFacture(db as unknown as Prisma.TransactionClient, 'u1', 'vente', 'recolte_arbre', 7, 5) }
  }

  it('prend celle du dernier versement, pas celle de la vente', async () => {
    const { fait, factureUpdate, findFirst } = rattacher()
    await fait
    expect(factureUpdate.mock.calls[0][0]).toEqual({ where: { id: 5, userId: 'u1' }, data: { statut: 'payee', datePaiement: versement } })
    // Un versement annulé ou un remboursement ne dit pas quand la pièce a été payée.
    expect(findFirst.mock.calls[0][0]).toMatchObject({ where: { userId: 'u1', dossierId: 'dossier-qa', annuleLe: null, montantCentimes: { gt: 0 } }, orderBy: [{ date: 'desc' }, { id: 'desc' }] })
  })

  it('une facture déjà rattachée garde la sienne', async () => {
    const { fait, factureUpdate, findFirst } = rattacher({ deja: { dossierId: 'dossier-qa' } })
    await fait
    expect(factureUpdate.mock.calls[0][0].data).toEqual({ statut: 'payee', datePaiement: vente })
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('réglée en partie, elle reste à encaisser, sans date', async () => {
    const { fait, factureUpdate } = rattacher({ regle: 500 })
    await fait
    expect(factureUpdate.mock.calls[0][0].data).toEqual({ statut: 'emise', datePaiement: null })
  })
})
