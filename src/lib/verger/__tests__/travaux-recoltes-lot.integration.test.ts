/**
 * Fiche du 2026-12-27 : un rang de vingt pommiers suivi en lot reçoit UNE
 * intervention de deux heures et UNE récolte de 85 kg, reliées au lot, avec un
 * seul mouvement de stock. Rien n'est multiplié par vingt.
 *
 * Les corps envoyés sont ceux de l'écran (`corpsNouvelleOperation`). Base
 * jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { DELETE as SUPPRIMER_LOT, GET as LISTER_LOTS, PATCH as MODIFIER_LOT, POST as CREER_LOT } from '@/app/api/arbres/lots/route'
import { GET as LISTER_OPERATIONS, POST as OPERER } from '@/app/api/arbres/operations/route'
import { PUT as MODIFIER_OPERATION } from '@/app/api/arbres/operations/[id]/route'
import { POST as OPERER_EN_MASSE } from '@/app/api/arbres/operations/bulk/route'
import { GET as LISTER_RECOLTES, POST as RECOLTER } from '@/app/api/arbres/recoltes/route'
import { PATCH as VENDRE, PUT as CORRIGER } from '@/app/api/arbres/recoltes/[id]/route'
import { GET as STATS } from '@/app/api/arbres/stats/route'
import { DELETE as VIDER } from '@/app/api/user/delete-data/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { computeStocksUnifies } from '@/lib/comptabilite/stocks-unifies'
import { getKpiCompta } from '@/lib/kpi/compta'
import { getTachesVerger } from '@/lib/taches-verger'
import { genererRegistrePhyto } from '@/lib/tracabilite/registre-phyto'
import { lignesRegistreVerger } from '../registre-phyto-verger'
import { corpsNouvelleOperation, saisieOperationVierge, type SaisieOperation } from '../saisie-operation'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (decalage = 0) => { const d = new Date(); d.setDate(d.getDate() + decalage); return d.toLocaleDateString('sv-SE') }
const annee = new Date().getFullYear()
const req = (chemin: string, method: string, body?: object) => new NextRequest('http://localhost' + chemin, {
  method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
})
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const lire = async (res: Response, statut: number) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }

let parcelleId: string
let lotId: number
let arbreId: number
const SANS_MESURE = { meteo: { temperatureC: null, ventKmh: null, hygrometriePct: null, pluie24h: null, pluie24hMm: null }, materiel: [] }
const operer = async (saisie: Partial<SaisieOperation>, cout: number | null = null, statut = 201, cible: { arbreId: number; lotArbresId: null } | { arbreId: null; lotArbresId: number } = { arbreId: null, lotArbresId: lotId }) =>
  lire(await OPERER(req('/api/arbres/operations', 'POST', corpsNouvelleOperation({ ...saisieOperationVierge(jour()), ...saisie }, cible, cout, SANS_MESURE))), statut)
const recolter = async (corps: object = {}, statut = 201) =>
  lire(await RECOLTER(req('/api/arbres/recoltes', 'POST', { lotArbresId: lotId, date: jour(), quantite: 85, prixKg: 2, ...corps })), statut)
const vendre = (id: number) => VENDRE(req(`/api/arbres/recoltes/${id}`, 'PATCH', { statut: 'vendu', prixKg: 2, prixTotal: 170, clientNom: 'Client fictif' }), params(id))
const depenses = () => db.depenseManuelle.findMany({ where: { userId: auth.id, sourceType: 'operation_arbre' } })
const fruitsEnStock = async () => (await chargerCatalogueStock(auth.id)).filter((a) => a.type === 'fruit')

async function ferme() {
  const id = randomUUID()
  comptes.push(id)
  await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } })
  auth.id = id
  await db.exploitation.create({ data: { userId: id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', emailContact: 'fictif@example.invalid', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', regimeTva: 'reel-normal' } })
  const parcelle = await db.parcelleGeo.create({ data: { userId: id, nom: 'Verger nord', usage: 'verger', geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] }) } })
  parcelleId = parcelle.id
  const lot = await lire(await CREER_LOT(req('/api/arbres/lots', 'POST', { nom: 'Rang B', espece: 'Pommier', variete: 'Golden', effectif: 20, parcelleGeoId: parcelleId })), 201)
  lotId = lot.id
  arbreId = (await db.arbre.create({ data: { userId: id, nom: 'Vieux poirier', type: 'fruitier', espece: 'Poirier', posX: 0, posY: 0 } })).id
}

describe.skipIf(!active)('travaux et récoltes sur un lot de vingt pommiers', () => {
  beforeEach(ferme)
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    // Compte supprimé : ses lots, leurs récoltes et leurs travaux partent avec lui.
    expect(await db.lotArbres.count({ where: { userId: { in: comptes } } })).toBe(0)
    await db.$disconnect()
  })

  it('une intervention de deux heures : une ligne, deux heures, une dépense', async () => {
    const op = await operer({ type: 'taille', tempsHeures: '2' }, 40)
    expect(op).toMatchObject({ arbreId: null, lotArbresId: lotId, effectifConcerne: 20, tempsHeures: 2, cout: 40, lotArbres: { nom: 'Rang B', variete: 'Golden', parcelleGeo: { nom: 'Verger nord' } } })
    expect(await db.operationArbre.count({ where: { userId: auth.id } })).toBe(1)
    expect((await depenses()).map((d) => d.montant)).toEqual([40])
    expect((await getKpiCompta(auth.id, annee)).depensesYtd).toBe(40)
    // Les deux heures comptent dans les coûts de production : ni zéro, ni quarante.
    expect((await computeCoutsProduction(auth.id, annee)).parModule.verger.heures).toBe(2)
    const liste = await lire(await LISTER_OPERATIONS(req(`/api/arbres/operations?annee=${annee}`, 'GET')), 200)
    expect(liste.map((o: { id: number }) => o.id)).toEqual([op.id])
  })

  it('une récolte de 85 kg : une ligne reliée au lot, un seul stock, une seule vente', async () => {
    const recolte = await recolter()
    expect(recolte).toMatchObject({ arbreId: null, lotArbresId: lotId, effectifConcerne: 20, quantite: 85, parcelleId })
    expect(await db.recolteArbre.count({ where: { userId: auth.id } })).toBe(1)
    expect((await fruitsEnStock()).map((a) => [a.id, a.disponible])).toEqual([[String(recolte.id), 85]])
    const unifies = JSON.stringify(await computeStocksUnifies(auth.id))
    expect(unifies.match(/Rang B/g)?.length ?? 0).toBeGreaterThan(0)
    expect(unifies).not.toContain('1700')
    const [liste] = await lire(await LISTER_RECOLTES(req('/api/arbres/recoltes', 'GET')), 200)
    expect(liste).toMatchObject({ id: recolte.id, lotArbres: { nom: 'Rang B', effectif: 20 }, quantite: 85 })
    const stats = await lire(await STATS(req(`/api/arbres/stats?year=${annee}`, 'GET')), 200)
    expect(stats.charts.topRecoltesArbres).toEqual([expect.objectContaining({ nom: expect.stringContaining('Rang B'), quantite: 85 })])

    await lire(await vendre(recolte.id), 200)
    const ventes = await db.venteManuelle.findMany({ where: { userId: auth.id } })
    expect(ventes.map((v) => v.montant)).toEqual([170])
    expect(ventes[0].description).toContain('Rang B')
    expect(await fruitsEnStock()).toEqual([])
  })

  it('une partie du rang : cinq arbres notés, jamais plus que le lot', async () => {
    expect((await recolter({ effectifConcerne: 5, quantite: 20 })).effectifConcerne).toBe(5)
    expect((await recolter({ effectifConcerne: 21 }, 400)).champ).toBe('effectifConcerne')
    expect(await db.recolteArbre.count({ where: { userId: auth.id } })).toBe(1)
  })

  it('la greffe planifiée ne coûte rien avant d’être faite, et l’échéance reste au calendrier', async () => {
    const op = await operer({ mode: 'prevue', type: 'greffe', datePrevue: jour(20), tempsHeures: '3' }, 60)
    expect(op).toMatchObject({ fait: false, tempsHeures: null })
    expect([op.date, op.datePrevue].map((d: string) => d.slice(0, 10))).toEqual([jour(20), jour(20)])
    expect(await depenses()).toHaveLength(0)
    expect(JSON.stringify(await getTachesVerger(auth.id, { start: new Date(), end: new Date(Date.now() + 30 * 86_400_000) }))).toContain('Rang B')
    await lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${op.id}`, 'PUT', { fait: true, date: jour() }), params(op.id)), 200)
    expect((await depenses()).map((d) => d.montant)).toEqual([60])
    expect(await db.operationArbre.findUniqueOrThrow({ where: { id: op.id } })).toMatchObject({ fait: true, lotArbresId: lotId, effectifConcerne: 20 })
  })

  it('« Fait sur les N » valide le lot en une fois', async () => {
    const op = await operer({ mode: 'prevue', type: 'taille', datePrevue: jour(-1) }, 30)
    await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { ids: [op.id], action: 'fait' })), 200)
    expect((await depenses()).map((d) => d.montant)).toEqual([30])
  })

  it.each([['une par une', false], ['en masse', true]])('un traitement prévu porte l’effectif du jour où il est fait (%s)', async (_cas, enMasse) => {
    const op = await operer({ mode: 'prevue', type: 'traitement', datePrevue: jour(-1), produit: 'Produit fictif', quantite: '3', unite: 'L' })
    expect(op.effectifConcerne).toBeNull()
    const partiel = await operer({ mode: 'prevue', type: 'taille', datePrevue: jour(-1), effectifConcerne: '5' })
    await lire(await MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lotId, effectif: 17 })), 200)
    if (enMasse) await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { ids: [op.id, partiel.id], action: 'fait' })), 200)
    else for (const { id } of [op, partiel]) await lire(await MODIFIER_OPERATION(req(`/api/arbres/operations/${id}`, 'PUT', { fait: true, date: jour() }), params(id)), 200)
    const effectifs = await db.operationArbre.findMany({ where: { userId: auth.id }, orderBy: { id: 'asc' }, select: { effectifConcerne: true } })
    expect(effectifs.map((o) => o.effectifConcerne)).toEqual([17, 5])
    expect(JSON.stringify(await genererRegistrePhyto(auth.id, annee))).toContain('Lot Rang B (17 arbres)')
  })

  it('un traitement du lot bloque la vente de ses fruits, pas ceux d’un autre arbre, et tient sur une ligne au registre', async () => {
    await operer({ type: 'traitement', date: jour(-1), produit: 'Produit fictif', quantite: '3', unite: 'L', dar: '7' })
    const duLot = await recolter()
    expect(JSON.stringify(duLot)).toMatch(/délai|DAR/i)
    const refus = await lire(await vendre(duLot.id), 409)
    expect(refus.code).toBe('DAR_EN_COURS')
    const dUnArbre = await recolter({ lotArbresId: undefined, arbreId })
    expect(dUnArbre).toMatchObject({ arbreId, lotArbresId: null, effectifConcerne: null })
    await lire(await vendre(dUnArbre.id), 200)

    const anneeTraitement = Number(jour(-1).slice(0, 4))
    const registre = JSON.stringify(await genererRegistrePhyto(auth.id, anneeTraitement))
    expect(registre).toContain('Lot Rang B (20 arbres)')
    expect((await lignesRegistreVerger(auth.id)).filter((l) => JSON.stringify(l).includes('Rang B'))).toHaveLength(1)
  })

  it('une récolte passe d’un arbre au lot, et revient', async () => {
    const recolte = await recolter({ lotArbresId: undefined, arbreId, quantite: 85 })
    const versLot = await lire(await CORRIGER(req(`/api/arbres/recoltes/${recolte.id}`, 'PUT', { lotArbresId: lotId, date: jour(), quantite: 85, version: recolte.version }), params(recolte.id)), 200)
    // Sans parcelle nommée, la récolte suit celle du lot : statut bio et délais en dépendent.
    expect(versLot).toMatchObject({ arbreId: null, lotArbresId: lotId, effectifConcerne: 20, quantite: 85, parcelleId })
    const versArbre = await lire(await CORRIGER(req(`/api/arbres/recoltes/${recolte.id}`, 'PUT', { arbreId, date: jour(), quantite: 85, version: versLot.version }), params(recolte.id)), 200)
    expect(versArbre).toMatchObject({ arbreId, lotArbresId: null, effectifConcerne: null })
    expect(await db.recolteArbre.count({ where: { userId: auth.id } })).toBe(1)
  })

  it('ni le lot d’une autre ferme, ni deux cibles, ni aucune', async () => {
    const lotDAutrui = lotId
    await ferme()
    await recolter({ lotArbresId: lotDAutrui }, 404)
    await operer({}, null, 404, { arbreId: null, lotArbresId: lotDAutrui })
    await recolter({ arbreId }, 400)
    await recolter({ lotArbresId: undefined }, 400)
    expect(await db.recolteArbre.count({ where: { userId: auth.id } })).toBe(0)
    await expect(db.recolteArbre.create({ data: { userId: auth.id, quantite: 1 } })).rejects.toThrow(/cible_check/)
    await expect(db.operationArbre.create({ data: { userId: auth.id, arbreId, lotArbresId: lotId, type: 'taille' } })).rejects.toThrow(/cible_check/)
  })

  it('le lot garde son historique : ni supprimé, ni planté après sa première récolte, et sa période de récolte est servie', async () => {
    await recolter({ date: jour(-3) })
    expect((await lire(await SUPPRIMER_LOT(req(`/api/arbres/lots?id=${lotId}`, 'DELETE')), 409)).error).toContain('1 récolte')
    await lire(await MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lotId, datePlantation: jour() })), 409)
    // L'effectif baisse ensuite : ce qui a été noté ce jour-là ne change pas.
    await lire(await MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lotId, effectif: 17 })), 200)
    expect((await db.recolteArbre.findFirstOrThrow({ where: { userId: auth.id } })).effectifConcerne).toBe(20)
    const [lot] = await lire(await LISTER_LOTS(), 200)
    expect(lot).toHaveProperty('periodeRecolteVariete')
  })

  it('sauvegarde, vidage puis restauration : le lot revient avec ses travaux et ses récoltes', async () => {
    await operer({ type: 'taille', tempsHeures: '2' })
    await recolter()
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    await lire(await VIDER(), 200)
    for (const reste of [db.lotArbres.count({ where: { userId: auth.id } }), db.recolteArbre.count({ where: { userId: auth.id } }), db.operationArbre.count({ where: { userId: auth.id } })]) expect(await reste).toBe(0)

    await importAccount(auth.id, sauvegarde)
    // Une ferme suivie seulement en lots n'est pas un compte vierge.
    await db.recolteArbre.deleteMany({ where: { userId: auth.id } })
    await db.operationArbre.deleteMany({ where: { userId: auth.id } })
    await db.arbre.deleteMany({ where: { userId: auth.id } })
    await expect(importAccount(auth.id, sauvegarde)).rejects.toThrow(/contient déjà des données/)
    await lire(await VIDER(), 200)
    await importAccount(auth.id, sauvegarde)
    const lot = await db.lotArbres.findFirstOrThrow({ where: { userId: auth.id }, include: { recoltesArbres: true, operationsArbres: true } })
    expect(lot).toMatchObject({ nom: 'Rang B', effectif: 20 })
    expect(lot.recoltesArbres.map((r) => [r.quantite, r.arbreId, r.effectifConcerne])).toEqual([[85, null, 20]])
    expect(lot.operationsArbres.map((o) => [o.tempsHeures, o.arbreId, o.effectifConcerne])).toEqual([[2, null, 20]])
  })
})
