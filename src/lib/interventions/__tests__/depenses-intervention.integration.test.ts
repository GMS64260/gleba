/**
 * Dépenses d'une intervention, de la saisie à la comptabilité : le travail
 * n'emporte aucune TVA (FB-XACPCX), le total suit les coûts corrigés
 * (FB-9TU9GV) et le taux présumé des intrants est signalé (FB-OPPCS1).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { DELETE as supprimer, PATCH as modifier, POST as creer } from '@/app/api/interventions/route'
import { GET as depensesRoute } from '@/app/api/comptabilite/depenses/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { cleSourceReglement } from '@/lib/comptabilite/cle-reglement'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { nouveauReglementSchema } from '@/lib/validations/reglements'
import { getKpiCompta } from '@/lib/kpi/compta'
import { computeTvaPeriode } from '@/lib/kpi/tva'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const MAINTENANT = new Date('2026-12-24T10:00:00.000Z')
const requete = (chemin: string, methode = 'GET', corps?: object) => new NextRequest(`http://localhost/api/${chemin}`, corps
  ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode })
const annee = [new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59)] as const

/** Lecteur du FEC téléchargé : solde débiteur, en euros, des comptes qui commencent par `compte`. */
async function soldesFec() {
  const reponse = await fecRoute(requete('comptabilite/export/fec?exercice=2026'))
  const tsv = await reponse.text()
  expect(reponse.status, tsv).toBe(200)
  const [entetes, ...lignes] = tsv.replace(/^\ufeff/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
  const lire = (ligne: string[], colonne: string) => ligne[entetes.indexOf(colonne)]
  const centimes = (v: string) => Math.round(Number(v.replace(',', '.')) * 100)
  return (compte: string) => lignes.filter((l) => lire(l, 'CompteNum').startsWith(compte))
    .reduce((t, l) => t + centimes(lire(l, 'Debit')) - centimes(lire(l, 'Credit')), 0) / 100
}

describe.skipIf(!active)('dépenses d’une intervention', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
      regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const espece = await prisma.espece.create({ data: { userId, nom: 'Poireau fictif', uniteRendement: 'kg_m2' } })
    const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee: 2026, datePlantation: new Date('2026-05-02') } })

    /** Corps du formulaire Interventions : le coût des intrants y est un texte. */
    const saisir = async (champs: Record<string, unknown>) => {
      const reponse = await creer(requete('interventions', 'POST', {
        date: '2026-06-10', type: 'plantation', cultureId: culture.id, plancheId: null, description: '', dureeMinutes: 90, nbPersonnes: 1,
        coutMainOeuvre: null, fait: true, intrantNom: 'Terreau', intrantQuantite: null, intrantUnite: 'kg', intrantCout: null, intrantNumLot: '',
        notes: '', arbreId: null, observationLieeId: null, justification: null, ...champs,
      }))
      const json = await reponse.json()
      expect(reponse.status, JSON.stringify(json)).toBe(201)
      return json as { id: number; coutTotal: number | null }
    }
    const corriger = async (id: number, champs: Record<string, unknown>, statut = 200) => {
      const reponse = await modifier(requete('interventions', 'PATCH', { id, ...champs }))
      const json = await reponse.json()
      expect(reponse.status, JSON.stringify(json)).toBe(statut)
      return json
    }
    const ecritures = () => prisma.depenseManuelle.findMany({ where: { userId, auto: true }, orderBy: [{ sourceId: 'asc' }, { sourceType: 'asc' }] })
    const tva = () => computeTvaPeriode(userId, ...annee)
    const depensesKpi = async () => (await getKpiCompta(userId, 2026, MAINTENANT)).depensesYtd
    const liste = async () => (await depensesRoute(requete('comptabilite/depenses?year=2026&limit=5000'))).json()
    const payer = (id: number, montant: number) => enregistrerReglement(userId, userId, nouveauReglementSchema.parse({
      type: 'DepenseManuelle', id, montant, date: new Date('2026-06-15'), modeReglement: 'Virement', cleIdempotence: randomUUID(),
    }))
    /** Écriture unique d'avant la séparation : tout au même taux, colonne « présumé » à faux. */
    const ancienneEcriture = async (id: number, montant: number, suivi: object = {}) => {
      await prisma.depenseManuelle.deleteMany({ where: { userId, auto: true, sourceId: id } })
      return prisma.depenseManuelle.create({ data: { userId, date: new Date('2026-06-10'), categorie: 'intrants', description: 'plantation - Terreau',
        tauxTVA: 20, montantHT: montant / 1.2, montantTVA: montant - montant / 1.2, montant, module: 'potager', paye: true,
        sourceType: 'intervention', sourceId: id, auto: true, ...suivi } })
    }
    return { userId, culture, saisir, corriger, ecritures, tva, depensesKpi, liste, payer, ancienneEcriture }
  }

  describe('le travail n’emporte pas de TVA (FB-XACPCX)', () => {
    it.each([
      ['en deux interventions', [{ coutMainOeuvre: 110, coutTotal: 110 }, { intrantCout: '12', coutTotal: 12 }]],
      ['en une seule intervention', [{ coutMainOeuvre: 110, intrantCout: '12', coutTotal: 122 }]],
    ])('110 € de travail et 12 € d’intrants %s : 2 € de TVA, 110 € au 641000', async (_cas, saisies) => {
      const f = await ferme()
      for (const s of saisies) await f.saisir(s)
      const tva = await f.tva()
      expect(tva.deductible.total).toBe(2)
      const solde = await soldesFec()
      expect([solde('641000'), solde('601000'), solde('4456'), solde('658000')]).toEqual([110, 10, 2, 0])
      expect(await f.depensesKpi()).toBe(122)
      // Transactions, tableau de bord et coûts de production : chaque montant une fois.
      const { data, stats } = await f.liste()
      expect(data.map((l: { categorie: string; montant: number }) => [l.categorie, l.montant]).sort()).toEqual([['Intrants', 12], ['Main d’œuvre', 110]])
      expect(data.every((l: { ecriture?: { id: number }; paye: boolean }) => l.ecriture?.id && l.paye)).toBe(true)
      expect(stats.totalComptable).toBe(122)
      expect((await calculerStatsExercice(f.userId, 2026, MAINTENANT)).stats.depensesParModule).toMatchObject({ potager: 122 })
      expect((await computeCoutsProduction(f.userId, 2026)).parCulture).toMatchObject([{ coutMainOeuvre: 110, coutIntrants: 12 }])
    })

    it('garde une seule écriture pour un montant global sans détail', async () => {
      const f = await ferme()
      await f.saisir({ coutTotal: 120 })
      expect(await f.ecritures()).toMatchObject([{ sourceType: 'intervention', categorie: 'intrants', montant: 120, montantHT: 100, montantTVA: 20, tvaInferee: true }])
    })

    it('arrondit un montant global au centime, le même dans Transactions et les indicateurs', async () => {
      const f = await ferme()
      await f.saisir({ coutTotal: 10.675 })
      const { data, stats } = await f.liste()
      expect([data[0].montant, stats.totalComptable, await f.depensesKpi()]).toEqual([10.68, 10.68, 10.68])
      expect((await calculerStatsExercice(f.userId, 2026, MAINTENANT)).stats.depensesParModule).toMatchObject({ potager: 10.68 })
    })

    it('intrants réglés en euros puis ferme passée en francs : le travail a la même devise partout', async () => {
      const f = await ferme()
      await f.saisir({ coutMainOeuvre: 110, intrantCout: '12' })
      await f.payer((await f.ecritures()).find((e) => e.sourceType === 'intervention')!.id, 12)
      await prisma.exploitation.update({ where: { userId: f.userId }, data: { territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'franchise' } })
      const parDevise = (groupes: Array<{ monnaie: string | null; total: number }>) => Object.fromEntries(groupes.map((g) => [String(g.monnaie), g.total]))
      const attendu = { EUR: 12, XPF: 110 }
      expect(parDevise((await getKpiCompta(f.userId, 2026, MAINTENANT, { parDevise: true })).depensesYtdParDevise)).toEqual(attendu)
      expect(parDevise((await calculerStatsExercice(f.userId, 2026, MAINTENANT)).stats.depensesParModuleParDevise)).toEqual(attendu)
      expect(parDevise((await f.liste()).stats.parDevise)).toEqual(attendu)
    })

    it('sépare une ancienne écriture unique à la modification suivante, en gardant son suivi', async () => {
      const f = await ferme()
      const mixte = await f.saisir({ coutMainOeuvre: 110, intrantCout: '12', coutTotal: 122 })
      await f.ancienneEcriture(mixte.id, 122, { paye: false, modeReglement: 'Chèque', numeroPiece: 'ACH-7', notes: 'À vérifier' })
      // Tant que rien ne change, une seule ligne, comme au FEC.
      expect((await f.liste()).data).toHaveLength(1)
      await f.corriger(mixte.id, { notes: 'Terreau du fournisseur' })
      expect(await f.ecritures()).toMatchObject([
        { sourceType: 'intervention', montant: 12, tauxTVA: 20, paye: false, modeReglement: 'Chèque', numeroPiece: 'ACH-7', notes: 'À vérifier' },
        { sourceType: 'intervention_travail', montant: 110, tauxTVA: 0, montantHT: 110, montantTVA: 0, paye: false, modeReglement: 'Chèque', numeroPiece: 'ACH-7', notes: 'À vérifier' },
      ])
      expect(await f.depensesKpi()).toBe(122)
    })

    it('garde la ligne unique d’une ancienne écriture dont le règlement est détaillé', async () => {
      const f = await ferme()
      const mixte = await f.saisir({ coutMainOeuvre: 110, intrantCout: '12', coutTotal: 122 })
      await f.payer((await f.ancienneEcriture(mixte.id, 122)).id, 122)
      for (const [intrantCout, total] of [['22', 132], ['32', 142]] as const) {
        await f.corriger(mixte.id, { intrantCout })
        expect(await f.ecritures()).toMatchObject([{ sourceType: 'intervention', montant: total, tauxTVA: 20, paye: false }])
        const { data } = await f.liste()
        expect(data).toMatchObject([{ montant: total, montantRegle: 122, resteAPayer: total - 122 }])
      }
      // Régler les intrants d'une écriture déjà séparée n'y ramène pas le travail.
      const separee = await f.saisir({ intrantCout: '12', coutTotal: 12 })
      await f.payer((await f.ecritures()).find((e) => e.sourceId === separee.id)!.id, 12)
      await f.corriger(separee.id, { coutMainOeuvre: 110 })
      expect((await f.ecritures()).filter((e) => e.sourceId === separee.id)).toMatchObject([
        { sourceType: 'intervention', montant: 12, paye: true }, { sourceType: 'intervention_travail', montant: 110, paye: true },
      ])
    })

    it('retire les deux écritures avec l’intervention, sauf si l’une est réglée', async () => {
      const f = await ferme()
      const [libre, reglee] = [await f.saisir({ coutMainOeuvre: 110, intrantCout: '12' }), await f.saisir({ coutMainOeuvre: 40 })]
      expect((await supprimer(requete(`interventions?id=${libre.id}`, 'DELETE'))).status).toBe(200)
      const reste = await f.ecritures()
      expect(reste).toMatchObject([{ sourceType: 'intervention_travail', sourceId: reglee.id, montant: 40 }])
      expect(await f.depensesKpi()).toBe(40)
      await f.payer(reste[0].id, 40)
      expect((await supprimer(requete(`interventions?id=${reglee.id}`, 'DELETE'))).status).toBe(409)
      expect(await f.ecritures()).toHaveLength(1)
    })

    it('rattache les deux écritures à l’intervention restaurée depuis une sauvegarde', async () => {
      const f = await ferme()
      const mixte = await f.saisir({ coutMainOeuvre: 110, intrantCout: '12' })
      await f.payer((await f.ecritures()).find((e) => e.sourceType === 'intervention_travail')!.id, 110)
      const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(f.userId)))
      // Compte d'origine effacé d'abord : la restauration peut garder des identifiants, uniques sur l'instance.
      await prisma.user.delete({ where: { id: f.userId } })
      const autre = randomUUID()
      await prisma.user.create({ data: { id: autre, email: `${autre}@example.invalid` } })
      await importAccount(autre, sauvegarde)
      const copie = await prisma.intervention.findFirstOrThrow({ where: { userId: autre } })
      expect(copie.id).not.toBe(mixte.id)
      expect(await prisma.depenseManuelle.findMany({ where: { userId: autre }, orderBy: { sourceType: 'asc' } })).toMatchObject([
        { sourceType: 'intervention', sourceId: copie.id, montant: 12 }, { sourceType: 'intervention_travail', sourceId: copie.id, montant: 110 },
      ])
      expect(await prisma.cibleReglement.findMany({ where: { userId: autre }, select: { cle: true } })).toEqual([{ cle: cleSourceReglement('depense', 'intervention_travail', copie.id) }])
    })
  })

  describe('le total suit les coûts corrigés (FB-9TU9GV)', () => {
    const analytique = async (userId: string) => {
      const [culture] = (await computeCoutsProduction(userId, 2026)).parCulture
      return culture.coutIntrants + culture.coutMainOeuvre
    }

    it('corriger les seuls intrants : 80 € au coût de production comme en comptabilité', async () => {
      const f = await ferme()
      const binage = await f.saisir({ type: 'binage', intrantCout: '30', coutMainOeuvre: 20, coutTotal: 50 })
      expect(await f.depensesKpi()).toBe(50)
      expect(await f.corriger(binage.id, { intrantCout: 60 })).toMatchObject({ intrantCout: 60, coutMainOeuvre: 20, coutTotal: 80 })
      expect([await analytique(f.userId), await f.depensesKpi()]).toEqual([80, 80])
    })

    it('création sans total : la dépense existe, pour 50 €', async () => {
      const f = await ferme()
      expect(await f.saisir({ type: 'binage', intrantCout: '30', coutMainOeuvre: 20 })).toMatchObject({ coutTotal: 50 })
      expect([await analytique(f.userId), await f.depensesKpi()]).toEqual([50, 50])
    })

    it('garde un montant global, et ne change rien quand aucun coût n’est envoyé', async () => {
      const f = await ferme()
      const global = await f.saisir({ coutTotal: 75 })
      // Enregistrement du formulaire, coûts laissés vides.
      expect(await f.corriger(global.id, { notes: 'Relu', coutMainOeuvre: null, intrantCout: null })).toMatchObject({ coutTotal: 75 })
      expect(await f.depensesKpi()).toBe(75)
      // Ancien écart entre détail et total : une note ne le corrige pas en silence.
      await prisma.intervention.update({ where: { id: global.id }, data: { intrantCout: 60, coutMainOeuvre: 20 } })
      expect(await f.corriger(global.id, { notes: 'Relu deux fois' })).toMatchObject({ coutTotal: 75 })
      expect(await f.depensesKpi()).toBe(75)
      // Effacer les deux coûts efface la dépense.
      expect(await f.corriger(global.id, { coutMainOeuvre: null, intrantCout: '' })).toMatchObject({ coutTotal: null })
      expect(await f.ecritures()).toEqual([])
    })
  })

  // Fiche du 2027-01-01 : radis de la planche A, planche B sélectionnée. Le coût allait aux radis, l'azote à la planche B.
  it('une culture et une planche qui ne vont pas ensemble se refusent, à la saisie comme à la correction', async () => {
    const f = await ferme()
    const [a, b] = await Promise.all(['A', 'B'].map((nom) => prisma.planche.create({ data: { userId: f.userId, nom, largeur: 1, longueur: 10 } })))
    await prisma.culture.update({ where: { id: f.culture.id }, data: { plancheId: a.id } })
    const poster = async (champs: object) => { const r = await creer(requete('interventions', 'POST', { date: '2026-06-10', type: 'binage', dureeMinutes: 30, fait: true, ...champs })); return { statut: r.status, ...(await r.json()) as { id?: number; error?: string; champ?: string; version?: number } } }
    const refus = await poster({ cultureId: f.culture.id, plancheId: b.id })
    expect(refus).toMatchObject({ statut: 400, champ: 'plancheId', error: expect.stringContaining('Cette culture est sur la planche « A », pas sur « B »') })
    expect(await prisma.intervention.count({ where: { userId: f.userId } })).toBe(0)
    const { id } = await poster({ cultureId: f.culture.id, plancheId: a.id })
    for (const libre of [{ cultureId: f.culture.id }, { plancheId: b.id }]) expect((await poster(libre)).statut).toBe(201)
    const patch = async (champs: object) => { const r = await modifier(requete('interventions', 'PATCH', { id, ...champs })); return { statut: r.status, ...(await r.json()) as { champ?: string } } }
    expect(await patch({ plancheId: b.id })).toMatchObject({ statut: 400, champ: 'plancheId' })
    expect((await patch({ plancheId: b.id, cultureId: null })).statut).toBe(200)
    expect(await patch({ cultureId: f.culture.id })).toMatchObject({ statut: 400, champ: 'plancheId' })
    expect((await patch({ plancheId: a.id, cultureId: f.culture.id })).statut).toBe(200)
    // Culture déplacée depuis : la durée se corrige encore.
    await prisma.culture.update({ where: { id: f.culture.id }, data: { plancheId: b.id } })
    expect((await patch({ dureeMinutes: 45 })).statut).toBe(200)
  })

  it('signale la TVA présumée des intrants, anciennes écritures comprises (FB-OPPCS1)', async () => {
    const f = await ferme()
    const i = await f.saisir({ coutMainOeuvre: 110, intrantCout: '12', coutTotal: 122 })
    expect((await f.tva()).details).toMatchObject({ nbInfereesDeductibles: 1, tvaInfereeDeductible: 2 })
    await f.ancienneEcriture(i.id, 120)
    expect((await f.tva()).details).toMatchObject({ nbInfereesDeductibles: 1, tvaInfereeDeductible: 20 })
  })
})
