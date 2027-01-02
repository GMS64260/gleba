/**
 * QA-186 : après une coupure, le téléphone confirmait un virement qui n'existait pas. La réponse du serveur
 * dit désormais si la clé avait enregistré un versement ; tout autre refus garde son motif, et n'écrit rien.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import { NextRequest } from 'next/server'
import prisma from '@/lib/prisma'
import { POST as banque } from '@/app/api/comptabilite/banque/route'
import { POST as creerPret } from '@/app/api/comptabilite/emprunts/route'
import { DELETE as annulerEcheance, POST as payer } from '@/app/api/comptabilite/emprunts/echeances/[id]/paiement/route'
import { DELETE as annuler, GET as lire, POST as regler } from '@/app/api/comptabilite/reglements/route'
import { importerReleve } from '../banque/service'
import { BASE_JETABLE, creerFerme } from './fixtures/ferme-comptable'

type Route = (r: NextRequest, contexte: { params: Promise<{ id: string }> }) => Promise<Response>
const R = 'comptabilite/reglements'

describe.skipIf(!BASE_JETABLE)('versement renvoyé après une réponse perdue', () => {
  let userId: string
  beforeEach(async () => { userId = await creerFerme('franchise-293b') })
  afterAll(async () => { await prisma.$disconnect() })

  const appel = async (route: unknown, chemin: string, method: string, corps?: object, id = '') => {
    const r = await (route as Route)(new NextRequest(`http://localhost/api/${chemin}`, { method, ...(corps ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {}) }), { params: Promise.resolve({ id }) })
    return [r.status, await r.json()] as const
  }
  const achat = (montant: number, description = 'Sachets d’aneth') => prisma.depenseManuelle.create({ data: { userId, date: new Date('2026-03-10T12:00:00Z'), categorie: 'semences', description, montant, paye: false } })
  const virement = (id: number, montant: string, cleIdempotence: string, plus: object = {}) =>
    appel(regler, R, 'POST', { type: 'DepenseManuelle', id, montant, devise: 'EUR', date: '2026-03-12', modeReglement: 'Virement', reference: 'ANETH', cleIdempotence, ...plus })
  const versements = () => prisma.reglement.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })

  it('un centime de trop : le motif et le reste sont dits, rien n’est écrit, et la même clé sert à la correction', async () => {
    const { id } = await achat(7.24), cle = randomUUID()
    const [statut, refus] = await virement(id, '7,25', cle)
    expect(statut).toBe(409)
    expect(refus.error).toMatch(/^Le règlement dépasse le reste à payer, qui est de 7,24\s€\.$/)
    expect(refus.code).toBeUndefined()
    expect(await versements()).toHaveLength(0)
    expect((await virement(id, '7,24', cle))[0]).toBe(201)
    expect(await versements()).toHaveLength(1)
  })

  it('déjà enregistré avec un autre montant : le versement du premier envoi est nommé, le second refusé', async () => {
    const { id } = await achat(26.85), cle = randomUUID()
    expect((await virement(id, '7,25', cle))[0]).toBe(201)
    // À l'identique, c'est le même ; rapproché entre-temps d'une ligne de la banque aussi.
    expect((await virement(id, '7,25', cle))[0]).toBe(201)
    const compteId = (await prisma.compteBancaire.create({ data: { userId, nom: 'Courant', devise: 'EUR' } })).id
    await importerReleve(userId, compteId, 'Date;Libellé;Montant\n12/03/2026;GRAINES FICTIVES;-7,25')
    const operation = await prisma.operationBancaire.findFirstOrThrow({ where: { userId } })
    await prisma.reglement.updateMany({ where: { userId }, data: { operationBancaireId: operation.id } })
    expect((await virement(id, '7,25', cle))[0]).toBe(201)

    const [statut, refus] = await virement(id, '8,00', cle)
    expect([statut, refus.code]).toEqual([409, 'DEJA_ENREGISTRE'])
    expect(refus.error).toMatch(/^Le premier envoi avait bien été enregistré : 7,25\s€ le 12\/03\/2026, par virement, sur « .*aneth.* »\./)
    expect((await versements()).map((v) => v.montantCentimes)).toEqual([BigInt(725)])
  })

  it('annulé depuis : ni refait, ni annoncé réussi', async () => {
    const { id } = await achat(26.85), cle = randomUUID()
    await virement(id, '7,25', cle)
    const [premier] = await versements()
    expect((await appel(annuler, R, 'DELETE', { id: premier.id, motif: 'Mauvais fournisseur', nature: 'erreur' }))[0]).toBe(200)
    const [statut, refus] = await virement(id, '7,25', cle)
    expect([statut, refus.code]).toEqual([409, 'ENVOI_ANNULE'])
    expect(refus.error).toMatch(/avait bien été enregistré, puis il a été annulé le \d\d\/\d\d\/\d{4} \(« Mauvais fournisseur »\)/)
    expect((await appel(lire, `${R}?type=DepenseManuelle&id=${id}`, 'GET'))[1]).toMatchObject({ montantRegle: 0, resteAPayer: 26.85 })
    expect((await virement(id, '7,25', randomUUID()))[0]).toBe(201)
  })

  it('en banque, un rapprochement renvoyé sur une autre pièce ou après son annulation le dit', async () => {
    const [aneth, laitue] = [await achat(20), await achat(20, 'Plants de laitue')], cle = randomUUID()
    const compteId = (await prisma.compteBancaire.create({ data: { userId, nom: 'Courant', devise: 'EUR' } })).id
    await importerReleve(userId, compteId, 'Date;Libellé;Montant\n12/03/2026;GRAINES FICTIVES;-20,00')
    const operation = await prisma.operationBancaire.findFirstOrThrow({ where: { userId } })
    const rapprocher = (id: number) => appel(banque, 'comptabilite/banque', 'POST', { action: 'rapprocher', rapprochement: { operationId: operation.id, partie: 'principal', cible: { type: 'DepenseManuelle', id }, montant: '20', modeReglement: 'Virement', cleIdempotence: cle } })
    expect((await rapprocher(aneth.id))[0]).toBe(200)
    expect((await rapprocher(aneth.id))[0]).toBe(200)
    const [statut, refus] = await rapprocher(laitue.id)
    expect([statut, refus.code]).toEqual([409, 'DEJA_ENREGISTRE'])
    expect(refus.error).toMatch(/aneth/)
    const [premier] = await versements()
    expect((await appel(annuler, R, 'DELETE', { id: premier.id, motif: 'Mauvaise pièce', nature: 'erreur' }))[0]).toBe(200)
    const apres = await rapprocher(aneth.id)
    expect([apres[0], apres[1].code]).toEqual([409, 'ENVOI_ANNULE'])
    expect((await versements()).filter((v) => !v.annuleLe)).toHaveLength(0)
  })

  const emprunter = async (nb: number) => {
    const [statut] = await appel(creerPret, 'comptabilite/emprunts', 'POST', { libelle: 'Prêt serre', preteur: 'Banque fictive', capital: 200 * nb, dateDeblocage: '2026-01-05', tauxAnnuel: 2, reprise: null, immobilisationId: null, ateliers: [{ atelier: 'potager', part: 100 }], notes: null, echeances: Array.from({ length: nb }, (_, i) => ({ id: null, date: `2026-0${i + 2}-05`, capital: 200, interets: 20, assurance: 0 })) })
    expect(statut).toBeLessThan(300)
    return prisma.echeanceEmprunt.findMany({ where: { userId }, orderBy: { date: 'asc' } })
  }

  it('en banque, le prélèvement d’une échéance renvoyé sur une autre ne la dit pas payée', async () => {
    const [fevrier, mars] = await emprunter(2), cle = randomUUID()
    const compteId = (await prisma.compteBancaire.create({ data: { userId, nom: 'Courant', devise: 'EUR' } })).id
    await importerReleve(userId, compteId, 'Date;Libellé;Montant\n05/02/2026;PRET FICTIF;-220,00')
    const operation = await prisma.operationBancaire.findFirstOrThrow({ where: { userId } })
    const rapprocher = (id: number) => appel(banque, 'comptabilite/banque', 'POST', { action: 'rapprocher', rapprochement: { operationId: operation.id, partie: 'principal', cible: { type: 'EcheanceEmprunt', id }, montant: '220', modeReglement: 'Prélèvement', cleIdempotence: cle } })
    expect((await rapprocher(fevrier.id))[0]).toBe(200)
    expect((await rapprocher(fevrier.id))[0]).toBe(200)
    const [statut, refus] = await rapprocher(mars.id)
    expect([statut, refus.code]).toEqual([409, 'DEJA_ENREGISTRE'])
    expect(refus.error).toMatch(/une autre échéance payée le 05\/02\/2026/)
    expect(await versements()).toHaveLength(2)
  })

  it('une échéance de prêt : même jour et même mode passent, un autre jour ou une annulation se disent', async () => {
    const [{ id }] = await emprunter(1), cle = randomUUID()
    const noter = (date: string, modeReglement = 'Prélèvement') => appel(payer, 'comptabilite/emprunts/echeances/x/paiement', 'POST', { date, modeReglement, cleIdempotence: cle }, String(id))
    expect((await noter('2026-02-05'))[0]).toBe(201)
    expect((await noter('2026-02-05'))[0]).toBe(201)
    for (const autre of [await noter('2026-02-09'), await noter('2026-02-05', 'Virement')]) {
      expect([autre[0], autre[1].code]).toEqual([409, 'DEJA_ENREGISTRE'])
      expect(autre[1].error).toMatch(/échéance payée le 05\/02\/2026, par prélèvement/)
    }
    expect(await versements()).toHaveLength(2)
    expect((await appel(annulerEcheance, 'comptabilite/emprunts/echeances/x/paiement', 'DELETE', { motif: 'Prélèvement rejeté', nature: 'rejet' }, String(id)))[0]).toBeLessThan(300)
    const apres = await noter('2026-02-05')
    expect([apres[0], apres[1].code]).toEqual([409, 'ENVOI_ANNULE'])
    expect((await versements()).filter((v) => !v.annuleLe)).toHaveLength(0)
  })
})
