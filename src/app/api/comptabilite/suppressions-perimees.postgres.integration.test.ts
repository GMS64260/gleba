/**
 * Fiches du 2026-12-31 : une question restée ouverte désactivait le client, ou effaçait le fournisseur,
 * qu'un autre poste venait de corriger. La demande porte la version de la fiche affichée, contrôlée sous
 * verrou avant toute écriture.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, role: 'USER', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { DELETE as desactiverClient } from '@/app/api/comptabilite/clients/route'
import { DELETE as retirerFournisseur } from '@/app/api/comptabilite/fournisseurs/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const demander = (route: (r: NextRequest) => Promise<Response>, chemin: string) => route(new NextRequest(`http://localhost/api/comptabilite/${chemin}`, { method: 'DELETE' }))

describe.skipIf(!active)('suppression demandée sur une fiche corrigée depuis', () => {
  let userId: string
  beforeEach(async () => {
    userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('client : renommé sur un autre poste, il n’est pas désactivé sous son ancien nom ; la désactivation fait avancer la version', async () => {
    const c = await prisma.client.create({ data: { userId, nom: 'Essai provisoire' } })
    // Un autre poste renomme la fiche : version 0 → 1.
    await prisma.client.update({ where: { id: c.id }, data: { nom: 'Marché confirmé', version: { increment: 1 } } })
    const refus = await demander(desactiverClient, `clients?id=${c.id}&versionLue=0`)
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'MODIFIE_AILLEURS', versionActuelle: 1 })
    expect(await prisma.client.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ actif: true, nom: 'Marché confirmé', version: 1 })

    // Sur la fiche du moment, la désactivation passe.
    expect((await demander(desactiverClient, `clients?id=${c.id}&versionLue=1`)).status).toBe(200)
    expect(await prisma.client.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ actif: false, version: 2 })
    // Une version illisible est refusée, pas exécutée à l'aveugle.
    const autre = await prisma.client.create({ data: { userId, nom: 'Autre client fictif' } })
    expect((await demander(desactiverClient, `clients?id=${autre.id}&versionLue=abc`)).status).toBe(400)
    expect((await prisma.client.findUniqueOrThrow({ where: { id: autre.id } })).actif).toBe(true)
    // Sans version (onglet ouvert avant la mise en service, script) : comme avant.
    expect((await demander(desactiverClient, `clients?id=${autre.id}`)).status).toBe(200)
    expect(await prisma.client.findUniqueOrThrow({ where: { id: autre.id } })).toMatchObject({ actif: false, version: 1 })
  })

  it('fournisseur : corrigé sur un autre poste, il n’est ni effacé ni désactivé sous son ancien nom', async () => {
    const f = await prisma.fournisseur.create({ data: { userId, nom: 'Essai provisoire', nomNormalise: `essai provisoire ${userId}` } })
    await prisma.fournisseur.update({ where: { id: f.id }, data: { nom: 'Marché confirmé', version: { increment: 1 } } })
    const refus = await demander(retirerFournisseur, `fournisseurs?id=${encodeURIComponent(f.id)}&versionLue=0`)
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'MODIFIE_AILLEURS', versionActuelle: 1 })
    expect(await prisma.fournisseur.findUnique({ where: { id: f.id } })).toMatchObject({ nom: 'Marché confirmé', actif: true, version: 1 })

    // Sur la fiche du moment : citée nulle part, elle est effacée, et le serveur le dit.
    const fait = await demander(retirerFournisseur, `fournisseurs?id=${encodeURIComponent(f.id)}&versionLue=1`)
    expect(fait.status).toBe(200)
    expect(await fait.json()).toMatchObject({ success: true, supprime: true })
    expect(await prisma.fournisseur.findUnique({ where: { id: f.id } })).toBeNull()
    // Sans version : comme avant.
    const g = await prisma.fournisseur.create({ data: { userId, nom: 'Autre fournisseur fictif', nomNormalise: `autre fournisseur fictif ${userId}` } })
    expect((await demander(retirerFournisseur, `fournisseurs?id=${encodeURIComponent(g.id)}`)).status).toBe(200)
    expect(await prisma.fournisseur.findUnique({ where: { id: g.id } })).toBeNull()
  })
})
