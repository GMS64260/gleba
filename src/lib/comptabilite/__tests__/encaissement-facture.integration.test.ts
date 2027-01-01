/**
 * Acompte reçu sur une facture (décision du 2026-12-26) : son PDF réclamait
 * toujours la totalité. Il montre ce qui est déjà réglé et le reste à payer ;
 * le Factur-X, lui, garde la facture telle qu'émise.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { textePdf } from './texte-pdf'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

// La police du PDF/A-3 est incorporée : son texte ne se relit pas. Le dessin demandé par la route, si, en police standard.
const facturx = vi.hoisted(() => ({ xml: '', dessin: async (): Promise<Buffer> => { throw new Error('aucun Factur-X dessiné') } }))
vi.mock('@/lib/facture-pdf', async (original) => {
  const reel = await original<typeof import('@/lib/facture-pdf')>()
  return { ...reel, genererPdfFacture: (...[facture, emetteur, options]: Parameters<typeof reel.genererPdfFacture>) => {
    if (options?.facturX) facturx.xml = options.facturX.xml
    if (options?.facturX) facturx.dessin = () => reel.genererPdfFacture(facture, emetteur, { ...options, facturX: null })
    return reel.genererPdfFacture(facture, emetteur, options)
  } }
})

import prisma from '@/lib/prisma'
import { GET as facturxRoute } from '@/app/api/comptabilite/factures/[id]/facturx/route'
import { GET as pdfRoute } from '@/app/api/comptabilite/factures/[id]/pdf/route'
import { GET as ublRoute } from '@/app/api/comptabilite/factures/[id]/ubl/route'
import { POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { chargerCible } from '@/lib/commercial/envois'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'
import { lireEncaissementFacture } from '../encaissement-facture'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)

/** Kilos à 10 € HT, TVA 5,5 %. */
const legumes = (quantite: number) => {
  const totalHT = quantite * 10, totalTVA = quantite * 0.55, totalTTC = quantite * 10.55
  return { totalHT, totalTVA, totalTTC, lignes: [{ description: 'Légumes', quantite, unite: 'kg', prixUnitaire: 10, tauxTVA: 5.5, montantHT: totalHT, montantTVA: totalTVA, montantTTC: totalTTC }] }
}

describe.skipIf(!active)('acompte reçu sur une facture', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function facturer() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siret: '73282932000074', siren: '732829320', numeroTvaIntracom: 'FR44732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const client = await prisma.client.create({ data: { userId, nom: 'Client fictif', type: 'particulier', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai', email: 'client@example.invalid' } })
    const emettre = async (corps: object) => {
      const r = await creerPiece(new NextRequest('http://localhost/api/comptabilite/factures', { method: 'POST', body: JSON.stringify({ clientId: client.id, clientNom: client.nom, date: '2026-12-20', statut: 'emise', ...corps }) }))
      const json = await r.json()
      expect(r.status, JSON.stringify(json)).toBe(201)
      return json.data as { id: number; numero: string }
    }
    const { id } = await emettre({ type: 'facture', ...legumes(10) })
    const facture = () => prisma.facture.findUniqueOrThrow({ where: { id } })
    const regler = (montant: number, date: string, modeReglement: 'Virement' | 'Espèces', extra: object = {}) => enregistrerReglement(userId, userId, { type: 'Facture', id, montant, date: jour(date), modeReglement, cleIdempotence: randomUUID(), ...extra })
    const lire = async () => lireEncaissementFacture(prisma, userId, await facture())
    const pdf = async (route: typeof pdfRoute = pdfRoute) => {
      const r = await route(new NextRequest(`http://localhost/api/comptabilite/factures/${id}/pdf`), { params: Promise.resolve({ id: String(id) }) })
      expect(r.status).toBe(200)
      return Buffer.from(await r.arrayBuffer())
    }
    const texteFacturx = async () => { await pdf(facturxRoute); return textePdf(await facturx.dessin()) }
    return { userId, id, emettre, facture, regler, lire, pdf, texteFacturx }
  }

  it('un acompte : le PDF, et celui envoyé au client, disent le réglé et le reste ; le Factur-X ne bouge pas', async () => {
    const f = await facturer()
    const avant = textePdf(await f.pdf())
    expect(avant).toMatch(/Net à payer TTC\n105,50 €/)
    expect(avant).not.toMatch(/Déjà réglé|Reste à payer/)
    expect(await f.lire()).toBeNull()

    await f.regler(40, '2026-12-22', 'Virement')
    expect(await f.lire()).toEqual({ regle: 4000, avoirs: 0, reste: 6550, versement: expect.objectContaining({ date: jour('2026-12-22'), modeReglement: 'Virement' }), rembourse: false })
    const envoye = await (await chargerCible(f.userId, { type: 'facture', id: String(f.id) })).pdf()
    for (const texte of [textePdf(await f.pdf()), textePdf(envoye)]) {
      expect(texte).toMatch(/Total TTC\n105,50 €\nDéjà réglé le 22\/12\/2026 \(Virement\)\n- 40,00 €\nReste à payer\n65,50 €/)
      expect(texte).not.toContain('Net à payer')
    }
    expect((await f.pdf(facturxRoute)).toString('latin1')).toContain('/AFRelationship')
  })

  it('un second versement, puis le solde : « en plusieurs fois », puis seulement « Payée le »', async () => {
    const f = await facturer()
    const { id: premier } = await f.regler(40, '2026-12-22', 'Virement')
    await f.regler(20.5, '2026-12-24', 'Espèces')
    expect(textePdf(await f.pdf())).toMatch(/Déjà réglé en plusieurs fois\n- 60,50 €\nReste à payer\n45,00 €/)
    // Un versement annulé ne compte plus.
    await annulerReglement(f.userId, f.userId, premier, 'Saisie par erreur')
    expect(await f.lire()).toMatchObject({ regle: 2050, reste: 8500, versement: { modeReglement: 'Espèces' } })
    await f.regler(85, '2026-12-26', 'Virement')
    expect((await f.facture()).statut).toBe('payee')
    const solde = textePdf(await f.pdf())
    expect(solde).toMatch(/Net à payer TTC\n105,50 €/)
    // Deux moyens de paiement : chacun avec son montant, sur le PDF et sur sa copie envoyée (fiche du 2027-01-01).
    const envoye = textePdf(await (await chargerCible(f.userId, { type: 'facture', id: String(f.id) })).pdf())
    for (const texte of [solde, envoye]) expect(texte).toContain('Payée le 26/12/2026 — Paiement mixte : Espèces 20,50 €, Virement 85,00 €')
    expect(solde).not.toMatch(/Déjà réglé|Reste à payer/)
    // Le Factur-X garde la facture telle qu'émise, le 20 : ni son XML ni son PDF ne la disent payée.
    const emise = await f.texteFacturx()
    expect(emise).toMatch(/Net à payer TTC\n105,50 €/)
    expect(emise).not.toContain('Payée')
  })

  it('payée le jour de l’émission puis remboursée en partie : les deux exports gardent ce paiement, le suivi dit le reste', async () => {
    const f = await facturer()
    await f.regler(40, '2026-12-20', 'Virement')
    await f.regler(65.5, '2026-12-20', 'Espèces')
    const xml = async () => {
      const r = await ublRoute(new NextRequest(`http://localhost/api/comptabilite/factures/${f.id}/ubl`), { params: Promise.resolve({ id: String(f.id) }) })
      expect(r.status).toBe(200)
      return await r.text()
    }
    const avant = await xml()
    expect(avant).toMatch(/PrepaidAmount currencyID="EUR">105\.50<[\s\S]*PayableAmount currencyID="EUR">0\.00</)
    const visible = await f.texteFacturx()
    expect(visible).toContain('Payée le 20/12/2026 — Paiement mixte : Virement 40,00 €, Espèces 65,50 €')

    await f.regler(2.4, '2026-12-21', 'Virement', { remboursement: true })
    expect((await f.facture()).statut).toBe('emise')
    expect(await f.lire()).toMatchObject({ regle: 10310, reste: 240, rembourse: true })
    expect(textePdf(await f.pdf())).toMatch(/Reste à payer\n2,40 €/)
    expect(await xml()).toBe(avant)
    expect(await f.texteFacturx()).toBe(visible)
    // Soldée à nouveau le lendemain : toujours le même document.
    await f.regler(2.4, '2026-12-22', 'Virement')
    expect(await xml()).toBe(avant)
  })

  // Fiche du 2027-01-01 : 7,37 € reçus deux jours avant l'émission, et les deux exports réclamaient encore les 18,90 €.
  it('une avance reçue avant l’émission : les deux exports la déduisent, et ce qui arrive ensuite n’y change rien', async () => {
    const f = await facturer()
    await f.regler(7.37, '2026-12-17', 'Virement')
    const appeler = async (route: typeof ublRoute) => {
      const r = await route(new NextRequest(`http://localhost/api/comptabilite/factures/${f.id}/export`), { params: Promise.resolve({ id: String(f.id) }) })
      expect(r.status).toBe(200)
      return r
    }
    const lireExports = async () => ({ ubl: await (await appeler(ublRoute)).text(), pdf: await f.texteFacturx(), cii: facturx.xml })
    const emis = await lireExports()
    expect(emis.ubl).toMatch(/TaxInclusiveAmount currencyID="EUR">105\.50<[\s\S]*PrepaidAmount currencyID="EUR">7\.37<[\s\S]*PayableAmount currencyID="EUR">98\.13</)
    expect(emis.cii).toMatch(/<ram:GrandTotalAmount>105\.50<[\s\S]*<ram:TotalPrepaidAmount>7\.37<[\s\S]*<ram:DuePayableAmount>98\.13</)
    // Encore à payer : le cadre de facturation n'est pas celui d'une facture acquittée.
    expect(emis.ubl).toContain('<cbc:ProfileID>B1</cbc:ProfileID>')
    expect(emis.pdf).toMatch(/Déjà réglé le 17\/12\/2026 \(Virement\)\n- 7,37 €\nReste à payer\n98,13 €/)
    // Un autre acompte, le solde, puis un remboursement, tous après l'émission.
    for (const [montant, date, extra] of [[50, '2026-12-22', {}], [48.13, '2026-12-23', {}], [10, '2026-12-24', { remboursement: true }]] as const) {
      await f.regler(montant, date, 'Espèces', extra)
      expect(await lireExports()).toEqual(emis)
    }
  })

  it('une partie rendue au client : le réglé est net, et le PDF ne parle pas de plusieurs paiements', async () => {
    const f = await facturer()
    await f.regler(60, '2026-12-22', 'Virement')
    await f.regler(20, '2026-12-24', 'Virement', { remboursement: true })
    expect(textePdf(await f.pdf())).toMatch(/Déjà réglé, remboursement déduit\n- 40,00 €\nReste à payer\n65,50 €/)
  })

  it('un avoir partiel se déduit du reste à payer, et l’avoir garde son propre PDF', async () => {
    const f = await facturer()
    await f.regler(40, '2026-12-22', 'Virement')
    const avoir = await f.emettre({ type: 'avoir', factureOrigineId: f.id, date: '2026-12-23', notes: 'Retour partiel', ...legumes(1) })
    expect(textePdf(await f.pdf())).toMatch(/- 40,00 €\nAvoir déduit\n- 10,55 €\nReste à payer\n54,95 €/)
    expect(await lireEncaissementFacture(prisma, f.userId, await prisma.facture.findUniqueOrThrow({ where: { id: avoir.id } }))).toBeNull()
  })
})
