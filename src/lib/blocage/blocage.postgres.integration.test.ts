/**
 * Lot suspect : blocage, suivi et levée, sur PostgreSQL. Seule l'identité est simulée.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '', modules: null as string[] | null }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, name: 'Camille Essai', acteurId: auth.id, peutEcrireExploitation: true, estProprietaireExploitation: !auth.modules, ...(auth.modules && { modulesExploitation: auth.modules }) } } }),
}))

import db from '@/lib/prisma'
import { POST as SORTIR_FROMAGE } from '@/app/api/elevage/mouvements-fromage/route'
import { POST as FABRIQUER } from '@/app/api/elevage/lots-fromage/route'
import { GET as SUIVRE } from '@/app/api/tracabilite/lot/route'
import { GET as JOURNAL, POST as BLOQUER } from '@/app/api/tracabilite/blocages/route'
import { PATCH as LEVER } from '@/app/api/tracabilite/blocages/[id]/route'
import { DELETE as SUPPRIMER_RECOLTE, PATCH as CHANGER_RECOLTE, PUT as CORRIGER_RECOLTE } from '@/app/api/recoltes/[id]/route'
import { POST as CONSOMMER } from '@/app/api/consommations/route'
import { DELETE as ANNULER_PERTE, POST as PERDRE } from '@/app/api/arbres/transformations/[id]/pertes/route'
import { GET as LIRE_TRAITES } from '@/app/api/elevage/collectes-lait/route'
import { GET as LIRE_CAVE } from '@/app/api/elevage/affinage/route'
import { GET as LIRE_BOIS } from '@/app/api/arbres/bois/route'
import { GET as LIRE_FRUITS } from '@/app/api/arbres/recoltes/route'
import { GET as LIRE_RECOLTES } from '@/app/api/recoltes/route'
import { chargerMouvementsLait } from '@/lib/elevage/bilan-lait'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import type { ContenuDocument } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument } from '@/lib/commercial/service'
import { annulerLotTransforme, creerLotTransforme } from '@/lib/verger/transformation'
import { sortirReliquatVerger } from '@/lib/verger/sortie-stock'
import { computeStockOeufsParLots } from '@/lib/elevage/stock-oeufs-lots'
import type { TypeLot } from './blocage'
import type { TraceLot } from './trace'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const midi = (n: number) => new Date(`${jour(n)}T12:00:00Z`)
const req = (chemin: string, method = 'GET', corps?: object) => new NextRequest(`http://localhost/api/${chemin}`, { method, ...(corps && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) }) })
const lire = async (r: Response, statut = 200) => { const c = await r.json(); expect(r.status, JSON.stringify(c)).toBe(statut); return c.data ?? c }
const suivre = async (type: TypeLot, id: string | number, statut = 200): Promise<TraceLot> => lire(await SUIVRE(req(`tracabilite/lot?type=${type}&id=${id}`)), statut)
const tableur = async (type: TypeLot, id: string | number) => SUIVRE(req(`tracabilite/lot?type=${type}&id=${id}&format=csv`))
const bloquer = async (type: TypeLot, id: string | number, plus: object = {}, statut = 201): Promise<{ id: string; error?: string }> => lire(await BLOQUER(req('tracabilite/blocages', 'POST', { type, id: String(id), date: jour(), motif: 'Doute sur un traitement', ...plus })), statut)
const lever = async (id: string, corps: object = { date: jour(), motif: 'Analyses conformes' }, statut = 200) => lire(await LEVER(req(`tracabilite/blocages/${id}`, 'PATCH', corps), { params: Promise.resolve({ id }) }), statut)
const enVente = async () => (await chargerCatalogueStock(auth.id, db)).filter((a) => (a.disponible ?? 0) > 0 && !a.blocageDar).map((a) => `${a.type}:${a.id}`)

let clientId: number
const bon = (type: string, id: string | number, quantite: number, unite: string): ContenuDocument => ({
  type: 'livraison', clientId, date: jour(), dateValidite: null, dateLivraison: jour(), objet: 'Livraison fictive', notes: '', adresseLivraison: '', categorieOperation: 'biens',
  lignes: [{ description: 'Article fictif', quantite, unite, articleStockType: type as 'fruit', articleStockId: String(id), prixUnitaire: 2, tauxTVA: 5.5 }],
})
const livrer = async (contenu: ContenuDocument) => {
  const { id } = await creerDocument(auth.id, randomUUID(), contenu)
  await agirSurDocument(auth.id, id, 'emettre')
  await agirSurDocument(auth.id, id, 'livrer', jour())
  return id
}
const sortir = (id: number, statut: string) => db.$transaction(async (tx) => sortirReliquatVerger(tx, auth.id, 'fruit', await tx.recolteArbre.findUniqueOrThrow({ where: { id } }), { statut, quantite: 1, cleIdempotence: randomUUID() }))

describe.skipIf(!active)('lot suspect', () => {
  beforeEach(async () => {
    auth.id = randomUUID(); auth.modules = null; comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid` } })
    await db.exploitation.create({ data: { userId: auth.id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    clientId = (await db.client.create({ data: { userId: auth.id, nom: 'Épicerie fictive', email: 'epicerie@example.invalid', telephone: '05 00 00 00 00' } })).id
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }).catch(() => null); await db.$disconnect() })

  /** Traite passée en entier dans une fabrication de dix pièces, dont trois livrées. */
  const cave = async () => {
    const espece = await db.especeAnimale.create({ data: { id: `chevre_${auth.id.slice(0, 8)}`, userId: auth.id, nom: 'Chèvre fictive', type: 'mammifere_petit', production: 'lait' } })
    const animal = await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece.id, nom: 'Bique fictive', sexe: 'femelle' } })
    const collecte = await db.collecteLait.create({ data: { userId: auth.id, animalId: animal.id, date: midi(-3), traite: 'Matin', quantiteLitres: 10 } })
    const fromage = await db.lotFromage.create({ data: { userId: auth.id, numeroLot: `L-${auth.id.slice(0, 6)}`, dateFabrication: midi(-2), typeFromage: 'Tomme', volumeLaitUtiliseL: 10, nbPieces: 10, poidsTotalKg: 2, etat: 'pret' } })
    await db.collecteLait.update({ where: { id: collecte.id }, data: { lotFromageId: fromage.id } })
    const livre = await livrer(bon('fromage', fromage.id, 3, 'pièce'))
    return { animal, collecte, fromage, livre }
  }

  it('une traite bloquée retient la fabrication déjà en partie vendue, nomme son client, et la levée ne réécrit rien', async () => {
    const { animal, collecte, fromage, livre } = await cave()
    expect(await enVente()).toEqual([`fromage:${fromage.id}`])
    const { id } = await bloquer('lait', collecte.id)
    expect(await enVente()).toEqual([])
    await expect(creerDocument(auth.id, randomUUID(), bon('fromage', fromage.id, 1, 'pièce'))).rejects.toThrow(/bloqué/)
    expect((await lire(await SORTIR_FROMAGE(req('elevage/mouvements-fromage', 'POST', { lotFromageId: fromage.id, type: 'sortie_don', nbPieces: 1, date: jour() })), 409)).error).toContain('bloqué')

    const t = await suivre('lait', collecte.id)
    expect(t.derives).toMatchObject([{ type: 'fromage', id: fromage.id, produit: 10, restant: 7, utilise: { quantite: 10, unite: 'L' } }])
    expect(t.sorties).toMatchObject([{ lot: `fromage:${fromage.id}`, quantite: 3, unite: 'pièces', lien: 'certain', canal: 'Bon de livraison', client: { nom: 'Épicerie fictive', telephone: '05 00 00 00 00' } }])
    expect(Object.keys(t.retenus).sort()).toEqual([`fromage:${fromage.id}`, `lait:${collecte.id}`])
    expect(t.inconnus).toEqual([])
    // Depuis le fromage, on remonte à la traite.
    expect((await suivre('fromage', fromage.id)).sources).toMatchObject([{ type: 'lait', id: collecte.id }])
    const csv = await (await tableur('lait', collecte.id)).text()
    expect(csv).toContain('"Épicerie fictive";"epicerie@example.invalid"')

    // Une autre fabrication ne peut pas reprendre une traite bloquée.
    const autre = await db.collecteLait.create({ data: { userId: auth.id, animalId: animal.id, date: midi(-1), traite: 'Soir', quantiteLitres: 4 } })
    await bloquer('lait', autre.id)
    expect((await lire(await FABRIQUER(req('elevage/lots-fromage', 'POST', { dateFabrication: jour(), typeFromage: 'Frais', volumeLaitUtiliseL: 4, nbPieces: 4, poidsTotalKg: 0.4, collecteIds: [autre.id] })), 409)).error).toContain('bloquée')
    // Les listes où elles se choisissent le disent avant le refus (QA cmy7nbox1).
    const traites: { id: string; blocage: { date: string; motif: string } | null }[] = await lire(await LIRE_TRAITES(req(`elevage/collectes-lait?from=${jour(-5)}&to=${jour()}`)))
    expect(traites.map((c) => [c.id, c.blocage?.date])).toEqual([[autre.id, jour()], [collecte.id, jour()]])
    const enCave: { id: string; blocage: string | null }[] = await lire(await LIRE_CAVE(req('elevage/affinage')))
    expect(enCave.find((l) => l.id === fromage.id)!.blocage).toContain('bloqué')
    // Non transformée : Gleba dit qu'il ne sait pas où ce lait est passé.
    expect((await suivre('lait', autre.id)).inconnus[0]).toContain('n’est rattachée à aucune fabrication')

    await bloquer('lait', collecte.id, {}, 409)
    await lever(id, { date: jour(1), motif: 'Trop tôt' }, 400)
    await lever(id)
    await lever(id, undefined, 409)
    expect(await enVente()).toEqual([`fromage:${fromage.id}`])
    expect(await db.documentCommercial.findUniqueOrThrow({ where: { id: livre } })).toMatchObject({ statut: 'livre' })
    expect((await suivre('lait', collecte.id)).blocages).toMatchObject([{ motif: 'Doute sur un traitement', auteur: 'Camille Essai', leveLe: jour(), motifLevee: 'Analyses conformes', auteurLevee: 'Camille Essai' }])
    expect(await db.envoiCommercial.count({ where: { document: { userId: auth.id } } })).toBe(0)
  })

  it('un lot de fruits bloqué retient la purée faite avec un autre lot, et montre le bon en préparation', async () => {
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const fruit = (numLot: string) => db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-5), quantite: 20, numLot, datePeremption: midi(20) } })
    const [a, b] = [await fruit('LOT-A'), await fruit('LOT-B')]
    await livrer(bon('fruit', a.id, 5, 'kg'))
    const puree = await creerLotTransforme(auth.id, { sources: [{ fruitId: a.id, quantite: 6 }, { fruitId: b.id, quantite: 4 }], produit: 'Purée fictive', quantite: 12, unite: 'pot', date: jour(-1), cleIdempotence: randomUUID() })
    await livrer(bon('transforme', puree.id, 2, 'pot'))
    const prepare = await creerDocument(auth.id, randomUUID(), bon('transforme', puree.id, 4, 'pot'))
    await sortir(a.id, 'perte')

    const { id } = await bloquer('fruit', a.id)
    expect(await enVente()).toEqual([`fruit:${b.id}`])
    const t = await suivre('fruit', a.id)
    expect(t.lot).toMatchObject({ produit: 20, restant: 8 })
    expect(t.derives).toMatchObject([{ type: 'transforme', id: String(puree.id), produit: 12, restant: 10, utilise: { quantite: 6, unite: 'kg' } }])
    expect(t.preparations).toMatchObject([{ lot: `transforme:${puree.id}`, canal: 'Bon de livraison', quantite: 4, client: 'Épicerie fictive' }])
    expect(t.sorties.map((s) => [s.lot, s.genre, s.quantite]).sort()).toEqual([[`fruit:${a.id}`, 'autre', 1], [`fruit:${a.id}`, 'vente', 5], [`transforme:${puree.id}`, 'vente', 2]])
    expect(t.inconnus).toEqual([])
    expect((await suivre('transforme', puree.id)).sources.map((s) => s.id).sort()).toEqual([String(a.id), String(b.id)].sort())

    // Le bon préparé avant le blocage ne se livre plus ; une perte reste possible.
    await agirSurDocument(auth.id, prepare.id, 'emettre').catch(() => null)
    await expect(agirSurDocument(auth.id, prepare.id, 'livrer', jour())).rejects.toThrow()
    expect(await db.mouvementStockCommercial.count({ where: { documentId: prepare.id } })).toBe(0)
    await expect(creerLotTransforme(auth.id, { sources: [{ fruitId: a.id, quantite: 1 }], produit: 'Jus fictif', quantite: 1, unite: 'bouteille', date: jour(), cleIdempotence: randomUUID() })).rejects.toThrow(/bloqué/i)
    await expect(sortir(a.id, 'consomme')).rejects.toThrow(/bloqué/)
    await sortir(a.id, 'perte')
    await lever(id)
    // Sans les produits issus du lot : seule la récolte est retenue.
    await bloquer('fruit', a.id, { avecDerives: false })
    expect((await enVente()).sort()).toEqual([`fruit:${b.id}`, `transforme:${puree.id}`].sort())
  })

  it('une ponte bloquée quitte les œufs vendables sans être perdue, et son lien aux ventes reste à vérifier', async () => {
    const espece = await db.especeAnimale.create({ data: { id: `poule_${auth.id.slice(0, 8)}`, userId: auth.id, nom: 'Poule fictive', type: 'volaille', production: 'oeufs' } })
    const lot = await db.lotAnimaux.create({ data: { userId: auth.id, especeAnimaleId: espece.id, nom: 'Pondeuses', quantiteInitiale: 10, quantiteActuelle: 10 } })
    const ponte = (n: number) => db.productionOeuf.create({ data: { userId: auth.id, lotId: lot.id, date: midi(n), quantite: 30 } })
    const [vieille, recente] = [await ponte(-3), await ponte(-1)]
    const article = (await chargerCatalogueStock(auth.id, db)).find((x) => x.type === 'oeufs')!
    await livrer(bon('oeufs', article.id, 6, article.unite))
    await bloquer('oeufs', vieille.id)
    const { data, stats } = await computeStockOeufsParLots(auth.id)
    expect(data.map((l) => [l.id, l.statut, l.restant]).sort()).toEqual([[vieille.id, 'bloque_lot', 24], [recente.id, 'commercialisable', 30]].sort())
    expect(stats).toMatchObject({ commercialisables: 30, bloquesLot: 24 })
    const t = await suivre('oeufs', vieille.id)
    expect(t.sorties).toMatchObject([{ quantite: 6, lien: 'a_verifier', client: { nom: 'Épicerie fictive' } }])
    expect(t.inconnus).toEqual([])
  })

  it('le suivi suit les accès : atelier fermé, clients masqués, autre compte introuvable', async () => {
    const { fromage } = await cave()
    const { id } = await bloquer('fromage', fromage.id)
    auth.modules = ['elevage']
    const t = await suivre('fromage', fromage.id)
    expect(t).toMatchObject({ clientsVisibles: false, sorties: [{ quantite: 3, client: null }] })
    expect(JSON.stringify(t)).not.toContain('picerie')
    expect((await tableur('fromage', fromage.id)).status).toBe(403)
    auth.modules = ['verger', 'comptabilite']
    await suivre('fromage', fromage.id, 403)
    await lever(id, undefined, 403)
    expect(await lire(await JOURNAL(req('tracabilite/blocages')))).toEqual([])
    auth.modules = null
    expect(await lire(await JOURNAL(req('tracabilite/blocages')))).toMatchObject([{ lot: { type: 'fromage', id: fromage.id }, leveLe: null }])
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid` } })
    await suivre('fromage', fromage.id, 404)
    await bloquer('fromage', fromage.id, {}, 404)
    await lever(id, undefined, 404)
  })

  /** Récolte de tomates, en kg. */
  const recolte = async (n: number, quantite: number, plus: object = {}) => {
    const especeId = `tomate-${auth.id.slice(0, 8)}`
    await db.espece.upsert({ where: { id: especeId }, update: {}, create: { id: especeId, nom: 'Tomate fictive', userId: auth.id } })
    const culture = await db.culture.findFirst({ where: { userId: auth.id } }) ?? await db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)) } })
    return db.recolte.create({ data: { userId: auth.id, especeId, cultureId: culture.id, date: midi(n), quantite, unite: 'kg', ...plus } })
  }
  const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
  const consommer = (corps: object) => CONSOMMER(req('consommations', 'POST', { especeId: `tomate-${auth.id.slice(0, 8)}`, unite: 'kg', date: jour(), ...corps }))

  it('une part de récolte reste bloquée quand sa récolte d’origine est supprimée', async () => {
    const lot = await recolte(-4, 10)
    await lire(await CHANGER_RECOLTE(req(`recoltes/${lot.id}`, 'PATCH', { statut: 'don', quantiteSortie: 4, dateSortie: jour(-2) }), params(lot.id)))
    const part = (await db.recolte.findFirstOrThrow({ where: { userId: auth.id, recolteOrigineId: lot.id } }))
    await bloquer('recolte', lot.id)
    const [reste, sortie] = lot.id === (await db.recolte.findFirstOrThrow({ where: { userId: auth.id, statut: 'en_stock' } })).id ? [lot.id, part.id] : [part.id, lot.id]
    expect(await enVente()).toEqual([])
    // La part donnée revient en stock : c'est toujours la même récolte.
    await lire(await CHANGER_RECOLTE(req(`recoltes/${sortie}`, 'PATCH', { statut: 'en_stock' }), params(sortie)))
    expect(await enVente()).toEqual([])
    await lire(await SUPPRIMER_RECOLTE(req(`recoltes/${lot.id}`, 'DELETE'), params(lot.id)))
    expect(await db.recolte.count({ where: { userId: auth.id } })).toBe(1)
    expect(await enVente()).toEqual([])
    expect((await suivre('recolte', part.id)).blocages).toMatchObject([{ leveLe: null, lot: { id: String(part.id) } }])
    expect(reste).toBeGreaterThan(0)
    // Rattachée à une autre espèce, la récolte reste suspecte.
    const autre = await db.espece.create({ data: { id: `courge-${auth.id.slice(0, 8)}`, nom: 'Courge fictive', userId: auth.id } })
    const racine = await recolte(-3, 6), detachee = await recolte(-3, 2, { recolteOrigineId: racine.id })
    const { id } = await bloquer('recolte', racine.id)
    const culture = await db.culture.create({ data: { userId: auth.id, especeId: autre.id, annee: Number(jour().slice(0, 4)) } })
    await lire(await CORRIGER_RECOLTE(req(`recoltes/${detachee.id}`, 'PUT', { cultureId: culture.id, especeId: autre.id }), params(detachee.id)))
    expect(await enVente()).toEqual([])
    await lever(id)
    expect(await enVente()).toEqual([`recolte:${racine.id}`])
  })

  it('le reste d’un lot déjà livré en partie se note en perte, bloqué ou non, et son lien est certain', async () => {
    for (const id of ['Pertes', 'Consommation']) await db.destination.upsert({ where: { id }, update: {}, create: { id } })
    const vieux = await recolte(-5, 20), recent = await recolte(-1, 5)
    await livrer(bon('recolte', vieux.id, 12, 'kg'))
    await bloquer('recolte', vieux.id)
    // Sans désigner de lot, la sortie évite le lot bloqué et dit pourquoi elle s'arrête.
    expect((await lire(await consommer({ quantite: 6, destinationId: 'Consommation' }), 409)).error).toBe('Stock insuffisant : 5 kg peuvent sortir à cette date, et 8 kg sont retenus par un lot bloqué. Pour détruire ce lot, notez sa perte dans Récoltes > Stock.')
    expect((await lire(await consommer({ quantite: 2, destinationId: 'Consommation', recolteId: vieux.id }), 400)).champ).toBe('recolteId')
    expect((await lire(await consommer({ quantite: 9, destinationId: 'Pertes', recolteId: vieux.id }), 409)).error).toContain('Il ne reste que 8 kg à sortir de ce lot')
    await lire(await consommer({ quantite: 8, destinationId: 'Pertes', recolteId: vieux.id }), 201)
    expect(await db.recolte.findUniqueOrThrow({ where: { id: vieux.id } })).toMatchObject({ stockDisponibleCommercial: 0, statut: 'en_stock' })
    expect((await db.recolte.findUniqueOrThrow({ where: { id: recent.id } })).quantite).toBe(5)
    const t = await suivre('recolte', vieux.id)
    expect(t.sorties.map((s) => [s.canal, s.quantite, s.lien])).toEqual([['Bon de livraison', 12, 'certain'], ['Perte', 8, 'certain']])
    expect(t.inconnus).toEqual([])
    // Le lot le plus ancien, choisi par Gleba : lien à vérifier.
    await lire(await consommer({ quantite: 5, destinationId: 'Consommation' }), 201)
    expect((await suivre('recolte', recent.id)).sorties).toMatchObject([{ canal: 'Consommation de la ferme', quantite: 5, lien: 'a_verifier' }])
  })

  it('livré hier, bloqué aujourd’hui, noté ensuite : la sortie d’avant reste enregistrable à sa date', async () => {
    const { fromage } = await cave()
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const fruit = await db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-5), quantite: 20, numLot: 'LOT-A' } })
    await bloquer('fromage', fromage.id); await bloquer('fruit', fruit.id)
    const don = (date: string, statut: number) => SORTIR_FROMAGE(req('elevage/mouvements-fromage', 'POST', { lotFromageId: fromage.id, type: 'sortie_don', nbPieces: 1, date })).then((r) => lire(r, statut))
    expect((await don(jour(), 409)).error).toContain('se note à sa date')
    await don(jour(-1), 201)
    const document = await creerDocument(auth.id, randomUUID(), { ...bon('fruit', fruit.id, 3, 'kg'), date: jour(-1), dateLivraison: jour(-1) }).catch(() => null)
    if (document) {
      await agirSurDocument(auth.id, document.id, 'emettre')
      await expect(agirSurDocument(auth.id, document.id, 'livrer', jour())).rejects.toThrow()
      await agirSurDocument(auth.id, document.id, 'livrer', jour(-1))
      expect((await suivre('fruit', fruit.id)).sorties).toMatchObject([{ quantite: 3, date: jour(-1), client: { nom: 'Épicerie fictive' } }])
    }
    const consommation = (date: string) => db.$transaction(async (tx) => sortirReliquatVerger(tx, auth.id, 'fruit', await tx.recolteArbre.findUniqueOrThrow({ where: { id: fruit.id } }), { statut: 'consomme', quantite: 1, date, cleIdempotence: randomUUID() }))
    await expect(consommation(jour())).rejects.toThrow(/bloqué/)
    await consommation(jour(-1))
  })

  it('un produit transformé bloqué se note en perte, sans sortir plus que son reste, et la perte s’annule', async () => {
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const fruit = await db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-5), quantite: 20 } })
    const jus = await creerLotTransforme(auth.id, { sources: [{ fruitId: fruit.id, quantite: 6 }], produit: 'Jus fictif', quantite: 12, unite: 'bouteille', date: jour(-2), cleIdempotence: randomUUID() })
    await bloquer('transforme', jus.id)
    const cle = randomUUID()
    const perdre = (corps: object) => PERDRE(req(`arbres/transformations/${jus.id}/pertes`, 'POST', { quantite: 12, date: jour(), cleIdempotence: cle, ...corps }), params(jus.id))
    expect(await lire(await perdre({ quantite: 13, cleIdempotence: randomUUID() }), 409)).toMatchObject({ champ: 'quantite' })
    expect(await lire(await perdre({ quantite: 1.5, cleIdempotence: randomUUID() }), 400)).toMatchObject({ champ: 'quantite' })
    expect(await lire(await perdre({ date: jour(-3), cleIdempotence: randomUUID() }), 400)).toMatchObject({ champ: 'date' })
    const perte = await lire(await perdre({}), 201) as { id: string }
    // Reprise réseau : la même perte, une seule fois.
    expect(await lire(await perdre({}), 201)).toMatchObject({ id: perte.id })
    expect(await suivre('transforme', jus.id)).toMatchObject({ lot: { produit: 12, restant: 0 }, sorties: [{ genre: 'autre', canal: 'Perte', quantite: 12 }], inconnus: [] })
    const annuler = () => ANNULER_PERTE(req(`arbres/transformations/${jus.id}/pertes?perte=${perte.id}`, 'DELETE'), params(jus.id)).then((r) => lire(r))
    expect([await annuler(), await annuler()]).toEqual([{ dejaAnnulee: false }, { dejaAnnulee: true }])
    const reste = async () => (await db.lotTransforme.findUniqueOrThrow({ where: { id: jus.id } })).stockDisponibleCommercial
    expect(await reste()).toBe(12)
    // « Réessayer » laissé ouvert sur l'autre écran : la perte annulée ne se dit plus enregistrée (fiche du 2027-01-01).
    expect(await lire(await perdre({}), 409)).toMatchObject({ code: 'ENVOI_ANNULE' })
    expect(await reste()).toBe(12)
    // Nouvelle clé : c'est une nouvelle perte.
    await lire(await perdre({ cleIdempotence: randomUUID() }), 201)
    expect(await reste()).toBe(0)
  })

  // Fiche du 2027-01-01 : pressage annulé au bureau, puis réessayé au téléphone : 18 kg repris sur deux récoltes.
  it('un pressage annulé ne se refait pas par un renvoi du premier formulaire', async () => {
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const cueillir = (quantite: number) => db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-5), quantite } })
    const [a, b] = [await cueillir(13.2), await cueillir(11.8)]
    const saisie = { sources: [{ fruitId: a.id, quantite: 10.4 }, { fruitId: b.id, quantite: 7.6 }], produit: 'Jus fictif', quantite: 12, unite: 'bouteille', date: jour(-2), cleIdempotence: randomUUID() }
    const disponible = async () => Promise.all([a, b].map(async ({ id }) => { const f = await db.recolteArbre.findUniqueOrThrow({ where: { id } }); return f.stockDisponibleCommercial ?? f.quantite }))
    const jus = await creerLotTransforme(auth.id, saisie)
    expect((await creerLotTransforme(auth.id, saisie)).id).toBe(jus.id)
    expect((await disponible()).map((n) => Math.round(n * 1000) / 1000)).toEqual([2.8, 4.2])
    await annulerLotTransforme(auth.id, jus.id)
    expect(await disponible()).toEqual([13.2, 11.8])
    await expect(creerLotTransforme(auth.id, saisie)).rejects.toMatchObject({ status: 409, code: 'ENVOI_ANNULE' })
    expect([await disponible(), await db.lotTransforme.count({ where: { userId: auth.id } })]).toEqual([[13.2, 11.8], 0])
    // Une nouvelle fabrication, voulue, reprend les fruits.
    await creerLotTransforme(auth.id, { ...saisie, cleIdempotence: randomUUID() })
    expect(await db.lotTransforme.count({ where: { userId: auth.id } })).toBe(1)
  })

  it('commande en ligne : ni payée ni livrée, elle attend ; payée, c’est une vente', async () => {
    const lot = await recolte(-2, 10)
    const boutique = await db.boutique.create({ data: { userId: auth.id, slug: `ferme-${auth.id}`, nom: 'Ferme fictive' } })
    const produit = await db.produitBoutique.create({ data: { userId: auth.id, boutiqueId: boutique.id, nom: 'Tomates', prix: 3, unite: 'kg', stockDispo: 10, recolteId: lot.id } })
    const commander = (numero: string, plus: object) => db.commandeBoutique.create({ data: { userId: auth.id, boutiqueId: boutique.id, numero, clientNom: 'Client en ligne', clientEmail: 'client@example.invalid', total: 6, ...plus, lignes: { create: { produitId: produit.id, nom: 'Tomates', prixUnitaire: 3, unite: 'kg', quantite: 2, total: 6 } } } })
    await commander('CMD-1', {}); await commander('CMD-2', { paiementStatut: 'Confirmé' })
    const t = await suivre('recolte', lot.id)
    expect(t.sorties.map((s) => s.reference)).toEqual(['CMD-2'])
    expect(t.preparations).toMatchObject([{ reference: 'CMD-1', canal: 'Boutique en ligne', quantite: 2, client: 'Client en ligne' }])
  })

  it('une vente directe garde sa quantité à côté d’une autre part livrée par bon', async () => {
    const lot = await recolte(-3, 10)
    await db.recolte.update({ where: { id: lot.id }, data: { quantite: 6 } })
    const part = await recolte(-3, 4, { recolteOrigineId: lot.id })
    await livrer(bon('recolte', part.id, 1, 'kg'))
    await lire(await CHANGER_RECOLTE(req(`recoltes/${lot.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(), prixTotal: 12, clientNom: 'Voisin fictif' }), params(lot.id)))
    const t = await suivre('recolte', lot.id)
    expect(t.lot).toMatchObject({ produit: 10, restant: 3 })
    expect(t.sorties.map((s) => [s.canal, s.quantite]).sort()).toEqual([['Bon de livraison', 1], ['Vente directe', 6]])
    expect(t.inconnus).toEqual([])
  })

  it('un lot de bois bloqué l’est aussi dans la liste où il se vend', async () => {
    const lot = (statut: string) => db.productionBois.create({ data: { userId: auth.id, date: midi(-2), type: 'elagage', poidsKg: 40, statut } })
    const [bloque, sain] = [await lot('en_stock'), await lot('en_stock')]
    await bloquer('bois', bloque.id)
    const lus: { id: number; blocage: { motif: string } | null }[] = await lire(await LIRE_BOIS(req('arbres/bois')))
    expect(lus.map((l) => [l.id, !!l.blocage?.motif]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([[bloque.id, true], [sain.id, false]])
  })

  it('une récolte bloquée l’est dans la liste, avec la part déjà détachée du lot', async () => {
    const [bloquee, saine] = [await recolte(-3, 10), await recolte(-3, 5)]
    const part = await recolte(-3, 4, { recolteOrigineId: bloquee.id })
    await bloquer('recolte', bloquee.id)
    const lues: { id: number; blocage: { date: string } | null }[] = await lire(await LIRE_RECOLTES(req('recoltes?statut=en_stock')))
    expect(new Map(lues.map((l) => [l.id, l.blocage?.date ?? null]))).toEqual(new Map([[bloquee.id, jour()], [saine.id, null], [part.id, jour()]]))
  })

  it('des fruits bloqués disent depuis quand dans la liste où ils se vendent', async () => {
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const lot = await db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-2), quantite: 12, statut: 'en_stock' } })
    await bloquer('fruit', lot.id)
    const [lu]: { blocage: { date: string; motif: string } | null; bloque: boolean }[] = await lire(await LIRE_FRUITS(req('arbres/recoltes')))
    expect([lu.blocage?.date, lu.bloque]).toEqual([jour(), true])
  })

  it('une traite bloquée encore au tank ne compte plus dans le lait disponible', async () => {
    const { animal } = await cave()
    const traite = await db.collecteLait.create({ data: { userId: auth.id, animalId: animal.id, date: midi(-1), traite: 'Soir', quantiteLitres: 4 } })
    await bloquer('lait', traite.id)
    const { mouvements } = await chargerMouvementsLait(db, auth.id, jour(-1), jour(-1))
    expect(mouvements.map((m) => [m.poste, m.litres])).toEqual([['collecte', 4], ['ecarte', 4]])
  })

  it('le blocage d’un lot supprimé se clôt depuis le journal, dans son atelier seulement', async () => {
    const arbre = await db.arbre.create({ data: { userId: auth.id, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const fruit = await db.recolteArbre.create({ data: { userId: auth.id, arbreId: arbre.id, date: midi(-5), quantite: 20, numLot: 'LOT-A' } })
    const { id } = await bloquer('fruit', fruit.id)
    await db.recolteArbre.delete({ where: { id: fruit.id } })
    auth.modules = ['elevage']
    expect(await lire(await JOURNAL(req('tracabilite/blocages')))).toEqual([])
    await lever(id, undefined, 403)
    auth.modules = null
    expect(await lire(await JOURNAL(req('tracabilite/blocages')))).toMatchObject([{ id, type: 'fruit', lot: null, leveLe: null }])
    await lever(id, { date: jour(), motif: 'Lot saisi par erreur' })
    expect(await lire(await JOURNAL(req('tracabilite/blocages')))).toMatchObject([{ id, leveLe: jour() }])
  })
})
