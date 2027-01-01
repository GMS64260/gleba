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
  it('sortie de stock : la lecture sert la portée de reprise ; rejouée elle n’est comptée qu’une fois, annulée depuis elle est recréée', async () => {
    const lue = await (await lireSorties(req('consommations'))).json()
    expect(lue.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
    expect((await (await lireSorties(req('consommations'))).json()).porteeSortie).toBe(lue.porteeSortie)

    const cle = randomUUID()
    const perdre = () => sortir(req('consommations', 'POST', { especeId, quantite: 2.5, unite: 'kg', destinationId: 'Pertes' }, { [ENTETE_CLE_CREATION]: cle }))
    const premiere = await perdre()
    expect(premiere.status).toBe(201)
    const { id } = await premiere.json()
    const rejeu = await perdre()
    expect([rejeu.status, rejeu.headers.has(ENTETE_DEJA_CREE), (await rejeu.json()).id]).toEqual([201, true, id])
    expect((await etat()).stock).toBe(2.5)

    // Annulée au bureau (le lot revient en stock), puis ressaisie sur le téléphone : elle n'existe plus, elle est créée.
    expect((await annuler(req(`consommations/${id}`, 'DELETE'), { params: Promise.resolve({ id: String(id) }) })).status).toBeLessThan(300)
    expect((await etat()).stock).toBe(5)
    const apres = await perdre()
    expect([apres.status, apres.headers.has(ENTETE_DEJA_CREE)]).toEqual([201, false])
    expect((await apres.json()).id).not.toBe(id)
    expect((await etat()).stock).toBe(2.5)
  })
})
