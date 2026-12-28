/**
 * Devise d'un relevé bancaire importé (FB-QWHXIC) : 29,52 USD ne deviennent
 * jamais 29,52 €. Les corps sont ceux que l'écran Banque envoie : le fichier
 * d'origine en base64.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { POST as banqueRoute } from '@/app/api/comptabilite/banque/route'
import { GET as suiviRoute } from '@/app/api/comptabilite/reglements/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('devise d’un relevé bancaire importé (FB-QWHXIC)', () => {
  let userId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const banque = async (corps: object) => {
    const r = (await banqueRoute(new NextRequest('http://localhost/api/comptabilite/banque', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
    })))!
    return { statut: r.status, corps: await r.json() }
  }
  const compte = async (devise: string) => (await banque({ action: 'compte', nom: 'Compte fictif', devise })).corps.data.id as string
  const importer = (compteId: string, csv: string) =>
    banque({ action: 'importer', compteId, fichier: Buffer.from(csv, 'utf8').toString('base64'), nomFichier: 'releve.csv' })
  const operations = async (compteId: string) =>
    (await prisma.operationBancaire.findMany({ where: { userId, compteId }, orderBy: { date: 'asc' } })).map((o) => Number(o.montantCentimes))
  const facture = () => prisma.facture.create({ data: { userId, numero: `F-${userId.slice(0, 8)}`, date: new Date('2026-06-01'), statut: 'emise', clientNom: 'Client fictif', objet: 'Panier', totalHT: 27.98, totalTVA: 1.54, totalTTC: 29.52, emetteurSnapshot: { territoire: 'METROPOLE', devise: 'EUR' } } })
  const resteAPayer = async (id: number) =>
    (await (await suiviRoute(new NextRequest(`http://localhost/api/comptabilite/reglements?type=Facture&id=${id}`))).json()).resteAPayer

  it('refuse les 29,52 USD de la fiche sur un compte en euros, sans rien créer', async () => {
    const [f, compteId] = [await facture(), await compte('EUR')]
    const r = await importer(compteId, 'Date;Libellé;Montant (USD);Devise\n03/06/2026;Panier;29,52;USD')
    expect(await operations(compteId)).toEqual([])
    expect(r).toEqual({ statut: 400, corps: { error: 'Ce compte est en euros et le relevé porte une autre devise. Ligne concernée : 2 (USD). Rien n’a été importé. Utilisez un compte de relevés par devise.' } })
    expect(await resteAPayer(f.id)).toBe(29.52)
    // Le refus reste visible pour l'assistance, comme tout relevé refusé.
    expect(await prisma.tentativeImportReleve.findMany({ where: { userId } })).toEqual([expect.objectContaining({ statut: 'refuse', message: r.corps.error, importees: null })])
  })

  it('refuse le fichier entier quand une seule ligne est dans une autre devise', async () => {
    const compteId = await compte('EUR')
    const r = await importer(compteId, 'Date;Libellé;Montant;Devise\n03/06/2026;Panier;29,52;EUR\n04/06/2026;Panier;10,00;USD\n05/06/2026;Panier;12,00;')
    expect(await operations(compteId)).toEqual([])
    expect(r.statut).toBe(400)
    expect(r.corps.error).toContain('Ligne concernée : 3 (USD).')
  })

  it('importe et rapproche toujours un relevé en euros', async () => {
    const [f, compteId] = [await facture(), await compte('EUR')]
    const r = await importer(compteId, 'Date;Libellé;Montant (EUR);Devise\n03/06/2026;Panier;29,52;EUR')
    expect(r).toEqual({ statut: 200, corps: { importees: 1, dejaPresentes: 0, corrigees: 0 } })
    const op = await prisma.operationBancaire.findFirstOrThrow({ where: { userId, compteId } })
    expect(Number(op.montantCentimes)).toBe(2952)
    const lien = await banque({ action: 'rapprocher', rapprochement: { operationId: op.id, partie: 'principal', cible: { type: 'Facture', id: f.id }, montant: '29.52', modeReglement: 'Virement', remboursement: false, cleIdempotence: randomUUID() } })
    expect(lien.statut, JSON.stringify(lien.corps)).toBe(200)
    expect(await resteAPayer(f.id)).toBe(0)
  })

  it('importe un relevé en francs CFP sur un compte en francs, et le refuse sur un compte en euros', async () => {
    const csv = 'Date;Libellé;Débit XPF;Crédit XPF\n03/06/2026;Achat;1 200;\n04/06/2026;Vente;;3 500'
    const [francs, euros] = [await compte('XPF'), await compte('EUR')]
    expect(await importer(francs, csv)).toEqual({ statut: 200, corps: { importees: 2, dejaPresentes: 0, corrigees: 0 } })
    expect(await operations(francs)).toEqual([-120000, 350000])
    const refus = await importer(euros, csv)
    expect(refus.statut).toBe(400)
    expect(refus.corps.error).toContain('Ce compte est en euros et le relevé porte une autre devise. Lignes concernées : 2 (francs CFP), 3 (francs CFP).')
    expect(await operations(euros)).toEqual([])
  })

  it('importe comme avant un relevé qui ne dit rien de sa devise', async () => {
    const csv = 'Date;Libellé;Montant\n03/06/2026;Panier;29,52'
    for (const devise of ['EUR', 'XPF']) {
      const compteId = await compte(devise)
      expect(await importer(compteId, csv)).toEqual({ statut: 200, corps: { importees: 1, dejaPresentes: 0, corrigees: 0 } })
      expect(await operations(compteId)).toEqual([2952])
      // Le même fichier réimporté ne crée aucun doublon.
      expect(await importer(compteId, csv)).toEqual({ statut: 200, corps: { importees: 0, dejaPresentes: 1, corrigees: 0 } })
    }
  })
})
