/** Où cueillir, par la route de l'écran. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id } } }) }))

import db from '@/lib/prisma'
import { GET } from '@/app/api/verger/cueillette/route'
import type { RefCible } from './cible'
import { verdictDarFruit } from './dar'
import type { PassageCueillette } from './passage-cueillette'
import { preserverTracesPhytoArbre } from './preserver-traces-phyto'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const le = (iso: string) => new Date(`${iso}T00:00:00Z`)
const passer = async (jour: string, statut = 200): Promise<PassageCueillette> => {
  const res = await GET(new NextRequest(`http://localhost/api/verger/cueillette?jour=${jour}`)), corps = await res.json()
  expect(res.status, JSON.stringify(corps)).toBe(statut)
  return corps.data
}

describe.skipIf(!active)('où cueillir', () => {
  beforeEach(async () => {
    auth.id = randomUUID()
    comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid`, emailVerified: true } })
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }) })

  const parcelle = async (nom: string) => (await db.parcelleGeo.create({ data: { userId: auth.id, nom, usage: 'verger', surface: 1, geometry: '{"type":"Polygon","coordinates":[[[0,0],[0,1],[1,1],[0,0]]]}' } })).id
  const arbre = (parcelleGeoId: string | null, plus: object = {}) => db.arbre.create({ data: { userId: auth.id, nom: 'Reinette', type: 'fruitier', espece: 'Pommier', variete: 'Reinette', posX: 1, posY: 1, parcelleGeoId, ...plus } })
  const vente = async (cible: object, parcelleId: string) => (await verdictDarFruit(db, auth.id, cible as RefCible, parcelleId, le('2027-01-12'))).niveau
  const lot = (parcelleGeoId: string, plus: object = {}) => db.lotArbres.create({ data: { userId: auth.id, nom: 'Rang B', espece: 'Poirier', variete: 'Williams', effectif: 40, parcelleGeoId, ...plus } })
  const traiter = (cible: object, date: string, plus: object = {}) => db.operationArbre.create({ data: { userId: auth.id, type: 'traitement', produit: 'Soufre', date: le(date), fait: true, ...cible, ...plus } })

  // Recette du 2026-12-27, au mot près.
  it('lot bloqué jusqu’au délai le plus long, autre parcelle libre, travail prévu ignoré, délai inconnu à vérifier', async () => {
    const [haut, bas, clos] = [await parcelle('Verger du haut'), await parcelle('Verger du bas'), await parcelle('Clos')]
    const rang = await lot(haut)
    await traiter({ lotArbresId: rang.id }, '2027-01-07', { dar: 7 })
    const long = await traiter({ lotArbresId: rang.id, effectifConcerne: 12 }, '2027-01-03', { dar: 14 })
    const libre = await arbre(bas, { rang: 'A', place: 2 }), voisin = await arbre(bas, { rang: 'A', place: 1 })
    await traiter({ arbreId: libre.id }, '2027-01-09', { dar: 30, fait: false })
    const inconnu = await arbre(clos)
    await traiter({ arbreId: inconnu.id }, '2027-01-02', { produit: 'Décoction maison' })
    const p = await passer('2027-01-10')
    expect(p.total).toEqual({ laisser: 40, verifier: 1, sans_delai: 2 })
    expect(p.parcelles).toMatchObject([
      { nom: 'Clos', groupes: [{ etat: 'verifier', des: null, traitements: [{ nom: 'Décoction maison, le 2 janvier' }] }] },
      { nom: 'Verger du bas', groupes: [{ etat: 'sans_delai', effectif: 2, arbres: [{ id: voisin.id, repere: 'A-01' }, { id: libre.id, repere: 'A-02' }], traitements: [] }] },
      { nom: 'Verger du haut', groupes: [{ nom: 'Rang B', etat: 'laisser', des: '2027-01-17', traitements: [{ des: '2027-01-17', portee: expect.stringContaining('12 arbres sur 40') }, { des: '2027-01-14', portee: null }] }] },
    ])
    // Le délai se rectifie : la liste suit.
    await db.operationArbre.update({ where: { id: long.id }, data: { dar: 5 } })
    expect((await passer('2027-01-10')).parcelles[2].groupes).toMatchObject([{ des: '2027-01-14' }])
    expect((await passer('2027-01-14')).total).toEqual({ laisser: 0, verifier: 1, sans_delai: 42 })
  })

  it('un traitement de parcelle vise ses arbres et ses lots, un arbre sorti du lot garde ce que le lot a reçu', async () => {
    const [haut, bas] = [await parcelle('Haut'), await parcelle('Bas')]
    await db.intervention.create({ data: { userId: auth.id, type: 'traitement_phyto', fait: true, date: le('2027-01-08'), parcelleId: haut, produitPhyto: 'Cuivre', dar: 10 } })
    await lot(haut); await arbre(haut)
    const ancien = await lot(bas, { effectif: 5 })
    await traiter({ lotArbresId: ancien.id }, '2027-01-08', { dar: 10 })
    await arbre(bas, { lotOrigineId: ancien.id }); const etranger = await arbre(bas)
    const p = await passer('2027-01-10')
    expect(p.parcelles[1]).toMatchObject({ nom: 'Haut', groupes: [{ etat: 'laisser', des: '2027-01-18' }, { etat: 'laisser', des: '2027-01-18' }] })
    expect(p.parcelles[0].groupes.map((g) => [g.etat, g.effectif])).toEqual([['laisser', 1], ['laisser', 5], ['sans_delai', 1]])
    expect(p.parcelles[0].groupes[2].arbres).toMatchObject([{ id: etranger.id }])
  })

  // Revue du 2026-12-28 : ces traitements étaient au registre, et la liste disait « aucun délai connu ».
  it('montre un traitement sans lieu, et la parcelle d’application notée sur un autre arbre', async () => {
    const haut = await parcelle('Haut')
    const un = await arbre(haut), deux = await arbre(haut, { nom: 'Reinette 2' })
    await db.intervention.create({ data: { userId: auth.id, type: 'traitement_phyto', fait: true, date: le('2027-01-10'), produitPhyto: 'Soufre', dar: 14 } })
    const observation = await db.observationSante.create({ data: { userId: auth.id, arbreId: un.id, parcelleId: haut, surfaceTraiteeHa: 0.5, date: le('2027-01-03'), type: 'maladie', produit: 'Cuivre', methodeTraitement: 'chimique_cuivre', dar: 21 } })
    const p = await passer('2027-01-12')
    expect(p.sansLieu).toMatchObject([{ nom: 'Soufre, le 10 janvier', etat: 'laisser', des: '2027-01-24' }])
    expect(p.parcelles[0].groupes).toMatchObject([
      { etat: 'laisser', des: '2027-01-24', arbres: [{ id: un.id }] },
      { etat: 'verifier', des: null, arbres: [{ id: deux.id }], traitements: [{ explication: expect.stringContaining('Noté sur « Reinette »') }] },
    ])
    // Supprimer la fiche ne fait pas attendre toute la parcelle, et n'efface pas l'avertissement.
    await db.$transaction((tx) => preserverTracesPhytoArbre(tx, auth.id, un))
    await db.observationSante.delete({ where: { id: observation.id } }); await db.arbre.delete({ where: { id: un.id } })
    const apres = await passer('2027-01-12')
    expect(apres.sansLieu).toHaveLength(1)
    expect(apres.parcelles[0].groupes).toMatchObject([{ etat: 'verifier', des: null, arbres: [{ id: deux.id }] }])
    expect([await vente({ arbreId: deux.id }, haut), await vente({}, haut)]).toEqual(['rien', 'bloquant'])
  })

  it('ne propose ni arbre mort, ni haie, ni lot clos, ni ferme voisine, et refuse un jour impossible', async () => {
    const haut = await parcelle('Haut')
    await arbre(haut, { etat: 'mort' }); await arbre(haut, { type: 'haie' }); await lot(haut, { closLe: le('2027-01-01') })
    const sansParcelle = await arbre(null, { type: 'petit_fruit', espece: null, variete: null })
    expect((await passer('2027-01-10')).parcelles).toMatchObject([{ id: null, nom: 'Sans parcelle', groupes: [{ nom: 'Espèce non renseignée', arbres: [{ id: sansParcelle.id }] }] }])
    auth.id = randomUUID()
    expect((await passer('2027-01-10')).parcelles).toEqual([])
    await passer('2027-02-31', 400)
  })

  // Revue du 2026-12-31 (TOUR) : la tournée d'un jour passé montre ce qui était là ce jour-là.
  it('tournée passée : sans l’arbre planté depuis ni le lot passé en fiches, avec l’arbre retiré depuis et le rang vidé depuis', async () => {
    const verger = await parcelle('Verger')
    await arbre(verger, { nom: 'Planté en novembre', variete: 'Gala', datePlantation: le('2026-11-15') })
    const retire = await arbre(verger, { nom: 'Retiré en octobre', variete: 'Boskoop', datePlantation: le('2020-03-01'), dateSuppression: le('2026-10-20'), etat: 'mort' })
    const perte = (lotArbresId: number, type: string, quantite: number) => db.mouvementLotArbres.create({ data: { userId: auth.id, lotArbresId, date: le('2026-10-12'), type, quantite, effectifApres: 0 } })
    const vide = await lot(verger, { nom: 'Rang vidé', effectif: 0, closLe: le('2026-10-12'), datePlantation: le('2020-03-01') })
    await perte(vide.id, 'perte', 20)
    const enFiches = await lot(verger, { nom: 'Rang passé en fiches', effectif: 0, closLe: le('2026-10-12'), datePlantation: le('2020-03-01') })
    await perte(enFiches.id, 'individualisation', 3)
    const groupes = (await passer('2026-09-11')).parcelles.flatMap((p) => p.groupes)
    expect(groupes.map((g) => g.nom)).not.toContain('Rang passé en fiches')
    expect(groupes.find((g) => g.nom === 'Rang vidé')).toMatchObject({ effectif: 20 })
    const arbres = groupes.flatMap((g) => g.arbres.map((a) => a.id))
    expect(arbres).toEqual([retire.id])
    // Le lendemain de son retrait, l'arbre n'est plus de la tournée.
    expect((await passer('2026-10-21')).parcelles.flatMap((p) => p.groupes).flatMap((g) => g.arbres)).toEqual([])
  })
})
