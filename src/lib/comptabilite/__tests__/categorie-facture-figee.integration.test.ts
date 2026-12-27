/**
 * Le compte d'une facture émise ne change plus avec la fiche du produit
 * (FB-BLXR5Y) : une bouteille de lait cru facturée au 701500 passait au 708000
 * dès que le catalogue la classait « Autre », et une ligne classée par son seul
 * libellé suivait la catégorie donnée ensuite au produit.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { PATCH, POST } from '@/app/api/comptabilite/factures/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('compte comptable d’une facture émise', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme(nom: string, fiche: { categorie: string | null; laitCruLitres?: number }) {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    const produit = await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom, prix: 2.11, unite: 'pièce', stockDispo: 100, ...fiche } })
    const appel = async (methode: 'POST' | 'PATCH', data: object) => {
      const r = await (methode === 'POST' ? POST : PATCH)(new NextRequest('http://localhost/api/comptabilite/factures', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }))
      const json = await r.json()
      expect(r.status, JSON.stringify(json)).toBeLessThan(300)
      return json.data as { id: number }
    }
    const facturer = (statut: 'emise' | 'brouillon') => appel('POST', {
      type: 'facture', statut, clientNom: 'Client fictif', objet: nom, totalHT: 20, totalTVA: 1.1, totalTTC: 21.1, cleCreationStock: randomUUID(),
      lignes: [{ description: nom, quantite: 10, unite: 'pièce', prixUnitaire: 2, tauxTVA: 5.5, montantHT: 20, montantTVA: 1.1, montantTTC: 21.1, articleStockType: 'boutique', articleStockId: String(produit.id) }],
    })
    const classer = (categorie: string | null) => prisma.produitBoutique.update({ where: { id: produit.id }, data: { categorie } })
    /** Comptes de vente crédités, en centimes. */
    const ventes = async () => {
      const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${new Date().getFullYear()}`))
      const texte = await r.text()
      expect(r.status, texte.slice(0, 300)).toBe(200)
      const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
      const [compte, credit] = ['CompteNum', 'Credit'].map((colonne) => entete.indexOf(colonne))
      const parCompte: Record<string, number> = {}
      for (const l of lignes) if (l[compte].startsWith('7')) parCompte[l[compte]] = (parCompte[l[compte]] ?? 0) + Math.round(Number(l[credit].replace(',', '.')) * 100)
      return parCompte
    }
    const ateliers = async () => (await prisma.ligneFacture.findMany({ where: { facture: { userId } }, orderBy: { id: 'asc' }, select: { atelier: true } })).map((l) => l.atelier)
    return { facturer, classer, ventes, ateliers, appel }
  }

  it('une bouteille de lait cru reste au 701500, même classée « Autre » ensuite', async () => {
    const f = await ferme('Bouteille 1 L', { categorie: null, laitCruLitres: 1 })
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701500': 2000 })
    await f.classer('autre')
    expect(await f.ventes()).toEqual({ '701500': 2000 })
    // Le lait déclaré passe avant la catégorie, comme pour une commande en ligne.
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701500': 4000 })
    expect(await f.ateliers()).toEqual(['elevage', 'elevage'])
  })

  it('la catégorie changée après coup ne déplace pas la vente, et vaut pour les factures suivantes', async () => {
    const f = await ferme('Panier', { categorie: 'legumes' })
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701100': 2000 })
    await f.classer('autre')
    expect(await f.ventes()).toEqual({ '701100': 2000 })
    // Le nouveau classement s'applique à partir de la facture suivante.
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701100': 2000, '708000': 2000 })
  })

  it('une fiche qui ne dit rien : le compte trouvé par le libellé se garde aussi, comme l’atelier', async () => {
    const f = await ferme('Carottes', { categorie: null })
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701100': 2000 })
    await f.classer('oeufs')
    expect(await f.ventes()).toEqual({ '701100': 2000 })
    await f.facturer('emise')
    expect(await f.ventes()).toEqual({ '701100': 2000, '701300': 2000 })
    expect(await f.ateliers()).toEqual(['autre', 'elevage'])
  })

  it('un brouillon prend le compte du jour de son émission, pas celui de sa saisie', async () => {
    const f = await ferme('Panier', { categorie: 'legumes' })
    const { id } = await f.facturer('brouillon')
    await f.classer('oeufs')
    await f.appel('PATCH', { id, statut: 'emise' })
    expect(await f.ventes()).toEqual({ '701300': 2000 })
    await f.classer('autre')
    expect(await f.ventes()).toEqual({ '701300': 2000 })
    expect(await f.ateliers()).toEqual(['elevage'])
  })

  it('une facture antérieure à cette règle se classe comme avant, d’après la fiche actuelle', async () => {
    const f = await ferme('Panier', { categorie: 'legumes' })
    const { id } = await f.facturer('emise')
    await prisma.ligneFacture.updateMany({ where: { factureId: id }, data: { categorieComptable: null, atelier: null } })
    expect(await f.ventes()).toEqual({ '701100': 2000 })
    await f.classer('miel')
    expect(await f.ventes()).toEqual({ '701600': 2000 })
  })
})
