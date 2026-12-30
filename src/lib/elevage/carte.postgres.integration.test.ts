/** La carte de l'éleveur, par les routes. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }) }))

import { GET as lireParcelles } from '@/app/api/carte/route'
import { GET as lireElevage } from '@/app/api/elevage/carte/route'
import { POST as deplacer } from '@/app/api/elevage/mouvements-cheptel/route'
import type { ElevageDeLaCarte } from '@/lib/elevage/batiments'
import db from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = [], especes: string[] = []
let chevre = ''
const jour = (n: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d }
const compte = async () => { const id = randomUUID(); comptes.push(id); await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } }); return id }
const espece = async (nom: string, production: string, filiere = 'rente') => { const id = `${nom.toLowerCase()}_${randomUUID()}`; especes.push(id); await db.especeAnimale.create({ data: { id, nom, type: 'autre', production, filiere } }); return id }
const parcelle = (userId: string, nom: string) => db.parcelleGeo.create({ data: { userId, nom, surface: 1, geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0, 43], [0.01, 43], [0.01, 43.01], [0, 43]]] }) } })
const lot = (userId: string, nom: string, tetes: number, plus: object = {}) => db.lotAnimaux.create({ data: { userId, especeAnimaleId: chevre, nom, dateArrivee: jour(-100), quantiteInitiale: tetes, quantiteActuelle: tetes, ...plus } })
const bete = (nom: string, plus: object = {}) => db.animal.create({ data: { userId: auth.id, especeAnimaleId: chevre, nom, statut: 'actif', ...plus } })
const soin = (plus: object) => db.soinAnimal.create({ data: { userId: auth.id, type: 'Vaccination', fait: false, date: jour(0), ...plus } })
const elevage = async (): Promise<ElevageDeLaCarte> => (await (await lireElevage()).json()).data
const surLaCarte = async () => ((await (await lireParcelles()).json()) as Array<{ nom: string; betail: { totalTetes: number; ruches: number; lots: Array<{ nom: string; presentes: number }> } | null }>)
  .map((p) => [p.nom, p.betail?.totalTetes ?? 0, p.betail?.ruches ?? 0, p.betail?.lots.map((l) => `${l.nom} ${l.presentes}`) ?? []])

describe.skipIf(!active)('carte de l’éleveur', () => {
  beforeEach(async () => { auth.id = await compte(); chevre = await espece('Chevre', 'lait') })
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    await db.especeAnimale.deleteMany({ where: { id: { in: especes } } })
  })

  it('un délai se lit chez la bête et chez son lot, où qu’elle soit', async () => {
    const pre = await parcelle(auth.id, 'Grand Pré'), infirmerie = await parcelle(auth.id, 'Infirmerie')
    const laitieres = await lot(auth.id, 'Laitières', 12, { parcelleGeoId: pre.id })
    const cannelle = await bete('Cannelle', { lotId: laitieres.id }), noisette = await bete('Noisette', { lotId: laitieres.id, parcelleGeoId: infirmerie.id })
    await bete('Errante')
    await bete('Placée', { parcelleGeoId: pre.id })
    await soin({ lotId: laitieres.id, type: 'Parage', datePrevue: jour(-2) })
    await soin({ animalId: cannelle.id, datePrevue: jour(3) })
    await soin({ animalId: noisette.id, datePrevue: jour(1) })
    await soin({ animalId: noisette.id, fait: true, date: jour(-1), type: 'Traitement', produit: 'Produit fictif', tempsAttenteLaitJ: 5, finAttenteLait: jour(4) })

    const lu = await elevage()
    // Le lait de Noisette part dans le tank du lot : son délai s'y lit aussi, à son nom.
    expect(lu.lots.map((l) => [l.nom, l.tetes, l.presentes, l.soins.map((s) => s.joursRestants), l.attentes?.map((a) => a.cible)])).toEqual([['Laitières', 12, 11, [-2, 1, 3], ['Noisette']]])
    // « Placée » n'a rien de noté : elle n'encombre pas la réponse.
    expect(lu.betes.map((b) => [b.id, b.soins.map((s) => s.joursRestants), b.attentes?.map((a) => a.traitement)])).toEqual([[noisette.id, [-2, 1], ['Produit fictif']]])
    expect(lu.animauxSansParcelle.map((a) => a.nom)).toEqual(['Errante'])
    expect(await surLaCarte()).toEqual([['Grand Pré', 12, 0, ['Laitières 11']], ['Infirmerie', 1, 0, []]])
  })

  it('un traitement donné à tout le lot suit la bête isolée, sauf si elle est arrivée après', async () => {
    const pre = await parcelle(auth.id, 'Grand Pré'), infirmerie = await parcelle(auth.id, 'Infirmerie')
    const laitieres = await lot(auth.id, 'Laitières', 12, { parcelleGeoId: pre.id }), vendu = await lot(auth.id, 'Ancien lot', 3, { statut: 'termine' })
    const presente = await bete('Présente', { lotId: laitieres.id, parcelleGeoId: infirmerie.id, dateArrivee: jour(-50) })
    const duJour = await bete('Du jour', { lotId: laitieres.id, parcelleGeoId: infirmerie.id, dateArrivee: jour(-2) })
    await bete('Arrivée après', { lotId: laitieres.id, parcelleGeoId: infirmerie.id, dateArrivee: jour(0) })
    const errante = await bete('Errante'), restee = await bete('Restée', { lotId: vendu.id })
    const traiter = (plus: object) => soin({ fait: true, date: jour(-2), type: 'Traitement', produit: 'Produit fictif', tempsAttenteLaitJ: 9, finAttenteLait: jour(7), ...plus })
    await traiter({ lotId: laitieres.id })
    await traiter({ animalId: errante.id })
    await traiter({ animalId: restee.id })

    const lu = await elevage()
    expect(lu.betes.map((b) => [b.id, b.nom, b.sansParcelle, b.attentes?.length])).toEqual([[presente.id, 'Présente', false, 1], [duJour.id, 'Du jour', false, 1], [errante.id, 'Errante', true, 1], [restee.id, 'Restée', true, 1]])
    expect(lu.animauxSansParcelle.map((a) => a.nom)).toEqual(['Errante', 'Restée'])
    expect(lu.lots.map((l) => [l.nom, l.attentes?.length])).toEqual([['Laitières', 1]])
  })

  it('un lot déplacé emporte ses soins, et sa parcelle d’origine se vide', async () => {
    const pre = await parcelle(auth.id, 'Grand Pré'), verger = await parcelle(auth.id, 'Verger')
    const laitieres = await lot(auth.id, 'Laitières', 12, { parcelleGeoId: pre.id })
    await soin({ lotId: laitieres.id, datePrevue: jour(2) })
    const res = await deplacer(new NextRequest('http://localhost/api/elevage/mouvements-cheptel', { method: 'POST', body: JSON.stringify({ lotId: laitieres.id, parcelleAvantId: pre.id, parcelleApresId: verger.id, date: jour(0) }) }))
    expect(res.status).toBe(201)
    expect((await elevage()).lots.map((l) => [l.parcelleGeoId, l.soins.length])).toEqual([[verger.id, 1]])
    expect(await surLaCarte()).toEqual([['Grand Pré', 0, 0, []], ['Verger', 12, 0, ['Laitières 12']]])
  })

  it('ruches, chiens et bâtiments gardent leur nature ; rien d’une autre ferme ne se voit', async () => {
    const pre = await parcelle(auth.id, 'Grand Pré'), voisine = await compte()
    await lot(auth.id, 'Rucher', 8, { especeAnimaleId: await espece('Abeille', 'miel'), parcelleGeoId: pre.id })
    const chiots = await lot(auth.id, 'Chiots', 5, { especeAnimaleId: await espece('Chien', 'compagnie', 'compagnie') })
    const chenil = await db.objetJardin.create({ data: { userId: auth.id, nom: 'Chenil', type: 'batiment', largeur: 4, longueur: 5, posX: 0, posY: 0, parcelleGeoId: pre.id } })
    await db.objetJardin.create({ data: { userId: auth.id, nom: 'Haie', type: 'haie', largeur: 1, longueur: 9, posX: 0, posY: 0 } })
    await db.lotAnimaux.update({ where: { id: chiots.id }, data: { batimentId: chenil.id } })
    await lot(voisine, 'Brebis', 40, { parcelleGeoId: (await parcelle(voisine, 'Ailleurs')).id })
    await db.objetJardin.create({ data: { userId: voisine, nom: 'Grange', type: 'batiment', largeur: 8, longueur: 12, posX: 0, posY: 0 } })

    const lu = await elevage()
    expect(JSON.stringify(lu)).not.toMatch(/Brebis|Grange/)
    expect(lu.lots.map((l) => [l.nom, l.rucher, l.attentes, l.batimentId])).toEqual([['Rucher', true, [], null], ['Chiots', false, null, chenil.id]])
    expect(lu.batiments).toEqual([expect.objectContaining({ nom: 'Chenil', parcelleGeoId: pre.id, ouvrable: true })])
    expect(await surLaCarte()).toEqual([['Grand Pré', 0, 8, ['Rucher 8']]])
  })
})
