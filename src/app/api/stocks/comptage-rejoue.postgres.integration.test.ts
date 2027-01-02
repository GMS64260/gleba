/**
 * Stocks > Récoltes : le réessai d'un comptage déjà reçu ne recompte pas (fiche du 2026-12-31).
 * 5 kg comptés, la réponse perdue, 1,25 kg donné entre-temps : « Réessayer » remontait le stock à
 * 5 kg par un lot d'inventaire de 1,25 kg. Sur PostgreSQL, par les routes de l'écran ; seule
 * l'identité est simulée. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { ENTETE_CLE_CREATION, ENTETE_DEJA_CREE } from '@/lib/creation-cliente'
import { GET as lireSorties, POST as sortir } from '@/app/api/consommations/route'
import { DELETE as annuler } from '@/app/api/consommations/[id]/route'
import { POST as peser } from '@/app/api/recoltes/route'
import { GET as lireStocks, PATCH as compter } from './route'

const req = (chemin: string, method = 'GET', corps?: object, entetes: Record<string, string> = {}) =>
  new NextRequest(`http://localhost/api/${chemin}`, { method, ...(corps && { headers: { 'content-type': 'application/json', ...entetes }, body: JSON.stringify(corps) }) })
const jour = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })

describe.skipIf(!BASE_JETABLE)('comptage d’une récolte renvoyé après une réponse perdue', () => {
  let userId: string, especeId: string
  beforeEach(async () => {
    userId = await creerFerme('franchise-293b')
    // Les destinations citées plus bas viennent d'ordinaire du jeu de départ : l'essai ne le suppose pas.
    for (const id of ['Don', 'Pertes']) await prisma.destination.upsert({ where: { id }, create: { id, description: id }, update: {} })
    especeId = `carotte-${userId.slice(0, 8)}`
    await prisma.espece.create({ data: { id: especeId, nom: 'Carotte fictive', userId } })
    const culture = await prisma.culture.create({ data: { userId, especeId, annee: Number(jour().slice(0, 4)), semisFait: true } })
    const pesee = await peser(req('recoltes', 'POST', { especeId, cultureId: culture.id, quantite: 5, date: jour() }))
    expect(pesee.status, JSON.stringify(await pesee.clone().json())).toBe(201)
  })
  afterAll(async () => { await prisma.$disconnect() })

  const compterKg = (stock: number, cle?: string) => compter(req('stocks', 'PATCH', { type: 'recolte', id: especeId, stock }, cle ? { [ENTETE_CLE_CREATION]: cle } : {}))
  const donner = async (quantite: number) => expect((await sortir(req('consommations', 'POST', { especeId, quantite, unite: 'kg', destinationId: 'Don' }))).status).toBe(201)
  const etat = async () => {
    const lue = await (await lireStocks(req('stocks?type=recoltes'))).json()
    const ligne = (lue.recoltes ?? lue.data ?? lue).find((e: { id: string }) => e.id === especeId)
    const comptage = await prisma.userStockEspece.findUnique({ where: { userId_especeId: { userId, especeId } } })
    return { stock: ligne.inventaire as number, lots: await prisma.recolte.count({ where: { userId, especeId } }), compteLe: comptage?.dateInventaire?.toISOString() ?? null }
  }

  it('le même comptage renvoyé laisse 3,75 kg et aucun lot en plus ; un comptage volontaire suivant recompte', async () => {
    const cle = randomUUID()
    const premier = await compterKg(5, cle)
    expect([premier.status, premier.headers.get(ENTETE_DEJA_CREE)]).toEqual([200, null])
    const apresComptage = await etat()
    expect(apresComptage).toMatchObject({ stock: 5, lots: 1 })
    expect(apresComptage.compteLe).not.toBeNull()

    // Au bureau, pendant que la réponse se perd sur le téléphone.
    await donner(1.25)
    const apresDon = await etat()
    expect(apresDon.stock).toBe(3.75)

    // « Réessayer » : même clé, même corps. Reconnu, rendu tel qu'enregistré, rien recompté.
    const rejeu = await compterKg(5, cle)
    expect(rejeu.status).toBe(200)
    expect(rejeu.headers.get(ENTETE_DEJA_CREE)).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(await rejeu.json()).toEqual(await premier.json())
    expect(await etat()).toEqual(apresDon)

    // La même clé ne fait pas passer une autre quantité.
    const autre = await compterKg(4, cle)
    expect([autre.status, (await autre.json()).code]).toEqual([409, 'DEJA_ENREGISTRE'])
    expect(await etat()).toEqual(apresDon)

    // Un nouveau comptage physique, lui, aligne les lots : 1,25 kg retrouvés.
    const suivant = await compterKg(5, randomUUID())
    expect([suivant.status, suivant.headers.get(ENTETE_DEJA_CREE)]).toEqual([200, null])
    const fin = await etat()
    expect(fin).toMatchObject({ stock: 5, lots: apresDon.lots + 1 })
    expect(fin.compteLe).not.toBe(apresDon.compteLe)
  })

  it('sans clé (assistant, API), chaque comptage compte, comme avant', async () => {
    expect((await compterKg(5)).status).toBe(200)
    await donner(1.25)
    expect((await compterKg(5)).status).toBe(200)
    expect((await etat()).stock).toBe(5)
  })

  it('un comptage refusé libère sa clé : corrigé, il s’enregistre', async () => {
    const cle = randomUUID()
    expect((await compterKg(-1, cle)).status).toBe(400)
    const corrige = await compterKg(4, cle)
    expect([corrige.status, corrige.headers.get(ENTETE_DEJA_CREE)]).toEqual([200, null])
    expect((await etat()).stock).toBe(4)
  })

  // Fiche du 2026-12-31 (Consommations) et sa contre-relecture : la même perte, ressaisie avec la clé du premier envoi.
  it('sortie de stock : la lecture sert la portée de reprise ; rejouée elle n’est comptée qu’une fois, annulée depuis, le réessai ne reprend rien au stock', async () => {
    const lue = await (await lireSorties(req('consommations'))).json()
    expect(lue.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
    expect((await (await lireSorties(req('consommations'))).json()).porteeSortie).toBe(lue.porteeSortie)

    const cle = randomUUID()
    const perdre = (sous = cle) => sortir(req('consommations', 'POST', { especeId, quantite: 2.5, unite: 'kg', destinationId: 'Pertes' }, { [ENTETE_CLE_CREATION]: sous }))
    const premiere = await perdre()
    expect(premiere.status).toBe(201)
    const { id } = await premiere.json()
    const rejeu = await perdre()
    expect([rejeu.status, rejeu.headers.has(ENTETE_DEJA_CREE), (await rejeu.json()).id]).toEqual([201, true, id])
    expect((await etat()).stock).toBe(2.5)

    // Annulée au bureau (le lot revient en stock), puis réessayée sur le téléphone : le stock ne bouge pas, le refus dit pourquoi.
    expect((await annuler(req(`consommations/${id}`, 'DELETE'), { params: Promise.resolve({ id: String(id) }) })).status).toBeLessThan(300)
    expect((await etat()).stock).toBe(5)
    const apres = await perdre()
    expect([apres.status, (await apres.json()).code]).toEqual([409, 'ENVOI_ANNULE'])
    expect((await etat()).stock).toBe(5)
    // Notée de nouveau, sous une clé neuve, elle compte.
    const nouvelle = await perdre(randomUUID())
    expect([nouvelle.status, nouvelle.headers.has(ENTETE_DEJA_CREE)]).toEqual([201, false])
    expect((await nouvelle.json()).id).not.toBe(id)
    expect((await etat()).stock).toBe(2.5)
  })
})

// Fiches du 2027-01-01 : statice compté en tiges, demandé en kilos, puis passé en bottes ; caisse de six tiges sous un comptage à trois.
describe.skipIf(!BASE_JETABLE)('unité d’un comptage, et caisses préparées', () => {
  let userId: string, especeId: string
  beforeEach(async () => {
    userId = await creerFerme('franchise-293b')
    await prisma.destination.upsert({ where: { id: 'Don' }, create: { id: 'Don', description: 'Don' }, update: {} })
    especeId = `statice-${userId.slice(0, 8)}`
    await prisma.espece.create({ data: { id: especeId, nom: 'Statice fictif', userId, conservation: true, uniteRendement: 'tiges_m2', rendement: 50 } })
    await prisma.culture.create({ data: { userId, especeId, annee: Number(jour().slice(0, 4)) } })
  })
  const compterEn = async (stock: number, plus: object = {}) => { const r = await compter(req('stocks', 'PATCH', { type: 'recolte', id: especeId, stock, ...plus })); return { statut: r.status, ...(await r.json()) as { code?: string; error?: string; data?: { message?: string } } } }
  const uniteLue = async () => {
    const [dediee, tout] = [await (await lireStocks(req('stocks?type=recoltes'))).json(), await (await lireStocks(req('stocks'))).json()]
    return [dediee.data, tout.recoltes].map((l: Array<{ id: string; unite: string }>) => l.find((e) => e.id === especeId)?.unite)
  }
  const lots = async () => (await prisma.recolte.findMany({ where: { userId, especeId, statut: 'en_stock' }, orderBy: { id: 'asc' } })).map((l) => [l.quantite, l.unite])

  it('le premier comptage se demande dans l’unité de l’espèce, avant tout lot', async () => {
    expect(await uniteLue()).toEqual(['tige', 'tige'])
    expect((await compterEn(3, { unite: 'tige' })).statut).toBe(200)
    expect(await lots()).toEqual([[3, 'tige']])
  })

  it('une espèce passée en bottes ne reçoit pas un comptage resté en tiges', async () => {
    await compterEn(3, { unite: 'tige' })
    await prisma.espece.update({ where: { id: especeId }, data: { uniteRendement: 'bottes_m2' } })
    expect(await uniteLue()).toEqual(['botte', 'botte'])
    expect(await compterEn(7, { unite: 'tige' })).toMatchObject({ statut: 409, code: 'UNITE_CHANGEE', error: expect.stringContaining('se compte maintenant en bottes') })
    expect(await lots()).toEqual([[3, 'tige']])
  })

  it('à 7 la caisse de 6 est servie ; à 3 le comptage se confirme, et la commande repasse à préparer', async () => {
    await compterEn(10, { unite: 'tige' })
    const lot = await prisma.recolte.findFirstOrThrow({ where: { userId, especeId } })
    const commande = await prisma.commandeClient.create({ data: {
      userId, clientNom: 'Fleuriste fictif', dateLivraison: new Date(`${jour()}T00:00:00.000Z`), statut: 'confirmee', preparation: 'prete',
      lignes: { create: { especeId, produit: 'Statice fictif', quantite: 6, unite: 'tige', ordre: 0 } }, affectations: { create: { recolteId: lot.id, quantite: 6 } },
    } })
    const preparation = async () => (await prisma.commandeClient.findUniqueOrThrow({ where: { id: commande.id } })).preparation
    expect((await compterEn(7, { unite: 'tige' })).statut).toBe(200)
    expect([await lots(), await preparation()]).toEqual([[[7, 'tige']], 'prete'])
    const question = await compterEn(3, { unite: 'tige' })
    expect(question).toMatchObject({ statut: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringMatching(/mis de côté 6 tiges pour Fleuriste fictif\. Après ce comptage, il n’y resterait que 3 tiges/) })
    expect([await lots(), await preparation()]).toEqual([[[7, 'tige']], 'prete'])
    // Un don prend d'abord ce qui n'est promis à personne, puis se confirme.
    const donner = async (quantite: number, plus: object = {}) => { const r = await sortir(req('consommations', 'POST', { especeId, quantite, unite: 'tige', destinationId: 'Don', ...plus })); return { statut: r.status, code: (await r.json()).code as string | undefined } }
    expect((await donner(1)).statut).toBe(201)
    expect([await donner(1), await preparation()]).toEqual([{ statut: 422, code: 'STOCK_MIS_DE_COTE' }, 'prete'])
    const confirme = await compterEn(3, { unite: 'tige', confirmerMisDeCote: true })
    expect(confirme).toMatchObject({ statut: 200, data: { message: expect.stringContaining('Caisse à refaire pour Fleuriste fictif') } })
    expect([await lots(), await preparation()]).toEqual([[[3, 'tige']], 'a_preparer'])
  })

  it('avec un autre lot libre, le comptage y prend d’abord : la caisse n’est pas touchée', async () => {
    const culture = await prisma.culture.findFirstOrThrow({ where: { userId, especeId } })
    const lot = (quantite: number, joursAvant: number) => prisma.recolte.create({ data: { userId, especeId, cultureId: culture.id, quantite, unite: 'tige', statut: 'en_stock', date: new Date(Date.now() - joursAvant * 86_400_000) } })
    const [libre, garde] = [await lot(10, 3), await lot(6, 1)]
    await prisma.commandeClient.create({ data: {
      userId, clientNom: 'Fleuriste fictif', dateLivraison: new Date(`${jour()}T00:00:00.000Z`), statut: 'confirmee', preparation: 'prete',
      lignes: { create: { especeId, produit: 'Statice fictif', quantite: 6, unite: 'tige', ordre: 0 } }, affectations: { create: { recolteId: garde.id, quantite: 6 } },
    } })
    expect((await compterEn(8, { unite: 'tige' })).statut).toBe(200)
    expect((await prisma.recolte.findMany({ where: { id: { in: [libre.id, garde.id] } }, orderBy: { id: 'asc' } })).map((l) => l.quantite)).toEqual([2, 6])
  })

  // Fiche du 2027-01-01 : don de quatre tiges pris dans la caisse prête, quatre tiges libres laissées sur deux autres lots.
  it('un don prend les tiges libres, même sur plusieurs lots, avant celles d’une caisse prête', async () => {
    const culture = await prisma.culture.findFirstOrThrow({ where: { userId, especeId } })
    const lot = (quantite: number, joursAvant: number) => prisma.recolte.create({ data: { userId, especeId, cultureId: culture.id, quantite, unite: 'tige', statut: 'en_stock', date: new Date(Date.now() - joursAvant * 86_400_000) } })
    const caisse = await lot(6, 5); await lot(3, 3); await lot(1, 1)
    const commande = await prisma.commandeClient.create({ data: {
      userId, clientNom: 'Fleuriste fictif', dateLivraison: new Date(`${jour()}T00:00:00.000Z`), statut: 'confirmee', preparation: 'prete',
      lignes: { create: { especeId, produit: 'Statice fictif', quantite: 6, unite: 'tige', ordre: 0 } }, affectations: { create: { recolteId: caisse.id, quantite: 6 } },
    } })
    const donner = async (quantite: number, plus: object = {}) => { const r = await sortir(req('consommations', 'POST', { especeId, quantite, unite: 'tige', destinationId: 'Don', ...plus })); return { statut: r.status, code: (await r.json()).code as string | undefined } }
    // Sept tiges entament la caisse : rien ne sort sans confirmation.
    expect(await donner(7)).toEqual({ statut: 422, code: 'STOCK_MIS_DE_COTE' })
    expect(await lots()).toEqual([[6, 'tige'], [3, 'tige'], [1, 'tige']])
    expect((await donner(4)).statut).toBe(201)
    expect(await lots()).toEqual([[6, 'tige']])
    expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id: commande.id } })).toMatchObject({ preparation: 'prete' })
  })

  // Fiche du 2027-01-01 : −1,25 kg accepté, puis 4 kg datés du 10 janvier appliqués dès le 1er.
  it('un fertilisant ne se compte ni sous zéro, ni pour un jour à venir ; zéro se compte', async () => {
    const nom = `Compost fictif ${userId.slice(0, 8)}`
    const fiche = await prisma.fertilisant.create({ data: { userId, nom, nomNormalise: nom.toLowerCase(), type: 'Organique' } })
    const compterKg = async (stock: unknown, plus: object = {}) => { const r = await compter(req('stocks', 'PATCH', { type: 'fertilisant', id: fiche.id, stock, ...plus })); return { statut: r.status, error: (await r.json()).error as string | undefined } }
    const releve = () => prisma.userStockFertilisant.findUniqueOrThrow({ where: { userId_fertilisantId: { userId, fertilisantId: fiche.id } } })
    expect((await compterKg(10)).statut).toBe(200)
    const avant = await releve()
    expect(await compterKg(-1.25)).toMatchObject({ statut: 400, error: expect.stringContaining('négative') })
    expect(await compterKg('4')).toMatchObject({ statut: 400 })
    const plusTard = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10)
    expect(await compterKg(4, { dateStock: plusTard })).toMatchObject({ statut: 400, error: expect.stringContaining('au plus tard aujourd') })
    expect(await releve()).toEqual(avant)
    expect((await compterKg(0)).statut).toBe(200)
    expect((await compterKg(4, { dateStock: '2026-12-20' })).statut).toBe(200)
    expect(await releve()).toMatchObject({ stock: 4, dateStock: new Date('2026-12-20T00:00:00.000Z') })
  })
})
