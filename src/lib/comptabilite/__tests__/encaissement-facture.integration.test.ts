/**
 * Acompte reçu sur une facture (décision du 2026-12-26) : son PDF réclamait
 * toujours la totalité. Il montre ce qui est déjà réglé et le reste à payer ;
 * le Factur-X, lui, garde la facture telle qu'émise.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as facturxRoute } from '@/app/api/comptabilite/factures/[id]/facturx/route'
import { GET as pdfRoute } from '@/app/api/comptabilite/factures/[id]/pdf/route'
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

/** Texte imprimé d'un PDF aux polices standard : une ligne par appel de dessin. */
function textePdf(pdf: Buffer): string {
  const lignes: string[] = []
  for (let i = pdf.indexOf('stream\n'); i >= 0; i = pdf.indexOf('stream\n', i + 7)) {
    let flux: string
    try { flux = inflateSync(pdf.subarray(i + 7, pdf.indexOf('endstream', i))).toString('latin1') } catch { continue }
    for (const [, tj] of flux.matchAll(/\[([^\]]*)\] TJ/g)) lignes.push([...tj.matchAll(/<([0-9a-f]*)>/gi)].map(([, hex]) => new TextDecoder('windows-1252').decode(Buffer.from(hex, 'hex'))).join(''))
  }
  return lignes.join('\n')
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
    return { userId, id, emettre, facture, regler, lire, pdf }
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
    expect(solde).toMatch(/Payée le 26\/12\/2026/)
    expect(solde).not.toMatch(/Déjà réglé|Reste à payer/)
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
