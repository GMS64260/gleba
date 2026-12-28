/** Effectifs datés et inventaires figés, par les routes. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', estProprietaireExploitation: true, peutEcrireExploitation: true } } }) }))

import db from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { GET as lireLot, PATCH as corriger, POST as noter } from '@/app/api/elevage/lots/[id]/effectif/route'
import { DELETE as supprimerLot, PATCH as modifierLot } from '@/app/api/elevage/lots/route'
import { POST as composer } from '@/app/api/elevage/lots/[id]/animaux/route'
import { GET as listerAnimaux, PATCH as modifierAnimal, POST as creerAnimal } from '@/app/api/elevage/animaux/route'
import { DELETE as supprimerAnimal, PATCH as declarerMort } from '@/app/api/elevage/animaux/[id]/route'
import { DELETE as annulerVente, POST as vendre } from '@/app/api/elevage/ventes/route'
import { DELETE as annulerAbattage, PATCH as corrigerAbattage, POST as abattre } from '@/app/api/elevage/abattages/route'
import { DELETE as effacerNaissance, PATCH as corrigerNaissance, POST as naitre } from '@/app/api/elevage/naissances/route'
import { POST as creerFiches } from '@/app/api/elevage/naissances/[id]/fiches/route'
import { GET as mortalites } from '@/app/api/elevage/mortalites/route'
import { chargerDeclarationsReglementaires } from './declarations-reglementaires.server'
import { GET as inventaire, POST as figer } from '@/app/api/elevage/inventaires-cheptel/route'
import { GET as telecharger } from '@/app/api/elevage/inventaires-cheptel/[id]/route'
import { GET as exporter } from '@/app/api/elevage/inventaire-cheptel/route'
import { reconstituerEffectifsLots } from './effectif'
import { mouvementsEffectifRegistre } from './effectif-au-jour.server'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = [], especes: string[] = []
const jour = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }
const req = (chemin: string, method = 'GET', corps?: object) => new NextRequest(`http://localhost/api/elevage/${chemin}`, { method, headers: { 'content-type': 'application/json' }, ...(corps && { body: JSON.stringify(corps) }) })
const lire = async (res: Response, statut: number) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }
let espece = ''
const compte = async () => { const id = randomUUID(); comptes.push(id); await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } }); return id }
const lot = (plus: object = {}) => db.lotAnimaux.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Poules', dateArrivee: new Date(jour(-100)), quantiteInitiale: 20, quantiteActuelle: 20, ...plus } })
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const au = async (id: number, n: number) => (await lire(await lireLot(req(`lots/${id}/effectif?date=${jour(n)}`), ctx(id)), 200)).data.effectif
const mouvement = async (id: number, corps: object, statut = 201) => lire(await noter(req(`lots/${id}/effectif`, 'POST', { date: jour(), ...corps }), ctx(id)), statut)
const corrige = async (id: number, corps: object, statut = 200) => lire(await corriger(req(`lots/${id}/effectif`, 'PATCH', corps), ctx(id)), statut)
const lignes = (id: number, nature?: string) => db.mouvementEffectifLot.findMany({ where: { lotId: id, annuleLe: null, ...(nature && { nature }) }, orderBy: { createdAt: 'asc' } })
const ecart = async (id: number) => (await au(id, 0)).lignes.filter((l: { libelle: string }) => l.libelle.startsWith('Comptage')).at(-1)?.tetes
const fiche = async (lotId: number, plus: object = {}): Promise<number> => (await lire(await creerAnimal(req('animaux', 'POST', { especeAnimaleId: espece, nom: 'Carla', lotId, dateArrivee: jour(-100), ...plus })), 201)).data.id
const affiche = async (id: number) => { const l = await db.lotAnimaux.findUniqueOrThrow({ where: { id } }); return (await reconstituerEffectifsLots(auth.id, [l])).get(id)!.effectifCalcule }

describe.skipIf(!active)('effectif d’un lot à une date', () => {
  beforeEach(async () => {
    auth.id = await compte()
    espece = randomUUID(); especes.push(espece)
    await db.especeAnimale.create({ data: { id: espece, nom: `Poule ${espece}`, type: 'volaille', production: 'oeufs' } })
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }); await db.especeAnimale.deleteMany({ where: { id: { in: especes } } }) })

  it('une sortie d’aujourd’hui laisse l’inventaire d’hier intact, à l’écran comme à l’export', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'mort', quantite: 1, motif: 'Renard' })
    expect(await affiche(l.id)).toBe(19)
    expect((await au(l.id, 0)).effectif).toBe(19)
    expect(await au(l.id, -1)).toMatchObject({ effectif: 20, maximum: 20 })
    expect(await au(l.id, -101)).toBeNull()
    expect((await lire(await inventaire(req(`inventaires-cheptel?date=${jour(-1)}`)), 200)).data.total).toBe(20)
    const csv = await (await exporter(req(`inventaire-cheptel?date=${jour(-1)}&format=csv`))).text()
    expect(csv).toContain(`"lot:${l.id}";"Poules";"";"";"";"";"20"`)
  })

  it('entrées et sorties s’additionnent, sans dépasser les têtes sans fiche', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'vente', date: jour(-10), quantite: 5 })
    await mouvement(l.id, { nature: 'achat', date: jour(-5), quantite: 3 })
    expect([(await au(l.id, -11)).effectif, (await au(l.id, -10)).effectif, (await au(l.id, -5)).effectif]).toEqual([20, 15, 18])
    expect(await affiche(l.id)).toBe(18)
    await mouvement(l.id, { nature: 'mort', quantite: 19 }, 409)
    await mouvement(l.id, { nature: 'mort', quantite: 1, date: jour(-101) }, 400)
    await mouvement(l.id, { nature: 'mort', quantite: 1, date: jour(3) }, 400)
    expect(await db.mouvementEffectifLot.count({ where: { lotId: l.id } })).toBe(2)
  })

  it('une perte ancienne sans date se date ensuite, sans être retirée deux fois', async () => {
    const l = await lot({ quantiteActuelle: 17 })
    expect(await au(l.id, -1)).toMatchObject({ effectif: 17, maximum: 20, sansDate: 3 })
    await mouvement(l.id, { nature: 'mort', date: jour(-30), quantite: 2, dejaRetiree: true })
    expect(await affiche(l.id)).toBe(17)
    expect(await au(l.id, -31)).toMatchObject({ effectif: 19, maximum: 20 })
    await mouvement(l.id, { nature: 'mort', date: jour(-30), quantite: 2, dejaRetiree: true }, 409)
  })

  it('les fiches rattachées restent des têtes du lot, et le comptage ne descend pas dessous', async () => {
    const l = await lot({ quantiteInitiale: 3, quantiteActuelle: 3 })
    for (const nom of ['A', 'B']) await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom, lotId: l.id, dateArrivee: new Date(jour(-100)) } })
    expect(await au(l.id, 0)).toMatchObject({ effectif: 3, nominatifs: 2, collectif: 1 })
    await mouvement(l.id, { nature: 'mort', quantite: 2 }, 409)
    await mouvement(l.id, { nature: 'comptage', compte: 1, motif: 'Absentes' }, 409)
    await mouvement(l.id, { nature: 'mort', quantite: 1 })
    expect(await affiche(l.id)).toBe(2)
  })

  it('l’inventaire figé garde compte, écart et motif, corrige le lot si on le demande, et ne bouge plus', async () => {
    const [a, b] = [await lot(), await lot({ nom: 'Canards', quantiteInitiale: 8, quantiteActuelle: 8 })]
    await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Seule', identifiant: 'FR-1', dateArrivee: new Date(jour(-50)) } })
    const corps = { date: jour(-1), remarque: 'Fin d’année', comptages: [{ lotId: a.id, compte: 18, motif: 'Prédation', corriger: true }, { lotId: b.id, compte: 9, motif: 'Une de plus' }] }
    await lire(await figer(req('inventaires-cheptel', 'POST', { ...corps, comptages: [{ lotId: a.id, compte: 18 }] })), 400)
    expect(await db.inventaireCheptel.count({ where: { userId: auth.id } })).toBe(0)
    const { data } = await lire(await figer(req('inventaires-cheptel', 'POST', corps)), 201)
    expect([await affiche(a.id), await affiche(b.id)]).toEqual([18, 8])
    await mouvement(a.id, { nature: 'mort', quantite: 1 })
    const fige = await db.inventaireCheptel.findUniqueOrThrow({ where: { id: data.id } })
    expect(fige.contenu).toMatchObject({ total: 29, lots: expect.arrayContaining([expect.objectContaining({ nom: 'Poules', effectif: 20, compte: 18, ecart: -2, motif: 'Prédation' }), expect.objectContaining({ nom: 'Canards', effectif: 8, compte: 9, ecart: 1 })]), animaux: [expect.objectContaining({ identifiant: 'FR-1' })] })
    const csv = await (await telecharger(req(`inventaires-cheptel/${data.id}`), { params: Promise.resolve({ id: data.id }) })).text()
    expect(csv).toContain('"Prédation"')
    expect(csv).toContain(fige.empreinte)
    auth.id = await compte()
    expect((await telecharger(req(`inventaires-cheptel/${data.id}`), { params: Promise.resolve({ id: data.id }) })).status).toBe(404)
    expect((await lireLot(req(`lots/${a.id}/effectif`), ctx(a.id))).status).toBe(404)
  })

  it('un comptage fait foi : ce qu’on note ensuite à une date d’avant y est déjà compris', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 17, motif: 'Trois absentes' })
    await mouvement(l.id, { nature: 'mort', date: jour(-20), quantite: 1, motif: 'Renard' })
    await mouvement(l.id, { nature: 'achat', date: jour(-15), quantite: 2 })
    expect([(await au(l.id, -21)).effectif, (await au(l.id, -20)).effectif, (await au(l.id, -15)).effectif, (await au(l.id, -10)).effectif, await affiche(l.id)]).toEqual([20, 19, 21, 17, 17])
    // Un abattage et une naissance retrouvés après coup, puis l'abattage annulé.
    const { data: abattage } = await lire(await abattre(req('abattages', 'POST', { lotId: l.id, date: jour(-12), quantite: 2, destination: 'auto_consommation' })), 201)
    expect(await affiche(l.id)).toBe(17)
    await lire(await naitre(req('naissances', 'POST', { lotId: l.id, date: jour(-13), nombreNes: 4, nombreVivants: 4 })), 201)
    expect([await affiche(l.id), await ecart(l.id)]).toEqual([17, -6])
    expect(await mouvementsEffectifRegistre(auth.id, Number(jour(-10).slice(0, 4)))).toContainEqual(expect.objectContaining({ nature: 'comptage', quantite: -6 }))
    await lire(await annulerAbattage(req(`abattages?id=${abattage.id}`, 'DELETE')), 200)
    expect([await affiche(l.id), (await au(l.id, -10)).effectif]).toEqual([17, 17])
    // Après le comptage, tout compte de nouveau.
    await mouvement(l.id, { nature: 'mort', date: jour(-9), quantite: 1 })
    expect([(await au(l.id, -10)).effectif, await affiche(l.id)]).toEqual([17, 16])
  })

  it('un abattage d’avant le comptage ne clôt pas un lot qui a encore ses têtes', async () => {
    const l = await lot({ quantiteInitiale: 5, quantiteActuelle: 5 })
    await mouvement(l.id, { nature: 'comptage', date: jour(-5), compte: 2, motif: 'Manquantes' })
    await lire(await abattre(req('abattages', 'POST', { lotId: l.id, date: jour(-8), quantite: 2, destination: 'auto_consommation' })), 201)
    expect(await db.lotAnimaux.findUniqueOrThrow({ where: { id: l.id } })).toMatchObject({ statut: 'actif' })
    expect(await affiche(l.id)).toBe(2)
  })

  it('le jour du comptage, on dit si la mort était avant ; recompter remplace', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'comptage', compte: 18, motif: 'Deux absentes' })
    expect((await lire(await lireLot(req(`lots/${l.id}/effectif?date=${jour(-3)}`), ctx(l.id)), 200)).data.comptage).toEqual({ jour: jour(), compte: 18 })
    await mouvement(l.id, { nature: 'mort', quantite: 1, avantComptage: true })
    expect(await affiche(l.id)).toBe(18)
    await mouvement(l.id, { nature: 'mort', quantite: 1 })
    expect(await affiche(l.id)).toBe(17)
    await mouvement(l.id, { nature: 'comptage', compte: 19, motif: 'Retrouvées sous la haie' })
    expect(await affiche(l.id)).toBe(19)
    expect((await lignes(l.id, 'comptage')).map((m) => m.compte)).toEqual([19])
    expect(await ecart(l.id)).toBe(1)
  })

  it('l’animal sorti avant le comptage, avec sa fiche, ne se retire pas une seconde fois', async () => {
    const l = await lot()
    const a = await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Carla', lotId: l.id, dateArrivee: new Date(jour(-100)) } })
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 19, motif: 'Une absente' })
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: a.id, statut: 'mort', dateSortie: jour(-20) })), 200)
    expect([await affiche(l.id), (await au(l.id, -10)).effectif, (await au(l.id, -20)).effectif]).toEqual([19, 19, 19])
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: a.id, dateSortie: jour(-2) })), 200)
    expect([(await au(l.id, -10)).effectif, await affiche(l.id)]).toEqual([19, 18])
  })

  it('un mouvement s’annule avec son motif, tant que le lot peut rendre ses têtes', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'achat', date: jour(-30), quantite: 10 })
    await mouvement(l.id, { nature: 'vente', date: jour(-20), quantite: 25 })
    const [achat, vente] = await lignes(l.id)
    await corrige(l.id, { geste: 'annuler', mouvementId: achat.id, motif: 'Autre lot' }, 409)
    await corrige(l.id, { geste: 'annuler', mouvementId: vente.id, motif: ' ' }, 400)
    await corrige(l.id, { geste: 'annuler', mouvementId: vente.id, motif: 'Saisie en double' })
    expect([await affiche(l.id), (await au(l.id, -20)).effectif]).toEqual([30, 30])
    await corrige(l.id, { geste: 'annuler', mouvementId: vente.id, motif: 'Encore' }, 409)
    const { data } = await lire(await lireLot(req(`lots/${l.id}/effectif`), ctx(l.id)), 200)
    expect(data.annules).toMatchObject([{ nature: 'vente', quantite: -25, annuleMotif: 'Saisie en double', annulePar: 'Personne de test' }])
    expect(await mouvementsEffectifRegistre(auth.id, Number(jour(-20).slice(0, 4)))).not.toContainEqual(expect.objectContaining({ id: vente.id }))
  })

  it('annuler un premier comptage laisse le second faire foi, même avec des pertes sans date', async () => {
    const l = await lot({ quantiteActuelle: 17 })
    await mouvement(l.id, { nature: 'comptage', date: jour(-20), compte: 18, motif: 'Un' })
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 17, motif: 'Deux' })
    const [un, deux] = await lignes(l.id, 'comptage')
    await corrige(l.id, { geste: 'annuler', mouvementId: un.id, motif: 'Mauvais lot' })
    expect([(await au(l.id, -10)).effectif, await affiche(l.id)]).toEqual([17, 17])
    await corrige(l.id, { geste: 'annuler', mouvementId: deux.id, motif: 'Aussi' })
    expect(await au(l.id, -1)).toMatchObject({ effectif: 17, maximum: 20 })
    expect(await affiche(l.id)).toBe(17)
  })

  it('une vente sans destinataire se complète ensuite ; déjà déclarée, son annulation prévient', async () => {
    await db.especeAnimale.update({ where: { id: espece }, data: { categorieReglementaire: 'OVIN', filiere: 'rente' } })
    const l = await lot()
    await mouvement(l.id, { nature: 'vente', date: jour(-3), quantite: 2 })
    const [vente] = await lignes(l.id), annee = Number(jour(-3).slice(0, 4))
    const declaration = async () => (await chargerDeclarationsReglementaires(auth.id, { year: annee })).declarations.find((d) => d.key === `mouvement-effectif:${vente.id}:SORTIE`)
    const manque = 'Exploitation ou établissement de destination manquant'
    expect((await declaration())?.anomalies).toContain(manque)
    await corrige(l.id, { geste: 'preciser', mouvementId: vente.id, motif: 'EDE 12345678' })
    expect(await declaration()).toMatchObject({ destination: 'EDE 12345678', anomalies: expect.not.arrayContaining([manque]) })
    await db.declarationReglementaireSuivi.create({ data: { userId: auth.id, declarationKey: `mouvement-effectif:${vente.id}:SORTIE`, statut: 'TRANSMISE' } })
    expect((await corrige(l.id, { geste: 'annuler', mouvementId: vente.id, motif: 'Erreur' }, 422)).code).toBe('MOUVEMENT_DECLARE')
    await corrige(l.id, { geste: 'annuler', mouvementId: vente.id, motif: 'Erreur', confirmerDeclare: true })
    expect(await declaration()).toBeUndefined()
  })

  it('une fiche effacée par erreur rend sa tête au lot', async () => {
    const l = await lot()
    const a = await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom: 'Erreur', lotId: l.id, dateArrivee: new Date(jour(-100)) } })
    await mouvement(l.id, { nature: 'mort', quantite: 1 })
    await lire(await supprimerAnimal(req(`animaux/${a.id}`, 'DELETE'), { params: Promise.resolve({ id: String(a.id) }) }), 200)
    expect(await affiche(l.id)).toBe(19)
    const { data: portee } = await lire(await naitre(req('naissances', 'POST', { lotId: l.id, date: jour(-2), nombreNes: 3, nombreVivants: 3, petits: [{ vivant: true }, { vivant: true }, { vivant: true }] })), 201)
    const { data: { animalIds } } = await lire(await creerFiches(req(`naissances/${portee.id}/fiches`, 'POST'), { params: Promise.resolve({ id: String(portee.id) }) }), 201)
    expect(await affiche(l.id)).toBe(22)
    await lire(await supprimerAnimal(req(`animaux/${animalIds[0]}`, 'DELETE'), { params: Promise.resolve({ id: String(animalIds[0]) }) }), 200)
    expect(await affiche(l.id)).toBe(22)
  })

  it('une fiche qui change de lot emporte sa tête, si on dit qu’elle vient en plus', async () => {
    const [a, b] = [await lot(), await lot({ nom: 'Autres', quantiteInitiale: 10, quantiteActuelle: 10 })]
    const [x, y] = await Promise.all(['X', 'Y'].map((nom) => db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom, lotId: a.id, dateArrivee: new Date(jour(-100)) } })))
    await db.historiqueLotAnimal.createMany({ data: [x, y].map((f) => ({ userId: auth.id, animalId: f.id, lotId: a.id, dateDebut: new Date(jour(-100)) })) })
    await lire(await composer(req(`lots/${b.id}/animaux`, 'POST', { ajouter: [x.id], enPlus: true }), ctx(b.id)), 200)
    expect([await affiche(a.id), await affiche(b.id), (await au(b.id, -1)).effectif]).toEqual([19, 11, 10])
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: y.id, lotId: b.id })), 200)
    expect([await affiche(a.id), await affiche(b.id)]).toEqual([18, 11])
    expect(await mouvementsEffectifRegistre(auth.id, new Date().getFullYear())).toEqual([])
  })

  it('une sortie ancienne tient compte de ce qui est parti depuis', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'vente', date: jour(-30), quantite: 18 })
    await mouvement(l.id, { nature: 'achat', date: jour(-5), quantite: 20 })
    await mouvement(l.id, { nature: 'mort', date: jour(-40), quantite: 5 }, 409)
    await mouvement(l.id, { nature: 'mort', date: jour(-40), quantite: 2 })
    expect((await au(l.id, -30)).effectif).toBe(0)
  })

  it('toute sortie d’une fiche datée d’avant un comptage y est déjà comprise, par quelque écran qu’on la note', async () => {
    const l = await lot(), ids = [await fiche(l.id), await fiche(l.id, { nom: 'Dora' }), await fiche(l.id, { nom: 'Elsa' })]
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 17, motif: 'Trois absentes' })
    const etat = async () => [await affiche(l.id), (await au(l.id, -10)).effectif, await ecart(l.id)]
    expect(await etat()).toEqual([17, 17, -3])
    // Fenêtre « Décès », puis fiche effacée : elle n'a jamais existé.
    await lire(await declarerMort(req(`animaux/${ids[0]}`, 'PATCH', { statut: 'mort', dateSortie: jour(-20) }), ctx(ids[0])), 200)
    expect(await etat()).toEqual([17, 17, -2])
    await lire(await supprimerAnimal(req(`animaux/${ids[0]}`, 'DELETE'), ctx(ids[0])), 200)
    expect(await etat()).toEqual([17, 17, -3])
    // Vente enregistrée puis annulée.
    const vente = await lire(await vendre(req('ventes', 'POST', { type: 'animal_vivant', animalId: ids[1], date: jour(-20), quantite: 1, unite: 'piece', prixUnitaire: 20, prixTotal: 20 })), 201)
    expect(await etat()).toEqual([17, 17, -2])
    await lire(await annulerVente(req(`ventes?id=${vente.data.id}`, 'DELETE')), 200)
    expect(await etat()).toEqual([17, 17, -3])
    // Abattage individuel, daté après puis avant le comptage.
    const { data: abattage } = await lire(await abattre(req('abattages', 'POST', { animalId: ids[2], date: jour(-5), quantite: 1, destination: 'auto_consommation' })), 201)
    expect(await etat()).toEqual([16, 17, -3])
    await lire(await corrigerAbattage(req('abattages', 'PATCH', { id: abattage.id, date: jour(-15) })), 200)
    expect(await etat()).toEqual([17, 17, -2])
  })

  it('une fiche partie puis revenue rend sa tête, sans compter pendant son absence', async () => {
    const [a, b] = [await lot(), await lot({ nom: 'Autres', quantiteInitiale: 10, quantiteActuelle: 10 })]
    const x = await fiche(a.id)
    const passer = (lotId: number, plus = {}) => modifierAnimal(req('animaux', 'PATCH', { id: x, lotId, ...plus })).then((r) => lire(r, 200))
    await passer(b.id, { enPlusDansLot: true })
    expect([await affiche(a.id), await affiche(b.id)]).toEqual([19, 11])
    for (const reponse of [{}, { enPlusDansLot: true }]) {
      await passer(a.id, reponse)
      expect([await affiche(a.id), await affiche(b.id)]).toEqual([20, 10])
      await passer(b.id, reponse)
      expect([await affiche(a.id), await affiche(b.id)]).toEqual([19, 11])
    }
    // Le passage du milieu, daté dans le passé : le lot de départ avait bien une tête de moins.
    const passages = await db.historiqueLotAnimal.findMany({ where: { animalId: x }, orderBy: { createdAt: 'asc' } })
    await db.historiqueLotAnimal.deleteMany({ where: { id: { in: passages.slice(3).map((p) => p.id) } } })
    await db.historiqueLotAnimal.update({ where: { id: passages[0].id }, data: { dateFin: new Date(jour(-30)) } })
    await db.historiqueLotAnimal.update({ where: { id: passages[1].id }, data: { dateDebut: new Date(jour(-30)), dateFin: new Date(jour(-10)) } })
    await db.historiqueLotAnimal.update({ where: { id: passages[2].id }, data: { dateDebut: new Date(jour(-10)), dateFin: null } })
    await db.animal.update({ where: { id: x }, data: { lotId: a.id } })
    expect([await Promise.all([-31, -20, -10].map(async (n) => (await au(a.id, n)).effectif)), (await au(b.id, -20)).effectif, await affiche(a.id)]).toEqual([[20, 19, 20], 11, 20])
  })

  it('nommer une tête ne fait pas remonter un lot qui a des pertes sans date ; effacer la fiche non plus', async () => {
    const l = await lot({ quantiteActuelle: 17 })
    const x = await fiche(l.id)
    expect([await affiche(l.id), (await au(l.id, 0)).nominatifs]).toEqual([17, 1])
    const enPlus = await fiche(l.id, { nom: 'Venue', dateArrivee: jour(-50), enPlusDansLot: true })
    expect([await affiche(l.id), (await au(l.id, -51)).maximum, (await au(l.id, -50)).maximum]).toEqual([18, 20, 21])
    // Son arrivée corrigée, sa ligne suit ; effacée, sa tête part avec elle.
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: enPlus, dateArrivee: jour(-40) })), 200)
    expect([(await au(l.id, -50)).maximum, (await au(l.id, -40)).maximum]).toEqual([20, 21])
    await lire(await supprimerAnimal(req(`animaux/${enPlus}`, 'DELETE'), ctx(enPlus)), 200)
    expect([await affiche(l.id), (await au(l.id, -40)).maximum]).toEqual([17, 20])
    await lire(await supprimerAnimal(req(`animaux/${x}`, 'DELETE'), ctx(x)), 200)
    expect(await affiche(l.id)).toBe(17)
  })

  it('des naissances s’ajoutent à un lot qui a plus de fiches que de têtes notées', async () => {
    const l = await lot({ quantiteInitiale: 0, quantiteActuelle: 0 })
    for (const nom of ['A', 'B', 'C']) await db.animal.create({ data: { userId: auth.id, especeAnimaleId: espece, nom, lotId: l.id, dateArrivee: new Date(jour(-90)) } })
    await fiche(l.id, { nom: 'D' })
    expect(await affiche(l.id)).toBe(4)
    await lire(await naitre(req('naissances', 'POST', { lotId: l.id, date: jour(-5), nombreNes: 3, nombreVivants: 3 })), 201)
    expect([await affiche(l.id), (await au(l.id, -6)).effectif, (await au(l.id, 0)).collectif]).toEqual([7, 4, 3])
  })

  it('compter avant une sortie déjà datée parmi les pertes sans date ne la fait pas compter double', async () => {
    const l = await lot({ quantiteActuelle: 17 })
    await mouvement(l.id, { nature: 'mort', date: jour(-30), quantite: 2, dejaRetiree: true })
    await mouvement(l.id, { nature: 'comptage', date: jour(-40), compte: 20, motif: 'Conforme' })
    expect([await affiche(l.id), (await au(l.id, -40)).effectif]).toEqual([17, 20])
    await corrige(l.id, { geste: 'annuler', mouvementId: (await lignes(l.id, 'mort'))[0].id, motif: 'Erreur de lot' })
    expect(await affiche(l.id)).toBe(17)
  })

  it('des fiches nommées après coup ne doublent pas les têtes du lot dans l’inventaire d’avant', async () => {
    const l = await lot({ quantiteInitiale: 11, quantiteActuelle: 11 })
    const ids: number[] = []
    for (let i = 0; i < 12; i++) ids.push(await fiche(l.id, { nom: `F${i}`, lotId: undefined }))
    const total = async (n: number) => (await lire(await inventaire(req(`inventaires-cheptel?date=${jour(n)}`)), 200)).data
    expect((await total(0)).total).toBe(23)
    await lire(await composer(req(`lots/${l.id}/animaux`, 'POST', { ajouter: ids.slice(0, 11), retirer: [], enPlus: false }), ctx(l.id)), 200)
    expect([(await total(0)).total, (await total(-1)).total, (await total(-30)).total]).toEqual([12, 12, 12])
    const hier = await total(-1)
    expect([hier.lots[0].nominatifs, hier.lots[0].collectif, hier.animaux.filter((a: { lot: string | null }) => a.lot === 'Poules').length]).toEqual([11, 0, 11])
  })

  it('la liste des animaux dit quels lots chacun a quittés', async () => {
    const l = await lot(), x = await fiche(l.id)
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: x, lotId: null })), 200)
    expect((await lire(await listerAnimaux(req('animaux')), 200)).data).toMatchObject([{ id: x, lotsQuittes: [l.id] }])
    expect(await affiche(l.id)).toBe(19)
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: x, lotId: l.id, enPlusDansLot: true })), 200)
    expect(await affiche(l.id)).toBe(20)
  })

  it('corriger ou effacer ce qu’un comptage du jour comprenait ne le décale pas', async () => {
    const abattage = async (id: number) => (await lire(await abattre(req('abattages', 'POST', { lotId: id, date: jour(), quantite: 3, destination: 'auto_consommation' })), 201)).data.id
    const [a, b, c, d] = [await lot(), await lot(), await lot(), await lot()]
    const [xa, xb, xc] = [await abattage(a.id), await abattage(b.id), await abattage(c.id)], morte = await fiche(d.id)
    const ne = (await lire(await naitre(req('naissances', 'POST', { lotId: d.id, date: jour(), nombreNes: 2, nombreVivants: 2 })), 201)).data.id
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: morte, statut: 'mort', dateSortie: jour() })), 200)
    for (const [l, compte] of [[a, 17], [b, 17], [c, 17], [d, 21]] as const) await mouvement(l.id, { nature: 'comptage', compte, motif: 'Conforme' })
    await lire(await corrigerAbattage(req('abattages', 'PATCH', { id: xa, date: jour(-1) })), 200)
    await lire(await corrigerAbattage(req('abattages', 'PATCH', { id: xb, quantite: 2 })), 200)
    await lire(await annulerAbattage(req(`abattages?id=${xc}`, 'DELETE')), 200)
    expect([await affiche(a.id), await affiche(b.id), await affiche(c.id), await affiche(d.id)]).toEqual([17, 17, 17, 21])
    await lire(await modifierAnimal(req('animaux', 'PATCH', { id: morte, dateSortie: jour(-1) })), 200)
    await lire(await corrigerNaissance(req('naissances', 'PATCH', { id: ne, lotId: d.id, date: jour(), nombreNes: 1, nombreVivants: 1 })), 200)
    expect(await affiche(d.id)).toBe(21)
    await lire(await effacerNaissance(req(`naissances?id=${ne}`, 'DELETE')), 200)
    expect(await affiche(d.id)).toBe(21)
    // Ce qui se note ensuite vient bien après lui.
    await abattage(a.id)
    expect(await affiche(a.id)).toBe(14)
  })

  it('les têtes qui arrivent s’ajoutent même si le comptage oubliait des fiches', async () => {
    const [a, b] = [await lot({ quantiteInitiale: 0, quantiteActuelle: 0 }), await lot({ quantiteInitiale: 2, quantiteActuelle: 2 })]
    await mouvement(a.id, { nature: 'comptage', date: jour(-10), compte: 0, motif: 'Conforme' })
    await mouvement(b.id, { nature: 'comptage', date: jour(-10), compte: 2, motif: 'Conforme' })
    for (const l of [a, b]) for (const nom of ['A', 'B', 'C']) await fiche(l.id, { nom, dateArrivee: jour(-50) })
    await lire(await naitre(req('naissances', 'POST', { lotId: a.id, date: jour(-2), nombreNes: 2, nombreVivants: 2 })), 201)
    await mouvement(b.id, { nature: 'achat', date: jour(-2), quantite: 5 })
    expect([await affiche(a.id), await affiche(b.id)]).toEqual([5, 8])
  })

  it('un comptage annulé rend annulable l’achat qu’il comprenait', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'achat', quantite: 5 })
    await mouvement(l.id, { nature: 'comptage', compte: 25, motif: 'Conforme' })
    await corrige(l.id, { geste: 'annuler', mouvementId: (await lignes(l.id, 'comptage'))[0].id, motif: 'Mauvais lot' })
    await corrige(l.id, { geste: 'annuler', mouvementId: (await lignes(l.id, 'achat'))[0].id, motif: 'Mauvais lot' })
    expect(await affiche(l.id)).toBe(20)
  })

  it('un abattage retrouvé d’avant un comptage se mesure aux têtes de ce jour-là', async () => {
    const l = await lot(), tuer = (quantite: number) => abattre(req('abattages', 'POST', { lotId: l.id, date: jour(-20), quantite, destination: 'auto_consommation' }))
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 2, motif: 'Renard' })
    await lire(await tuer(21), 422)
    const id = (await lire(await tuer(18), 201)).data.id
    await lire(await corrigerAbattage(req('abattages', 'PATCH', { id, quantite: 21 })), 422)
    await lire(await corrigerAbattage(req('abattages', 'PATCH', { id, quantite: 19 })), 200)
    expect([await affiche(l.id), await ecart(l.id)]).toEqual([2, 1])
  })

  it('annuler un abattage pendant qu’une mort se note ne perd ni l’un ni l’autre', async () => {
    const l = await lot({ quantiteActuelle: 17 })
    for (let i = 0; i < 4; i++) {
      const id = (await lire(await abattre(req('abattages', 'POST', { lotId: l.id, date: jour(), quantite: 3, destination: 'auto_consommation' })), 201)).data.id
      await Promise.all([annulerAbattage(req(`abattages?id=${id}`, 'DELETE')).then((r) => lire(r, 200)), mouvement(l.id, { nature: 'mort', quantite: 1 })])
    }
    expect(await affiche(l.id)).toBe(13)
  })

  it('un lot n’arrive pas après avoir été compté', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 19, motif: 'Une absente' })
    const refus = await lire(await modifierLot(req('lots', 'PATCH', { id: l.id, dateArrivee: jour(-5) })), 422)
    expect(refus).toMatchObject({ champ: 'dateArrivee', error: expect.stringContaining('Comptage') })
    await lire(await modifierLot(req('lots', 'PATCH', { id: l.id, dateArrivee: jour(-10) })), 200)
    expect([await affiche(l.id), (await au(l.id, -10)).effectif]).toEqual([19, 19])
  })

  it('un inventaire conforme fait foi lui aussi, et le refaire n’ajoute rien', async () => {
    const l = await lot()
    const conforme = { date: jour(-10), comptages: [{ lotId: l.id, compte: 20, motif: '', corriger: true }] }
    for (let i = 0; i < 2; i++) await lire(await figer(req('inventaires-cheptel', 'POST', conforme)), 201)
    expect(await db.mouvementEffectifLot.count({ where: { lotId: l.id } })).toBe(1)
    expect(await mouvementsEffectifRegistre(auth.id, Number(jour(-10).slice(0, 4)))).toEqual([])
    await mouvement(l.id, { nature: 'mort', date: jour(-20), quantite: 1 })
    expect([(await au(l.id, -11)).effectif, (await au(l.id, -10)).effectif, await affiche(l.id)]).toEqual([19, 20, 20])
  })

  it('une mort d’avant le comptage du jour se note même si presque tout est parti depuis', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 2, motif: 'Renard' })
    await mouvement(l.id, { nature: 'mort', date: jour(-10), quantite: 5 }, 409)
    await mouvement(l.id, { nature: 'mort', date: jour(-10), quantite: 5, avantComptage: true })
    expect([await affiche(l.id), await ecart(l.id)]).toEqual([2, -13])
    await mouvement(l.id, { nature: 'mort', date: jour(-10), quantite: 16, avantComptage: true }, 409)
  })

  it('annuler un abattage d’avant le comptage ne rouvre pas un lot vide', async () => {
    const l = await lot({ quantiteInitiale: 5, quantiteActuelle: 5 })
    const tuer = async (n: number, quantite: number) => (await lire(await abattre(req('abattages', 'POST', { lotId: l.id, date: jour(n), quantite, destination: 'auto_consommation' })), 201)).data.id
    const ancien = await tuer(-20, 3)
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 2, motif: 'Conforme' })
    const dernier = await tuer(-5, 2), statut = async () => (await db.lotAnimaux.findUniqueOrThrow({ where: { id: l.id } })).statut
    expect([await affiche(l.id), await statut()]).toEqual([0, 'termine'])
    await lire(await annulerAbattage(req(`abattages?id=${ancien}`, 'DELETE')), 200)
    expect([await affiche(l.id), await statut()]).toEqual([0, 'termine'])
    await lire(await annulerAbattage(req(`abattages?id=${dernier}`, 'DELETE')), 200)
    expect([await affiche(l.id), await statut()]).toEqual([2, 'actif'])
  })

  it('figer un inventaire pendant qu’une fiche change de lot ne bloque ni l’un ni l’autre', async () => {
    const [a, b] = [await lot(), await lot({ nom: 'Autres' })]
    const ids = await Promise.all(Array.from({ length: 6 }, (_, i) => fiche(i % 2 ? a.id : b.id, { nom: `F${i}` })))
    const reponses = await Promise.all(ids.flatMap((id, i) => [
      modifierAnimal(req('animaux', 'PATCH', { id, lotId: i % 2 ? b.id : a.id, enPlusDansLot: true })),
      figer(req('inventaires-cheptel', 'POST', { date: jour(), comptages: [] })),
    ]))
    expect(reponses.map((r) => r.status)).toEqual(ids.flatMap(() => [200, 201]))
    expect([await affiche(a.id), await affiche(b.id)]).toEqual([20, 20])
  })

  it('un lot clos sans date laisse sa présence passée en doute, et corriger l’arrivée respecte le comptage', async () => {
    const [clos, ouvert] = [await lot({ statut: 'termine' }), await lot({ nom: 'Ouvert', quantiteInitiale: 30, quantiteActuelle: 30 })]
    expect(await au(clos.id, -1)).toMatchObject({ effectif: 0, maximum: 20, avertissements: expect.arrayContaining([expect.stringContaining('clos sans date')]) })
    await mouvement(ouvert.id, { nature: 'comptage', date: jour(-10), compte: 28, motif: 'Deux absentes' })
    await lire(await modifierLot(req('lots', 'PATCH', { id: ouvert.id, quantiteInitiale: 50 })), 200)
    expect([await affiche(ouvert.id), (await au(ouvert.id, -11)).effectif]).toEqual([28, 50])
  })

  it('les morts notées en nombre entrent dans la mortalité, sans que les lots sans suivi diluent le taux', async () => {
    const [l] = [await lot(), await lot({ nom: 'Sans suivi', quantiteInitiale: 500, quantiteActuelle: 500 })]
    await mouvement(l.id, { nature: 'mort', quantite: 5, motif: 'Coup de chaud' })
    const lu = await lire(await mortalites(req(`mortalites?annee=${new Date().getFullYear()}`)), 200)
    expect(lu).toMatchObject({ data: [], lots: [{ lot: 'Poules', quantite: 5 }], stats: { total: 5, tauxMortalite: 25, parCause: [{ cause: 'Coup de chaud', count: 5 }] } })
  })

  it('une sauvegarde ramène le comptage, les mouvements annulés et le même effectif', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'comptage', date: jour(-10), compte: 18, motif: 'Deux absentes' })
    await mouvement(l.id, { nature: 'mort', date: jour(-12), quantite: 1 })
    await mouvement(l.id, { nature: 'achat', date: jour(-3), quantite: 4 })
    await corrige(l.id, { geste: 'annuler', mouvementId: (await lignes(l.id, 'achat'))[0].id, motif: 'Autre lot' })
    const copie = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    await db.user.delete({ where: { id: auth.id } })
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid`, emailVerified: true } })
    await importAccount(auth.id, copie)
    const repris = await db.lotAnimaux.findFirstOrThrow({ where: { userId: auth.id } })
    expect([await affiche(repris.id), (await au(repris.id, -10)).effectif, (await au(repris.id, -11)).effectif]).toEqual([18, 18, 19])
    expect(await db.mouvementEffectifLot.count({ where: { lotId: repris.id, annuleLe: { not: null } } })).toBe(1)
    // Il se corrige encore.
    await corrige(repris.id, { geste: 'annuler', mouvementId: (await lignes(repris.id, 'comptage'))[0].id, motif: 'Recompter' })
    expect(await affiche(repris.id)).toBe(19)
  })

  it('un lot qui porte des mouvements ne se supprime pas, et tout passe dans la sauvegarde', async () => {
    const l = await lot()
    await mouvement(l.id, { nature: 'vente', quantite: 2 })
    await lire(await figer(req('inventaires-cheptel', 'POST', { date: jour(), comptages: [] })), 201)
    await lire(await supprimerLot(req(`lots?id=${l.id}`, 'DELETE')), 409)
    const copie = JSON.parse(JSON.stringify(await exportAccount(auth.id)))
    // Reprise sur une autre instance : l'original n'y est pas.
    await db.user.delete({ where: { id: auth.id } })
    const cible = await compte()
    await importAccount(cible, copie)
    expect(await db.mouvementEffectifLot.findMany({ where: { userId: cible } })).toMatchObject([{ nature: 'vente', quantite: -2 }])
    expect(await db.inventaireCheptel.count({ where: { userId: cible } })).toBe(1)
  })
})
