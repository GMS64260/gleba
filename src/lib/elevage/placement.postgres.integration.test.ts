/** Placer des bêtes et ajouter un bâtiment depuis la carte, par les routes. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }) }))

import { GET as lireBatiments, POST as ajouter } from '@/app/api/elevage/batiments/route'
import { DELETE as supprimerLot } from '@/app/api/elevage/lots/route'
import { POST as placer } from '@/app/api/elevage/placements/route'
import { compterTracesAnimal } from '@/lib/elevage/traces-animal'
import { placerPlanches } from '@/lib/jardin/grille-planches'
import db from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const chevre = `chevre_${randomUUID()}`
const compte = async () => { const id = randomUUID(); comptes.push(id); await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } }); return id }
const parcelle = async (nom: string, userId = auth.id) => (await db.parcelleGeo.create({ data: { userId, nom, surface: 1, geometry: '{}' } })).id
const lot = async (nom: string, plus: object = {}, userId = auth.id) => (await db.lotAnimaux.create({ data: { userId, especeAnimaleId: chevre, nom, quantiteInitiale: 5, quantiteActuelle: 5, ...plus } })).id
const bete = async (nom: string, plus: object = {}) => (await db.animal.create({ data: { userId: auth.id, especeAnimaleId: chevre, nom, statut: 'actif', ...plus } })).id
const poster = async (route: typeof placer, corps: object) => { const r = await route(new NextRequest('http://localhost/api/elevage/x', { method: 'POST', body: JSON.stringify(corps) })); return { statut: r.status, ...(await r.json()) } }
const ou = async () => Object.fromEntries([...await db.lotAnimaux.findMany({ where: { userId: auth.id } }), ...await db.animal.findMany({ where: { userId: auth.id } })].map((x) => [x.nom, x.parcelleGeoId]))
const mouvements = () => db.mouvementCheptel.count({ where: { userId: auth.id } })

describe.skipIf(!active)('placer sans dessiner', () => {
  beforeEach(async () => { auth.id = await compte(); await db.especeAnimale.upsert({ where: { id: chevre }, update: {}, create: { id: chevre, nom: 'Chèvre', type: 'autre', production: 'lait' } }) })
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: comptes } } })
    await db.especeAnimale.deleteMany({ where: { id: chevre } })
  })

  it('place lots et animaux d’un coup, chacun avec son mouvement au journal, puis les retire', async () => {
    const pre = await parcelle('Pré'), a = await lot('A'), b = await lot('B'), isolee = await bete('Isolée')
    const fiche = await db.lotAnimaux.findUniqueOrThrow({ where: { id: a } })
    expect((await poster(placer, { parcelleId: pre, lots: [{ id: b, depuis: null }, { id: a, depuis: null }], animaux: [{ id: isolee, depuis: null }] })).statut).toBe(201)
    expect(await ou()).toEqual({ A: pre, B: pre, Isolée: pre })
    expect(await db.mouvementCheptel.findMany({ where: { userId: auth.id }, select: { lotId: true, animalId: true, parcelleAvantId: true, parcelleApresId: true }, orderBy: { lotId: 'asc' } })).toEqual([
      { lotId: a, animalId: null, parcelleAvantId: null, parcelleApresId: pre }, { lotId: b, animalId: null, parcelleAvantId: null, parcelleApresId: pre }, { lotId: null, animalId: isolee, parcelleAvantId: null, parcelleApresId: pre },
    ])
    // Un formulaire de lot resté ouvert ne doit pas remettre l'ancienne parcelle.
    expect((await db.lotAnimaux.findUniqueOrThrow({ where: { id: a } })).version).toBe(fiche.version + 1)
    expect((await poster(placer, { parcelleId: null, lots: [{ id: a, depuis: pre }] })).statut).toBe(201)
    expect(await ou()).toEqual({ A: null, B: pre, Isolée: pre })
  })

  it('un lot déjà déplacé aujourd’hui bouge bien une seconde fois', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), a = await lot('A', { parcelleGeoId: pre })
    await db.mouvementCheptel.create({ data: { userId: auth.id, lotId: a, parcelleApresId: pre, date: new Date(Date.now() - 1000) } })
    expect((await poster(placer, { parcelleId: verger, lots: [{ id: a, depuis: pre }] })).statut).toBe(201)
    expect(await ou()).toEqual({ A: verger })
  })

  it('tout ou rien : écran périmé, bête vendue, déplacement à venir ou parcelle d’une autre ferme', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), a = await lot('A'), deplace = await lot('Déplacé', { parcelleGeoId: verger }), vendu = await lot('Vendu', { statut: 'termine' }), prevu = await lot('Prévu')
    await db.mouvementCheptel.create({ data: { userId: auth.id, lotId: prevu, parcelleApresId: null, parcelleAvantId: verger, date: new Date(Date.now() + 86_400_000) } })
    const avant = await ou(), voisine = await compte(), ailleurs = await parcelle('Ailleurs', voisine), aEux = await lot('À eux', {}, voisine)
    for (const autre of [deplace, vendu, prevu, aEux]) expect((await poster(placer, { parcelleId: pre, lots: [{ id: a, depuis: null }, { id: autre, depuis: null }] })).statut).toBe(409)
    expect((await poster(placer, { parcelleId: ailleurs, lots: [{ id: a, depuis: null }] })).statut).toBe(404)
    expect(await ou()).toEqual(avant)
    expect(await mouvements()).toBe(1)
  })

  it('deux envois croisés de cent bêtes ne se bloquent pas : un seul passe', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger')
    await db.animal.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ userId: auth.id, especeAnimaleId: chevre, nom: `B${i}`, statut: 'actif' })) })
    const ids = (await db.animal.findMany({ where: { userId: auth.id }, select: { id: true } })).map(({ id }) => ({ id, depuis: null }))
    const statuts = await Promise.all([poster(placer, { parcelleId: pre, animaux: ids }), poster(placer, { parcelleId: verger, animaux: [...ids].reverse() })])
    expect(statuts.map((s) => s.statut).sort()).toEqual([201, 409])
    expect(new Set(Object.values(await ou())).size).toBe(1)
    expect(await mouvements()).toBe(100)
  })

  it('un bâtiment se pose à côté du reste, sur sa parcelle, avec ses lots', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), a = await lot('A', { parcelleGeoId: pre })
    await db.planche.create({ data: { nom: 'P1', userId: auth.id, largeur: 1, longueur: 30, posX: 0, posY: 0, parcelleGeoId: pre } })
    await db.arbre.create({ data: { userId: auth.id, nom: 'Noyer', type: 'fruitier', posX: 200, posY: 200, envergure: 8, parcelleGeoId: verger } })
    const cree = await poster(ajouter, { nom: 'Chèvrerie', type: 'batiment', largeur: 8, longueur: 12, parcelleId: pre, lots: [a] })
    expect(cree).toMatchObject({ statut: 201, data: { nom: 'Chèvrerie', ouvrable: true, parcelleGeoId: pre } })
    // Le verger est loin : le bâtiment reste contre sa parcelle.
    expect(await db.objetJardin.findUniqueOrThrow({ where: { id: cree.data.id } })).toMatchObject({ type: 'batiment', posX: 2, posY: 0, userId: auth.id })
    const { data } = await (await lireBatiments()).json()
    expect(data.batiments.map((b: { nom: string; lots: Array<{ nom: string }> }) => [b.nom, b.lots.map((l) => l.nom)])).toEqual([['Chèvrerie', ['A']]])
    expect(data.parcelles.map((p: { nom: string }) => p.nom)).toEqual(['Pré', 'Verger'])
  })

  it('deux bâtiments de deux parcelles ne se recouvrent pas : le plan les montre ensemble', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), grange = { nom: '', type: 'batiment', largeur: 8, longueur: 12 }
    for (const parcelleId of [pre, verger, null]) expect((await poster(ajouter, { ...grange, parcelleId })).statut).toBe(201)
    const poses = await db.objetJardin.findMany({ where: { userId: auth.id }, orderBy: { id: 'asc' }, select: { posX: true, posY: true } })
    expect(poses).toEqual([{ posX: 0, posY: 0 }, { posX: 9, posY: 0 }, { posX: 0, posY: 13 }])
  })

  it('un bâtiment évite les planches jamais posées, là où le plan les étale', async () => {
    const pre = await parcelle('Pré')
    await db.planche.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ nom: `P${i}`, userId: auth.id, largeur: 1.2, longueur: 10, ...(i % 2 ? { parcelleGeoId: pre } : {}) })) })
    const { data } = await poster(ajouter, { nom: '', type: 'batiment', largeur: 8, longueur: 12, parcelleId: pre })
    const b = await db.objetJardin.findUniqueOrThrow({ where: { id: data.id } })
    const planches = await db.planche.findMany({ where: { userId: auth.id }, orderBy: { nom: 'asc' } })
    for (const vue of [planches, planches.filter((p) => p.parcelleGeoId === pre)]) {
      for (const p of placerPlanches(vue).planches) expect(b.posX >= p.posX + 1.2 || b.posY >= p.posY + 10 || b.posX + 8 <= p.posX || b.posY + 12 <= p.posY).toBe(true)
    }
  })

  it('un lot ou un animal créé par erreur, puis placé, se supprime encore ; déplacé, non', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), a = await lot('A'), b = await lot('B'), isolee = await bete('Isolée')
    expect((await poster(placer, { parcelleId: pre, lots: [{ id: a, depuis: null }, { id: b, depuis: null }], animaux: [{ id: isolee, depuis: null }] })).statut).toBe(201)
    expect((await poster(placer, { parcelleId: verger, lots: [{ id: b, depuis: pre }] })).statut).toBe(201)
    const supprimer = async (id: number) => (await supprimerLot(new NextRequest(`http://localhost/api/elevage/lots?id=${id}`, { method: 'DELETE' }))).status
    expect([await supprimer(a), await supprimer(b)]).toEqual([200, 409])
    expect((await compterTracesAnimal(db, isolee, auth.id)).mouvements).toBe(0)
  })

  it('un déplacement déjà noté pour plus tard se dit avec le nom et la date', async () => {
    const pre = await parcelle('Pré'), verger = await parcelle('Verger'), isolee = await bete('Isolée')
    await db.mouvementCheptel.create({ data: { userId: auth.id, animalId: isolee, parcelleApresId: verger, date: new Date('2090-01-12T10:00:00Z') } })
    const refus = await poster(placer, { parcelleId: pre, animaux: [{ id: isolee, depuis: null }] })
    expect(refus).toEqual({ statut: 409, error: 'Isolée a déjà un déplacement noté pour le 12 janvier 2090 : rien n’a été enregistré. Décochez cet animal, et placez-le après cette date.' })
  })

  it('rien ne se crée avec la parcelle ou le lot d’une autre ferme', async () => {
    const voisine = await compte(), ailleurs = await parcelle('Ailleurs', voisine), aEux = await lot('À eux', {}, voisine), grange = { nom: '', type: 'batiment', largeur: 8, longueur: 12 }
    expect((await poster(ajouter, { ...grange, parcelleId: ailleurs })).statut).toBe(404)
    expect((await poster(ajouter, { ...grange, parcelleId: null, lots: [aEux] })).statut).toBe(409)
    expect(await db.objetJardin.count({ where: { userId: auth.id } })).toBe(0)
  })
})
