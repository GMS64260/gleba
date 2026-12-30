/** Lots logés dans les bâtiments du plan, par les routes. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }) }))

import { GET as lireBatiments } from '@/app/api/elevage/batiments/route'
import { PUT as loger } from '@/app/api/elevage/lots/[id]/batiment/route'
import { DELETE as retirerDuPlan } from '@/app/api/objets-jardin/[id]/route'
import { DELETE as vider } from '@/app/api/user/delete-data/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import type { ElevageDesBatiments } from '@/lib/elevage/batiments'
import db from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = [], especes: string[] = []
let espece = ''
const jour = (n: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d }
const compte = async () => { const id = randomUUID(); comptes.push(id); await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } }); return id }
const objet = (userId: string, nom: string, type = 'batiment', largeur = 8, longueur = 12) => db.objetJardin.create({ data: { userId, nom, type, largeur, longueur, posX: 0, posY: 0 } })
const lot = (userId: string, nom: string, tetes = 12) => db.lotAnimaux.create({ data: { userId, especeAnimaleId: espece, nom, dateArrivee: jour(-100), quantiteInitiale: tetes, quantiteActuelle: tetes } })
const lire = async (res: Response, statut = 200) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }
const batiments = async (): Promise<ElevageDesBatiments> => (await lire(await lireBatiments())).data
const mettre = async (lotId: number, batimentId: number | null, statut = 200) => lire(await loger(
  new NextRequest(`http://localhost/api/elevage/lots/${lotId}/batiment`, { method: 'PUT', body: JSON.stringify({ batimentId }) }),
  { params: Promise.resolve({ id: String(lotId) }) }), statut)
const ou = async () => (await batiments()).batiments.filter((b) => b.lots.length).map((b) => [b.nom, b.lots.map((l) => l.nom)])

describe.skipIf(!active)('lots logés dans les bâtiments du plan', () => {
  beforeEach(async () => {
    auth.id = await compte()
    espece = `chevre_${randomUUID()}`; especes.push(espece)
    await db.especeAnimale.create({ data: { id: espece, nom: `Chèvre ${espece}`, type: 'caprin', production: 'lait' } })
  })
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    await db.especeAnimale.deleteMany({ where: { id: { in: especes } } })
  })

  it('un lot logé apporte ses têtes, ses soins et ses délais d’attente, ceux de ses bêtes compris', async () => {
    const chevrerie = await objet(auth.id, 'Chèvrerie'), laitieres = await lot(auth.id, 'Laitières')
    const cannelle = await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Cannelle', identifiant: 'FR-FICTIF-1', lotId: laitieres.id, statut: 'actif' } })
    const errante = await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Errante', statut: 'actif' } })
    const termine = await lot(auth.id, 'Lot terminé')
    await db.lotAnimaux.update({ where: { id: termine.id }, data: { statut: 'termine' } })
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Restée', statut: 'actif', lotId: termine.id } })
    const soin = (plus: object) => db.soinAnimal.create({ data: { userId: auth.id, type: 'Vaccination', fait: false, date: jour(0), ...plus } })
    await soin({ lotId: laitieres.id, type: 'Parage', datePrevue: jour(-2) })
    await soin({ animalId: cannelle.id, datePrevue: jour(9) })
    await soin({ animalId: cannelle.id, datePrevue: jour(60) })
    await soin({ animalId: errante.id, datePrevue: jour(1) })
    await soin({ animalId: cannelle.id, fait: true, date: jour(-1), type: 'Traitement', produit: 'Produit fictif', tempsAttenteLaitJ: 5, finAttenteLait: jour(4) })
    expect((await batiments()).sansBatiment.map((l) => l.nom)).toEqual(['Laitières'])

    await mettre(laitieres.id, chevrerie.id)

    const lu = await batiments()
    expect(lu).toMatchObject({ sansBatiment: [], animauxHorsLot: 2 })
    expect(lu.batiments).toHaveLength(1)
    const [loge] = lu.batiments[0].lots
    expect(loge).toMatchObject({ id: laitieres.id, tetes: 12 })
    expect(loge.soins.map((s) => [s.cible, s.joursRestants])).toEqual([[null, -2], ['Cannelle · FR-FICTIF-1', 9]])
    expect(loge.attentes?.map((a) => [a.cible, a.traitement, new Date(a.lait!).toLocaleDateString('fr-FR')])).toEqual([['Cannelle · FR-FICTIF-1', 'Produit fictif', jour(5).toLocaleDateString('fr-FR')]])
    // Une mort notée ailleurs se voit ici : même effectif que sur la fiche du lot.
    await db.animal.update({ where: { id: cannelle.id }, data: { statut: 'mort', dateSortie: jour(0) } })
    expect((await batiments()).batiments[0].lots[0].soins.map((s) => s.cible)).toEqual([null])
    // La version de la fiche ne bouge pas : un formulaire ouvert ailleurs s'enregistre encore.
    expect(await db.lotAnimaux.findUnique({ where: { id: laitieres.id } })).toMatchObject({ version: 0, batimentId: chevrerie.id })
  })

  it('deux fermes ne se voient ni ne se logent l’une chez l’autre', async () => {
    const chevrerie = await objet(auth.id, 'Chèvrerie'), mien = await lot(auth.id, 'Laitières'), voisine = await compte()
    const grange = await objet(voisine, 'Grange'), sien = await lot(voisine, 'Brebis')
    await mettre(mien.id, grange.id, 400)
    await mettre(sien.id, chevrerie.id, 404)
    await mettre(sien.id, null, 404)
    await db.lotAnimaux.update({ where: { id: sien.id }, data: { batimentId: grange.id } })
    expect(JSON.stringify(await batiments())).not.toMatch(/Brebis|Grange/)
    expect(await db.lotAnimaux.count({ where: { id: mien.id, batimentId: null } })).toBe(1)
  })

  it('un bâtiment retiré du plan rend ses lots sans bâtiment, et n’en supprime aucun', async () => {
    const chevrerie = await objet(auth.id, 'Chèvrerie'), haie = await objet(auth.id, 'Haie', 'haie'), laitieres = await lot(auth.id, 'Laitières')
    await mettre(laitieres.id, haie.id, 400)
    await mettre(laitieres.id, chevrerie.id)
    const res = await retirerDuPlan(new NextRequest(`http://localhost/api/objets-jardin/${chevrerie.id}`, { method: 'DELETE' }), { params: Promise.resolve({ id: String(chevrerie.id) }) })
    expect(res.status).toBeLessThan(300)
    expect((await batiments()).sansBatiment.map((l) => l.nom)).toEqual(['Laitières'])
    await mettre(laitieres.id, chevrerie.id, 400)
  })

  it('vider ses données de culture ôte le plan et garde les lots, sans bâtiment', async () => {
    const chevrerie = await objet(auth.id, 'Chèvrerie'), laitieres = await lot(auth.id, 'Laitières')
    await mettre(laitieres.id, chevrerie.id)
    expect((await vider()).status).toBe(200)
    expect(await batiments()).toMatchObject({ batiments: [], sansBatiment: [{ nom: 'Laitières', tetes: 12 }] })
  })

  it('la sauvegarde reprise ailleurs remet chaque lot dans son bâtiment', async () => {
    const chevrerie = await objet(auth.id, 'Chèvrerie'), poulailler = await objet(auth.id, 'Poulailler', 'batiment', 3, 2.5)
    const laitieres = await lot(auth.id, 'Laitières'), pondeuses = await lot(auth.id, 'Pondeuses', 30)
    await mettre(laitieres.id, chevrerie.id)
    await mettre(pondeuses.id, poulailler.id)
    const attendu = [['Chèvrerie', ['Laitières']], ['Poulailler', ['Pondeuses']]]
    expect(await ou()).toEqual(attendu)
    const copie = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    // Autre instance : l'ancien plan n'y est pas, les identifiants y sont neufs.
    await db.user.delete({ where: { id: auth.id } })
    auth.id = await compte()
    await objet(await compte(), 'Bâtiment d’une autre ferme')
    await importAccount(auth.id, copie)
    expect(await ou()).toEqual(attendu)
    expect((await batiments()).batiments.map((b) => b.id)).not.toContain(chevrerie.id)
  })
})
