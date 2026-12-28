/** Suivi d'une échéance administrative, par les routes de l'écran. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test', estProprietaireExploitation: true, peutEcrireExploitation: true } } }) }))
vi.mock('@/lib/elevage/justificatif-fichier.server', async (originale) => {
  const vraie = await originale<typeof import('@/lib/elevage/justificatif-fichier.server')>()
  return { ...vraie, verifierFichierJustificatif: async (_: string, url: string) => { if (url.includes('0000-4000')) return { tailleOctets: 12, empreinteSha256: 'ab' }; throw new vraie.ErreurFichierJustificatif('Le fichier téléversé est introuvable pour ce compte') } }
})

import db from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { chargerAgendaElevage } from '@/lib/elevage/agenda.server'
import { GET, PATCH as ANCIEN, POST } from './route'
import { PATCH } from './echeances/[id]/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE') }
const req = (method: string, corps?: object) => new NextRequest('http://localhost/api/elevage/administration', { method, headers: { 'content-type': 'application/json' }, ...(corps && { body: JSON.stringify(corps) }) })
const lire = async (res: Response, statut: number) => { const corps = await res.json(); expect(res.status, JSON.stringify(corps)).toBe(statut); return corps }
const compte = async () => { const id = randomUUID(); comptes.push(id); await db.user.create({ data: { id, email: `${id}@example.invalid`, emailVerified: true } }); return id }
const creer = (plus: object = {}) => POST(req('POST', { entity: 'echeance', libelle: 'Déclaration PAC', categorie: 'PAC', dateEcheance: jour(5), responsable: 'Équipe élevage', annuelle: true, ...plus })).then((r) => lire(r, 201)).then((c) => c.data as { id: string; version: number })
const traiter = (id: string, corps: object, statut = 200) => PATCH(req('PATCH', { date: jour(), ...corps }), { params: Promise.resolve({ id }) }).then((r) => lire(r, statut))
const liste = async () => (await lire(await GET(), 200)).data.echeances
const rappels = async () => (await chargerAgendaElevage(auth.id)).echeances.filter((e) => e.kind === 'administratif')
const PIECE = '/api/upload/justificatif/00000000-0000-4000-8000-000000000001.pdf'

describe.skipIf(!active)('échéance administrative', () => {
  beforeEach(async () => { auth.id = await compte() })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }) })

  it('faite avec sa pièce : le rappel s’en va, l’histoire reste, l’an prochain est noté une seule fois', async () => {
    const e = await creer()
    expect(await rappels()).toMatchObject([{ detail: expect.stringContaining('Équipe élevage'), action: { href: `/elevage/economie#echeance-${e.id}` }, administrative: { id: e.id, dateEcheance: jour(5), annuelle: true } }])
    await traiter(e.id, { geste: 'faite', date: jour(-1), motif: 'Envoyée en ligne', fichierUrl: PIECE, nomFichier: 'accuse.pdf', suivante: jour(370), versionLue: e.version })
    expect(await rappels()).toEqual([])
    const [faite, suite] = await liste()
    expect(faite).toMatchObject({ statut: 'fait', clotureLe: `${jour(-1)}T00:00:00.000Z`, suivante: { id: suite.id }, evenements: [{ type: 'faite', motif: 'Envoyée en ligne', fichierUrl: PIECE, nomFichier: 'accuse.pdf', auteur: 'Personne de test' }] })
    expect(suite).toMatchObject({ statut: 'a_faire', libelle: 'Déclaration PAC', responsable: 'Équipe élevage', annuelle: true, dateEcheance: `${jour(370)}T00:00:00.000Z` })
    // Rouverte puis refaite : la suite n'est pas doublée.
    await traiter(e.id, { geste: 'faite' }, 409)
    await traiter(e.id, { geste: 'rouverte', motif: 'Pièce refusée' })
    expect(await rappels()).toHaveLength(1)
    expect((await traiter(e.id, { geste: 'faite', suivante: jour(371) }, 409)).error).toContain('déjà notée')
    await traiter(e.id, { geste: 'faite', suivante: jour(370) })
    const fin = await liste()
    expect(fin).toHaveLength(2)
    expect(fin[0].evenements.map((v: { type: string }) => v.type)).toEqual(['faite', 'rouverte', 'faite'])
  })

  it('reportée, elle garde son ancienne date ; annulée, elle sort des rappels', async () => {
    const e = await creer()
    await traiter(e.id, { geste: 'reportee', nouvelleDate: jour(5), motif: 'Erreur' }, 400)
    await traiter(e.id, { geste: 'reportee', nouvelleDate: jour(12), motif: 'Délai accordé' })
    expect(await rappels()).toMatchObject([{ joursRestants: 12 }])
    await traiter(e.id, { geste: 'annulee', motif: 'Plus concernés' })
    expect(await rappels()).toEqual([])
    expect((await liste())[0]).toMatchObject({ statut: 'annule', evenements: [{ type: 'annulee' }, { type: 'reportee', ancienneDate: `${jour(5)}T00:00:00.000Z`, nouvelleDate: `${jour(12)}T00:00:00.000Z` }] })
  })

  it('refuse une date future, une pièce absente, une fiche changée ailleurs et la ferme d’un autre', async () => {
    const e = await creer()
    expect((await traiter(e.id, { geste: 'faite', date: jour(3) }, 400)).error).toContain('futur')
    await traiter(e.id, { geste: 'faite', fichierUrl: PIECE.replace('0000-4000', '0001-4000') }, 409)
    await traiter(e.id, { geste: 'faite', suivante: jour(2) }, 400)
    await traiter(e.id, { geste: 'modifier', libelle: 'Télédéclaration PAC', categorie: 'PAC', responsable: '', versionLue: 0 })
    expect((await traiter(e.id, { geste: 'faite', versionLue: 0 }, 409)).error).toContain('modifiée depuis')
    auth.id = await compte()
    await traiter(e.id, { geste: 'faite' }, 404)
    auth.id = comptes.at(-2)!
    expect((await liste())[0]).toMatchObject({ libelle: 'Télédéclaration PAC', responsable: null, statut: 'a_faire', evenements: [] })
  })

  it('l’ancien appel sans date reste accepté, et une sauvegarde ramène l’histoire et la suite', async () => {
    const e = await creer()
    await lire(await ANCIEN(req('PATCH', { entity: 'echeance', id: e.id, statut: 'fait' })), 200)
    await lire(await ANCIEN(req('PATCH', { entity: 'echeance', id: e.id, statut: 'fait' })), 409)
    await lire(await ANCIEN(req('PATCH', { entity: 'echeance', id: e.id, statut: 'a_faire' })), 200)
    await traiter(e.id, { geste: 'annulee', motif: 'Fermeture', suivante: jour(400) })
    const sauvegarde = await exportAccount(auth.id)
    // Reprise sur une autre instance : l'original n'y est pas.
    await db.user.delete({ where: { id: auth.id } })
    auth.id = await compte()
    await importAccount(auth.id, sauvegarde)
    const [close, suite] = await liste()
    expect(close).toMatchObject({ statut: 'annule', suivante: { id: suite.id } })
    expect(close.evenements).toHaveLength(3)
  })
})
