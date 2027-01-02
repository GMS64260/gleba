/**
 * Factures, bons et devises par leurs routes, sur PostgreSQL (revue du
 * 2026-12-27). Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL
 * (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import * as clients from '@/app/api/comptabilite/clients/route'
import * as depenses from '@/app/api/comptabilite/depenses-manuelles/route'
import * as ventes from '@/app/api/comptabilite/ventes-manuelles/route'
import { montantsLigne, type ContenuDocument } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument, facturerDocuments } from '@/lib/commercial/service'
import { dateIsoFacture } from '@/lib/facture-regles'
import { lireEncaissementFacture } from '@/lib/comptabilite/encaissement-facture'
import { chargerEncoursCompta, FIN_DES_TEMPS } from '@/lib/comptabilite/encours'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'
import { monnaieImpayee } from '@/lib/comptabilite/ventilation-impayees'
import { GET as exporterFacturx } from './[id]/facturx/route'
import { GET as exporterUbl } from './[id]/ubl/route'
import { PATCH, POST } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
type Route = (r: NextRequest) => Promise<Response>
const appel = async (route: Route, method: string, corps: object) => {
  const r = await route(new NextRequest('http://localhost/api', { method, body: JSON.stringify(corps) }))
  return { status: r.status, json: await r.json() }
}
const aujourdhui = () => dateIsoFacture(new Date())

describe.skipIf(!active)('fiabilité des factures', () => {
  let userId: string, clientId: number
  const ferme = (champs: object = {}) => prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siret: '73282932000074', siren: '732829320', numeroTvaIntracom: 'FR44732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid', ...champs } })
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    clientId = (await prisma.client.create({ data: { userId, nom: 'Client fictif', type: 'particulier', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })).id
  })
  afterAll(async () => { await prisma.$disconnect() })

  /** Par défaut, 10 kg à 10 € HT, TVA 5,5 % : 105,50 €. Montants calculés comme à l'écran. */
  const piece = ({ quantite = 10, prixUnitaire = 10, tauxTVA = 5.5, devise = 'EUR', ...plus }: { quantite?: number; prixUnitaire?: number; tauxTVA?: number; devise?: string } & Record<string, unknown> = {}) => {
    const { montantHT, montantTVA, montantTTC } = montantsLigne(quantite, prixUnitaire, tauxTVA, devise)
    return {
      type: 'facture', statut: 'emise', clientId, clientNom: 'Client fictif', date: aujourdhui(), totalHT: montantHT, totalTVA: montantTVA, totalTTC: montantTTC,
      lignes: [{ description: 'Radis', quantite, unite: 'kg', prixUnitaire, tauxTVA, montantHT, montantTVA, montantTTC }], ...plus,
    }
  }
  const emettre = async (plus: Parameters<typeof piece>[0] = {}) => {
    const r = await appel(POST, 'POST', piece(plus))
    expect(r.status, JSON.stringify(r.json)).toBe(201)
    return r.json.data as { id: number; totalHT: number; totalTTC: number }
  }
  const regler = (id: number, montant: number, type: 'Facture' | 'VenteManuelle' = 'Facture') =>
    enregistrerReglement(userId, userId, { type, id, montant, date: new Date(`${aujourdhui()}T00:00:00Z`), modeReglement: 'Virement', cleIdempotence: randomUUID() })
  const lue = (id: number) => prisma.facture.findUniqueOrThrow({ where: { id } })

  it('un avoir partiel sans versement se lit sur la facture : reste 94,95 €', async () => {
    await ferme()
    const { id } = await emettre()
    await emettre({ type: 'avoir', factureOrigineId: id, quantite: 1, objet: 'Lot abîmé' })
    expect(await lireEncaissementFacture(prisma, userId, await lue(id))).toMatchObject({ avoirs: 1055, reste: 9495 })
    const r = await regler(id, 94.95)
    await annulerReglement(userId, userId, r.id, 'Erreur')
    expect(await lireEncaissementFacture(prisma, userId, await lue(id))).toMatchObject({ avoirs: 1055, reste: 9495 })
  })

  it('une facture annulée ne s’exporte plus, et rend son bon à facturer', async () => {
    await ferme()
    const contenu: ContenuDocument = {
      type: 'livraison', clientId, date: aujourdhui(), dateValidite: null, dateLivraison: aujourdhui(), objet: 'Radis', notes: 'c'.repeat(5000), adresseLivraison: '', categorieOperation: 'biens',
      lignes: [{ description: 'Radis', quantite: 10, unite: 'kg', articleStockType: null, articleStockId: null, prixUnitaire: 10, tauxTVA: 5.5 }],
    }
    const bon = await creerDocument(userId, randomUUID(), contenu)
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', aujourdhui())
    // Conditions à la longueur permise : le numéro du bon ajouté devant ne bloque plus sa facture.
    const premiere = await facturerDocuments(userId, [bon.id], aujourdhui())
    expect((await appel(PATCH, 'PATCH', { id: premiere.id, statut: 'annulee' })).status).toBe(200)
    const cible = { params: Promise.resolve({ id: String(premiere.id) }) }
    for (const exporter of [exporterUbl, exporterFacturx]) expect((await exporter(new NextRequest('http://localhost/api'), cible)).status).toBe(409)
    const seconde = await facturerDocuments(userId, [bon.id], aujourdhui())
    expect(seconde.id).not.toBe(premiere.id)
    expect(seconde).toMatchObject({ statut: 'emise', totalTTC: 105.5 })
  })

  // Fiche du 2026-12-31 : l'export d'une facture émise à un client sans courriel conseillait de compléter la fiche,
  // que la pièce ne relit plus.
  it('l’export d’une facture émise sans courriel dit que l’identité est figée, même après correction de la fiche', async () => {
    await ferme()
    const { id } = await emettre({ quantite: 1, prixUnitaire: 4, tauxTVA: 0 })
    await prisma.client.update({ where: { id: clientId }, data: { email: 'client@example.invalid' } })
    for (const exporter of [exporterUbl, exporterFacturx]) {
      const r = await exporter(new NextRequest('http://localhost/api'), { params: Promise.resolve({ id: String(id) }) })
      const corps = await r.json()
      expect(r.status, JSON.stringify(corps)).toBe(422)
      expect(corps.details.join(' · ')).toMatch(/Adresse électronique de l'acheteur manquante \(BT-49\)/)
      expect(corps.details.join(' · ')).toMatch(/garde l’identité de l’acheteur enregistrée à son émission/)
      expect(corps.details.join(' · ')).not.toContain('renseignez le courriel du client')
    }
  })

  // Fiche du 2026-12-31 : client déménagé entre la livraison et la facture, le PDF disait l'ancienne ville et les
  // fichiers structurés mêlaient l'ancienne rue au nouveau code postal.
  it('la facture d’un bon garde ensemble la rue, le code postal et la ville du bon, même si la fiche a changé depuis', async () => {
    await ferme()
    const contenu: ContenuDocument = {
      type: 'livraison', clientId, date: aujourdhui(), dateValidite: null, dateLivraison: aujourdhui(), objet: 'Radis', notes: '', adresseLivraison: '', categorieOperation: 'biens',
      lignes: [{ description: 'Radis', quantite: 5, unite: 'kg', articleStockType: null, articleStockId: null, prixUnitaire: 3, tauxTVA: 0 }],
    }
    const bon = await creerDocument(userId, randomUUID(), contenu)
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', aujourdhui())
    await prisma.client.update({ where: { id: clientId }, data: { adresse: '9 quai fictif', codePostal: '29200', ville: 'Autre-Essai' } })
    const facture = await facturerDocuments(userId, [bon.id], aujourdhui())
    expect(facture).toMatchObject({ clientAdresse: '2 rue fictive, 64000, Essai', clientCodePostal: '64000', clientVille: 'Essai' })
    // La fiche inchangée : ses colonnes, déjà figées, restent.
    const second = await creerDocument(userId, randomUUID(), contenu)
    await agirSurDocument(userId, second.id, 'emettre')
    await agirSurDocument(userId, second.id, 'livrer', aujourdhui())
    expect(await facturerDocuments(userId, [second.id], aujourdhui())).toMatchObject({ clientAdresse: '9 quai fictif, 29200, Autre-Essai', clientCodePostal: '29200', clientVille: 'Autre-Essai' })
  })

  it('un bon livré avant l’exonération du client se facture après accord, au montant recalculé', async () => {
    await ferme()
    const contenu: ContenuDocument = {
      type: 'livraison', clientId, date: aujourdhui(), dateValidite: null, dateLivraison: aujourdhui(), objet: 'Radis', notes: '', adresseLivraison: '', categorieOperation: 'biens',
      lignes: [{ description: 'Radis', quantite: 10, unite: 'kg', articleStockType: null, articleStockId: null, prixUnitaire: 10, tauxTVA: 5.5 }],
    }
    const livre = await creerDocument(userId, randomUUID(), contenu), brouillon = await creerDocument(userId, randomUUID(), contenu)
    await agirSurDocument(userId, livre.id, 'emettre')
    await agirSurDocument(userId, livre.id, 'livrer', aujourdhui())
    await prisma.client.update({ where: { id: clientId }, data: { exonererTVA: true } })
    await expect(agirSurDocument(userId, brouillon.id, 'emettre')).rejects.toMatchObject({ status: expect.any(Number) })
    await expect(facturerDocuments(userId, [livre.id], aujourdhui())).rejects.toMatchObject({ status: 422, tauxRequis: false })
    expect(await facturerDocuments(userId, [livre.id], aujourdhui(), { fiscalite: true })).toMatchObject({ totalHT: 100, totalTVA: 0, totalTTC: 100 })
  })

  it('refuse ce qui rendrait la pièce illisible ou contradictoire', async () => {
    await ferme()
    expect((await appel(POST, 'POST', piece({ dateEcheance: '2020-01-01' }))).status).toBe(400)
    expect((await appel(POST, 'POST', piece({ quantite: 1.23456, prixUnitaire: 300 }))).status).toBe(400)
    const { id } = await emettre()
    await regler(id, 105.5)
    expect((await appel(PATCH, 'PATCH', { id, modePaiement: 'especes' })).status).toBe(409)
    expect((await lue(id)).modePaiement).not.toBe('especes')
    // Un brouillon d'avant ce refus ne reçoit pas de numéro définitif.
    const brouillon = await emettre({ statut: 'brouillon' })
    await prisma.facture.update({ where: { id: brouillon.id }, data: { dateEcheance: new Date('2020-01-01T00:00:00Z') } })
    expect((await appel(PATCH, 'PATCH', { id: brouillon.id, statut: 'emise' })).status).toBe(400)
    expect((await lue(brouillon.id)).statut).toBe('brouillon')
  })

  it('en francs CFP, la pièce est au franc et s’éteint par un avoir du montant affiché', async () => {
    await ferme({ territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'tgc', siret: null, siren: null, numeroTvaIntracom: null })
    const { id, totalTTC } = await emettre({ quantite: 1.5, prixUnitaire: 333, tauxTVA: 0, devise: 'XPF' })
    expect(totalTTC).toBe(500)
    await emettre({ type: 'avoir', factureOrigineId: id, quantite: 1, prixUnitaire: 500, tauxTVA: 0, devise: 'XPF', objet: 'Annulation' })
    expect((await chargerEncoursCompta(userId, null, FIN_DES_TEMPS)).creances.items).toEqual([])
  })

  it('un reste dû garde la devise de ses versements après un changement de territoire', async () => {
    await ferme()
    const vente = await prisma.venteManuelle.create({ data: { userId, categorie: 'fruits', description: 'Fruits', date: new Date(), montant: 100, montantHT: 94.79, montantTVA: 5.21, tauxTVA: 5.5, paye: false } })
    await regler(vente.id, 20, 'VenteManuelle')
    await prisma.exploitation.update({ where: { userId }, data: { territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'tgc' } })
    const { creances } = await chargerEncoursCompta(userId, null, FIN_DES_TEMPS, 'XPF')
    expect(creances.items.map((i) => [i.montant, monnaieImpayee(i, 'XPF')])).toEqual([[80, 'EUR']])
    await expect(regler(vente.id, 80, 'VenteManuelle')).resolves.toMatchObject({ montant: 80 })
  })

  it('un client professionnel garde des identifiants cohérents', async () => {
    await ferme()
    const pro = await appel(clients.POST, 'POST', { nom: 'Épicerie fictive', type: 'professionnel', siret: '73282932000074' })
    expect(pro.status, JSON.stringify(pro.json)).toBe(201)
    const id = pro.json.data.id
    expect((await appel(clients.PATCH, 'PATCH', { id, type: 'particulier', siret: '73282932000074' })).status).toBe(400)
    expect((await appel(clients.PATCH, 'PATCH', { id, siret: '73282932000074', siren: '552100554' })).status).toBe(400)
    expect(await prisma.client.findUniqueOrThrow({ where: { id } })).toMatchObject({ type: 'professionnel', siret: '73282932000074' })
    expect((await appel(clients.PATCH, 'PATCH', { id, type: 'particulier', siret: null, siren: null, tvaIntra: null })).status).toBe(200)
  })

  it('à 0 %, aucune TVA n’est acceptée, en vente comme en dépense', async () => {
    await ferme()
    const corps = { date: aujourdhui(), description: 'Essai', montant: 100, montantHT: 99.99, montantTVA: 0.01, tauxTVA: 0 }
    expect((await appel(ventes.POST, 'POST', { ...corps, categorie: 'legumes' })).status).toBe(400)
    expect((await appel(depenses.POST, 'POST', { ...corps, categorie: 'fournitures' })).status).toBe(400)
  })
})
