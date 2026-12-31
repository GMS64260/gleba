/**
 * Suite de la fiche du 2026-12-27 : un lot d'arbres arraché se clôt sans perdre
 * son historique ; son bois et ses traitements se notent sur lui, avec numéro
 * d'AMM et surface au registre.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { POST as PLANTER } from '@/app/api/arbres/route'
import { GET as LISTER_BOIS, POST as PRODUIRE_BOIS } from '@/app/api/arbres/bois/route'
import { PATCH as VENDRE_BOIS } from '@/app/api/arbres/bois/[id]/route'
import { DELETE as SUPPRIMER_LOT, PATCH as MODIFIER_LOT, POST as CREER_LOT } from '@/app/api/arbres/lots/route'
import { GET as LISTER_OBSERVATIONS, POST as OBSERVER } from '@/app/api/arbres/observations/route'
import { PUT as CORRIGER_OBSERVATION } from '@/app/api/arbres/observations/[id]/route'
import { POST as OPERER } from '@/app/api/arbres/operations/route'
import { PUT as MODIFIER_OPERATION } from '@/app/api/arbres/operations/[id]/route'
import { POST as OPERER_EN_MASSE } from '@/app/api/arbres/operations/bulk/route'
import { POST as RECOLTER } from '@/app/api/arbres/recoltes/route'
import { PATCH as VENDRE, PUT as CORRIGER_RECOLTE } from '@/app/api/arbres/recoltes/[id]/route'
import { GET as INTERVENTIONS } from '@/app/api/interventions/route'
import { GET as STATS } from '@/app/api/arbres/stats/route'
import { GET as CUIVRE } from '@/app/api/phyto/cuivre/route'
import { GET as EXPORTER_REGISTRE } from '@/app/api/registre-phyto/export/route'
import { DELETE as VIDER } from '@/app/api/user/delete-data/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { computeStocksUnifies } from '@/lib/comptabilite/stocks-unifies'
import { getTachesVerger } from '@/lib/taches-verger'
import { genererRegistrePhyto } from '@/lib/tracabilite/registre-phyto'
import { lignesRegistreVerger } from '../registre-phyto-verger'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (decalage = 0) => { const d = new Date(); d.setDate(d.getDate() + decalage); return d.toLocaleDateString('sv-SE') }
const req = (chemin: string, method: string, body?: object) => new NextRequest('http://localhost' + chemin, {
  method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
})
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const lire = async (res: Response, statut: number) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }

let parcelleId: string
let lotId: number
let arbreId: number
const modifierLot = async (corps: object, statut = 200) => lire(await MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lotId, ...corps })), statut)
const recolter = async (corps: object = {}, statut = 201) => lire(await RECOLTER(req('/api/arbres/recoltes', 'POST', { lotArbresId: lotId, date: jour(), quantite: 85, ...corps })), statut)
const operer = async (corps: object = {}, statut = 201) => lire(await OPERER(req('/api/arbres/operations', 'POST', { lotArbresId: lotId, type: 'taille', date: jour(), ...corps })), statut)
const observer = async (corps: object = {}, statut = 201) => lire(await OBSERVER(req('/api/arbres/observations', 'POST', { lotArbresId: lotId, type: 'maladie', gravite: 'grave', date: jour(), ...corps })), statut)
const corriger = async (id: number, corps: object, statut = 200) => lire(await CORRIGER_OBSERVATION(req(`/api/arbres/observations/${id}`, 'PUT', corps), params(id)), statut)
const produire = async (corps: object = {}, statut = 201) => lire(await PRODUIRE_BOIS(req('/api/arbres/bois', 'POST', { lotArbresId: lotId, type: 'abattage', date: jour(), volumeM3: 3, ...corps })), statut)
/** Traitement complet, tel que l'envoie Santé & Phyto. */
const TRAITEMENT = {
  methodeTraitement: 'chimique_conventionnel', produit: 'Produit fictif', numAMM: '2210548', doseAppliquee: '2.5', uniteDose: 'kg/ha', dar: 21,
  surfaceTraiteeHa: '0.4', diagnostic: 'Tavelure', zntRespectee: true, volumeBouillieLHa: '400', certiphytoNum: 'FICTIF-1',
  temperatureC: 14, ventKmh: 5, hygrometriePct: 70, pluie24h: false,
}

async function ferme() {
  const id = randomUUID()
  comptes.push(id)
  await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } })
  auth.id = id
  await db.exploitation.create({ data: { userId: id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', emailContact: 'fictif@example.invalid', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', regimeTva: 'reel-normal' } })
  parcelleId = (await db.parcelleGeo.create({ data: { userId: id, nom: 'Verger nord', surface: 0.5, usage: 'verger', geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] }) } })).id
  lotId = (await lire(await CREER_LOT(req('/api/arbres/lots', 'POST', { nom: 'Rang B', espece: 'Pommier', variete: 'Golden', effectif: 20, datePlantation: '2015-11-20', parcelleGeoId: parcelleId })), 201)).id
  arbreId = (await db.arbre.create({ data: { userId: id, nom: 'Vieux poirier', type: 'fruitier', espece: 'Poirier', posX: 0, posY: 0 } })).id
}

describe.skipIf(!active)('un lot d’arbres clos, son bois et ses traitements', () => {
  beforeEach(ferme)
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    // Compte supprimé : aucune clé étrangère ne retient ses observations ni son bois.
    for (const reste of [db.lotArbres.count({ where: { userId: { in: comptes } } }), db.observationSante.count({ where: { userId: { in: comptes } } }), db.productionBois.count({ where: { userId: { in: comptes } } })]) expect(await reste).toBe(0)
    await db.$disconnect()
  })

  describe('clôture', () => {
    const planterUnPommier = () => PLANTER(req('/api/arbres', 'POST', { nom: 'Pommier neuf', type: 'fruitier', espece: 'Pommier', datePlantation: jour(-2), parcelleGeoId: parcelleId }))

    it('clos, il ne compte plus nulle part, garde son historique, et sa parcelle se replante', async () => {
      await recolter({ date: jour(-20) })
      await observer({ date: jour(-20) })
      const prevue = await operer({ fait: false, date: undefined, datePrevue: jour(2) })
      const taches = async () => { const t = await getTachesVerger(auth.id, { start: new Date(`${jour(-1)}T00:00:00`), end: new Date(`${jour(5)}T00:00:00`) }); return [t.operations.length, t.alertesSante.length] }
      const total = async () => (await lire(await STATS(req('/api/arbres/stats', 'GET')), 200)).stats.arbresTotal
      const enStock = async () => JSON.stringify((await computeStocksUnifies(auth.id)))
      expect(await taches()).toEqual([1, 1])
      expect(await total()).toBe(21)
      expect(await planterUnPommier()).toHaveProperty('status', 409)
      const avant = await enStock()

      await modifierLot({ closLe: jour(-10) })
      expect(await taches()).toEqual([0, 0])
      expect(await total()).toBe(1)
      expect(await enStock()).not.toBe(avant)
      expect(await db.recolteArbre.count({ where: { lotArbresId: lotId } })).toBe(1)
      expect(await db.operationArbre.findUnique({ where: { id: prevue.id } })).toMatchObject({ fait: false })
      await lire(await planterUnPommier(), 201)
      // Replantée arbre par arbre, la parcelle ne peut plus suivre l'ancien lot.
      expect((await modifierLot({ closLe: null }, 409)).error).toContain('ne peut pas être rouvert')
    })

    it('rouvert, il recompte ; modifié sans parler de clôture, il reste clos', async () => {
      await modifierLot({ closLe: jour(-10) })
      await modifierLot({ notes: 'Arraché au tracteur' })
      expect((await db.lotArbres.findUniqueOrThrow({ where: { id: lotId } })).closLe).toEqual(new Date(`${jour(-10)}T00:00:00.000Z`))
      expect((await modifierLot({ closLe: null })).closLe).toBeNull()
      await recolter()
    })

    it('un oubli se note à sa vraie date, rien ne se note après', async () => {
      await modifierLot({ closLe: jour(-10) })
      const recolte = await recolter({ date: jour(-10) })
      const taille = await operer({ date: jour(-12) })
      const observation = await observer({ date: jour(-15) })
      for (const refus of [await recolter({}, 409), await operer({}, 409), await observer({}, 409), await operer({ fait: false, date: undefined, datePrevue: jour(3) }, 409)]) {
        expect(refus.error).toContain('Le lot « Rang B » est clos depuis le')
        expect(refus.champ).toBe('date')
      }
      await lire(await CORRIGER_RECOLTE(req(`/api/arbres/recoltes/${recolte.id}`, 'PUT', { date: jour(), version: recolte.version }), params(recolte.id)), 409)
      await lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${taille.id}`, 'PUT', { date: jour() }), params(taille.id)), 409)
      await corriger(observation.id, { date: jour() }, 409)
      // Ce qui ne redate rien reste permis.
      await corriger(observation.id, { resolu: true })
      await lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${taille.id}`, 'PUT', { notes: 'Bois mort' }), params(taille.id)), 200)
    })

    it('un travail resté prévu ne se coche plus, un par un ni en masse', async () => {
      const prevue = await operer({ fait: false, date: undefined, datePrevue: jour(-20) })
      await modifierLot({ closLe: jour(-10) })
      await lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${prevue.id}`, 'PUT', { fait: true, date: jour() }), params(prevue.id)), 409)
      await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { ids: [prevue.id], action: 'fait' })), 409)
      await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { ids: [prevue.id], action: 'solder' })), 200)
    })

    it('ni demain, ni avant la plantation, ni avant la dernière saisie, ni une date illisible', async () => {
      expect((await modifierLot({ closLe: jour(3) }, 400)).champ).toBe('closLe')
      expect((await modifierLot({ closLe: '2015-11-19' }, 400)).error).toContain('20/11/2015')
      await modifierLot({ closLe: 'bientôt' }, 400)
      await operer({ date: jour(-9) })
      await recolter({ date: jour(-5) })
      expect((await modifierLot({ closLe: jour(-6) }, 409)).error).toContain('une récolte du')
      await modifierLot({ closLe: jour(-5) })
    })

    it('ce que porte un lot le retient, et le refus propose la clôture', async () => {
      await produire({ type: 'elagage' })
      await observer()
      const { error } = await lire(await SUPPRIMER_LOT(req(`/api/arbres/lots?id=${lotId}`, 'DELETE')), 409)
      expect(error).toContain('1 observation, 1 production de bois')
      expect(error).toContain('clôturez-le')
    })
  })

  describe('bois', () => {
    it('trois mètres cubes d’un rang : une ligne, sa parcelle, une vente à son nom, même après la clôture', async () => {
      await modifierLot({ closLe: jour(-10) })
      const bois = await produire({ effectifConcerne: 12 })
      expect(bois).toMatchObject({ arbreId: null, lotArbresId: lotId, effectifConcerne: 12, volumeM3: 3, lotArbres: { nom: 'Rang B' } })
      expect((await db.productionBois.findUniqueOrThrow({ where: { id: bois.id } })).parcelleId).toBe(parcelleId)
      expect(await lire(await LISTER_BOIS(req('/api/arbres/bois', 'GET')), 200)).toEqual([expect.objectContaining({ lotArbresId: lotId, lotArbres: expect.objectContaining({ effectif: 20 }) })])
      await lire(await VENDRE_BOIS(req(`/api/arbres/bois/${bois.id}`, 'PATCH', { statut: 'vendu', prixVente: 120, clientNom: 'Client fictif' }), params(bois.id)), 200)
      const ventes = await db.venteManuelle.findMany({ where: { userId: auth.id, sourceType: 'production_bois' } })
      expect(ventes.map((v) => [v.montant, v.description?.includes('Rang B')])).toEqual([[120, true]])
    })

    it('jamais plus d’arbres que le lot, ni deux cibles, ni le lot d’autrui, ni une coupe sans origine', async () => {
      await produire({ effectifConcerne: 21 }, 400)
      await produire({ arbreId }, 400)
      await produire({ lotArbresId: undefined }, 422)
      const autrui = lotId
      await ferme()
      await produire({ lotArbresId: autrui }, 404)
      expect(await db.productionBois.count({ where: { userId: auth.id } })).toBe(0)
      await expect(db.productionBois.create({ data: { userId: auth.id, arbreId, lotArbresId: lotId, type: 'elagage', statut: 'en_stock' } })).rejects.toThrow(/cible_check/)
    })
  })

  describe('traitement au registre', () => {
    it('AMM, surface, parcelle et effectif figurent aux trois registres, sur une ligne', async () => {
      const obs = await observer({ ...TRAITEMENT, date: jour(-1) })
      expect(obs).toMatchObject({ arbreId: null, lotArbresId: lotId, effectifConcerne: 20 })
      const annee = Number(jour(-1).slice(0, 4))
      const lignes = JSON.parse(JSON.stringify(await genererRegistrePhyto(auth.id, annee)))
      const texte = JSON.stringify(lignes)
      expect(texte).toContain('Lot Rang B (20 arbres)')
      expect(texte).toContain('2210548')
      expect(texte).toContain('Verger nord')
      expect(await lignesRegistreVerger(auth.id)).toEqual([expect.objectContaining({ arbre: 'Rang B (20 arbres)', numAMM: '2210548', manques: [] })])
      const csv = await (await EXPORTER_REGISTRE(req(`/api/registre-phyto/export?format=csv&from=${jour(-3)}&to=${jour()}&parcelleId=${parcelleId}`, 'GET'))).text()
      expect(csv.split('\n').filter((l) => l.includes('2210548'))).toHaveLength(1)
      expect(csv).toMatch(/Rang B[^\n]*Verger nord|Verger nord[^\n]*Rang B/)
    })

    it('son délai retient les fruits du lot, et son cuivre compte pour la parcelle', async () => {
      await observer({ ...TRAITEMENT, date: jour(-1), produit: 'Bouillie bordelaise' })
      const recolte = await recolter({ prixKg: 2 })
      const vente = await lire(await VENDRE(req(`/api/arbres/recoltes/${recolte.id}`, 'PATCH', { statut: 'vendu', prixKg: 2, prixTotal: 170, clientNom: 'Client fictif' }), params(recolte.id)), 409)
      expect(vente.code).toBe('DAR_EN_COURS')
      const cuivre = await lire(await CUIVRE(), 200)
      expect(cuivre.parcelles).toMatchObject([{ parcelleId, parcelleNom: 'Verger nord', nbTraitements7ans: 1 }])
    })

    it('corrigé, le registre suit : arbres traités, puis arbre au lieu du lot', async () => {
      const obs = await observer({ ...TRAITEMENT, date: jour(-1) })
      await corriger(obs.id, { effectifConcerne: '21', motif: 'Erreur' }, 400)
      const partie = await corriger(obs.id, { effectifConcerne: '12', motif: 'Douze arbres seulement' })
      expect(partie.effectifConcerne).toBe(12)
      const annee = Number(jour(-1).slice(0, 4))
      expect(JSON.stringify(await genererRegistrePhyto(auth.id, annee))).toContain('Lot Rang B (12 arbres)')
      const deplace = await corriger(obs.id, { arbreId, lotArbresId: null, motif: 'Mauvaise cible' })
      expect(deplace).toMatchObject({ arbreId, lotArbresId: null, effectifConcerne: null })
      const registre = JSON.stringify(await genererRegistrePhyto(auth.id, annee))
      expect(registre).toContain('Vieux poirier')
      expect(registre).not.toContain('Rang B')
    })

    it('ni sans cible, ni sur deux, ni sur le lot d’autrui ; filtrée par lot, la liste ne rend que les siennes', async () => {
      await observer({ lotArbresId: undefined }, 400)
      await observer({ arbreId }, 400)
      await observer()
      await observer({ lotArbresId: undefined, arbreId })
      expect(await lire(await LISTER_OBSERVATIONS(req(`/api/arbres/observations?lotArbresId=${lotId}`, 'GET')), 200)).toHaveLength(1)
      const autrui = lotId
      await ferme()
      await observer({ lotArbresId: autrui }, 404)
      await expect(db.observationSante.create({ data: { userId: auth.id, type: 'maladie' } })).rejects.toThrow(/cible_check/)
    })
  })

  describe('après relecture', () => {
    const enBase = (id: number) => db.operationArbre.findUniqueOrThrow({ where: { id } })
    const cocher = async (id: number, corps: object, statut = 200) => lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${id}`, 'PUT', corps), params(id)), statut)

    it('traitement prévu porté au registre : complet, une seule ligne, et la tâche ne peut plus compter en double', async () => {
      const prevu = await operer({ type: 'traitement', produit: 'Produit fictif', description: 'Tavelure', datePrevue: jour(), date: undefined, fait: false, notes: 'Côté nord' })
      const taches = async () => (await getTachesVerger(auth.id, { start: new Date(`${jour(-1)}T00:00:00`), end: new Date(`${jour(1)}T00:00:00`) })).operations
      expect(await taches()).toHaveLength(1)
      await observer({ ...TRAITEMENT, operationPrevueId: String(prevu.id) })
      expect(await db.operationArbre.count({ where: { userId: auth.id } })).toBe(0)
      expect(await taches()).toHaveLength(0)
      // Réponse perdue puis formulaire renvoyé, ou case encore affichée ailleurs : rien ne s'ajoute.
      expect((await observer({ ...TRAITEMENT, operationPrevueId: String(prevu.id) }, 404)).error).toContain('peut-être déjà au registre')
      await cocher(prevu.id, { fait: true, date: jour() }, 404)
      const { registre } = await genererRegistrePhyto(auth.id, new Date().getFullYear())
      expect(registre.map((l) => [l.numAMM, l.surfaceTraitee, l.champsManquants])).toEqual([['2210548', 4000, []]])
    })

    it('registre refusé : la tâche prévue reste en place', async () => {
      const prevu = await operer({ type: 'traitement', produit: 'Produit fictif', datePrevue: jour(), date: undefined, fait: false })
      await observer({ ...TRAITEMENT, effectifConcerne: 21, operationPrevueId: prevu.id }, 400)
      expect(await enBase(prevu.id)).toMatchObject({ fait: false, abandonneeLe: null })
    })

    it('décoché après une baisse d’effectif, il reprend le nombre d’arbres prévu', async () => {
      const { id } = await operer({ datePrevue: jour(), date: undefined, fait: false, effectifConcerne: 12 })
      await modifierLot({ effectif: 10 })
      await cocher(id, { fait: true, date: jour() })
      expect(await enBase(id)).toMatchObject({ fait: true, effectifConcerne: 10 })
      await cocher(id, { effectifConcerne: 12 }, 400)
      await cocher(id, { fait: false, date: jour(), effectifConcerne: 12 })
      expect(await enBase(id)).toMatchObject({ fait: false, effectifConcerne: 12 })
    })

    it('déjà coché, ou prévu ailleurs : rien n’entre au registre', async () => {
      const fait = await operer({ type: 'traitement', produit: 'Produit fictif' })
      expect((await observer({ ...TRAITEMENT, operationPrevueId: fait.id }, 409)).error).toContain('compterait deux fois')
      const taille = await operer({ datePrevue: jour(), date: undefined, fait: false })
      await observer({ ...TRAITEMENT, operationPrevueId: taille.id }, 404)
      const prevu = await operer({ type: 'traitement', produit: 'Produit fictif', datePrevue: jour(), date: undefined, fait: false })
      await observer({ ...TRAITEMENT, lotArbresId: undefined, arbreId, operationPrevueId: prevu.id }, 404)
      const moi = auth.id
      await ferme()
      await observer({ ...TRAITEMENT, operationPrevueId: prevu.id }, 404)
      expect(await db.observationSante.count({ where: { userId: { in: [moi, auth.id] } } })).toBe(0)
      expect((await enBase(prevu.id)).abandonneeLe).toBeNull()
    })

    it('parcelle sortie du verger après l’arrachage : le lot se clôt et se rouvre, mais ne s’y déplace pas', async () => {
      const autre = await db.parcelleGeo.create({ data: { userId: auth.id, nom: 'Prairie', surface: 1, usage: 'prairie', geometry: '{}' } })
      await db.parcelleGeo.update({ where: { id: parcelleId }, data: { usage: 'prairie' } })
      await modifierLot({ closLe: jour() })
      await modifierLot({ closLe: null })
      await modifierLot({ parcelleGeoId: autre.id }, 400)
    })

    it('Interventions ne montre plus les travaux prévus d’un lot clos, et garde ceux qui sont faits', async ({ onTestFinished }) => {
      // Les deux gestes doivent rester dans l'année filtrée, même début janvier.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 15, 12) })
      onTestFinished(() => { vi.useRealTimers() })
      await operer({ date: jour(-3) })
      await operer({ type: 'greffe', datePrevue: jour(), date: undefined, fait: false })
      const listees = async () => (await lire(await INTERVENTIONS(req(`/api/interventions?annee=${new Date().getFullYear()}`, 'GET')), 200)).data.filter((l: { source: string }) => l.source === 'operation_arbre').map((l: { fait: boolean }) => l.fait).sort()
      expect(await listees()).toEqual([false, true])
      await modifierLot({ closLe: jour() })
      expect(await listees()).toEqual([true])
    })

    it('décocher reste permis après la clôture ; tout le lot redevient prévu si on le demande', async () => {
      const { id } = await operer({ datePrevue: jour(20), date: undefined, fait: false })
      await cocher(id, { fait: true, date: jour(-2), effectifConcerne: 5 })
      await modifierLot({ closLe: jour() })
      await cocher(id, { fait: false, date: jour(20), effectifConcerne: null })
      expect(await enBase(id)).toMatchObject({ fait: false, effectifConcerne: null })
      await cocher(id, { fait: true, date: jour(1) }, 409)
      await cocher(id, { date: jour(20) }, 409)
    })

    it('nombre d’arbres traités corrigé : la localisation du registre suit, avec sa parcelle', async () => {
      const { id } = await operer({ type: 'traitement', produit: 'Produit fictif' })
      expect((await enBase(id)).localisationRegistre).toContain('20 arbres')
      await cocher(id, { effectifConcerne: 12 })
      expect((await enBase(id)).localisationRegistre).toContain('12 arbres')
      expect((await genererRegistrePhyto(auth.id, new Date().getFullYear())).registre.map((l) => l.parcelle)).toEqual(['Verger nord'])
    })
  })

  it('sauvegarde, vidage puis restauration : clôture, bois et traitements reviennent', async () => {
    await observer({ ...TRAITEMENT, date: jour(-12) })
    await produire({ volumeM3: 4 })
    await modifierLot({ closLe: jour(-10) })
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    await lire(await VIDER(), 200)
    // Le bois vendu ou en stock reste au compte, sans le lot.
    expect(await db.productionBois.findMany({ where: { userId: auth.id }, select: { lotArbresId: true, volumeM3: true } })).toEqual([{ lotArbresId: null, volumeM3: 4 }])
    expect(await db.observationSante.count({ where: { userId: auth.id } })).toBe(0)
    await db.productionBois.deleteMany({ where: { userId: auth.id } })
    await importAccount(auth.id, sauvegarde)
    const lot = await db.lotArbres.findFirstOrThrow({ where: { userId: auth.id }, include: { observationsSante: true, productionsBois: true } })
    expect(lot.closLe).toEqual(new Date(`${jour(-10)}T00:00:00.000Z`))
    expect(lot.observationsSante.map((o) => [o.numAMM, o.effectifConcerne])).toEqual([['2210548', 20]])
    expect(lot.productionsBois.map((b) => b.volumeM3)).toEqual([4])
  })
})
