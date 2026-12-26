/**
 * Onglet Impayées et bilan : même total, au-delà de 5 000 ventes saisies et de
 * 1 000 ventes d'élevage (FB-IBPVRH).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as bilanRoute } from '../bilan/route'
import { GET as impayeesRoute } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('créances de l’onglet Impayées et du bilan', () => {
  let userId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const impayees = async () => {
    const r = await impayeesRoute()
    expect(r.status).toBe(200)
    return r.json()
  }
  const creancesDuBilan = async () =>
    (await (await bilanRoute(new NextRequest('http://localhost/api/comptabilite/bilan?year=2026'))).json()).actif.creances
  const panier = (montant: number, date: string) => ({ userId, date: new Date(date), categorie: 'legumes', description: `Panier à ${montant}`, montant, paye: false })
  const facture = (extra: object = {}) => prisma.facture.create({ data: { userId, numero: `F-${randomUUID().slice(0, 8)}`, date: new Date('2026-05-02'), statut: 'emise', clientNom: 'Client fictif', objet: 'Tomme', totalHT: 200, totalTVA: 11, totalTTC: 211, emetteurSnapshot: { devise: 'EUR', iban: 'IBAN-FICTIF' }, ...extra } })

  it('une vente de 100 € puis 5 000 paniers à 10 € : 50 100 € dus, comme au bilan', async () => {
    await prisma.venteManuelle.create({ data: { ...panier(100, '2026-01-05'), clientNom: 'Restaurant fictif' } })
    await prisma.venteManuelle.createMany({ data: Array.from({ length: 5000 }, () => panier(10, '2026-06-01')) })
    const { nombre, totaux, data } = await impayees()
    expect({ nombre, totaux, lignes: data.length }).toEqual({ nombre: 5001, totaux: [{ monnaie: 'EUR', montant: 50100 }], lignes: 5000 })
    expect(await creancesDuBilan()).toBe(50100)
    // Les plus anciennes d'abord : la créance qui traîne reste à l'écran.
    expect(data[0]).toMatchObject({ source: 'VenteManuelle', montant: 100, monnaie: 'EUR', client: 'Restaurant fictif' })
  }, 60_000)

  it('1 001 ventes d’élevage et une vente facturée : chacune compte une fois', async () => {
    const tomme = await facture()
    const vente = (prix: number, date: string, factureId: number | null = null) => ({ userId, date: new Date(date), type: 'oeufs', quantite: 1, unite: 'douzaine', prixUnitaire: prix, prixTotal: prix, paye: false, factureId })
    await prisma.venteProduit.createMany({ data: [vente(100, '2026-01-05'), ...Array.from({ length: 1000 }, () => vente(5, '2026-06-01')), vente(211, '2026-05-02', tomme.id)] })
    // Chaque vente non facturée a sa copie en comptabilité, comme à la saisie.
    const nonFacturees = await prisma.venteProduit.findMany({ where: { userId, factureId: null } })
    await prisma.venteManuelle.createMany({ data: nonFacturees.map((v) => ({ ...panier(v.prixTotal, '2026-06-01'), date: v.date, auto: true, sourceType: 'vente_produit', sourceId: v.id })) })
    const { nombre, totaux, data } = await impayees()
    expect({ nombre, totaux, lignes: data.length }).toEqual({ nombre: 1002, totaux: [{ monnaie: 'EUR', montant: 5311 }], lignes: 1002 })
    expect(await creancesDuBilan()).toBe(5311)
    expect(data.filter((l: { montant: number }) => l.montant === 211)).toEqual([expect.objectContaining({ source: 'Facture', id: tomme.id })])
  }, 60_000)

  it('sépare les devises, et ne renvoie pas les coordonnées figées sur la facture', async () => {
    const piece = await facture()
    await facture({ type: 'avoir', factureOrigineId: piece.id, date: new Date('2027-01-08'), totalHT: 100, totalTVA: 5.5, totalTTC: 105.5 })
    await facture({ date: new Date('2026-12-01'), emetteurSnapshot: { devise: 'USD' } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'tgc', territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', adresseSiege: '1 rue fictive', codePostal: '98800', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    await prisma.venteManuelle.create({ data: panier(1200, '2026-06-01') })
    const corps = await impayees()
    expect(corps.totaux).toEqual([{ monnaie: 'EUR', montant: 105.5 }, { monnaie: 'XPF', montant: 1200 }, { monnaie: '', montant: 211 }])
    expect(corps.data.map((l: { monnaie: string | null; montant: number }) => [l.monnaie, l.montant])).toEqual([['EUR', 105.5], ['XPF', 1200], [null, 211]])
    expect(JSON.stringify(corps)).not.toContain('IBAN-FICTIF')
  })
})
