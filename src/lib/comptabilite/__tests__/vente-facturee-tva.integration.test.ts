/**
 * FB-E1G6DS : une vente TTC se ventile une seule fois. Facturée, une vente de
 * cire à 10,17 € au taux de 20 % donnait 1,70 € de TVA dans l'aide CA3 et
 * 1,69 € au FEC ; à 2,01 €, 0,34 € en direct et 0,33 € une fois facturée.
 */
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { PATCH as modifierAbattage } from '@/app/api/elevage/abattages/route'
import { PATCH as modifierBois } from '@/app/api/arbres/bois/[id]/route'
import { PATCH as modifierFruits } from '@/app/api/arbres/recoltes/[id]/route'
import { GET as exporterFacturx } from '@/app/api/comptabilite/factures/[id]/facturx/route'
import { GET as exporterUbl } from '@/app/api/comptabilite/factures/[id]/ubl/route'
import { PATCH as modifierRecolte } from '@/app/api/recoltes/[id]/route'
import { PATCH as modifierVente } from '@/app/api/elevage/ventes/route'
import { createVenteFromVenteProduit } from '@/lib/auto-compta'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { appeler, BASE_JETABLE, creerFerme, soldesFec, total } from './fixtures/ferme-comptable'

const JOUR = new Date('2026-12-10T10:00:00.000Z')

describe.skipIf(!BASE_JETABLE)('FB-E1G6DS : la même TVA en direct, facturée, à l’aide CA3 et au FEC', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  /** HT et TVA de l'exercice, selon l'aide CA3 puis selon le FEC. */
  async function lire(userId: string) {
    const { collectee } = await computeTvaPeriode(userId, new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59, 999))
    const fec = await soldesFec()
    return {
      ca3: [collectee.baseTotal, collectee.total],
      fec: [total(Object.entries(fec).filter(([compte]) => compte.startsWith('70')).map(([, solde]) => -solde)), total([-(fec['445700'] ?? 0)])],
    }
  }
  /** Montants gardés sur la seule facture de la ferme : pièce, ligne et total du taux. */
  async function facture(userId: string) {
    const f = await prisma.facture.findFirstOrThrow({ where: { userId }, include: { lignes: true } })
    const taux = Object.values(f.totauxParTauxTva as Record<string, { ht: number; tva: number; ttc: number }>)
    return {
      piece: [f.totalHT, f.totalTVA, f.totalTTC],
      ligne: f.lignes.map((l) => [l.montantHT, l.montantTVA, l.montantTTC]).flat(),
      taux: taux.map((t) => [t.ht, t.tva, t.ttc]).flat(),
    }
  }
  const vendreCire = async (userId: string, prix: number) => {
    const vente = await prisma.venteProduit.create({ data: { userId, date: JOUR, type: 'cire', quantite: 1, unite: 'kg', prixUnitaire: prix, prixTotal: prix, tauxTVA: 20, paye: false } })
    await createVenteFromVenteProduit(userId, vente)
    return vente
  }

  it.each([[10.17, 8.48, 1.69], [2.01, 1.68, 0.33], [100.05, 83.38, 16.67]])('cire à %d € : %d € HT et %d € de TVA, avant comme après la facture', async (prix, ht, tva) => {
    const userId = await creerFerme()
    const vente = await vendreCire(userId, prix)
    expect(await prisma.venteManuelle.findFirst({ where: { userId }, select: { montantHT: true, montantTVA: true, montant: true } })).toEqual({ montantHT: ht, montantTVA: tva, montant: prix })
    expect(await lire(userId)).toEqual({ ca3: [ht, tva], fec: [ht, tva] })

    await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true })
    expect(await facture(userId)).toEqual({ piece: [ht, tva, prix], ligne: [ht, tva, prix], taux: [ht, tva, prix] })
    expect(await lire(userId)).toEqual({ ca3: [ht, tva], fec: [ht, tva] })
  })

  it('la facture électronique porte la même TVA : UBL et Factur-X ne la refusent pas', async () => {
    const userId = await creerFerme()
    await prisma.exploitation.update({ where: { userId }, data: { siret: '73282932000074', siren: '732829320' } })
    const client = await prisma.client.create({ data: { userId, nom: 'Client fictif', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai', email: 'client@example.invalid' } })
    const vente = await vendreCire(userId, 10.17)
    await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true, clientId: client.id })
    const { id } = await prisma.facture.findFirstOrThrow({ where: { userId } })
    const exporter = (route: typeof exporterUbl) => route(new NextRequest('http://localhost/api/comptabilite/factures'), { params: Promise.resolve({ id: String(id) }) })
    const ubl = await exporter(exporterUbl)
    const xml = await ubl.text()
    expect(ubl.status, xml).toBe(200)
    expect(['TaxableAmount', 'TaxAmount', 'TaxInclusiveAmount'].map((montant) => xml.match(new RegExp(`<cbc:${montant} [^>]*>([^<]*)`))?.[1])).toEqual(['8.48', '1.69', '10.17'])
    expect((await exporter(exporterFacturx)).status).toBe(200)
  })

  it('une facture émise avant la règle se lit comme au FEC, sans être réécrite', async () => {
    const userId = await creerFerme()
    const vente = await vendreCire(userId, 100.05)
    await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true })
    // Telle que l'ancien calcul l'enregistrait : HT et TVA non arrondis, arrondis chacun de son côté par taux.
    const ht = 100.05 / 1.2, tva = 100.05 - ht
    await prisma.facture.updateMany({ where: { userId }, data: { totalHT: ht, totalTVA: tva, totauxParTauxTva: { '20': { ht: 83.38, tva: 16.68, ttc: 100.05 } } } })
    await prisma.ligneFacture.updateMany({ where: { facture: { userId } }, data: { montantHT: ht, montantTVA: tva } })
    expect(await lire(userId)).toEqual({ ca3: [83.38, 16.67], fec: [83.38, 16.67] })
    expect((await prisma.facture.findFirstOrThrow({ where: { userId } })).totauxParTauxTva).toEqual({ '20': { ht: 83.38, tva: 16.68, ttc: 100.05 } })
  })

  /** Chaque atelier qui facture une vente, par le corps que son écran envoie. */
  const ATELIERS: Array<[string, (userId: string) => Promise<void>, [number, number, number]]> = [
    ['abattage à 20 %', async (userId) => {
      const { id } = await prisma.abattage.create({ data: { userId, date: JOUR, destination: 'vente', prixVente: 2.01, quantite: 1 } })
      await appeler(modifierAbattage, 'elevage/abattages', 'PATCH', { id, creerFacture: true, tauxTVA: 20 })
    }, [1.68, 0.33, 2.01]],
    ['récolte du potager', async (userId) => {
      const espece = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId } })
      const { id } = await prisma.recolte.create({ data: { userId, especeId: espece.id, date: new Date('2026-12-09T00:00:00Z'), quantite: 3, unite: 'kg', statut: 'en_stock' } })
      await appeler(modifierRecolte, `recoltes/${id}`, 'PATCH', { statut: 'vendu', dateVente: '2026-12-10', prixKg: 3.39, prixTotal: 10.17, quantiteVendue: 3, clientId: null, clientNom: 'Client fictif', creerFacture: true }, String(id))
    }, [9.64, 0.53, 10.17]],
    ['fruits du verger', async (userId) => {
      const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
      const { id } = await prisma.recolteArbre.create({ data: { userId, arbreId: arbre.id, date: new Date('2026-12-09T00:00:00Z'), quantite: 3, statut: 'en_stock' } })
      await appeler(modifierFruits, `arbres/recoltes/${id}`, 'PATCH', { statut: 'vendu', prixKg: 3.39, prixTotal: 10.17, clientId: null, clientNom: 'Client fictif', creerFacture: true, paye: false, modeReglement: null }, String(id))
    }, [9.64, 0.53, 10.17]],
    ['bois du verger', async (userId) => {
      const arbre = await prisma.arbre.create({ data: { userId, nom: 'Noyer fictif', type: 'fruitier', espece: 'Noyer', posX: 0, posY: 0 } })
      const { id } = await prisma.productionBois.create({ data: { userId, arbreId: arbre.id, date: new Date('2026-12-09T00:00:00Z'), type: 'elagage', volumeM3: 0.2, statut: 'en_stock' } })
      await appeler(modifierBois, `arbres/bois/${id}`, 'PATCH', { statut: 'vendu', dateVente: '2026-12-10T10:00:00.000Z', prixVente: 10.17, clientId: null, clientNom: 'Client fictif', destination: 'vente', creerFacture: true, paye: false, modeReglement: null }, String(id))
    }, [9.25, 0.92, 10.17]],
  ]
  it.each(ATELIERS)('%s : facture au centime, égale à l’aide CA3 et au FEC', async (_nom, facturer, [ht, tva, ttc]) => {
    const userId = await creerFerme()
    await facturer(userId)
    expect(await facture(userId)).toEqual({ piece: [ht, tva, ttc], ligne: [ht, tva, ttc], taux: [ht, tva, ttc] })
    expect(await lire(userId)).toEqual({ ca3: [ht, tva], fec: [ht, tva] })
  })

  it('ferme en franchise : aucune taxe sur la facture, le prix entier en produit', async () => {
    const userId = await creerFerme('franchise-293b')
    const vente = await vendreCire(userId, 10.17)
    await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true })
    expect(await facture(userId)).toEqual({ piece: [10.17, 0, 10.17], ligne: [10.17, 0, 10.17], taux: [10.17, 0, 10.17] })
    expect(await lire(userId)).toEqual({ ca3: [0, 0], fec: [10.17, 0] })
  })
})
