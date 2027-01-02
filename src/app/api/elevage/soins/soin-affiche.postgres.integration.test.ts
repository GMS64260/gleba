/**
 * La validation d'un soin vaut pour le soin affiché (fiche du 2027-01-02) : un contrôle montré sur la Combe, passé aux
 * Aulnes sur un autre poste, était enregistré fait sur les Aulnes. Par les listes et les routes des écrans, sur PostgreSQL.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { chargerAgendaElevage } from '@/lib/elevage/agenda.server'
import { POST as reporter } from '../../soins/bulk-report/route'
import { GET as lireTaches } from '../taches/route'
import { PATCH as daterInjection } from './[id]/injections/route'
import { GET as lireSoins, PATCH as modifier, POST as creer } from './route'

const iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const env = (route: unknown, methode: string, corps?: object, adresse = 'x') =>
  (route as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${adresse}`, { method: methode, ...(corps && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }) }))
async function lire(r: Response, statut: number) {
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBe(statut)
  return json
}

describe.skipIf(!BASE_JETABLE)('validation du soin affiché', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = await creerFerme('franchise-293b')
    const [combe, aulnes] = await Promise.all(['Combe', 'Aulnes'].map((nom) => prisma.lotAnimaux.create({ data: { userId, nom, especeAnimaleId: 'poule_pondeuse', dateArrivee: new Date(`${iso(-30)}T00:00:00Z`), quantiteInitiale: 12, quantiteActuelle: 12 } })))
    const creerSoin = async (corps: object = {}) => (await lire(await env(creer, 'POST', { lotId: combe.id, type: 'Identification', date: iso(0), datePrevue: iso(0), fait: false, ...corps }), 201)).data as { id: number }
    const injecter = (soinId: number, corps: object) => daterInjection(new NextRequest('http://localhost/api/x', { method: 'PATCH', body: JSON.stringify(corps) }), { params: Promise.resolve({ id: String(soinId) }) })
    const agenda = async (soinId: number) => (await chargerAgendaElevage(userId, { horizonJours: 30 })).echeances.filter((e) => e.action?.soinId === soinId)
    const taches = async (soinId: number) => ((await lire(await env(lireTaches, 'GET', undefined, `elevage/taches?start=${iso(-30)}&end=${iso(30)}&retards=1`), 200)).soins as Array<{ id: number; version: number; vu?: string; injectionId: string | null; statutInjection?: string }>).filter((s) => s.id === soinId)
    const etat = (id: number) => prisma.soinAnimal.findUniqueOrThrow({ where: { id }, select: { lotId: true, fait: true, version: true, datePrevue: true } })
    return { userId, combe, aulnes, creerSoin, injecter, agenda, taches, etat }
  }

  it('un soin passé à un autre lot n’est pas validé depuis l’ancienne carte, et se valide depuis la nouvelle', async () => {
    const f = await ferme()
    const { id } = await f.creerSoin()
    const [carte] = await f.agenda(id)
    expect(carte).toMatchObject({ titre: expect.stringContaining('Combe'), action: { soinId: id, version: 0 } })
    expect((await f.taches(id))[0].version).toBe(0)
    await lire(await env(modifier, 'PATCH', { id, lotId: f.aulnes.id, versionLue: 0 }), 200)
    await lire(await env(modifier, 'PATCH', { id, fait: true, date: iso(0), versionLue: carte.action!.version }), 409)
    expect(await f.etat(id)).toMatchObject({ lotId: f.aulnes.id, fait: false, version: 1 })
    const [relue] = await f.agenda(id)
    expect(relue.titre).toContain('Aulnes')
    await lire(await env(modifier, 'PATCH', { id, fait: true, date: iso(0), versionLue: relue.action!.version }), 200)
    expect(await f.etat(id)).toMatchObject({ lotId: f.aulnes.id, fait: true })
    // Second appui ou réponse perdue : le message dit ce qui est noté, au lieu d'envoyer chercher un soin sorti de la liste.
    const encore = await lire(await env(modifier, 'PATCH', { id, fait: true, date: iso(0), versionLue: relue.action!.version }), 409)
    expect(encore).toMatchObject({ code: 'SOIN_DEJA_FAIT', error: expect.stringMatching(/^Ce soin est déjà noté fait le .+, pour le lot Aulnes\./) })
    // Le formulaire renvoie toute la fiche, `fait` compris : il reçoit la version actuelle, et son second envoi passe.
    const formulaire = (versionLue: number) => env(modifier, 'PATCH', { id, type: 'Identification', lotId: f.aulnes.id, animalId: null, date: iso(0), fait: true, notes: 'Boucles vertes', versionLue })
    const refus = await lire(await formulaire(relue.action!.version!), 409)
    expect(refus).toMatchObject({ code: 'MODIFIE_AILLEURS' })
    await lire(await formulaire(refus.versionActuelle), 200)
    // Écran resté ouvert d'une version d'avant : sans version, rien n'est comparé.
    const ancien = await f.creerSoin()
    await lire(await env(modifier, 'PATCH', { id: ancien.id, fait: true, date: iso(0) }), 200)
  })

  it('une injection suit la cible et le produit affichés, mais pas les autres injections du protocole', async () => {
    const f = await ferme()
    const { id } = await f.creerSoin({ type: 'Traitement', produit: 'Produit fictif', nbInjections: 3, intervalleInjectionsHeures: 24, tempsAttenteOeufsJ: 0, tempsAttenteViandeJ: 0 })
    const lignes = (await f.taches(id)).filter((l) => l.injectionId)
    expect(lignes).toHaveLength(3)
    const fiche = (await lire(await env(lireSoins, 'GET', undefined, 'elevage/soins?annee=all&limit=10'), 200)).data.find((s: { id: number }) => s.id === id)
    expect(fiche.injections.map((i: { vu: string }) => i.vu)).toEqual(lignes.map((l) => l.vu))
    // La tournée porte la même empreinte que les autres listes et que le serveur.
    expect((await f.agenda(id)).flatMap((e) => (e.action!.injectionId ? [e.action!.vu] : []))).toEqual(lignes.map((l) => l.vu))
    const faite = (n: number, vu = lignes[n].vu) => f.injecter(id, { injectionId: lignes[n].injectionId, statut: 'realisee', dateRealisee: new Date().toISOString(), etatVu: vu })
    // « Tout fait » envoie les injections ensemble : la première ne périme pas la deuxième.
    const ensemble = await Promise.all([faite(0), faite(1)])
    expect(ensemble.map((r) => r.status)).toEqual([200, 200])
    // Déjà faite : le geste d'un écran ancien ne change pas sa date.
    expect(await lire(await faite(0), 409)).toMatchObject({ code: 'SOIN_DEJA_FAIT', error: expect.stringContaining('Cette injection est déjà notée faite le') })
    await lire(await env(modifier, 'PATCH', { id, lotId: f.aulnes.id }), 200)
    expect(await lire(await faite(2), 409)).toMatchObject({ code: 'FICHE_CHANGEE' })
    const reste = (await f.taches(id)).filter((l) => l.statutInjection === 'a_faire')
    expect(reste.map((l) => l.injectionId)).toEqual([lignes[2].injectionId])
    await lire(await faite(2, reste[0].vu), 200)
  })

  it('un report groupé ne décale rien si l’un des soins affichés a changé', async () => {
    const f = await ferme()
    const [a, b] = [await f.creerSoin(), await f.creerSoin()]
    const report = (versions?: Record<number, number>) => env(reporter, 'POST', { ids: [a.id, b.id], days: 7, versions })
    await lire(await env(modifier, 'PATCH', { id: b.id, datePrevue: iso(3), versionLue: 0 }), 200)
    expect((await lire(await report({ [a.id]: 0, [b.id]: 0 }), 409)).error).toContain('Un soin a été modifié')
    const jours = async () => [await f.etat(a.id), await f.etat(b.id)].map((s) => s.datePrevue!.toISOString().slice(0, 10))
    expect(await jours()).toEqual([iso(0), iso(3)])
    expect(await lire(await report({ [a.id]: 0, [b.id]: 1 }), 200)).toMatchObject({ updated: 2 })
    expect(await jours()).toEqual([iso(7), iso(10)])
    await lire(await report(), 200)
  })
})
