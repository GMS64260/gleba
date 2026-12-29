/**
 * Plafond d'une vente d'élevage dans la monnaie de la ferme : 100 000 valait 840 € en francs
 * Pacifique, et une vache de 250 000 F ne s'enregistrait pas (2026-12-29).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`), sinon ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, name: 'Personne fictive', email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { PATCH, POST } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('plafond d’une vente d’élevage', () => {
  afterAll(async () => { await prisma.$disconnect() })

  const ferme = async (territoire: 'METROPOLE' | 'NOUVELLE_CALEDONIE', devise: 'EUR' | 'XPF') => {
    const userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire, devise, siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  }
  const envoyer = async (methode: 'POST' | 'PATCH', corps: object) => {
    const r = await (methode === 'POST' ? POST : PATCH)(new NextRequest('http://localhost/api/elevage/ventes', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }))
    const json = await r.json() as { error?: string; data?: { id: number; prixTotal: number } }
    return { statut: r.status, erreur: (json.error ?? '').replace(/[\u00a0\u202f]/g, ' '), vente: json.data }
  }
  const vendre = (prixUnitaire: number, quantite = 1) => envoyer('POST', { date: '2026-06-10', type: 'autre', description: 'Vache de réforme', quantite, unite: 'unite', prixUnitaire, paye: true })

  it('en francs Pacifique, une vache de 250 000 F s’enregistre et se corrige', async () => {
    await ferme('NOUVELLE_CALEDONIE', 'XPF')
    const { statut, erreur, vente } = await vendre(250_000)
    expect([statut < 300, erreur]).toEqual([true, ''])
    expect((await envoyer('PATCH', { id: vente!.id, prixUnitaire: 300_000 })).erreur).toBe('')
    expect((await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente!.id } })).prixTotal).toBe(300_000)
  })

  it('une faute de frappe reste refusée, dite dans la monnaie de la ferme', async () => {
    await ferme('NOUVELLE_CALEDONIE', 'XPF')
    expect(await vendre(250_000, 100)).toMatchObject({ statut: 400, erreur: 'Montant à vérifier : 100 unite × 250 000 F = 25 000 000 F, au-dessus de 12 000 000 F. Corrigez la quantité ou le prix, ou enregistrez la vente en plusieurs fois.' })
    await ferme('METROPOLE', 'EUR')
    const { vente } = await vendre(900)
    expect(await envoyer('PATCH', { id: vente!.id, prixUnitaire: 900_000 })).toMatchObject({ statut: 400, erreur: expect.stringMatching(/^Montant à vérifier : la vente fait 900 000,00 €, au-dessus de 100 000,00 €\./) })
  })
})
