/**
 * Demandes de terrain du 2026-12-27, par les routes de l'écran : lots, réserve,
 * greffes, calendrier, repères, campagne et pesée. Base jetable uniquement :
 * DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
/** Kilos emportés au marché : la caisse n'est pas dans la version publique. */
const marche = vi.hoisted(() => new Map<string, number>())
vi.mock('@/lib/caisse/reservations', async (originale) => {
  const vraie = await originale<typeof import('@/lib/caisse/reservations')>()
  return { ...vraie, quantitesCaisse: async (...args: Parameters<typeof vraie.quantitesCaisse>) => (marche.size ? marche : vraie.quantitesCaisse(...args)) }
})
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { GET as LIRE_ARBRE, PUT as MODIFIER_ARBRE } from '@/app/api/arbres/[id]/route'
import { POST as DUPLIQUER } from '@/app/api/arbres/[id]/dupliquer/route'
import { POST as GENERER } from '@/app/api/arbres/[id]/generer-calendrier/route'
import { POST as CREER_ARBRE } from '@/app/api/arbres/route'
import { POST as CREER_CAMPAGNE } from '@/app/api/arbres/campagnes/route'
import { GET as LIRE_CAMPAGNE, PUT as MODIFIER_CAMPAGNE } from '@/app/api/arbres/campagnes/[id]/route'
import { GET as LIRE_INVENTAIRE, POST as INVENTORIER } from '@/app/api/arbres/campagnes/[id]/inventaire/route'
import { POST as OBSERVER } from '@/app/api/arbres/campagnes/[id]/observations/route'
import { GET as LISTER_GREFFES, POST as GREFFER } from '@/app/api/arbres/greffes/route'
import { DELETE as SUPPRIMER_GREFFE, PATCH as NOTER_REPRISE } from '@/app/api/arbres/greffes/[id]/route'
import { PATCH as MODIFIER_LOT, POST as CREER_LOT } from '@/app/api/arbres/lots/route'
import { POST as PASSER_EN_FICHES } from '@/app/api/arbres/lots/[id]/individualiser/route'
import { DELETE as ANNULER_MOUVEMENT, GET as MOUVEMENTS_LOT, POST as MOUVOIR } from '@/app/api/arbres/lots/[id]/mouvements/route'
import { GET as RESERVE, POST as METTRE_EN_RESERVE } from '@/app/api/arbres/materiel/route'
import { DELETE as SUPPRIMER_MATERIEL } from '@/app/api/arbres/materiel/[id]/route'
import { GET as ETIQUETTE_LOT } from '@/app/api/arbres/materiel/[id]/etiquette/route'
import { DELETE as ANNULER_GESTE, POST as NOTER_GESTE } from '@/app/api/arbres/materiel/[id]/mouvements/route'
import { POST as NOTER_TRAVAIL } from '@/app/api/arbres/operations/route'
import { PUT as MODIFIER_TRAVAIL } from '@/app/api/arbres/operations/[id]/route'
import { POST as OPERER_EN_MASSE } from '@/app/api/arbres/operations/bulk/route'
import { DELETE as DELIER, GET as RECOLTES_DU_TRAVAIL, POST as LIER } from '@/app/api/arbres/operations/[id]/recoltes/route'
import { GET as PLACES_VACANTES } from '@/app/api/arbres/places-vacantes/route'
import { POST as PREPARER } from '@/app/api/arbres/preparer-saison/route'
import { GET as LISTER_RECOLTES, POST as RECOLTER } from '@/app/api/arbres/recoltes/route'
import { POST as NUMEROTER } from '@/app/api/arbres/reperes/route'
import { GET as REGISTRE_DES_INTERVENTIONS } from '@/app/api/interventions/route'
import { DELETE as VIDER } from '@/app/api/user/delete-data/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { nomsIndividuels } from '@/lib/verger/mouvements-lot'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { getTachesVerger } from '@/lib/taches-verger'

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
async function compte() {
  const id = randomUUID()
  comptes.push(id)
  await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } })
  auth.id = id
  return id
}
async function ferme() {
  const userId = await compte()
  parcelleId = (await db.parcelleGeo.create({ data: { userId, nom: 'Verger du haut', usage: 'verger', surface: 1, geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] }) } })).id
}
const planter = (champs: object = {}, statut = 201) =>
  CREER_ARBRE(req('/api/arbres', 'POST', { nom: 'Reinette', type: 'fruitier', espece: 'Pommier', posX: 1, posY: 1, parcelleGeoId: parcelleId, datePlantation: jour(-900), ...champs })).then((r) => lire(r, statut))
const lotDe20 = () => CREER_LOT(req('/api/arbres/lots', 'POST', { nom: 'Rang B', espece: 'Poirier', variete: 'Williams', effectif: 20, parcelleGeoId: parcelleId, datePlantation: jour(-300) })).then((r) => lire(r, 201))
const mouvoir = (id: number, corps: object, statut = 201) => MOUVOIR(req(`/api/arbres/lots/${id}/mouvements`, 'POST', { date: jour(-1), ...corps }), params(id)).then((r) => lire(r, statut))
const enFiches = (id: number, corps: object, statut = 201) => PASSER_EN_FICHES(req(`/api/arbres/lots/${id}/individualiser`, 'POST', { date: jour(), simuler: false, ...corps }), params(id)).then((r) => lire(r, statut))
const reserver = (corps: object, statut = 201) => METTRE_EN_RESERVE(req('/api/arbres/materiel', 'POST', { datePrelevement: jour(-60), ...corps })).then((r) => lire(r, statut))
const geste = (id: number, corps: object, statut = 201) => NOTER_GESTE(req(`/api/arbres/materiel/${id}/mouvements`, 'POST', { date: jour(-10), ...corps }), params(id)).then((r) => lire(r, statut))
const reserve = async (id: number) => (await lire(await RESERVE(), 200)).find((l: { id: number }) => l.id === id)
const greffer = (corps: object, statut = 201) => GREFFER(req('/api/arbres/greffes', 'POST', { date: jour(-50), varieteGreffon: 'Clochard', ...corps })).then((r) => lire(r, statut))
const preparer = (corps: object, statut = 200) => PREPARER(req('/api/arbres/preparer-saison', 'POST', { simuler: false, ...corps })).then((r) => lire(r, statut))
const nbArbres = () => db.arbre.count({ where: { userId: auth.id } })

describe.skipIf(!active)('verger : demandes de terrain', () => {
  beforeEach(ferme)
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    // Compte supprimé : ses lots, sa réserve et ses greffes partent avec lui.
    expect(await db.materielVegetal.count({ where: { userId: { in: comptes } } })).toBe(0)
    expect(await db.greffe.count({ where: { userId: { in: comptes } } })).toBe(0)
    await db.$disconnect()
  })

  it('vingt poiriers : trois pertes, puis les dix-sept autres en fiches, une seule fois', async () => {
    const lot = await lotDe20()
    await mouvoir(lot.id, { type: 'perte', quantite: 3, motif: 'Gel', effectifVu: 20 })
    const apercu = await lire(await PASSER_EN_FICHES(req(`/api/arbres/lots/${lot.id}/individualiser`, 'POST', { date: jour(), effectifVu: 17, rang: 'B', placeDepart: 1 }), params(lot.id)), 200)
    expect(apercu).toMatchObject({ simulation: true, resteDansLeLot: 0 })
    expect(await nbArbres()).toBe(0)

    const cree = await enFiches(lot.id, { effectifVu: 17, rang: 'B', placeDepart: 1 })
    expect(cree.arbres).toHaveLength(17)
    const arbres = await db.arbre.findMany({ where: { userId: auth.id }, orderBy: { id: 'asc' } })
    expect(arbres.map((a) => a.nom)).toEqual(apercu.noms)
    expect(arbres[16]).toMatchObject({ espece: 'Poirier', variete: 'Williams', rang: 'B', place: 17, parcelleGeoId: parcelleId, lotOrigineId: lot.id })
    // Renvoyé : l'effectif lu n'est plus le bon, rien n'est créé.
    await enFiches(lot.id, { effectifVu: 17 }, 409)
    expect(await nbArbres()).toBe(17)
    const suivi = await lire(await MOUVEMENTS_LOT(req(`/api/arbres/lots/${lot.id}/mouvements`, 'GET'), params(lot.id)), 200)
    expect(suivi.bilan).toMatchObject({ depart: 20, pertes: 3, individualises: 17, solde: 0 })
    expect(suivi.lot.closLe).not.toBeNull()
    expect(suivi.arbres).toHaveLength(17)
  })

  it('une perte au-delà du lot est refusée ; notée par erreur, elle s’annule et le lot vidé se rouvre', async () => {
    const lot = await lotDe20()
    await mouvoir(lot.id, { type: 'perte', quantite: 21 }, 400)
    await mouvoir(lot.id, { type: 'perte', quantite: 2, effectifVu: 19 }, 409)
    const { mouvement } = await mouvoir(lot.id, { type: 'perte', quantite: 20 })
    expect(await db.lotArbres.findUnique({ where: { id: lot.id } })).toMatchObject({ effectif: 0, closLe: expect.any(Date) })
    await lire(await ANNULER_MOUVEMENT(req(`/api/arbres/lots/${lot.id}/mouvements?mouvementId=${mouvement.id}`, 'DELETE'), params(lot.id)), 200)
    expect(await db.lotArbres.findUnique({ where: { id: lot.id } })).toMatchObject({ effectif: 20, closLe: null })
  })

  it('quinze greffons, huit posés et deux écartés : cinq restent, jamais moins de zéro', async () => {
    const lot = await reserver({ nature: 'greffon', nom: 'Clochard 2026', espece: 'Pommier', variete: 'Clochard', quantiteInitiale: 15, provenance: 'Échange' })
    const pieds = await reserver({ nature: 'porte_greffe', nom: 'MM106 en pépinière', espece: 'Pommier', quantiteInitiale: 10 })
    const pose = await geste(lot.id, { type: 'utilisation', quantite: 8, porteGreffeLotId: pieds.id, creation: { genre: 'arbres', base: 'Clochard', parcelleGeoId: parcelleId } })
    expect(pose.creation).toMatchObject({ genre: 'arbres', nombre: 8 })
    expect(pose.bilan.disponible).toBe(7)
    await geste(lot.id, { type: 'perte', quantite: 2 })
    expect(await reserve(lot.id)).toMatchObject({ bilan: { disponible: 5, utilises: 8, pertes: 2 }, arbresIssus: expect.objectContaining({ length: 8 }) })
    expect((await reserve(pieds.id)).bilan.disponible).toBe(2)
    await geste(lot.id, { type: 'utilisation', quantite: 6 }, 409)
    // Refusé pour trois porte-greffes manquants : les greffons n'ont pas bougé non plus.
    await geste(lot.id, { type: 'utilisation', quantite: 3, porteGreffeLotId: pieds.id }, 409)
    expect((await reserve(lot.id)).bilan.disponible).toBe(5)
    expect(await db.arbre.count({ where: { userId: auth.id, modeObtention: 'greffe', materielOrigineId: lot.id } })).toBe(8)
    await lire(await SUPPRIMER_MATERIEL(req(`/api/arbres/materiel/${lot.id}`, 'DELETE'), params(lot.id)), 409)
  })

  it('trente boutures suivies en pépinière, sans créer trente arbres', async () => {
    const mere = await planter({ nom: 'Vieux figuier', espece: 'Figuier' })
    const lot = await reserver({ nature: 'bouture', nom: 'Figuier 2026', espece: 'Figuier', quantiteInitiale: 30, arbreSourceId: mere.id, emplacement: 'Châssis', dateMiseEnCulture: jour(-59), prochainControle: jour(-1) })
    expect((await getTachesVerger(auth.id, { start: new Date(jour(-7)), end: new Date(jour(7)) })).controles).toMatchObject([{ genre: 'materiel', id: lot.id, enRetard: true }])
    await geste(lot.id, { type: 'enracinement', quantite: 20, date: jour(-20) })
    await geste(lot.id, { type: 'perte', quantite: 6 }, 400)
    const { materiel } = await geste(lot.id, { type: 'perte', quantite: 6, etat: 'attente', date: jour(-20), prochainControle: null })
    expect(materiel.prochainControle).toBeNull()
    // Vingt n'étaient pas encore enracinées la veille.
    await geste(lot.id, { type: 'repiquage', quantite: 12, date: jour(-21) }, 409)
    expect(await nbArbres()).toBe(1)
    const repique = await geste(lot.id, { type: 'repiquage', quantite: 12, date: jour(-2), creation: { genre: 'lot', base: 'Figuiers du bas', parcelleGeoId: await parcelleBis() } })
    expect(repique).toMatchObject({ bilan: { disponible: 8, attente: 4 }, creation: { genre: 'lot', nombre: 12 } })
    expect(await nbArbres()).toBe(1)
    expect(await db.lotArbres.findFirst({ where: { userId: auth.id } })).toMatchObject({ effectif: 12, materielOrigineId: lot.id })
    const [enracinement] = materiel.mouvements.filter((m: { type: string }) => m.type === 'enracinement')
    await lire(await ANNULER_GESTE(req(`/api/arbres/materiel/${lot.id}/mouvements?mouvementId=${enracinement.id}`, 'DELETE'), params(lot.id)), 409)
    const etiquette = await ETIQUETTE_LOT(req(`/api/arbres/materiel/${lot.id}/etiquette`, 'GET'), params(lot.id))
    expect(etiquette.status).toBe(200)
    expect(Buffer.from(await etiquette.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
  })
  const parcelleBis = async () => (await db.parcelleGeo.create({ data: { userId: auth.id, nom: 'Verger du bas', usage: 'verger', surface: 1, geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[2, 2], [2, 3], [3, 3], [2, 2]]] }) } })).id

  it('deux greffes sur un arbre : l’échec reste, la variété de l’arbre ne change pas, la réserve suit', async () => {
    const arbre = await planter({ variete: 'Golden' })
    const lot = await reserver({ nature: 'greffon', nom: 'Clochard', espece: 'Pommier', variete: 'Clochard', quantiteInitiale: 4 })
    const nord = await greffer({ arbreId: arbre.id, materielId: lot.id, nombreGreffons: 2, emplacement: 'Charpentière nord', methode: 'En couronne', prochainControle: jour(-8) })
    const sud = await greffer({ arbreId: arbre.id, emplacement: 'Charpentière sud', varieteGreffon: 'Belchard' })
    expect((await reserve(lot.id)).bilan.disponible).toBe(2)
    const suivi = await getTachesVerger(auth.id, { start: new Date(jour(-7)), end: new Date(jour(7)) })
    expect(suivi.controles).toMatchObject([{ genre: 'greffe', id: nord.id, href: `/verger/${arbre.id}#greffes` }])

    await lire(await NOTER_REPRISE(req(`/api/arbres/greffes/${nord.id}`, 'PATCH', { resultat: 'echouee', dateResultat: jour(-5) }), params(nord.id)), 200)
    await greffer({ arbreId: arbre.id, precedenteId: nord.id, date: jour(-60) }, 400)
    const encore = await greffer({ arbreId: arbre.id, precedenteId: nord.id, materielId: lot.id, nombreGreffons: 1, date: jour(-4) })
    const toutes = await lire(await LISTER_GREFFES(req(`/api/arbres/greffes?arbreId=${arbre.id}`, 'GET')), 200)
    expect((toutes.greffes ?? toutes).map((g: { id: number }) => g.id).sort()).toEqual([nord.id, sud.id, encore.id].sort())
    expect(await db.arbre.findUnique({ where: { id: arbre.id } })).toMatchObject({ variete: 'Golden' })
    expect(await db.operationArbre.count({ where: { userId: auth.id, type: 'greffe', fait: true } })).toBe(3)
    // L'ancienne tentative ne disparaît pas sous la nouvelle ; la nouvelle supprimée rend son greffon.
    await lire(await SUPPRIMER_GREFFE(req(`/api/arbres/greffes/${nord.id}`, 'DELETE'), params(nord.id)), 409)
    await lire(await SUPPRIMER_GREFFE(req(`/api/arbres/greffes/${encore.id}`, 'DELETE'), params(encore.id)), 200)
    expect((await reserve(lot.id)).bilan.disponible).toBe(2)
  })

  it('préparer deux fois la même saison : rien en double, rien sur un mort ni avant la plantation', async () => {
    const vivant = await planter(), mort = await planter({ nom: 'Mort' }), aVenir = await planter({ nom: 'À venir' })
    await db.operationArbre.deleteMany({ where: { userId: auth.id } })
    await db.arbre.update({ where: { id: mort.id }, data: { etat: 'mort' } })
    const annee = new Date().getFullYear() + 1
    await db.arbre.update({ where: { id: aVenir.id }, data: { datePlantation: new Date(Date.UTC(annee + 1, 1, 1)) } })
    const demande = { annee, arbreIds: [vivant.id, mort.id, aVenir.id] }
    const apercu = await lire(await PREPARER(req('/api/arbres/preparer-saison', 'POST', demande)), 200)
    expect(apercu).toMatchObject({ simulation: true, couverts: 1, morts: 1, plantesPlusTard: 1 })
    expect(apercu.ajoutees).toBeGreaterThan(2)
    expect(await db.operationArbre.count({ where: { userId: auth.id } })).toBe(0)
    expect((await preparer(demande)).ajoutees).toBe(apercu.ajoutees)
    expect((await preparer(demande)).ajoutees).toBe(0)
    const ops = await db.operationArbre.findMany({ where: { userId: auth.id }, select: { arbreId: true, type: true, aConfirmer: true } })
    expect(ops).toHaveLength(apercu.ajoutees)
    expect(new Set(ops.map((o) => o.arbreId))).toEqual(new Set([vivant.id]))
    expect(ops.filter((o) => ['greffe', 'traitement'].includes(o.type)).every((o) => o.aConfirmer)).toBe(true)
  })

  it('un traitement retenu sur deux arbres parmi dix ne se propose pas deux fois après recalcul', async () => {
    const arbres = []
    for (let i = 0; i < 10; i++) arbres.push(await planter({ nom: `Pommier ${i}` }))
    const annee = new Date().getFullYear() + 1
    await preparer({ annee, arbreIds: arbres.map((a) => a.id) })
    const proposees = await db.operationArbre.findMany({ where: { userId: auth.id, aConfirmer: true, fenetreDebut: { gte: new Date(annee, 0, 1) } }, orderBy: { id: 'asc' } })
    const titre = proposees[0].description
    const memes = proposees.filter((o) => o.description === titre)
    expect(memes).toHaveLength(10)
    const taches = () => getTachesVerger(auth.id, { start: new Date(annee, 0, 1), end: new Date(annee, 11, 31) })
    const avant = (await taches()).operations.length
    const retenues = memes.slice(0, 2).map((o) => o.id)
    expect(await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { action: 'planifier', ids: retenues })), 200)).toMatchObject({ count: 2 })
    expect((await taches()).operations).toHaveLength(avant + 2)
    await preparer({ annee, arbreIds: arbres.map((a) => a.id) })
    await lire(await GENERER(req(`/api/arbres/${memes[0].arbreId}/generer-calendrier`, 'POST', { year: annee }), params(memes[0].arbreId!)), 200)
    const apres = await db.operationArbre.findMany({ where: { userId: auth.id, description: titre, fenetreDebut: memes[0].fenetreDebut } })
    expect(apres).toHaveLength(10)
    expect(apres.filter((o) => !o.aConfirmer).map((o) => o.id).sort()).toEqual([...retenues].sort())
  })

  it('numéroter un rang, avertir d’une place prise, replanter à la place d’un mort sans son histoire', async () => {
    const a = await planter({ nom: 'Un' }), b = await planter({ nom: 'Deux' }), c = await planter({ nom: 'Trois' })
    const bilan = await lire(await NUMEROTER(req('/api/arbres/reperes', 'POST', { arbreIds: [c.id, a.id, b.id], rang: 'B', placeDepart: 7, sens: 1 })), 200)
    expect(bilan).toMatchObject({ numerotes: 3, premiere: 'B-07', derniere: 'B-09', doublons: [] })
    expect((await planter({ nom: 'Quatre', rang: 'b', place: 8 })).avertissementPlace).toContain('« Un »')
    await db.recolteArbre.create({ data: { userId: auth.id, arbreId: b.id, date: new Date(), quantite: 3 } })
    await lire(await MODIFIER_ARBRE(req(`/api/arbres/${b.id}`, 'PUT', { etat: 'mort' }), params(b.id)), 200)
    expect((await lire(await PLACES_VACANTES(), 200)).map((p: { repere: string }) => p.repere)).toEqual(['B-09'])
    const jeune = await planter({ nom: 'Jeune', rang: 'B', place: 9 })
    expect(jeune.avertissementPlace ?? null).toBeNull()
    const fiche = await lire(await LIRE_ARBRE(req(`/api/arbres/${jeune.id}`, 'GET'), params(jeune.id)), 200)
    expect(fiche.memePlace.map((x: { id: number }) => x.id)).toEqual([b.id])
    expect(await db.recolteArbre.count({ where: { arbreId: jeune.id } })).toBe(0)
    expect(await lire(await PLACES_VACANTES(), 200)).toEqual([])
  })

  const campagne = (champs: object = {}) => CREER_CAMPAGNE(req('/api/arbres/campagnes', 'POST', {
    nom: 'Poiriers 2026', typeFormation: 'verger', nature: 'boisement', essenceLibre: 'Poirier', parcelleGeoId: parcelleId, datePlantationPrevue: jour(-30), genererEtapes: true,
    lignes: [{ rang: 'A', variete: 'Williams', provenance: 'Pépinière A', nombrePlants: 7 }, { rang: 'B', variete: 'Conférence', provenance: 'Pépinière B', nombrePlants: 5 }], ...champs,
  })).then((r) => lire(r, 201))
  const inventorier = (id: number, corps: object, statut = 201) => INVENTORIER(req(`/api/arbres/campagnes/${id}/inventaire`, 'POST', corps), params(id)).then((r) => lire(r, statut))

  it('douze poiriers de deux variétés : la campagne donne douze arbres, et rouvrir n’en ajoute aucun', async () => {
    const { id } = await campagne()
    expect((await db.campagnePlantation.findUnique({ where: { id }, include: { lignes: true } }))).toMatchObject({ nombrePlants: 12, lignes: [{ variete: 'Williams' }, { variete: 'Conférence' }] })
    const lireInventaire = async () => lire(await LIRE_INVENTAIRE(req(`/api/arbres/campagnes/${id}/inventaire`, 'GET'), params(id)), 200)
    const [a, b] = (await lireInventaire()).lignes
    await inventorier(id, { ligneId: a.id, mode: 'arbres' }, 409)
    await db.campagnePlantation.update({ where: { id }, data: { datePlantationReelle: new Date(`${jour(-20)}T00:00:00Z`) } })
    // Déjà saisi à la main : il se rattache au lieu d'être recréé.
    const saisi = await planter({ nom: 'Williams du bout', espece: 'Poirier', variete: 'Williams' })
    await inventorier(id, { ligneId: a.id, mode: 'rattacher', arbreIds: [saisi.id] })
    expect((await inventorier(id, { ligneId: a.id, mode: 'arbres' })).nombre).toBe(6)
    await inventorier(id, { ligneId: a.id, mode: 'arbres' }, 409)
    await inventorier(id, { ligneId: b.id, mode: 'arbres', nombre: 6 }, 409)
    await inventorier(id, { ligneId: b.id, mode: 'arbres' })
    expect(await nbArbres()).toBe(12)
    expect((await lireInventaire()).lignes.map((l: { reste: number }) => l.reste)).toEqual([0, 0])
    expect(await db.arbre.findFirst({ where: { userId: auth.id, variete: 'Conférence' }, orderBy: { id: 'asc' } })).toMatchObject({ rang: 'B', place: 1, fournisseur: 'Pépinière B', espece: 'Poirier' })
  })

  it('annonce les numéros que les arbres recevront : trois existent déjà, la suite commence à 4 (FB-25E7XF)', async () => {
    const { id } = await campagne()
    await db.campagnePlantation.update({ where: { id }, data: { datePlantationReelle: new Date(`${jour(-20)}T00:00:00Z`) } })
    for (const nom of ['Williams rang A 1', 'WILLIAMS rang A 2', 'Williams rang A 3', 'Pommier du puits']) await planter({ nom, espece: 'Poirier', variete: 'Williams' })
    const inventaire = await lire(await LIRE_INVENTAIRE(req(`/api/arbres/campagnes/${id}/inventaire`, 'GET'), params(id)), 200)
    expect(inventaire.nomsNumerotes).not.toContain('Pommier du puits')
    const annonces = nomsIndividuels('Williams rang A', 2, inventaire.nomsNumerotes)
    expect(annonces).toEqual(['Williams rang A 4', 'Williams rang A 5'])
    const cree = await inventorier(id, { ligneId: inventaire.lignes[0].id, mode: 'arbres', nombre: 2, base: 'Williams rang A' })
    expect(cree.arbres.map((a: { nom: string }) => a.nom)).toEqual(annonces)
  })

  it('le relevé de mardi saisi vendredi laisse celui de jeudi en dernier', async () => {
    const { id } = await campagne({ lignes: undefined, nombrePlants: 20 })
    await db.campagnePlantation.update({ where: { id }, data: { datePlantationReelle: new Date(`${jour(-10)}T00:00:00Z`) } })
    const observer = (corps: object, statut = 201) => OBSERVER(req(`/api/arbres/campagnes/${id}/observations`, 'POST', corps), params(id)).then((r) => lire(r, statut))
    await observer({ date: jour(-1), nbVivants: 15, nbMorts: 5 })
    await observer({ date: jour(-3), nbVivants: 18, nbMorts: 2 })
    const vue = await lire(await LIRE_CAMPAGNE(req(`/api/arbres/campagnes/${id}`, 'GET'), params(id)), 200)
    expect(vue.tauxReprise).toBe(75)
    await observer({ date: jour(-11), nbVivants: 20, nbMorts: 0 }, 400)
    await observer({ date: jour(3), nbVivants: 20, nbMorts: 0 }, 400)
  })

  it('un travail de récolte coché ne remplit pas le stock ; lier une pesée non plus', async () => {
    const arbre = await planter(), autre = await planter({ nom: 'Autre' })
    const op = await db.operationArbre.create({ data: { userId: auth.id, arbreId: arbre.id, type: 'recolte', date: new Date(), datePrevue: new Date(), fait: false } })
    await lire(await OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { action: 'fait', ids: [op.id], jour: jour() })), 200)
    const stock = async () => (await chargerCatalogueStock(auth.id)).filter((x) => x.type === 'fruit').reduce((s, x) => s + (x.disponible ?? 0), 0)
    expect(await stock()).toBe(0)
    const recolter = (corps: object, statut = 201) => RECOLTER(req('/api/arbres/recoltes', 'POST', { date: jour(), ...corps })).then((r) => lire(r, statut))
    await recolter({ arbreId: arbre.id, quantite: 12, operationArbreId: op.id })
    const pesee = await recolter({ arbreId: arbre.id, quantite: 5 })
    await recolter({ arbreId: autre.id, quantite: 5, operationArbreId: op.id }, 409)
    const lies = await lire(await LIER(req(`/api/arbres/operations/${op.id}/recoltes`, 'POST', { recolteId: pesee.id }), params(op.id)), 200)
    expect(lies.liees.map((r: { quantite: number }) => r.quantite).sort()).toEqual([12, 5])
    expect(await stock()).toBe(17)
    await lire(await DELIER(req(`/api/arbres/operations/${op.id}/recoltes?recolteId=${pesee.id}`, 'DELETE'), params(op.id)), 200)
    expect((await lire(await RECOLTES_DU_TRAVAIL(req(`/api/arbres/operations/${op.id}/recoltes`, 'GET'), params(op.id)), 200)).libres).toHaveLength(1)
    expect(await stock()).toBe(17)
  })

  it('la liste des récoltes dit ce qui limite la vente de chaque lot', async () => {
    const arbre = await planter({ variete: 'Golden' })
    await lire(await RECOLTER(req('/api/arbres/recoltes', 'POST', { arbreId: arbre.id, date: jour(), quantite: 12, prixKg: 3 })), 201)
    expect(await lire(await LISTER_RECOLTES(req('/api/arbres/recoltes', 'GET')), 200)).toMatchObject([{ groupeVente: 'pommier · golden', promisBoutique: 0, delaiAvantRecolte: false }])
  })

  // ── Contre-revue du 2026-12-28 : un cas vécu par constat ──
  const noter = (corps: object, statut = 201) => NOTER_TRAVAIL(req('/api/arbres/operations', 'POST', corps)).then((r) => lire(r, statut))
  const recoltes = async () => lire(await LISTER_RECOLTES(req('/api/arbres/recoltes', 'GET')), 200)
  const reprise = (id: number, corps: object, statut = 200) => NOTER_REPRISE(req(`/api/arbres/greffes/${id}`, 'PATCH', corps), params(id)).then((r) => lire(r, statut))
  const enMasse = (action: string, ids: number[]) => OPERER_EN_MASSE(req('/api/arbres/operations/bulk', 'POST', { action, ids })).then((r) => lire(r, 200))
  const annulerGeste = (id: number, mouvementId: number, statut: number) => ANNULER_GESTE(req(`/api/arbres/materiel/${id}/mouvements?mouvementId=${mouvementId}`, 'DELETE'), params(id)).then((r) => lire(r, statut))
  const planterCampagne = (id: number) => db.campagnePlantation.update({ where: { id }, data: { datePlantationReelle: new Date(`${jour(-20)}T00:00:00Z`) } })
  const inventaire = async (id: number) => lire(await LIRE_INVENTAIRE(req(`/api/arbres/campagnes/${id}/inventaire`, 'GET'), params(id)), 200)

  it('un arbre passé en fiche garde le délai du traitement que son lot avait reçu', async () => {
    const lot = await lotDe20()
    await noter({ lotArbresId: lot.id, type: 'traitement', produit: 'Fongicide', dar: 30, date: jour(-3), fait: true })
    const { arbres: [avant] } = await enFiches(lot.id, { nombre: 2, effectifVu: 20 })
    // Traité ce matin, après le passage : le lot seul est concerné. Un autre poirier n'a rien reçu.
    const autre = await planter({ nom: 'Ailleurs', espece: 'Poirier', parcelleGeoId: await parcelleBis() })
    for (const arbreId of [avant.id, autre.id]) await lire(await RECOLTER(req('/api/arbres/recoltes', 'POST', { arbreId, date: jour(), quantite: 4 })), 201)
    const vues: { arbreId: number; delaiAvantRecolte: boolean }[] = await recoltes()
    expect(vues.find((r) => r.arbreId === avant.id)!.delaiAvantRecolte).toBe(true)
    expect(vues.find((r) => r.arbreId === autre.id)!.delaiAvantRecolte).toBe(false)
  })

  it('un travail fait sur tout le lot ne se propose plus aux arbres qui en sortent ; fait sur trois, il reste à tous', async () => {
    const temoin = await planter({ nom: 'Témoin', espece: 'Poirier', parcelleGeoId: await parcelleBis(), datePlantation: jour(-300) })
    const [entier, partiel] = await db.operationArbre.findMany({ where: { arbreId: temoin.id, aConfirmer: false, fenetreDebut: { lte: new Date() } }, orderBy: { id: 'asc' }, take: 2 })
    expect(entier, 'aucun geste de saison commencé').toBeDefined()
    const lot = await lotDe20()
    const lePremierJour = (op: { fenetreDebut: Date | null }) => [op.fenetreDebut!.toLocaleDateString('sv-SE'), jour(-300)].sort()[1]
    await noter({ lotArbresId: lot.id, type: entier.type, description: entier.description, date: lePremierJour(entier), fait: true })
    if (partiel) await noter({ lotArbresId: lot.id, type: partiel.type, description: partiel.description, date: lePremierJour(partiel), fait: true, effectifConcerne: 3 })
    const { arbres: [arbre] } = await enFiches(lot.id, { nombre: 1, effectifVu: 20 })
    const titres = (await db.operationArbre.findMany({ where: { arbreId: arbre.id }, select: { description: true, fenetreDebut: true } })).map((o) => `${o.description}|${o.fenetreDebut?.toISOString()}`)
    const cle = (o: { description: string | null; fenetreDebut: Date | null }) => `${o.description}|${o.fenetreDebut?.toISOString()}`
    expect(titres).not.toContain(cle(entier))
    if (partiel) expect(titres).toContain(cle(partiel))
  })

  it('type de l’arbre créé : la formation plantée, l’espèce, ou le choix fait à l’écran', async () => {
    const lot = await lotDe20()
    await enFiches(lot.id, { nombre: 1, effectifVu: 20, type: 'inconnu' }, 400)
    await enFiches(lot.id, { nombre: 1, effectifVu: 20, type: 'petit_fruit' })
    await enFiches(lot.id, { nombre: 1, effectifVu: 19 })
    const { id } = await campagne({ nom: 'Haie du bas', typeFormation: 'haie', essenceLibre: 'Noisetier', lignes: [{ nombrePlants: 2 }] })
    await planterCampagne(id)
    await inventorier(id, { ligneId: (await inventaire(id)).lignes[0].id, mode: 'arbres' })
    expect((await db.arbre.findMany({ where: { userId: auth.id }, orderBy: { id: 'asc' } })).map((a) => a.type)).toEqual(['petit_fruit', 'fruitier', 'haie', 'haie'])
  })

  it('une greffe cochée sur un travail chiffré porte sa dépense ; supprimée, le travail redevient prévu', async () => {
    const arbre = await planter()
    const prevu = await noter({ arbreId: arbre.id, type: 'greffe', description: 'Surgreffage', fait: false, datePrevue: jour(-2), cout: 40 })
    const depenses = () => db.depenseManuelle.findMany({ where: { userId: auth.id }, select: { montant: true } })
    expect(await depenses()).toEqual([])
    const greffe = await greffer({ arbreId: arbre.id, operationArbreId: prevu.id, date: jour(-1) })
    expect(await depenses()).toEqual([{ montant: 40 }])
    await lire(await SUPPRIMER_GREFFE(req(`/api/arbres/greffes/${greffe.id}`, 'DELETE'), params(greffe.id)), 200)
    expect(await depenses()).toEqual([])
    const rendu = await db.operationArbre.findUniqueOrThrow({ where: { id: prevu.id } })
    expect(rendu).toMatchObject({ fait: false, cout: 40 })
    expect(rendu.date.toISOString().slice(0, 10)).toBe(jour(-2))
  })

  it('une date de greffe corrigée reste entre ses voisines et avant son contrôle, et le travail la suit', async () => {
    const arbre = await planter()
    const un = await greffer({ arbreId: arbre.id, date: jour(-60) })
    await reprise(un.id, { resultat: 'echouee', dateResultat: jour(-30) })
    const deux = await greffer({ arbreId: arbre.id, precedenteId: un.id, date: jour(-20) })
    await reprise(un.id, { date: jour(-25) }, 400) // après son contrôle
    await reprise(un.id, { date: jour(-10) }, 400) // après la suivante
    await reprise(deux.id, { date: jour(-61) }, 400) // avant la précédente
    await reprise(un.id, { date: jour(-55) })
    expect((await db.operationArbre.findUniqueOrThrow({ where: { id: un.operationArbreId } })).date.toISOString().slice(0, 10)).toBe(jour(-55))
  })

  it('une reprise partielle à revoir se rappelle ; regreffée, l’ancienne se tait', async () => {
    const arbre = await planter()
    const greffe = await greffer({ arbreId: arbre.id, date: jour(-60), prochainControle: jour(-20) })
    const controles = async () => (await getTachesVerger(auth.id, { start: new Date(jour(-7)), end: new Date(jour(7)) })).controles.map((c) => c.id)
    // Le contrôle du jour honore le rendez-vous d'avant : il n'est plus en retard.
    await reprise(greffe.id, { resultat: 'partielle', dateResultat: jour(-10), prochainControle: jour(-20) })
    expect(await controles()).toEqual([])
    await reprise(greffe.id, { resultat: 'partielle', dateResultat: jour(-10), prochainControle: jour(3) })
    expect(await controles()).toEqual([greffe.id])
    await greffer({ arbreId: arbre.id, precedenteId: greffe.id, date: jour(-2) })
    expect(await controles()).toEqual([])
  })

  it('un repiquage ne s’annule pas tant que ses arbres sont au verger ; une greffe sur table rend les deux lots', async () => {
    const pieds = await reserver({ nature: 'porte_greffe', nom: 'MM106', espece: 'Pommier', quantiteInitiale: 10 })
    const dernierGeste = async (id: number) => (await reserve(id)).mouvements[0]
    const { creation } = await geste(pieds.id, { type: 'repiquage', quantite: 3, creation: { genre: 'arbres', base: 'Franc', parcelleGeoId: parcelleId } })
    const repiquage = await dernierGeste(pieds.id)
    expect((await annulerGeste(pieds.id, repiquage.id, 409)).error).toContain('au verger')
    // Arraché, il a quand même quitté la pépinière.
    await db.arbre.updateMany({ where: { userId: auth.id, materielOrigineId: pieds.id }, data: { dateSuppression: new Date() } })
    await annulerGeste(pieds.id, repiquage.id, 409)
    expect(creation.nombre).toBe(3)
    await db.arbre.deleteMany({ where: { userId: auth.id, materielOrigineId: pieds.id } })
    await annulerGeste(pieds.id, repiquage.id, 200)

    const greffons = await reserver({ nature: 'greffon', nom: 'Clochard', espece: 'Pommier', variete: 'Clochard', quantiteInitiale: 8 })
    await geste(greffons.id, { type: 'utilisation', quantite: 5, porteGreffeLotId: pieds.id })
    expect([(await reserve(greffons.id)).bilan.disponible, (await reserve(pieds.id)).bilan.disponible]).toEqual([3, 5])
    await annulerGeste(greffons.id, (await dernierGeste(greffons.id)).id, 200)
    expect([(await reserve(greffons.id)).bilan.disponible, (await reserve(pieds.id)).bilan.disponible]).toEqual([8, 10])
  })

  it('un lot déjà saisi se rattache une seule fois à son rang, arbres passés en fiches compris', async () => {
    const lot = await CREER_LOT(req('/api/arbres/lots', 'POST', { nom: 'Rang A', espece: 'Poirier', variete: 'Williams', effectif: 7, parcelleGeoId: parcelleId, datePlantation: jour(-20) })).then((r) => lire(r, 201))
    const { arbres: [fiche] } = await enFiches(lot.id, { nombre: 1, effectifVu: 7 })
    const { id } = await campagne()
    await planterCampagne(id)
    const { lignes: [a, b], lotsDisponibles } = await inventaire(id)
    expect(lotsDisponibles).toMatchObject([{ id: lot.id, plants: 7 }])
    await inventorier(id, { ligneId: a.id, mode: 'rattacher_lot', lotId: lot.id })
    expect((await inventaire(id)).lignes.map((l: { reste: number }) => l.reste)).toEqual([0, 5])
    await inventorier(id, { ligneId: b.id, mode: 'rattacher_lot', lotId: lot.id }, 409)
    // L'arbre sorti du lot compte déjà avec lui.
    await inventorier(id, { ligneId: b.id, mode: 'rattacher', arbreIds: [fiche.id] }, 409)
    expect((await inventaire(id)).lotsDisponibles).toEqual([])
  })

  it('le nombre de plants se corrige rang par rang, jamais sous ce qui est à l’inventaire', async () => {
    const corriger = (id: number, corps: object, statut = 200) => MODIFIER_CAMPAGNE(req(`/api/arbres/campagnes/${id}`, 'PUT', corps), params(id)).then((r) => lire(r, statut))
    const seul = await campagne({ nom: 'Un rang', lignes: [{ nombrePlants: 4 }] })
    await corriger(seul.id, { nombrePlants: 6 })
    expect(await db.ligneCampagne.findFirst({ where: { campagneId: seul.id } })).toMatchObject({ nombrePlants: 6 })
    const { id } = await campagne()
    await corriger(id, { nombrePlants: 20 }, 409)
    const { lignes: [a, b] } = await inventaire(id)
    await corriger(id, { lignes: [{ id: b.id, nombrePlants: 8 }] })
    expect(await db.campagnePlantation.findUnique({ where: { id } })).toMatchObject({ nombrePlants: 15 })
    await planterCampagne(id)
    await inventorier(id, { ligneId: a.id, mode: 'arbres' })
    await corriger(id, { lignes: [{ id: a.id, nombrePlants: 5 }] }, 409)
    expect(await db.ligneCampagne.findUnique({ where: { id: a.id } })).toMatchObject({ nombrePlants: 7 })
  })

  it('une proposition dont la saison est passée ne se planifie plus, elle se solde ; décochée, elle se propose à nouveau', async () => {
    const arbre = await planter()
    const proposer = (champs: object) => db.operationArbre.create({ data: { userId: auth.id, arbreId: arbre.id, type: 'traitement', description: 'Bouillie', notes: 'auto:calendrier', aConfirmer: true, fait: false, date: new Date(), datePrevue: new Date(), ...champs } })
    const passee = await proposer({ fenetreDebut: new Date(`${jour(-60)}T00:00:00Z`), dateLimite: new Date(`${jour(-30)}T00:00:00Z`), datePrevue: new Date(`${jour(-45)}T00:00:00Z`) })
    expect(await enMasse('planifier', [passee.id])).toMatchObject({ count: 0 })
    expect(await enMasse('solder', [passee.id])).toMatchObject({ count: 1 })

    const ouverte = await proposer({ fenetreDebut: new Date(`${jour(-5)}T00:00:00Z`), dateLimite: new Date(`${jour(20)}T00:00:00Z`) })
    const etat = () => db.operationArbre.findUniqueOrThrow({ where: { id: ouverte.id } })
    const modifier = (corps: object) => MODIFIER_TRAVAIL(req(`/api/arbres/operations/${ouverte.id}`, 'PUT', corps), params(ouverte.id)).then((r) => lire(r, 200))
    await enMasse('fait', [ouverte.id])
    // Fait, il est au registre, même s'il n'avait jamais été planifié.
    const registre = await lire(await REGISTRE_DES_INTERVENTIONS(req(`/api/interventions?year=${new Date().getFullYear()}`, 'GET')), 200)
    // Seulement les travaux faits : en janvier, les travaux prévus du calendrier de l'année y sont aussi.
    expect((registre.data ?? registre).filter((i: { source: string; fait: boolean }) => i.source === 'operation_arbre' && i.fait)).toHaveLength(1)
    await modifier({ fait: false })
    expect(await etat()).toMatchObject({ fait: false, aConfirmer: true })
    // Chiffré, c'est qu'on compte le faire.
    await modifier({ cout: 12 })
    expect(await etat()).toMatchObject({ aConfirmer: false, cout: 12 })
  })

  it('des kilos partis au marché restent présents, et ne sont plus à vendre ici', async () => {
    const arbre = await planter({ variete: 'Golden' })
    const recolte = await lire(await RECOLTER(req('/api/arbres/recoltes', 'POST', { arbreId: arbre.id, date: jour(), quantite: 12, prixKg: 3 })), 201)
    marche.set(`fruit:${recolte.id}:kg`, 5)
    try { expect(await recoltes()).toMatchObject([{ affecteMarche: 5 }]) } finally { marche.clear() }
    expect(await recoltes()).toMatchObject([{ affecteMarche: 0 }])
  })

  it('un lot vidé ne se rouvre pas sur un verger suivi arbre par arbre ; sinon, avec le nombre d’arbres', async () => {
    const lot = await lotDe20()
    const { mouvement } = await mouvoir(lot.id, { type: 'perte', quantite: 20 })
    const rouvrir = (corps: object, statut: number) => MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lot.id, closLe: null, ...corps })).then((r) => lire(r, statut))
    const replante = await planter({ nom: 'Replanté', espece: 'Poirier' })
    expect((await lire(await ANNULER_MOUVEMENT(req(`/api/arbres/lots/${lot.id}/mouvements?mouvementId=${mouvement.id}`, 'DELETE'), params(lot.id)), 409)).error).toContain('Replanté')
    await rouvrir({ effectif: 5, effectifVu: 0 }, 409)
    await db.arbre.delete({ where: { id: replante.id } })
    await rouvrir({}, 400)
    await rouvrir({ effectif: 5, effectifVu: 0 }, 200)
    expect(await db.lotArbres.findUnique({ where: { id: lot.id }, include: { mouvements: { orderBy: { id: 'asc' } } } })).toMatchObject({ effectif: 5, closLe: null, mouvements: [{ type: 'perte' }, { type: 'correction', quantite: 5 }] })
  })

  it('à côté du reste de son lot, un arbre passé en fiche ne se duplique pas, et se remplace quand il meurt', async () => {
    const lot = await lotDe20()
    const { arbres: [arbre] } = await enFiches(lot.id, { nombre: 1, effectifVu: 20, rang: 'B', placeDepart: 4 })
    // Revue du 2026-12-31 (COPIE) : la copie ne vient pas du rang. Elle se juge comme un arbre
    // ajouté à la main ; acceptée, elle portait le rang à 21 arbres pour 20 plantés.
    expect((await lire(await DUPLIQUER(req(`/api/arbres/${arbre.id}/dupliquer`, 'POST', {}), params(arbre.id)), 409)).error).toContain('lot agrégé')
    expect(await db.arbre.count({ where: { userId: auth.id } })).toBe(1)
    await planter({ nom: 'Étranger au lot', espece: 'Poirier' }, 409)
    await db.arbre.update({ where: { id: arbre.id }, data: { etat: 'mort' } })
    const remplacant = await planter({ nom: 'Remplaçant', espece: 'Poirier', rang: 'B', place: 4 })
    const etat = (valeur: string) => MODIFIER_ARBRE(req(`/api/arbres/${remplacant.id}`, 'PUT', { etat: valeur }), params(remplacant.id)).then((r) => lire(r, 200))
    // Classé mort par erreur, il redevient vivant.
    await etat('mort')
    await etat('bon')
    // Le lot vidé par erreur se rouvre aussi : le remplaçant était déjà à côté de lui.
    const { mouvement } = await mouvoir(lot.id, { type: 'perte', quantite: 19, date: jour() })
    await lire(await ANNULER_MOUVEMENT(req(`/api/arbres/lots/${lot.id}/mouvements?mouvementId=${mouvement.id}`, 'DELETE'), params(lot.id)), 200)
    await mouvoir(lot.id, { type: 'perte', quantite: 19, date: jour() })
    await lire(await MODIFIER_LOT(req('/api/arbres/lots', 'PATCH', { id: lot.id, closLe: null, effectif: 19, effectifVu: 0 })), 200)
    expect(await db.lotArbres.findUnique({ where: { id: lot.id } })).toMatchObject({ effectif: 19, closLe: null })
  })

  it('les plants ajoutés ensuite à un lot ne viennent ni du rang ni de la pépinière', async () => {
    const lot = await CREER_LOT(req('/api/arbres/lots', 'POST', { nom: 'Rang A', espece: 'Poirier', variete: 'Williams', effectif: 7, parcelleGeoId: parcelleId, datePlantation: jour(-20) })).then((r) => lire(r, 201))
    await mouvoir(lot.id, { type: 'perte', quantite: 3 })
    await mouvoir(lot.id, { type: 'ajout', quantite: 3 })
    const { id } = await campagne()
    await planterCampagne(id)
    const { lignes: [a], lotsDisponibles } = await inventaire(id)
    expect(lotsDisponibles).toMatchObject([{ id: lot.id, plants: 7 }])
    await inventorier(id, { ligneId: a.id, mode: 'rattacher_lot', lotId: lot.id })

    const pieds = await reserver({ nature: 'porte_greffe', nom: 'Boutures', espece: 'Figuier', quantiteInitiale: 15 })
    const { creation } = await geste(pieds.id, { type: 'repiquage', quantite: 12, creation: { genre: 'lot', base: 'Figuiers', parcelleGeoId: parcelleId } })
    await mouvoir(creation.lot?.id ?? (await db.lotArbres.findFirstOrThrow({ where: { userId: auth.id, materielOrigineId: pieds.id } })).id, { type: 'ajout', quantite: 5 })
    await geste(pieds.id, { type: 'repiquage', quantite: 3 })
    await annulerGeste(pieds.id, (await reserve(pieds.id)).mouvements[0].id, 200)
    await annulerGeste(pieds.id, (await reserve(pieds.id)).mouvements[0].id, 409)
  })

  it('plantation retardée : le recalcul retire les gestes d’avant ; un jour ramené dans la saison en retrouve la fin', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 1, 10) })
    try {
      const arbre = await planter({ datePlantation: '2026-11-15' })
      const gestes = () => db.operationArbre.findMany({ where: { userId: auth.id, arbreId: arbre.id }, orderBy: { id: 'asc' } })
      const recalculer = async () => lire(await GENERER(req(`/api/arbres/${arbre.id}/generer-calendrier`, 'POST', { year: 2027 }), params(arbre.id)), 200)
      await recalculer()
      const taille = (await gestes()).find((o) => o.type === 'taille' && o.fenetreDebut!.getFullYear() === 2027)!
      const dater = (jourVoulu: string) => MODIFIER_TRAVAIL(req(`/api/arbres/operations/${taille.id}`, 'PUT', { datePrevue: jourVoulu }), params(taille.id)).then((r) => lire(r, 200))
      const enSaison = new Date(taille.fenetreDebut!.getTime() + 10 * 86_400_000).toLocaleDateString('sv-SE')
      await dater(new Date(taille.dateLimite!.getTime() + 40 * 86_400_000).toLocaleDateString('sv-SE'))
      await dater(enSaison)
      expect((await gestes()).find((o) => o.id === taille.id)!.dateLimite).toBeNull()
      await recalculer()
      const rendue = (await gestes()).find((o) => o.id === taille.id)!
      expect(rendue.dateLimite).toEqual(taille.dateLimite)
      expect(rendue.datePrevue!.toLocaleDateString('sv-SE')).toBe(enSaison)

      // Planté fin mars, en réalité : ce qui le précède n'a jamais eu lieu d'être, saison close ou non.
      await db.operationArbre.deleteMany({ where: { userId: auth.id } })
      await recalculer()
      vi.setSystemTime(new Date(2027, 3, 10, 10))
      await lire(await MODIFIER_ARBRE(req(`/api/arbres/${arbre.id}`, 'PUT', { datePlantation: '2027-03-20' }), params(arbre.id)), 200)
      const avant = (await gestes()).filter((o) => o.datePrevue! < new Date(2027, 2, 20))
      expect(avant.some((o) => o.dateLimite! < new Date(2027, 3, 10))).toBe(true)
      await recalculer()
      expect((await gestes()).filter((o) => o.datePrevue! < new Date(2027, 2, 20)).map((o) => o.description)).toEqual([])
    } finally { vi.useRealTimers() }
  })

  it('« Effacer toutes mes données » emporte la pépinière, et la sauvegarde rend tout le suivi', async () => {
    const lot = await lotDe20()
    await mouvoir(lot.id, { type: 'perte', quantite: 3 })
    const arbre = await planter({ rang: 'C', place: 4, modeObtention: 'greffe' })
    const greffons = await reserver({ nature: 'greffon', nom: 'Clochard', espece: 'Pommier', variete: 'Clochard', quantiteInitiale: 4, arbreSourceId: arbre.id })
    const premiere = await greffer({ arbreId: arbre.id, materielId: greffons.id })
    await greffer({ arbreId: arbre.id, precedenteId: premiere.id, date: jour(-3) })
    await campagne()
    const cible = auth.id, paquet = JSON.parse(JSON.stringify(await exportAccount(cible)))
    await lire(await VIDER(), 200)
    for (const reste of [db.materielVegetal.count({ where: { userId: cible } }), db.greffe.count({ where: { userId: cible } }), db.mouvementLotArbres.count({ where: { userId: cible } })]) expect(await reste).toBe(0)

    await importAccount(cible, paquet)
    const [greffes, reserveCible, lotCible, lignes] = await Promise.all([
      db.greffe.findMany({ where: { userId: cible }, include: { arbre: true, materiel: { include: { arbreSource: true, mouvements: true } }, precedente: true }, orderBy: { date: 'asc' } }),
      db.materielVegetal.count({ where: { userId: cible } }), db.lotArbres.findFirst({ where: { userId: cible }, include: { mouvements: true } }), db.ligneCampagne.findMany({ where: { userId: cible } }),
    ])
    expect(reserveCible).toBe(1)
    expect(greffes[0]).toMatchObject({ arbre: { userId: cible, rang: 'C', place: 4, modeObtention: 'greffe' }, materiel: { arbreSource: { userId: cible }, mouvements: [{ quantite: 1, greffeId: greffes[0].id }] } })
    expect(greffes[1].precedenteId).toBe(greffes[0].id)
    expect(lotCible).toMatchObject({ effectif: 17, mouvements: [{ type: 'perte', quantite: 3 }] })
    // La campagne n'est pas effacée par cette route : ses rangs ne doublent pas au retour.
    expect(lignes).toHaveLength(2)
  })

  it('restauré dans un autre compte, l’historique du registre phytosanitaire suit le nouveau numéro du traitement', async () => {
    const arbre = await planter()
    const traitement = await db.operationArbre.create({ data: { userId: auth.id, arbreId: arbre.id, type: 'traitement', description: 'Bouillie', fait: true, date: new Date() } })
    const tracer = (sourceId: number, motif: string) => db.registrePhytoHistorique.create({ data: { userId: auth.id, source: 'operation_arbre', sourceId, action: 'modification', avant: {}, motif } })
    await tracer(traitement.id, 'dose corrigée')
    await tracer(2_000_000_000, 'supprimé avant la sauvegarde')
    const paquet = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    const cible = await compte()
    await importAccount(cible, paquet)
    const repris = await db.operationArbre.findFirstOrThrow({ where: { userId: cible, description: 'Bouillie' } })
    expect(repris.id).not.toBe(traitement.id)
    expect((await db.registrePhytoHistorique.findMany({ where: { userId: cible }, orderBy: { id: 'asc' } })).map((h) => h.sourceId)).toEqual([repris.id, 2_000_000_000])
  })
})
