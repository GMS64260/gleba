/**
 * Fiches du 2026-12-27 : un ticket en espèces rapproché d'une ligne bancaire
 * quittait la caisse, et un rapprochement erroné ne se défaisait pas.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/prisma'
import { enregistrerReglement } from '../reglements'
import { chargerFecReglements } from './fec-reglements'
import { defaireRapprochement, importerReleve, noterMouvementEspeces, rapprocherOperation } from './service'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('rapprochement bancaire', () => {
  let userId: string, compteId: string
  const operations = () => prisma.operationBancaire.findMany({ where: { userId }, orderBy: { libelle: 'asc' } })
  const vente = async (mode: 'Espèces' | 'CB') => {
    const v = await prisma.venteManuelle.create({ data: { userId, date: new Date('2026-10-20T12:00:00Z'), categorie: 'legumes', description: 'Paniers', montant: 12.5, paye: false } })
    return enregistrerReglement(userId, userId, { type: 'VenteManuelle', id: v.id, montant: 12.5, date: new Date('2026-10-20T12:00:00Z'), modeReglement: mode, cleIdempotence: randomUUID(), notes: 'Marché' })
  }
  beforeEach(async () => {
    userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    compteId = (await prisma.compteBancaire.create({ data: { userId, nom: 'Courant', devise: 'EUR' } })).id
    await importerReleve(userId, compteId, 'Date;Libellé;Montant\n21/10/2026;Ligne A;12,50\n22/10/2026;Ligne B;12,50')
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('refuse les espèces, puis note le dépôt entre caisse et banque', async () => {
    const [a] = await operations(), r = await vente('Espèces')
    await expect(rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() })).rejects.toThrow(/reste en caisse/)
    await noterMouvementEspeces(userId, a.id, false)
    const fec = await chargerFecReglements(userId, new Date('2026-01-01'), new Date('2026-12-31T23:59:59Z'))
    expect(fec.mouvementsInternes.map((m) => [m.compteTresorerie.num, m.sens])).toEqual([['512000', 'entree'], ['530100', 'sortie']])
    const autre = await vente('CB')
    await expect(rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: autre.id, cleIdempotence: randomUUID() })).rejects.toThrow()
    await noterMouvementEspeces(userId, a.id, true)
    await rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: autre.id, cleIdempotence: randomUUID() })
  })

  it('un lien erroné se défait sans toucher au règlement, puis se refait ailleurs', async () => {
    const [a, b] = await operations(), r = await vente('CB')
    const lier = (operationId: string) => rapprocherOperation(userId, userId, { operationId, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() })
    await lier(a.id)
    await expect(lier(b.id)).rejects.toThrow(/déjà rapproché/)
    await expect(defaireRapprochement(userId, r.id, b.id)).rejects.toThrow(/déjà changé/)
    await defaireRapprochement(userId, r.id, a.id)
    const apres = await prisma.reglement.findUniqueOrThrow({ where: { id: r.id } })
    expect(apres).toMatchObject({ operationBancaireId: null, montantCentimes: BigInt(1250), modeReglement: 'CB', annuleLe: null })
    expect(apres.notes).toMatch(/^Marché\nRapprochement défait le .*« Ligne A » du 21\/10\/2026\.$/)
    await lier(b.id)
  })
})
