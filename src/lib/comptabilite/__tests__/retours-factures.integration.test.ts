/**
 * Bon repris après facturation et avoir de son montant (fiche du 2027-01-01) : Coûts de production comptait
 * encore sa marchandise vendue. Rejoué par les services et les routes des écrans, sur PostgreSQL.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { aujourdhuiPiece } from '@/lib/facture-regles'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument, facturerDocuments } from '@/lib/commercial/service'
import { invalidateKpi } from '@/lib/kpi'
import { computeCoutsProduction } from '../couts-production'
import { appeler, BASE_JETABLE, creerFerme } from './fixtures/ferme-comptable'

describe.skipIf(!BASE_JETABLE)('bon repris et crédité sur une facture groupée', () => {
  afterAll(async () => { await prisma.$disconnect() })

  const jour = aujourdhuiPiece(), midi = new Date(`${jour}T00:00:00.000Z`), annee = Number(jour.slice(0, 4))

  async function deuxBonsFactures() {
    const userId = await creerFerme('franchise-293b')
    const client = await prisma.client.create({ data: { userId, nom: 'Cantine fictive', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })
    const lot = async (nom: string) => {
      const espece = await prisma.espece.create({ data: { id: `${nom}-${userId}`, nom, type: 'legume', userId } })
      const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee, longueur: 1 } })
      const recolte = await prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: culture.id, date: midi, quantite: 3, unite: 'kg', statut: 'en_stock' } })
      return { recolteId: recolte.id, cultureId: culture.id }
    }
    const livrer = async (recolteId: number, quantite: number, prixUnitaire: number) => {
      const contenu = contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: jour, dateValidite: null, dateLivraison: null, objet: 'Caisse', categorieOperation: 'biens',
        lignes: [{ description: 'Caisse', quantite, unite: 'kg', prixUnitaire, tauxTVA: 0, articleStockType: 'recolte', articleStockId: String(recolteId) }] })
      const { id } = await creerDocument(userId, randomUUID(), contenu)
      await agirSurDocument(userId, id, 'emettre')
      await agirSurDocument(userId, id, 'livrer', jour)
      return id
    }
    const crediter = (origine: { id: number; clientNom: string }, montant: number) => appeler(creerPiece, 'comptabilite/factures', 'POST', {
      type: 'avoir', factureOrigineId: origine.id, statut: 'emise', clientId: client.id, clientNom: origine.clientNom, clientAdresse: '2 rue fictive', date: jour, objet: 'Retour', notes: 'Retour',
      totalHT: montant, totalTVA: 0, totalTTC: montant,
      lignes: [{ description: 'Retour', quantite: 1, unite: 'unité', prixUnitaire: montant, tauxTVA: 0, montantHT: montant, montantTVA: 0, montantTTC: montant }],
    })
    const ventes = async (cultureId: number) => {
      invalidateKpi(userId)
      const c = (await computeCoutsProduction(userId, annee)).parCulture.find((x) => x.cultureId === cultureId)!
      return { revenus: c.revenus, quantite: c.quantiteVendue, prix: c.ventesParUnite[0]?.prixMoyen ?? null }
    }
    return { userId, lot, livrer, crediter, ventes }
  }

  it('la caisse rendue sort des quantités vendues ; une remise sans retour les garde', async () => {
    const f = await deuxBonsFactures()
    const { recolteId, cultureId } = await f.lot('Épinard fictif')
    const bleue = await f.livrer(recolteId, 0.875, 2.44), verte = await f.livrer(recolteId, 1.125, 3.48)
    const facture = await facturerDocuments(f.userId, [bleue, verte], jour)
    expect(await f.ventes(cultureId)).toEqual({ revenus: 6.06, quantite: 2, prix: 3.03 })
    await agirSurDocument(f.userId, bleue, 'retourner')
    // Rendue, pas encore créditée : la facture est toujours due en entier.
    expect(await f.ventes(cultureId)).toEqual({ revenus: 6.06, quantite: 2, prix: 3.03 })
    await f.crediter(facture, 2.14)
    expect(await f.ventes(cultureId)).toEqual({ revenus: 3.92, quantite: 1.125, prix: 3.48 })
    // Une remise sur le bon gardé ne retire pas de quantité.
    await f.crediter(facture, 0.5)
    expect(await f.ventes(cultureId)).toEqual({ revenus: 3.42, quantite: 1.125, prix: 3.04 })
  })

  it('deux légumes sur la facture : celui du bon rendu n’a plus ni vente ni revenu, l’autre garde les siens', async () => {
    const f = await deuxBonsFactures()
    const epinard = await f.lot('Épinard fictif'), radis = await f.lot('Radis fictif')
    const rendu = await f.livrer(epinard.recolteId, 0.875, 2.44), garde = await f.livrer(radis.recolteId, 1.125, 3.48)
    const facture = await facturerDocuments(f.userId, [rendu, garde], jour)
    await agirSurDocument(f.userId, rendu, 'retourner')
    await f.crediter(facture, 2.14)
    expect(await f.ventes(epinard.cultureId)).toEqual({ revenus: 0, quantite: 0, prix: null })
    expect(await f.ventes(radis.cultureId)).toEqual({ revenus: 3.92, quantite: 1.125, prix: 3.48 })
  })
})
