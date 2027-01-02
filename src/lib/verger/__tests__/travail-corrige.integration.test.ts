/**
 * QA-187 et QA-188, par les routes de l'écran : deux appareils corrigent le même travail, un travail du programme
 * est coché après le retrait de l'arbre. PostgreSQL jetable (`gleba_tests`), données inventées.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, role: 'USER', estProprietaireExploitation: true, peutEcrireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { PUT as MODIFIER_ARBRE } from '@/app/api/arbres/[id]/route'
import { PATCH as MODIFIER_GREFFE } from '@/app/api/arbres/greffes/[id]/route'
import { POST as GREFFER } from '@/app/api/arbres/greffes/route'
import { POST as OBSERVER } from '@/app/api/arbres/observations/route'
import { PUT as MODIFIER_TRAVAIL } from '@/app/api/arbres/operations/[id]/route'
import { POST as OPERER_EN_MASSE } from '@/app/api/arbres/operations/bulk/route'
import { GET as TRAVAUX, POST as NOTER_TRAVAIL } from '@/app/api/arbres/operations/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (decalage = 0) => { const d = new Date(); d.setDate(d.getDate() + decalage); return d.toLocaleDateString('sv-SE') }
const req = (methode: string, corps?: object) => new NextRequest('http://localhost/api/arbres/x', { method: methode, headers: { 'content-type': 'application/json' }, ...(corps ? { body: JSON.stringify(corps) } : {}) })
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const lire = async (res: Response) => [res.status, await res.json()] as const

describe.skipIf(!active)('travaux du verger sur deux appareils', () => {
  let arbreId: number
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid`, emailVerified: true } })
    arbreId = (await db.arbre.create({ data: { userId: auth.id, nom: 'Poirier fictif', type: 'fruitier', espece: 'Poirier', etat: 'bon', posX: 0, posY: 0 } })).id
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }); await db.$disconnect() })

  const noter = async (corps: object) => (await lire(await NOTER_TRAVAIL(req('POST', { arbreId, type: 'greffe', ...corps }))))
  const prevoir = async (le = jour(), corps: object = {}) => {
    const [statut, op] = await noter({ date: le, datePrevue: le, fait: false, cout: 8.75, dureeMinutes: 30, ...corps })
    expect(statut, JSON.stringify(op)).toBe(201)
    return op.id as number
  }
  const modifier = async (id: number, corps: object) => lire(await MODIFIER_TRAVAIL(req('PUT', corps), params(id)))
  const retirer = async (le: string | null, corps: object = {}) => lire(await MODIFIER_ARBRE(req('PUT', { etat: 'mort', dateSuppression: le, causeSuppression: 'arrachage', ...corps }), params(arbreId)))
  const depenses = async () => (await db.depenseManuelle.findMany({ where: { userId: auth.id } })).map((d) => Number(d.montant))

  it('QA-187 : la durée saisie garde le coût corrigé ailleurs, et un même coût corrigé deux fois se signale', async () => {
    const [, { id }] = await noter({ type: 'taille', date: jour(-1), fait: true, cout: 12.5 })
    expect((await modifier(id, { cout: 18.75, vu: { cout: 12.5 } }))[0]).toBe(200)
    expect(await modifier(id, { tempsHeures: 1.75, vu: { tempsHeures: null } })).toMatchObject([200, { cout: 18.75, tempsHeures: 1.75 }])
    expect(await depenses()).toEqual([18.75])

    const [statut, refus] = await modifier(id, { cout: 10, vu: { cout: 12.5 } })
    expect([statut, refus.code, refus.actuel]).toEqual([409, 'FICHE_CHANGEE', { cout: 18.75 }])
    expect(await depenses()).toEqual([18.75])
    // Rejoué après une coupure, le même envoi passe ; enregistré de nouveau en connaissance de cause, aussi.
    expect((await modifier(id, { cout: 18.75, vu: { cout: 12.5 } }))[0]).toBe(200)
    expect((await modifier(id, { cout: 10, vu: refus.actuel }))[0]).toBe(200)
    expect(await depenses()).toEqual([10])
  })

  it('replanifier au bureau un travail noté fait au téléphone ne le redate pas', async () => {
    const id = await prevoir(jour(-5))
    expect((await modifier(id, { fait: true, date: jour(-1) }))[0]).toBe(200)
    for (const cible of [jour(3), jour(-2)]) {
      const corps = { date: cible, datePrevue: cible }
      const [statut, refus] = await modifier(id, { ...corps, vu: { date: jour(-5), datePrevue: jour(-5), fait: false } })
      expect([statut, refus.code, refus.actuel]).toEqual([409, 'FICHE_CHANGEE', { fait: true }])
      expect(refus.error).toMatch(/a été noté fait le/)
    }
    expect(await db.operationArbre.findUniqueOrThrow({ where: { id } })).toMatchObject({ fait: true, date: new Date(`${jour(-1)}T00:00:00Z`) })
    // Relu, le travail fait se redate en connaissance de cause.
    expect((await modifier(id, { date: jour(-2), vu: { date: jour(-1), fait: true } }))[0]).toBe(200)
  })

  it('QA-188 : une greffe cochée après l’arrachage est refusée, sans charge ; faite avant, elle se note', async () => {
    const id = await prevoir(), autre = await prevoir()
    expect((await retirer(jour(-1)))[0]).toBe(200)
    const [statut, refus] = await modifier(id, { fait: true, date: jour() })
    expect([statut, refus.champ, refus.dernierJour]).toEqual([409, 'date', jour(-1)])
    expect(refus.error).toMatch(/« Poirier fictif » a été retiré le/)
    expect(refus.motif).toMatch(/^« Poirier fictif » a été retiré le \d\d\/\d\d\/\d{4}\.$/)
    const [enMasse, motif] = await lire(await OPERER_EN_MASSE(req('POST', { ids: [id, autre], action: 'fait', jour: jour() })))
    expect([enMasse, motif.error]).toEqual([409, refus.error])
    expect(await depenses()).toEqual([])
    expect((await lire(await TRAVAUX(req('GET'))))[1]).toEqual([])

    expect((await modifier(id, { fait: true, date: jour(-1) }))[0]).toBe(200)
    expect(await depenses()).toEqual([8.75])
    // Redatée ensuite après le retrait : refusé. Son coût, lui, se corrige toujours.
    expect((await modifier(id, { date: jour(), vu: { date: jour(-1) } }))[0]).toBe(409)
    expect((await modifier(id, { cout: 9, vu: { cout: 8.75 } }))[0]).toBe(200)
    expect((await modifier(id, { fait: false, date: jour() }))[0]).toBe(200)
    expect(await depenses()).toEqual([])
  })

  it('noté mort sans date, l’arbre n’a plus de programme ; daté, ce qui précède se note', async () => {
    const id = await prevoir()
    expect((await retirer(null))[0]).toBe(200)
    expect((await modifier(id, { fait: true, date: jour(-3) }))[1].error).toMatch(/est classé mort/)
    expect((await noter({ date: jour(), datePrevue: jour(), fait: false }))[0]).toBe(409)
    expect((await retirer(jour(-2)))[0]).toBe(200)
    expect((await modifier(id, { fait: true, date: jour(-3) }))[0]).toBe(200)
  })

  it('les autres saisies suivent la même règle : travail neuf, observation, greffe redatée', async () => {
    const [cree, greffe] = await lire(await GREFFER(req('POST', { arbreId, date: jour(-3), varieteGreffon: 'Conférence' })))
    expect(cree, JSON.stringify(greffe)).toBe(201)
    expect((await retirer(jour(-2)))[0]).toBe(200)
    expect((await noter({ type: 'autre', date: jour(), fait: true }))[0]).toBe(409)
    expect((await noter({ type: 'autre', date: jour(-2), fait: true }))[0]).toBe(201)
    const observer = async (le: string) => (await lire(await OBSERVER(req('POST', { arbreId, type: 'maladie', date: le, description: 'Chancre' }))))[0]
    expect([await observer(jour()), await observer(jour(-2))]).toEqual([409, 201])
    const redater = async (le: string) => (await lire(await MODIFIER_GREFFE(req('PATCH', { date: le }), params(greffe.id))))[0]
    expect([await redater(jour(-1)), await redater(jour(-4))]).toEqual([409, 200])
  })

  it('dans l’autre sens, un retrait ne se date pas avant un travail fait ou une observation', async () => {
    const [, { id }] = await noter({ date: jour(-1), fait: true })
    const [statut, refus] = await retirer(jour(-2))
    expect([statut, refus.champ]).toEqual([409, 'dateSuppression'])
    expect(refus.error).toMatch(/a un travail fait le .* \(greffe\)/)
    await db.operationArbre.delete({ where: { id } })
    await db.observationSante.create({ data: { userId: auth.id, arbreId, type: 'maladie', date: new Date(`${jour(-1)}T00:00:00Z`) } })
    expect((await retirer(jour(-2)))[1].error).toMatch(/a une observation du/)
    // Un travail seulement prévu ne retient pas l'arbre.
    await prevoir(jour(5))
    expect((await retirer(jour(-1)))[0]).toBe(200)
  })
})
