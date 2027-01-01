/**
 * Réservation d'un animal en comptabilité, par les routes de l'écran et sur
 * PostgreSQL : annulation, argent reçu, suppression (FB-IPJG9E) et règlement
 * du solde (FB-4CN36I). Aucun module privé : la suite vaut aussi dans le dépôt
 * public.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { DELETE as annulerReglementRoute, GET as lireReglementsRoute, POST as reglerRoute } from '@/app/api/comptabilite/reglements/route'
import { GET as ciblesRoute } from '@/app/api/comptabilite/reglements/cibles/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { GET as statsRoute } from '@/app/api/comptabilite/stats/route'
import { GET as ca3Route } from '@/app/api/comptabilite/tva/ca3/route'
import { PATCH as suivreVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { CONTEXTE_FISCAL_VENTE_DISPONIBLE } from '@/lib/comptabilite/devise-vente'
import { chargerEncoursCompta } from '@/lib/comptabilite/encours'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { DELETE, GET, PATCH } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)
const nous = (d: string) => vi.setSystemTime(new Date(`${d}T10:00:00.000Z`))
const requete = (methode: string, chemin: string, corps?: object) =>
  new NextRequest(`http://localhost${chemin}`, corps ? { method: methode, body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } } : { method: methode })
const lire = async (r: Response) => ({ status: r.status, corps: await r.json() })

describe.skipIf(!active)('réservation d’un animal : annulation et solde en comptabilité', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2025-12-10T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  const modifier = async (corps: object) => lire(await PATCH(requete('PATCH', '/api/elevage/reservations', corps)))
  const supprimer = async (id: string) => lire(await DELETE(requete('DELETE', `/api/elevage/reservations?id=${id}`)))
  const relire = async (id: string) => (await lire(await GET(requete('GET', '/api/elevage/reservations')))).corps.data.find((r: { id: string }) => r.id === id)

  /** Réservation du 10/12/2025, passée au statut voulu depuis l'écran. */
  async function reserver(champs: { statut: string; acompte?: number; montant?: number; dateLivraison?: string }, regimeTva = 'reel-normal') {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Élevage fictif', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva, territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const { statut, dateLivraison, ...reste } = champs
    const { id } = await prisma.reservationElevage.create({ data: { userId, acquereurNom: 'Client fictif', dateReservation: jour('2025-12-10'), dateLivraison: dateLivraison ? jour(dateLivraison) : null, ...reste } })
    expect((await modifier({ id, statut })).status).toBe(200)
    const ventes = async () => prisma.venteManuelle.findMany({ where: { userId }, orderBy: { id: 'asc' } })
    const resume = async () => (await ventes()).map((v) => [v.sourceRef!.replace(`${id}:`, ''), v.date.toISOString().slice(0, 10), v.montant])
    const vente = async (suffixe: string) => (await ventes()).find((v) => v.sourceRef === `${id}:${suffixe}`)!
    const journal = async () => (await prisma.reglement.findMany({ where: { userId, annuleLe: null }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] })).map((r) => [r.date.toISOString().slice(0, 10), Number(r.montantCentimes), r.modeReglement])
    const creances = async (fin: string) => (await chargerEncoursCompta(userId, null, new Date(`${fin}T23:59:59.999Z`))).creances.total
    const tva = async (annee: number) => { const { collectee } = await computeTvaPeriode(userId, new Date(annee, 0, 1), new Date(annee, 11, 31, 23, 59, 59)); return [collectee.baseTotal, collectee.total] }
    return { userId, id, ventes, resume, vente, journal, creances, tva }
  }
  const lireReglements = async (id: number) => lire(await lireReglementsRoute(requete('GET', `/api/comptabilite/reglements?type=VenteManuelle&id=${id}`)))
  const regler = async (id: number, montant: string, date: string, autres: object = {}) => lire(await reglerRoute(requete('POST', '/api/comptabilite/reglements',
    { type: 'VenteManuelle', id, montant, date, modeReglement: 'Virement', reference: '', notes: '', remboursement: false, regularisationHistorique: false, cleIdempotence: randomUUID(), ...autres })))
  /** Livrée le 20/12/2025 : 120 €, dont 30 € d'acompte ; reste un solde de 90 €. */
  const livrer = () => reserver({ statut: 'livree', montant: 120, acompte: 30, dateLivraison: '2025-12-20' })
  /** Lignes de l'écran Transactions pour une année. */
  const transactions = async (annee: number) => (await lire(await revenusRoute(requete('GET', `/api/comptabilite/revenus?year=${annee}`)))).corps.data

  /** Soldes en centimes par famille de comptes, sur un exercice du FEC. */
  async function soldesFec(exercice: number, comptes = ['530', '512', '411', '702100', '4457']) {
    const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${exercice}`))
    const texte = await r.text()
    if (r.status !== 200) throw new Error(`FEC ${exercice} refusé : ${texte}`)
    const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
    const [c, d, k] = ['CompteNum', 'Debit', 'Credit'].map((nom) => entete.indexOf(nom))
    const n = (s: string) => Math.round(Number(s.replace(',', '.')) * 100)
    return comptes.map((compte) => lignes.filter((l) => l[c]?.startsWith(compte)).reduce((s, l) => s + n(l[d]) - n(l[k]), 0))
  }

  describe('annuler une réservation (FB-IPJG9E)', () => {
    /** Acompte de 105,50 € reçu le 10/12/2025 ; le mode se saisit dans Transactions. */
    async function acompteRecu(modeReglement: string | null = 'Espèces') {
      const f = await reserver({ statut: 'confirmee', montant: 500, acompte: 105.5 })
      const { id } = await f.vente('acompte')
      if (modeReglement) expect((await lire(await suivreVente(requete('PATCH', '/api/comptabilite/ventes-manuelles', { id, modeReglement, numeroPiece: 'RECU-12' })))).status).toBe(200)
      return f
    }

    it('somme à rendre : l’acompte reste en 2025, son annulation entre en 2026, puis le remboursement à sa date', async () => {
      const f = await acompteRecu()
      expect(await soldesFec(2025)).toEqual([10550, 0, 0, -10000, -550])
      expect(await f.tva(2025)).toEqual([100, 5.5])

      nous('2026-02-03')
      // Un ancien écran n'envoie que le statut : rien ne s'écrit sans réponse.
      const refus = await modifier({ id: f.id, statut: 'annulee' })
      expect(refus).toMatchObject({ status: 400, corps: { code: 'REMBOURSEMENT_A_PRECISER', montant: 105.5 } })
      expect(await relire(f.id)).toMatchObject({ statut: 'confirmee', montantRecu: 105.5, aRembourser: 0 })
      expect(await f.resume()).toEqual([['acompte', '2025-12-10', 105.5]])

      expect((await modifier({ id: f.id, statut: 'annulee', remboursement: 'plus_tard' })).status).toBe(200)
      expect(await f.resume()).toEqual([['acompte', '2025-12-10', 105.5], ['acompte:annulation', '2026-02-03', -105.5]])
      expect(await relire(f.id)).toMatchObject({ statut: 'annulee', aRembourser: 105.5, recettes: true })
      expect(await soldesFec(2025)).toEqual([10550, 0, 0, -10000, -550])
      expect(await f.tva(2025)).toEqual([100, 5.5])
      expect(await soldesFec(2026)).toEqual([0, 0, -10550, 10000, 550])
      expect(await f.tva(2026)).toEqual([-100, -5.5])
      expect(await f.creances('2026-02-28')).toBe(0)
      expect(await transactions(2026)).toEqual([expect.objectContaining({ montant: -105.5, module: 'elevage', annulee: true, reglementsDisponibles: false })])

      // Répéter l'annulation ne crée rien de plus.
      expect((await modifier({ id: f.id, statut: 'annulee' })).status).toBe(200)
      expect(await f.ventes()).toHaveLength(2)

      nous('2026-03-01')
      expect((await modifier({ id: f.id, remboursement: { date: '2026-03-01', modeReglement: 'Espèces' } })).status).toBe(200)
      expect(await f.journal()).toEqual([['2025-12-10', 10550, 'Espèces'], ['2026-03-01', -10550, 'Espèces']])
      expect(await relire(f.id)).toMatchObject({ aRembourser: 0 })
      expect(await soldesFec(2026)).toEqual([-10550, 0, 0, 10000, 550])
      expect((await modifier({ id: f.id, remboursement: { date: '2026-03-01', modeReglement: 'Espèces' } })).status).toBe(409)
      expect(await f.journal()).toHaveLength(2)
    })

    it('remboursée le jour même : une somme dont le mode n’est pas connu se précise d’abord', async () => {
      const f = await acompteRecu(null)
      expect(await relire(f.id)).toMatchObject({ montantRecu: 105.5, modeRecuInconnu: true })
      nous('2026-02-03')
      const corps = { id: f.id, statut: 'annulee', remboursement: { date: '2026-02-03', modeReglement: 'Virement' } }
      expect(await modifier(corps)).toMatchObject({ status: 400, corps: { code: 'REMBOURSEMENT_A_PRECISER', modeRecuInconnu: true } })
      expect(await f.resume()).toHaveLength(1)
      expect((await modifier({ ...corps, modeRecu: 'Chèque' })).status).toBe(200)
      expect(await f.journal()).toEqual([['2025-12-10', 10550, 'Chèque'], ['2026-02-03', -10550, 'Virement']])
      expect(await relire(f.id)).toMatchObject({ montantRecu: 0, aRembourser: 0 })
      expect(await f.tva(2025)).toEqual([100, 5.5])
      expect(await soldesFec(2025)).toEqual([0, 10550, 0, -10000, -550])
      expect(await soldesFec(2026)).toEqual([0, -10550, 0, 10000, 550])
    })

    /** Comptes du FEC où passe une somme gardée. */
    const COMPTES_INDEMNITE = ['5', '411', '702100', '4457', '758000']

    it('gardée par l’élevage avec de la TVA : la recette est annulée en entier, la somme devient une indemnité sans TVA', async () => {
      const f = await acompteRecu()
      nous('2026-02-03')
      expect(await modifier({ id: f.id, statut: 'annulee' })).toMatchObject({ status: 400, corps: { montant: 105.5, gardeEnIndemnite: true } })
      expect((await modifier({ id: f.id, statut: 'annulee', remboursement: 'garde' })).status).toBe(200)
      expect(await f.resume()).toEqual([['acompte', '2025-12-10', 105.5], ['acompte:annulation', '2026-02-03', -105.5], ['acompte:annulation:indemnite', '2026-02-03', 105.5]])
      const indemnite = await f.vente('acompte:annulation:indemnite')
      expect(indemnite).toMatchObject({ description: 'Somme gardée · Acompte réservation animal — Client fictif', categorie: 'indemnite', module: 'elevage', clientNom: 'Client fictif',
        montantHT: 105.5, montantTVA: 0, tauxTVA: 0, tvaInferee: false, paye: true, auto: true })
      expect(await relire(f.id)).toMatchObject({ statut: 'annulee', montantRecu: 105.5, aRembourser: 0 })
      expect(await f.journal()).toEqual([['2025-12-10', 10550, 'Espèces']])

      // La TVA de 2025 reste déclarée ; elle est reprise en 2026, sans changer le total de l'année ni le compte du client.
      expect([await f.tva(2025), await f.tva(2026)]).toEqual([[100, 5.5], [5.5, -5.5]])
      const ca3 = await (await ca3Route(requete('GET', '/api/comptabilite/tva/ca3?year=2026&format=csv'))).text()
      expect(ca3).toMatch(/"Base HT 5,5 %";-100\.00\n[^]*"TVA collectée totale";-5\.50\n/)
      expect(await soldesFec(2025, COMPTES_INDEMNITE)).toEqual([10550, 0, -10000, -550, 0])
      expect(await soldesFec(2026, COMPTES_INDEMNITE)).toEqual([0, 0, 10000, 550, -10550])
      const { stats, charts } = (await lire(await statsRoute(requete('GET', '/api/comptabilite/stats?year=2026')))).corps
      expect(stats).toMatchObject({ revenus: 0, revenusNonPayes: 0 })
      expect(charts.revenusParCategorie).toEqual(expect.arrayContaining([expect.objectContaining({ categorie: 'Indemnités', montant: 105.5 })]))

      // Transactions : encaissée, sans rien à régler ; l'acompte de 2025 se lit comme avant.
      expect(await transactions(2025)).toEqual([expect.objectContaining({ montant: 105.5, paye: true, montantRegle: 105.5, resteAPayer: 0 })])
      const lignes = await transactions(2026)
      expect(lignes.find((l: { montant: number }) => l.montant < 0)).toMatchObject({ montant: -105.5, annulee: true })
      const gardee = lignes.find((l: { montant: number }) => l.montant > 0)
      expect(gardee).toMatchObject({ categorie: 'Indemnités', paye: true, montantRegle: 105.5, resteAPayer: 0, reglementsDisponibles: false })
      expect(gardee).not.toHaveProperty('annulee')

      // Ni Règlements ni la banque ne la proposent : les versements restent sur l'acompte.
      const acompte = await f.vente('acompte')
      expect((await lire(await ciblesRoute(requete('GET', '/api/comptabilite/reglements/cibles')))).corps.data).toEqual([expect.objectContaining({ id: acompte.id, resteAPayer: 0 })])
      expect(await lireReglements(indemnite.id)).toMatchObject({ status: 200, corps: { cible: { id: acompte.id }, montantTotal: 105.5, montantRegle: 105.5, resteAPayer: 0 } })
      expect((await suivreVente(requete('PATCH', '/api/comptabilite/ventes-manuelles', { id: indemnite.id, paye: false }))).status).toBe(409)
      expect(await f.creances('2026-02-28')).toBe(0)

      // Close : les comptes ne bougent plus.
      const avant = await f.ventes()
      expect((await modifier({ id: f.id, notes: 'Rappelé en mars', acquereurTel: '0500000000' })).status).toBe(200)
      expect(await modifier({ id: f.id, statut: 'confirmee' })).toMatchObject({ status: 409, corps: { error: expect.stringContaining('ne se rouvre pas') } })
      expect((await modifier({ id: f.id, acompte: 0 })).status).toBe(409)
      expect((await supprimer(f.id)).status).toBe(409)
      expect(await f.ventes()).toEqual(avant)

      // Versement saisi par erreur : une fois retiré, la suppression n'oublie pas l'indemnité, et laisse
      // 2025 tel que déclaré, avec son annulation de 2026 (revue du 2026-12-27).
      const versement = (await lireReglements(acompte.id)).corps.reglements[0].id
      expect((await annulerReglementRoute(requete('DELETE', '/api/comptabilite/reglements', { id: versement, motif: 'Saisie erronée' }))).status).toBe(200)
      const declare = await f.tva(2025)
      expect((await supprimer(f.id)).status).toBe(200)
      expect(await f.resume()).toEqual([['acompte', '2025-12-10', 105.5], ['acompte:annulation', '2026-02-03', -105.5]])
      expect(await f.tva(2025)).toEqual(declare)
    })

    it.skipIf(!CONTEXTE_FISCAL_VENTE_DISPONIBLE).each([
      ['reel-normal', 'franchise-293b', [0, 0, 10550, -10000, -550], [100, 5.5]],
      ['franchise-293b', 'reel-normal', [0, 0, 10550, -10550, 0], [0, 0]],
    ] as const)('vendue en %s, annulée en %s : l’annulation reprend le régime de la vente (revue du 2026-12-27)', async (avant, apres, soldes, tva) => {
      const f = await reserver({ statut: 'livree', montant: 105.5, dateLivraison: '2025-12-20' }, avant)
      await prisma.regimeTvaPeriode.createMany({ data: [{ userId: f.userId, regimeTva: avant, dateEffet: null }, { userId: f.userId, regimeTva: apres, dateEffet: jour('2026-01-01') }] })
      await prisma.exploitation.update({ where: { userId: f.userId }, data: { regimeTva: apres } })
      nous('2026-01-03')
      expect((await modifier({ id: f.id, statut: 'annulee' })).status).toBe(200)
      expect(await soldesFec(2025)).toEqual(soldes)
      expect(await soldesFec(2026)).toEqual(soldes.map((n) => (n ? -n : 0)))
      expect([await f.tva(2025), await f.tva(2026)]).toEqual([tva, tva.map((n) => (n ? -n : 0))])
    })

    it('livrée et impayée en 2025 : la supprimer en 2026 renvoie vers l’annulation, qui laisse 2025 intact (revue du 2026-12-27)', async () => {
      const f = await reserver({ statut: 'livree', montant: 120, dateLivraison: '2025-12-20' })
      nous('2026-01-03')
      expect(await supprimer(f.id)).toMatchObject({ status: 409, corps: { error: expect.stringMatching(/comptes de 2025 : annulez-la/) } })
      expect(await f.creances('2025-12-31')).toBe(120)

      expect((await modifier({ id: f.id, statut: 'annulee' })).status).toBe(200)
      expect((await supprimer(f.id)).status).toBe(200)
      expect([await f.creances('2025-12-31'), await f.creances('2026-01-31')]).toEqual([120, 0])
      expect(await f.resume()).toEqual([['solde', '2025-12-20', 120], ['solde:annulation', '2026-01-03', -120]])
    })

    it('gardée sans prix ni mode connus : c’est une indemnité, une fois dit comment la somme a été reçue', async () => {
      const f = await reserver({ statut: 'confirmee', acompte: 105.5 })
      expect(await relire(f.id)).toMatchObject({ gardeEnIndemnite: true })
      nous('2026-02-03')
      const corps = { id: f.id, statut: 'annulee', remboursement: 'garde' }
      expect(await modifier(corps)).toMatchObject({ status: 400, corps: { code: 'REMBOURSEMENT_A_PRECISER', modeRecuInconnu: true, gardeEnIndemnite: true } })
      expect((await modifier({ ...corps, modeRecu: 'Chèque' })).status).toBe(200)
      expect(await soldesFec(2025, COMPTES_INDEMNITE)).toEqual([10550, 0, -10000, -550, 0])
      expect(await soldesFec(2026, COMPTES_INDEMNITE)).toEqual([0, 0, 10000, 550, -10550])
    })

    it.each([
      ['en franchise de TVA', 500, 'franchise-293b'],
      ['prix entier gardé', 105.5, 'reel-normal'],
    ])('gardée par l’élevage, %s : la recette reste telle quelle', async (_cas, montant, regimeTva) => {
      const f = await reserver({ statut: 'confirmee', montant, acompte: 105.5 }, regimeTva)
      const avant = await f.ventes()
      expect(await relire(f.id)).toMatchObject({ gardeEnIndemnite: false })
      nous('2026-02-03')
      expect((await modifier({ id: f.id, statut: 'annulee', remboursement: 'garde' })).status).toBe(200)
      expect(await relire(f.id)).toMatchObject({ statut: 'annulee', montantRecu: 105.5, aRembourser: 0 })
      expect(await f.ventes()).toEqual(avant)
      expect(await soldesFec(2026, COMPTES_INDEMNITE)).toEqual([0, 0, 0, 0, 0])
      expect((await supprimer(f.id)).status).toBe(409)
    })

    it('un solde livré et impayé s’annule par son inverse et quitte les impayés ; la part déjà payée et gardée devient une indemnité', async () => {
      const impayee = await reserver({ statut: 'livree', montant: 120, dateLivraison: '2025-12-20' })
      nous('2026-02-03')
      expect((await modifier({ id: impayee.id, statut: 'annulee' })).status).toBe(200)
      expect(await impayee.resume()).toEqual([['solde', '2025-12-20', 120], ['solde:annulation', '2026-02-03', -120]])
      expect([await impayee.creances('2025-12-31'), await impayee.creances('2026-02-28')]).toEqual([120, 0])
      expect(await soldesFec(2025)).toEqual([0, 0, 12000, -11374, -626])
      expect(await soldesFec(2026)).toEqual([0, 0, -12000, 11374, 626])

      nous('2025-12-10')
      const entamee = await livrer()
      nous('2026-02-03')
      expect((await regler((await entamee.vente('solde')).id, '40', '2025-12-22')).status).toBe(201)
      expect((await modifier({ id: entamee.id, statut: 'annulee', remboursement: 'garde', modeRecu: 'Espèces' })).status).toBe(200)
      expect(await entamee.resume()).toEqual([
        ['acompte', '2025-12-10', 30], ['solde', '2025-12-20', 90],
        ['acompte:annulation', '2026-02-03', -30], ['acompte:annulation:indemnite', '2026-02-03', 30],
        ['solde:annulation', '2026-02-03', -90], ['solde:annulation:indemnite', '2026-02-03', 40],
      ])
      expect([await entamee.creances('2025-12-31'), await entamee.creances('2026-02-28')]).toEqual([50, 0])
      expect(await relire(entamee.id)).toMatchObject({ montantRecu: 70, aRembourser: 0 })
      // Reste dû fin 2025, puis plus rien : le compte du client revient à zéro.
      expect([(await soldesFec(2025, COMPTES_INDEMNITE))[1], (await soldesFec(2026, COMPTES_INDEMNITE))[1]]).toEqual([5000, -5000])
    })

    it('un solde daté de l’an prochain : son annulation n’entre pas dans les comptes avant lui', async () => {
      const f = await reserver({ statut: 'livree', montant: 120, dateLivraison: '2026-01-15' })
      expect((await modifier({ id: f.id, statut: 'annulee' })).status).toBe(200)
      expect(await f.resume()).toEqual([['solde', '2026-01-15', 120], ['solde:annulation', '2026-01-15', -120]])
      expect([await f.tva(2025), await f.tva(2026)]).toEqual([[0, 0], [0, 0]])
      expect([await soldesFec(2025), await soldesFec(2026)]).toEqual([[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]])
    })

    it('supprimer : refusé dès qu’une somme a été reçue, possible une fois l’acompte remis à 0', async () => {
      const f = await acompteRecu()
      expect(await supprimer(f.id)).toMatchObject({ status: 409, corps: { error: expect.stringMatching(/annulez-la.*remettez-le d’abord à 0/) } })
      expect(await f.ventes()).toHaveLength(1)
      expect((await modifier({ id: f.id, acompte: 0 })).status).toBe(200)
      expect((await supprimer(f.id)).status).toBe(200)
      expect(await f.ventes()).toEqual([])
      expect(await relire(f.id)).toBeUndefined()
    })

    it('un acompte est une somme reçue : jamais « À crédit », ni à la demande ni par reprise d’une ancienne écriture', async () => {
      const f = await acompteRecu()
      const { id } = await f.vente('acompte')
      const suivre = async (corps: object) => lire(await suivreVente(requete('PATCH', '/api/comptabilite/ventes-manuelles', { id, ...corps })))
      expect(await suivre({ modeReglement: 'À crédit' })).toMatchObject({ status: 409, corps: { error: expect.stringContaining('déjà encaissé : choisissez le mode reçu') } })
      expect(await f.vente('acompte')).toMatchObject({ paye: true, modeReglement: 'Espèces' })
      expect((await suivre({ modeReglement: 'Chèque' })).status).toBe(200)

      // Écriture d'avant cette règle : payée, et à crédit. La fiche enregistrée de nouveau la redresse.
      await prisma.venteManuelle.update({ where: { id }, data: { modeReglement: 'À crédit' } })
      expect((await modifier({ id: f.id, notes: 'rappeler vendredi' })).status).toBe(200)
      expect(await f.vente('acompte')).toMatchObject({ paye: true, modeReglement: null })
    })

    it('une note s’ajoute à une ancienne recette annulée, restée payée et à crédit ; son mode reste fermé', async () => {
      const f = await acompteRecu()
      expect((await modifier({ id: f.id, statut: 'annulee', remboursement: 'plus_tard' })).status).toBe(200)
      const { id } = await f.vente('acompte')
      await prisma.venteManuelle.update({ where: { id }, data: { modeReglement: 'À crédit' } })
      const suivre = async (corps: object) => (await lire(await suivreVente(requete('PATCH', '/api/comptabilite/ventes-manuelles', { id, ...corps })))).status
      expect(await suivre({ notes: 'vue avec le client' })).toBe(200)
      expect(await f.vente('acompte')).toMatchObject({ paye: true, notes: 'vue avec le client' })
      expect(await suivre({ modeReglement: 'Virement' })).toBe(409)
    })

    it('à Nouméa, un remboursement fait le matin même s’enregistre ; celui du lendemain est refusé', async () => {
      const f = await acompteRecu()
      // Le 11 à 8 h à Nouméa, le 10 à 22 h à Paris.
      vi.setSystemTime(new Date('2025-12-10T21:00:00.000Z'))
      const annuler = (date: string) => modifier({ id: f.id, statut: 'annulee', remboursement: { date, modeReglement: 'Espèces' } })
      expect(await annuler('2025-12-12')).toMatchObject({ status: 400, corps: { error: 'La date ne peut pas être dans le futur.' } })
      expect((await annuler('2025-12-11')).status).toBe(200)
      expect((await f.journal()).at(-1)).toEqual(['2025-12-11', -10550, 'Espèces'])
    })

    it('annulée sans aucune écriture, une réservation se rouvre', async () => {
      const f = await reserver({ statut: 'annulee', montant: 500 })
      expect(await relire(f.id)).toMatchObject({ statut: 'annulee', recettes: false })
      expect((await modifier({ id: f.id, statut: 'confirmee', acompte: 50 })).status).toBe(200)
      expect(await f.resume()).toEqual([['acompte', '2025-12-10', 50]])
    })
  })

  describe('régler le solde d’une réservation livrée (FB-4CN36I)', () => {
    it('le solde se règle en plusieurs versements, gardés quand la réservation est modifiée', async () => {
      const f = await livrer()
      nous('2025-12-28')
      const solde = await f.vente('solde')
      expect(await lireReglements(solde.id)).toMatchObject({ status: 200, corps: { montantTotal: 90, montantRegle: 0, resteAPayer: 90 } })
      expect((await regler(solde.id, '40', '2025-12-22')).status).toBe(201)
      const second = await regler(solde.id, '50', '2025-12-28')
      expect(second.status).toBe(201)
      expect(await f.creances('2025-12-31')).toBe(0)

      // Le formulaire renvoie tous ses champs : le solde est réécrit, ses versements restent.
      expect((await modifier({ id: f.id, statut: 'livree', acompte: 30, montant: 120, dateLivraison: '2025-12-20', notes: 'Rappeler en janvier' })).status).toBe(200)
      const apres = await f.vente('solde')
      expect(apres).toMatchObject({ montant: 90, paye: true })
      expect(await lireReglements(apres.id)).toMatchObject({ corps: { montantRegle: 90, resteAPayer: 0, reglements: [{ montant: 50 }, { montant: 40 }] } })

      const baisse = await modifier({ id: f.id, montant: 100 })
      expect(baisse).toMatchObject({ status: 409, corps: { error: expect.stringContaining('Des règlements dépassent le nouveau montant') } })
      expect((await f.vente('solde')).montant).toBe(90)

      expect((await lire(await annulerReglementRoute(requete('DELETE', '/api/comptabilite/reglements', { id: second.corps.data.id, motif: 'Saisie erronée' })))).status).toBe(200)
      expect(await f.creances('2025-12-31')).toBe(50)
      expect(await soldesFec(2025)).toEqual([0, 4000, 8000, -11375, -625])
    })

    it('une réservation livrée ne revient pas en arrière quand son solde est payé ou date d’une année passée', async () => {
      const payee = await livrer()
      const passee = await livrer()
      identite.userId = payee.userId
      // Rien de payé, même année : le solde quitte les comptes avec la livraison.
      expect((await modifier({ id: payee.id, statut: 'confirmee' })).status).toBe(200)
      expect(await payee.resume()).toEqual([['acompte', '2025-12-10', 30]])

      expect((await modifier({ id: payee.id, statut: 'livree' })).status).toBe(200)
      const { id } = await payee.vente('solde')
      // Le jour du solde : un paiement à venir ne se coche plus.
      nous('2025-12-20')
      expect((await suivreVente(requete('PATCH', '/api/comptabilite/ventes-manuelles', { id, paye: true, modeReglement: 'Chèque' }))).status).toBe(200)
      expect(await modifier({ id: payee.id, statut: 'confirmee' })).toMatchObject({ status: 409,
        corps: { error: 'Le solde de cette réservation est payé : elle reste livrée. Si la vente n’a pas eu lieu, annulez la réservation.' } })
      expect(await payee.vente('solde')).toMatchObject({ id, paye: true, montant: 90 })

      identite.userId = passee.userId
      nous('2026-01-05')
      expect(await modifier({ id: passee.id, statut: 'attente' })).toMatchObject({ status: 409,
        corps: { error: 'Le solde de cette réservation est dans vos comptes de 2025 : elle reste livrée. Si la vente n’a pas eu lieu, annulez la réservation.' } })
      expect(await relire(passee.id)).toMatchObject({ statut: 'livree' })
      expect(await passee.resume()).toEqual([['acompte', '2025-12-10', 30], ['solde', '2025-12-20', 90]])
      expect((await modifier({ id: passee.id, statut: 'livree', notes: 'Rappeler' })).status).toBe(200)
      expect((await modifier({ id: passee.id, statut: 'annulee', remboursement: 'plus_tard', modeRecu: 'Espèces' })).status).toBe(200)
    })

    it('la banque propose le solde, jamais l’acompte, suivi dans Élevage', async () => {
      const f = await livrer()
      const [acompte, solde] = [await f.vente('acompte'), await f.vente('solde')]
      const { corps } = await lire(await ciblesRoute(requete('GET', '/api/comptabilite/reglements/cibles')))
      expect(corps.data.map((c: { id: number; resteAPayer: number }) => [c.id, c.resteAPayer])).toEqual([[solde.id, 90]])
      expect(await lireReglements(acompte.id)).toMatchObject({ status: 409, corps: { error: expect.stringContaining('se suivent dans Élevage') } })
    })
  })
})
