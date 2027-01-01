/**
 * Chiffres d'une année passée : un lot arrivé ou parti depuis n'y change rien.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', estProprietaireExploitation: true, peutEcrire: true } } }) }))

import db from '@/lib/prisma'
import { GET as couts } from '@/app/api/elevage/analyse-couts/route'
import { GET as economieLait } from '@/app/api/elevage/economie-lait/route'
import { GET as mortalites } from '@/app/api/elevage/mortalites/route'
import { POST as ramasser } from '@/app/api/elevage/production-oeufs/route'
import { GET as stats } from '@/app/api/elevage/stats/route'
import { GET as taches } from '@/app/api/elevage/taches/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
// Horloge figée : lu le 1er janvier, un lot réformé ce jour-là compte encore, et l'essai tombait ce jour-là.
const MAINTENANT = new Date('2026-12-29T10:00:00Z')
const AN = MAINTENANT.getUTCFullYear(), HIER = AN - 1
const comptes: string[] = [], especes: string[] = []
const req = (chemin: string, corps?: object) => new NextRequest(`http://localhost/api/elevage/${chemin}`, corps && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) })
const lire = async (res: Response, statut = 200) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }
const tableau = async (annee: number) => (await lire(await stats(req(`stats?annee=${annee}`)))).stats
let poule = '', chevre = ''
const lot = (plus: object = {}) => db.lotAnimaux.create({ data: { userId: auth.id, especeAnimaleId: poule, nom: 'Poules', dateArrivee: new Date(`${HIER}-03-01`), quantiteInitiale: 8, quantiteActuelle: 8, statut: 'actif', ...plus } })
const oeufs = (lotId: number, date: string, quantite: number) => db.productionOeuf.create({ data: { userId: auth.id, lotId, date: new Date(date), quantite } })

describe.skipIf(!active)('élevage : une année passée garde ses chiffres', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT }) })
  afterEach(() => { vi.useRealTimers() })
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid`, emailVerified: true } })
    poule = randomUUID(); chevre = randomUUID(); especes.push(poule, chevre)
    await db.especeAnimale.create({ data: { id: poule, nom: `Poule ${poule}`, type: 'volaille', production: 'oeufs' } })
    await db.especeAnimale.create({ data: { id: chevre, nom: `Chèvre ${chevre}`, type: 'mammifere_petit', production: 'mixte' } })
  })
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    await db.especeAnimale.deleteMany({ where: { id: { in: especes } } })
    await db.$disconnect()
  })

  // Ticket cmy7okwdr : 40 œufs en 7 jours pour 32 pondeuses, 17,9 %.
  it('un lot arrivé l’année suivante ne change pas le taux de ponte de décembre', async () => {
    const l = await lot({ quantiteInitiale: 32, quantiteActuelle: 32 })
    await oeufs(l.id, `${HIER}-12-28`, 40)
    const avant = await tableau(HIER)
    expect(avant).toMatchObject({ nbPondeuses: 32, pondeusesMoyenne: 32, tauxPonte: 17.9 })
    await lot({ nom: 'Arrivées depuis', dateArrivee: new Date(`${AN}-01-01`), quantiteInitiale: 24, quantiteActuelle: 24 })
    expect(await tableau(HIER)).toMatchObject({ nbPondeuses: 32, tauxPonte: 17.9, tauxPonteSaisonAttendu: avant.tauxPonteSaisonAttendu, tauxPonteRatio: avant.tauxPonteRatio })
    expect((await tableau(AN)).nbPondeuses).toBe(56)
  })

  it('un lot parti depuis compte toujours dans l’année où il pondait', async () => {
    const l = await lot({ statut: 'reforme', dateReforme: new Date(`${AN}-01-01`), quantiteActuelle: 0 })
    await db.mouvementEffectifLot.create({ data: { userId: auth.id, lotId: l.id, date: new Date(`${AN}-01-01`), nature: 'vente', quantite: -8 } })
    await oeufs(l.id, `${HIER}-12-30`, 28)
    expect(await tableau(HIER)).toMatchObject({ nbPondeuses: 8, tauxPonte: 50 })
    expect(await tableau(AN)).toMatchObject({ nbPondeuses: 0, tauxPonte: null })
  })

  it('une arrivée dans la semaine ne compte que ses jours de présence', async () => {
    const l = await lot()
    // 8 poules pendant 7 jours, 24 de plus le 30 et le 31 : 56 + 48 = 104 journées de poule.
    await lot({ nom: 'Renfort', dateArrivee: new Date(`${HIER}-12-30`), quantiteInitiale: 24, quantiteActuelle: 24 })
    await oeufs(l.id, `${HIER}-12-30`, 52)
    expect(await tableau(HIER)).toMatchObject({ nbPondeuses: 32, pondeusesMoyenne: 14.9, tauxPonte: 50 })
  })

  it('les jeunes, les mâles et les fiches sorties depuis se lisent au jour demandé', async () => {
    const l = await lot({ quantiteActuelle: 13 })
    await db.naissanceAnimale.create({ data: { userId: auth.id, lotId: l.id, date: new Date(`${HIER}-12-01`), nombreNes: 5, nombreVivants: 5 } })
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: poule, nom: 'Coq', sexe: 'male', dateArrivee: new Date(`${HIER}-02-01`) } })
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: poule, nom: 'Vendue depuis', sexe: 'femelle', dateArrivee: new Date(`${HIER}-02-01`), statut: 'vendu', dateSortie: new Date(`${AN}-01-05`) } })
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: poule, nom: 'Arrivée depuis', sexe: 'femelle', dateArrivee: new Date(`${AN}-01-02`) } })
    expect((await tableau(HIER)).nbPondeuses).toBe(9)
    // Les cinq poussins de décembre pondent depuis : 13, plus la fiche arrivée.
    expect((await tableau(AN)).nbPondeuses).toBe(Date.now() - Date.parse(`${HIER}-12-01`) > 151 * 86_400_000 ? 14 : 9)
  })

  it('un troupeau de chèvres mixtes n’est pas une bande de pondeuses', async () => {
    await lot({ especeAnimaleId: chevre, nom: 'Chèvres' })
    expect(await tableau(AN)).toMatchObject({ nbPondeuses: 0, tauxPonte: null, activiteOeufs: false })
    const { stats: semaine } = await lire(await taches(req(`taches?start=${HIER}-12-22T00:00:00.000Z&end=${HIER}-12-28T23:59:59.000Z`)))
    expect(semaine).toMatchObject({ nbLotsPondeuses: 0, aPonte: false, estimationOeufsJour: 0 })
  })

  it('la collecte attendue d’une semaine passée suit les pondeuses de cette semaine', async () => {
    const semaine = `taches?start=${HIER}-12-15T00:00:00.000Z&end=${HIER}-12-21T22:59:59.000Z`
    await lot({ quantiteInitiale: 40, quantiteActuelle: 40 })
    const avant = (await lire(await taches(req(semaine)))).stats.estimationOeufsJour
    expect(avant).toBeGreaterThan(0)
    await lot({ nom: 'Arrivées depuis', dateArrivee: new Date(`${AN}-01-01`), quantiteInitiale: 400, quantiteActuelle: 400 })
    expect((await lire(await taches(req(semaine)))).stats.estimationOeufsJour).toBe(avant)
  })

  it('la mortalité, les effectifs par atelier et la part laitière aussi', async () => {
    await db.animal.createMany({ data: Array.from({ length: 9 }, (_, i) => ({ userId: auth.id, especeAnimaleId: chevre, nom: `Chèvre ${i}`, dateArrivee: new Date(`${HIER}-01-10`) })) })
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: chevre, nom: 'Morte', dateArrivee: new Date(`${HIER}-01-10`), statut: 'mort', dateSortie: new Date(`${HIER}-06-01`) } })
    const l = await lot({ quantiteInitiale: 18, quantiteActuelle: 9 })
    await db.mouvementEffectifLot.create({ data: { userId: auth.id, lotId: l.id, date: new Date(`${HIER}-06-01`), nature: 'mort', quantite: -9 } })
    const lireTout = async () => ({
      tableau: (await tableau(HIER)).tauxMortalite,
      liste: (await lire(await mortalites(req(`mortalites?annee=${HIER}`)))).stats.tauxMortalite,
      ateliers: (await lire(await couts(req(`analyse-couts?annee=${HIER}`)))).ateliers.map((a: { code: string; effectif: number }) => [a.code, a.effectif]).sort(),
      lait: (({ tetesLaitieres, tetesTotales }) => [tetesLaitieres, tetesTotales])((await lire(await economieLait(req(`economie-lait?annee=${HIER}`)))).methode),
    })
    // 10 mortes pour 9 chèvres et 9 poules restantes : 10 / 28.
    const attendu = { tableau: 35.7, liste: 35.7, ateliers: [[chevre, 9], [poule, 9]].sort(), lait: [9, 18] }
    expect(await lireTout()).toEqual(attendu)
    await db.animal.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ userId: auth.id, especeAnimaleId: chevre, nom: `Arrivée ${i}`, dateArrivee: new Date(`${AN}-01-02`) })) })
    await db.lotAnimaux.update({ where: { id: l.id }, data: { quantiteInitiale: 18, quantiteActuelle: 4 } })
    await db.mouvementEffectifLot.create({ data: { userId: auth.id, lotId: l.id, date: new Date(`${AN}-01-03`), nature: 'vente', quantite: -5 } })
    expect(await lireTout()).toEqual(attendu)
  })

  it('une collecte notée en retard se juge sur les poules présentes ce jour-là', async () => {
    const l = await lot({ quantiteInitiale: 40, quantiteActuelle: 2 })
    await db.mouvementEffectifLot.create({ data: { userId: auth.id, lotId: l.id, date: new Date(`${AN}-01-02`), nature: 'vente', quantite: -38 } })
    await lire(await ramasser(req('production-oeufs', { lotId: l.id, date: `${HIER}-12-20`, quantite: 30, casses: 0, sales: 0 })), 201)
    expect((await lire(await ramasser(req('production-oeufs', { lotId: l.id, date: `${HIER}-12-21`, quantite: 300, casses: 0, sales: 0 })), 422)).details.effectif).toBe(40)
  })
})
