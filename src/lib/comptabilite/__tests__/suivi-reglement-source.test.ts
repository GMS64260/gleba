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
    reglement: { findMany: vi.fn(async () => []) },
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
  const recu = (date: Date, centimes: number) => ({ date, montantCentimes: BigInt(centimes), modeReglement: 'Virement' })
  function rattacher({ recus = [recu(vente, 700), recu(versement, 500)], deja = null as { dossierId: string } | null, avoirs = 0, devise = 'EUR' } = {}) {
    const factureUpdate = vi.fn(), deleteMany = vi.fn(), findMany = vi.fn<(args: object) => Promise<typeof recus>>().mockResolvedValue(recus)
    const regle = recus.reduce((n, r) => n + Number(r.montantCentimes), 0)
    const db = {
      $queryRaw: vi.fn(async () => [{ dossier_id: 'dossier-qa', regle: BigInt(regle), actifs: BigInt(recus.length) }]),
      $executeRaw: vi.fn(async () => 0),
      exploitation: { findUnique: vi.fn(async () => ({ territoire: 'METROPOLE' })) },
      facture: {
        findFirst: vi.fn(async () => ({ id: 5, type: 'facture', statut: 'payee', numero: 'FA-2026-005', date: vente, datePaiement: vente, totalTTC: 12, clientNom: 'Client fictif', objet: null, emetteurSnapshot: { devise: 'EUR' } })),
        aggregate: vi.fn(async () => ({ _sum: { totalTTC: avoirs } })),
        update: factureUpdate,
      },
      dossierReglement: { findFirst: vi.fn(async () => ({ devise })), update: vi.fn() },
      cibleReglement: { findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => deja), upsert: vi.fn(), deleteMany },
      reglement: { findMany },
    }
    return { factureUpdate, deleteMany, findMany, fait: rattacherReglementsFacture(db as unknown as Prisma.TransactionClient, 'u1', 'vente', 'recolte_arbre', 7, 5) }
  }

  it('prend celle du versement qui la solde, pas celle de la vente', async () => {
    const { fait, factureUpdate, findMany } = rattacher()
    await fait
    expect(factureUpdate.mock.calls[0][0]).toEqual({ where: { id: 5, userId: 'u1' }, data: { statut: 'payee', datePaiement: versement } })
    // Un versement annulé ne dit pas quand la pièce a été payée.
    expect(findMany.mock.calls[0][0]).toMatchObject({ where: { userId: 'u1', dossierId: 'dossier-qa', annuleLe: null } })
  })

  it('une facture déjà rattachée garde la sienne', async () => {
    const { fait, factureUpdate } = rattacher({ deja: { dossierId: 'dossier-qa' } })
    await fait
    expect(factureUpdate.mock.calls[0][0].data).toEqual({ statut: 'payee', datePaiement: vente })
  })

  it('réglée en partie, elle reste à encaisser, sans date, sauf si un avoir couvre le reste', async () => {
    const partiel = rattacher({ recus: [recu(versement, 500)] })
    await partiel.fait
    expect(partiel.factureUpdate.mock.calls[0][0].data).toEqual({ statut: 'emise', datePaiement: null })
    const creditee = rattacher({ recus: [recu(versement, 500)], avoirs: 7, deja: { dossierId: 'dossier-qa' } })
    await creditee.fait
    expect(creditee.factureUpdate.mock.calls[0][0].data).toMatchObject({ statut: 'payee' })
  })

  it('un journal en francs dont tout est annulé n’empêche pas une facture en euros ; un versement actif, si', async () => {
    const vide = rattacher({ recus: [], devise: 'XPF' })
    await vide.fait
    expect(vide.deleteMany.mock.calls).toEqual([[{ where: { userId: 'u1', dossierId: 'dossier-qa' } }]])
    expect(vide.factureUpdate).not.toHaveBeenCalled()
    await expect(rattacher({ devise: 'XPF' }).fait).rejects.toThrow('La devise de la facture ne correspond pas')
  })
})
