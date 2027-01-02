/**
 * Fiches du 2027-01-01 : après la clôture de décembre, un crédit du 30 se classait en dépôt d'espèces sans
 * entrer au fichier archivé, et un virement du 31 au 1er laissait 26,32 € ouverts au compte de transit.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { POST as banque } from '@/app/api/comptabilite/banque/route'
import { GET as lister, POST as clore } from '@/app/api/comptabilite/clotures/route'
import { POST as rouvrir } from '@/app/api/comptabilite/clotures/[id]/reouverture/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { verrouillerExercice } from '@/lib/comptabilite/cloture.server'
import { importerReleve } from '@/lib/comptabilite/banque/service'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const C = 'comptabilite/clotures'
const REFUS = { code: 'EXERCICE_CLOS', exercice: 2025, error: expect.stringMatching(/L’exercice 2025 est clos : rien n’a été enregistré/) }

describe.skipIf(!BASE_JETABLE)('banque et exercice clos', () => {
  let userId: string
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-15T10:00:00.000Z') }); userId = await creerFerme('franchise-293b') })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  const agir = async (corps: object) => {
    const r = (await banque(new NextRequest('http://localhost/api/comptabilite/banque', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })))!
    return { statut: r.status, corps: await r.json() }
  }
  const compte = async (nom: string, csv: string) => {
    const { id } = await prisma.compteBancaire.create({ data: { userId, nom, devise: 'EUR' } })
    await importerReleve(userId, id, 'Date;Libellé;Montant\n' + csv)
    return prisma.operationBancaire.findMany({ where: { compteId: id }, orderBy: { date: 'asc' } })
  }
  const clore2025 = async () => {
    const { controles } = (await appeler(lister, `${C}?controles=2025`)).data
    return (await appeler(clore, C, 'POST', { annee: 2025, vus: controles.map((c: { cle: string }) => c.cle), note: null })).data.id as number
  }
  const rouvrir2025 = (id: number) => appeler(rouvrir, `${C}/x/reouverture`, 'POST', { motif: 'Dépôt oublié' }, String(id))
  const fec = async (annee: number) => (await (await (fecRoute as unknown as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${annee}`))).text())
  const vente = (date: string, plus: object = {}) => prisma.venteManuelle.create({ data: { userId, date: new Date(`${date}T12:00:00Z`), categorie: 'legumes', description: 'Paniers', montant: 40, paye: false, ...plus } })
  const regler = (id: number, date: string) => enregistrerReglement(userId, userId, { type: 'VenteManuelle', id, montant: 40, date: new Date(`${date}T12:00:00Z`), modeReglement: 'CB', cleIdempotence: randomUUID() })

  it('dépôt d’espèces d’un jour clos : refusé, la ligne reste libre ; rouvert, il entre ; reclos, il ne se défait plus', async () => {
    await vente('2025-12-20')
    const [depot, retrait] = await compte('Courant', '30/12/2025;Dépôt;11,31\n05/01/2026;Retrait;-20,00')
    const id = await clore2025(), archive = await fec(2025)
    const classer = (operationId: string, annuler = false) => agir({ action: 'especes', operationId, annuler })

    expect(await classer(depot.id)).toMatchObject({ statut: 409, corps: REFUS })
    expect((await prisma.operationBancaire.findUniqueOrThrow({ where: { id: depot.id } })).famille).toBe('releve')
    // Le retrait de janvier, lui, se classe et se défait.
    expect((await classer(retrait.id)).statut).toBe(200)
    expect((await classer(retrait.id, true)).statut).toBe(200)

    await rouvrir2025(id)
    expect(await fec(2025)).toBe(archive)
    expect((await classer(depot.id)).statut).toBe(200)
    expect(await soldesFec(2025)).toMatchObject({ '512000': 11.31, '580000': 0 })
    await clore2025()
    expect(await classer(depot.id, true)).toMatchObject({ statut: 409, corps: REFUS })
    expect((await prisma.operationBancaire.findUniqueOrThrow({ where: { id: depot.id } })).famille).toBe('especes')
  })

  it('virement du 31 au 1er : ni relié ni défait quand décembre est clos', async () => {
    await vente('2025-12-20')
    const [sortie] = await compte('Courant', '31/12/2025;Vers livret;-26,32'), [entree] = await compte('Livret', '01/01/2026;Du courant;26,32')
    const relier = () => agir({ action: 'virement', sortieId: sortie.id, entreeId: entree.id })
    const id = await clore2025()

    expect(await relier()).toMatchObject({ statut: 409, corps: REFUS })
    expect(await prisma.virementBancaire.count({ where: { userId } })).toBe(0)
    expect((await soldesFec(2026))['580000']).toBeUndefined()

    await rouvrir2025(id)
    const { statut, corps } = await relier()
    expect(statut).toBe(200)
    await clore2025()
    // L'ouverture reprend le transit, l'arrivée du 1er le solde.
    expect(await soldesFec(2026)).toMatchObject({ '580000': 0 })
    expect(await agir({ action: 'annuler-virement', virementId: corps.data.id })).toMatchObject({ statut: 409, corps: REFUS })
    expect(await soldesFec(2026)).toMatchObject({ '580000': 0 })
  })

  it('un virement de janvier se relie et se défait, décembre clos', async () => {
    await vente('2025-12-20')
    const [sortie] = await compte('Courant', '02/01/2026;Vers livret;-26,32'), [entree] = await compte('Livret', '03/01/2026;Du courant;26,32')
    await clore2025()
    const { statut, corps } = await agir({ action: 'virement', sortieId: sortie.id, entreeId: entree.id })
    expect(statut).toBe(200)
    expect((await agir({ action: 'annuler-virement', virementId: corps.data.id })).statut).toBe(200)
  })

  it('un paiement de décembre se rapproche encore de sa ligne de relevé, et se défait : la banque reste la banque', async () => {
    const r = await regler((await vente('2025-12-20')).id, '2025-12-29')
    // Vente pointée payée, sans règlement détaillé : le détailler depuis sa ligne ne change pas l'exercice.
    const pointee = await vente('2025-12-30', { paye: true, modeReglement: 'CB' })
    const [a, b] = await compte('Courant', '29/12/2025;CB A;40,00\n30/12/2025;CB B;40,00')
    await clore2025()
    expect((await agir({ action: 'rapprocher', rapprochement: { operationId: a.id, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() } })).statut).toBe(200)
    expect((await agir({ action: 'defaire-rapprochement', operationId: a.id, reglementId: r.id })).statut).toBe(200)
    expect(await agir({ action: 'rapprocher', rapprochement: { operationId: b.id, partie: 'principal', cible: { type: 'VenteManuelle', id: pointee.id }, montant: 40, modeReglement: 'CB', cleIdempotence: randomUUID() } })).toMatchObject({ statut: 200 })
  })

  it('un encaissement Stripe de décembre, rapproché après la clôture, ferait entrer son versement : refusé', async () => {
    const r = await regler((await vente('2025-12-20')).id, '2025-12-29')
    const connexion = await prisma.connexionStripe.create({ data: { userId, compteStripeId: 'acct_' + randomUUID(), actif: true, modeTest: false, jetonChiffre: '' } })
    const { id: compteId } = await prisma.compteBancaire.create({ data: { userId, nom: 'Stripe · EUR', devise: 'EUR', connexionStripeId: connexion.id } })
    const operation = (famille: string, centimes: number, jour: string) => prisma.operationBancaire.create({ data: { userId, compteId, referenceExterne: randomUUID(), date: new Date(`${jour}T12:00:00Z`), libelle: famille, famille, statut: 'comptabilisee', montantCentimes: BigInt(centimes), brutCentimes: BigInt(centimes), fraisCentimes: BigInt(0) } })
    const encaissement = await operation('charge', 4000, '2025-12-29'), libre = await operation('charge', 1500, '2025-12-30')
    await operation('payout', -4000, '2025-12-31')
    await clore2025()
    const rapprocher = { action: 'rapprocher', rapprochement: { operationId: encaissement.id, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() } }
    expect(await agir(rapprocher)).toMatchObject({ statut: 409, corps: REFUS })
    // Exclure un mouvement ancien n'y fait encore entrer aucun versement : permis, et rétabli aussi.
    expect((await agir({ action: 'exclure', operationId: libre.id, motif: 'Essai fictif' })).statut).toBe(200)
    expect((await agir({ action: 'retablir', operationId: libre.id })).statut).toBe(200)
  })

  it('une clôture encore en calcul retient aussi le geste', async () => {
    await vente('2025-12-20')
    const [depot] = await compte('Courant', '30/12/2025;Dépôt;11,31')
    await verrouillerExercice(userId, 2025, null, null)
    expect(await agir({ action: 'especes', operationId: depot.id, annuler: false })).toMatchObject({ statut: 409, corps: { error: expect.stringMatching(/en train d’être clos/) } })
  })
})
