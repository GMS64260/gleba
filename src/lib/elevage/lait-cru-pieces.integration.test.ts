/**
 * Lait cru vendu par bon de livraison (revue du 2026-12-19) : le volume est figé
 * à la sortie du stock, puis relu par le bilan du lait et par Économie du lait,
 * sans seconde vente. Vrais services sur PostgreSQL.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import prisma from '@/lib/prisma'
import { declarerLaitCruProduit } from '@/lib/boutique/lait-cru'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument, facturerDocuments } from '@/lib/commercial/service'
import { chargerBilanLait, jourParis } from './bilan-lait'
import { chargerRecettesLaitCruPieces } from './lait-cru-pieces'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

// Heure figée à midi : la suite garde le même jour civil si minuit passe en route.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${jourParis(new Date())}T11:00:00Z`) }) })
afterAll(async () => { vi.useRealTimers(); if (active) await prisma.$disconnect() })

it.skipIf(!active)('un bon de lait cru sort ses litres une fois, sa facture en donne la recette, son retour les rend', async () => {
  const userId = randomUUID()
  await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme synthétique lait', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue de test', codePostal: '64000', ville: 'Ville test', emailContact: 'qa@example.invalid' } })
  const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique synthétique', active: true } })
  const bouteille = await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Bouteille synthétique', prix: 2, unite: 'bouteille', categorie: 'autre', stockDispo: 10 } })
  const client = await prisma.client.create({ data: { userId, nom: 'Client synthétique', adresse: '2 rue de test', codePostal: '64000', ville: 'Ville test' } })
  const espece = await prisma.especeAnimale.create({ data: { id: `vache_test_${userId.slice(0, 8)}`, userId, nom: 'Vache de test', type: 'mammifere_grand', production: 'lait' } })
  const lot = await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Lot fictif', quantiteInitiale: 1, quantiteActuelle: 1 } })
  await prisma.collecteLait.create({ data: { userId, lotId: lot.id, date: new Date(), traite: 'Matin', quantiteLitres: 10 } })
  const declarer = (litres: number) => prisma.$transaction((tx) => declarerLaitCruProduit(tx, userId, bouteille.id, litres))
  await declarer(1)

  const jour = jourParis(new Date())
  const livrer = async (quantite: number) => {
    const bon = await creerDocument(userId, randomUUID(), contenuDocumentSchema.parse({
      type: 'livraison', clientId: client.id, date: jour, dateValidite: null, dateLivraison: null, objet: 'Bon synthétique',
      lignes: [{ description: 'Lait cru', quantite, unite: 'bouteille', prixUnitaire: 2, tauxTVA: 0, articleStockType: 'boutique', articleStockId: String(bouteille.id) }],
    }))
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', jour)
    return bon.id
  }
  const bilan = () => chargerBilanLait(prisma, userId, jour, jour)
  const recette = () => chargerRecettesLaitCruPieces(prisma, userId, { debut: new Date(Date.now() - 2 * 86_400_000), fin: new Date(Date.now() + 2 * 86_400_000) }, 'EUR')

  const bon = await livrer(3)
  expect(await bilan()).toMatchObject({ collecte: 10, venduCru: 3, nonAffecte: 7 })
  // Le volume est celui du jour de la sortie : une déclaration corrigée ensuite n'y touche pas.
  await declarer(2)
  expect(await bilan()).toMatchObject({ venduCru: 3, nonAffecte: 7 })
  expect(await recette()).toEqual({ total: 0, ecartees: [] })

  await facturerDocuments(userId, [bon], jour)
  expect(await bilan()).toMatchObject({ venduCru: 3, nonAffecte: 7 })
  expect(await recette()).toEqual({ total: 6, ecartees: [] })
  expect(await prisma.venteProduit.count({ where: { userId } })).toBe(0)

  const rendu = await livrer(2)
  expect(await bilan()).toMatchObject({ venduCru: 7, nonAffecte: 3 })
  await agirSurDocument(userId, rendu, 'retourner')
  expect(await bilan()).toMatchObject({ venduCru: 3, nonAffecte: 7 })
})

// FB-XC9SF2 : la facture d'une vente directe n'a pas de mouvement commercial.
it.skipIf(!active)('lit l’avoir d’une vente directe facturée, pas celui d’une vente annulée ou d’un autre produit', async () => {
  const userId = randomUUID()
  await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  const date = new Date()
  const vendre = async (type: string, annule = false) => {
    const piece = { userId, date, clientNom: 'Client synthétique', totalHT: 20, totalTVA: 0, totalTTC: 20, statut: 'emise' }
    const origine = await prisma.facture.create({ data: { ...piece, numero: randomUUID(), type: 'facture' } })
    await prisma.facture.create({ data: { ...piece, numero: randomUUID(), type: 'avoir', totalHT: 5, totalTTC: 5, factureOrigineId: origine.id } })
    await prisma.venteProduit.create({ data: { userId, date, type, quantite: 10, unite: 'L', prixUnitaire: 2, prixTotal: 20, annule, factureId: origine.id } })
  }
  const recette = () => chargerRecettesLaitCruPieces(prisma, userId, { debut: new Date(date.getTime() - 86_400_000), fin: new Date(date.getTime() + 86_400_000) }, 'EUR')
  await vendre('viande')
  await vendre('lait', true)
  expect(await recette()).toEqual({ total: 0, ecartees: [] })
  await vendre('lait')
  expect(await recette()).toEqual({ total: -5, ecartees: [] })
})
