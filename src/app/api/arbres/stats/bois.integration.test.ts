/**
 * Tuile « Production bois » du verger, sur PostgreSQL : seules les ventes
 * réelles comptent, et un lot mesuré au poids n'est pas annoncé à zéro.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId } } }),
}))
import prisma from '@/lib/prisma'
import { GET as stats } from './route'
import { PATCH as vendreRoute } from '../bois/[id]/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const annee = new Date().getFullYear()

describe.skipIf(!active)('verger : tuile du bois', () => {
  let userId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  })
  afterAll(() => prisma.$disconnect())

  // Produit le 1er janvier : daté du 2, le lot n'existait pas encore pour une vente du jour, et l'essai tombait chaque 1er janvier.
  const lot = (plus: object) => prisma.productionBois.create({ data: { userId, date: new Date(annee, 0, 1), type: 'elagage', ...plus } })
  const patch = async (id: number, corps: object) => {
    const r = await vendreRoute(new NextRequest(`http://localhost/api/arbres/bois/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }), { params: Promise.resolve({ id: String(id) }) })
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(200)
  }
  const tuile = async () => (await (await stats(new NextRequest(`http://localhost/api/arbres/stats?year=${annee}`))).json()).stats

  it('une vente annulée ne compte plus dans les euros vendus', async () => {
    const vendu = await lot({ volumeM3: 1, volumeStere: 1.43 }), rendu = await lot({ volumeM3: 2, volumeStere: 2.86 })
    // Corps envoyés par « Confirmer la vente », puis « Annuler la vente ».
    const vente = { statut: 'vendu', dateVente: new Date().toISOString(), clientId: null, clientNom: null, destination: 'vente', creerFacture: false, paye: false, modeReglement: null }
    await patch(vendu.id, { ...vente, prixVente: 60 }); await patch(rendu.id, { ...vente, prixVente: 110 })
    expect((await tuile()).venteBoisAnnee).toBe(170)
    await patch(rendu.id, { statut: 'en_stock' })
    expect((await tuile()).venteBoisAnnee).toBe(60)
  })

  it('un lot livré par bon puis facturé compte pour le montant de sa facture, une fois', async () => {
    const l = await lot({ volumeM3: 1.4, volumeStere: 2, stockDisponibleCommercial: 1 })
    const facture = await prisma.facture.create({ data: { userId, numero: `F-${randomUUID()}`, type: 'facture', clientNom: 'Client fictif', totalHT: 55, totalTVA: 0, totalTTC: 55, statut: 'emise', emetteurSnapshot: { devise: 'EUR' },
      lignes: { create: { description: 'Bois fictif', quantite: 1, unite: 'stère', prixUnitaire: 55, tauxTVA: 0, montantHT: 55, montantTVA: 0, montantTTC: 55, articleStockType: 'bois', articleStockId: String(l.id) } } }, include: { lignes: true } })
    await prisma.mouvementStockCommercial.create({ data: { userId, factureId: facture.id, ligneFactureId: facture.lignes[0].id, boisId: l.id, articleStockType: 'bois', articleStockId: String(l.id), sourceNom: 'Bois', unite: 'stère', quantite: 1 } })
    expect((await tuile()).venteBoisAnnee).toBe(55)
  })

  it('le poids des seuls lots sans volume est rendu à part du volume', async () => {
    await lot({ poidsKg: 350 }); await lot({ volumeM3: 0.5, volumeStere: 0.71, poidsKg: 300 })
    expect(await tuile()).toMatchObject({ productionBoisAnnee: 0.5, productionBoisKg: 350 })
  })
})
