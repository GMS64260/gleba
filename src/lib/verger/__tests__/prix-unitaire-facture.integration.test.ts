/**
 * Fiche du 2026-12-31 : en franchise, la facture d'une vente de 1,875 kg à 5,24 €/kg imprimait 5,2427 €/kg,
 * quotient du total arrondi. Le tarif convenu reste sur la pièce, pour les fruits du verger comme pour les légumes.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))
import prisma from '@/lib/prisma'
import { PATCH as vendre } from '@/app/api/arbres/recoltes/[id]/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('verger : prix unitaire d’une vente de fruits facturée', () => {
  let userId: string, clientId: number, arbreId: number
  beforeEach(async () => {
    userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    clientId = (await prisma.client.create({ data: { userId, nom: 'Client fictif' } })).id
    arbreId = (await prisma.arbre.create({ data: { userId, nom: 'Pommier fictif', type: 'fruitier', posX: 1, posY: 1 } })).id
  })
  afterAll(async () => { await prisma.$disconnect() })

  const ferme = (regimeTva: string) => prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva, territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', siret: '73282932000074', emailContact: 'ferme@example.invalid' } })
  const vendreLot = async (quantite: number, prixKg: number) => {
    const lot = await prisma.recolteArbre.create({ data: { userId, arbreId, date: new Date(Date.now() - 86_400_000), quantite } })
    const reponse = await vendre(new NextRequest(`http://localhost/api/arbres/recoltes/${lot.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ statut: 'vendu', prixKg, dateVente: new Date().toISOString(), clientId, creerFacture: true }) }), { params: Promise.resolve({ id: String(lot.id) }) })
    expect(reponse.status, JSON.stringify(await reponse.clone().json())).toBe(200)
    return prisma.facture.findFirstOrThrow({ where: { userId }, orderBy: { id: 'desc' }, include: { lignes: true } })
  }

  it('en franchise : 1,875 kg à 5,24 € font 9,83 €, et la ligne garde 5,24 €/kg', async () => {
    await ferme('franchise-293b')
    const facture = await vendreLot(1.875, 5.24)
    expect(facture).toMatchObject({ totalTTC: 9.83, totalTVA: 0 })
    expect(facture.lignes[0]).toMatchObject({ quantite: 1.875, prixUnitaire: 5.24, tauxTVA: 0, montantTTC: 9.83 })
  })

  it('au réel : le prix hors taxe de la ligne est celui du tarif convenu', async () => {
    await ferme('reel-normal')
    const facture = await vendreLot(1.875, 5.24)
    expect(facture.totalTTC).toBe(9.83)
    const { prixUnitaire, tauxTVA } = facture.lignes[0]
    expect(Math.round(prixUnitaire * (1 + tauxTVA / 100) * 1e6) / 1e6).toBe(5.24)
  })
})
