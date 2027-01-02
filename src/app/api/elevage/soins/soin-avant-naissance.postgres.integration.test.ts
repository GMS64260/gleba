/**
 * Un soin ne se date pas d'avant la naissance connue de l'animal (fiche du 2027-01-02) : une identification faite la
 * veille de sa naissance entrait au carnet et au registre d'élevage imprimé. Par les routes des écrans, sur PostgreSQL.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { mettreAJourProtocoleSoin } from '@/lib/elevage/injections-protocole'
import { PATCH as corrigerAnimal } from '../animaux/route'
import { PUT as corrigerFiche } from '../animaux/[id]/route'
import { POST as reporter } from '../../soins/bulk-report/route'
import { PATCH as daterInjection } from './[id]/injections/route'
import { PATCH as modifier, POST as creer } from './route'

const iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const fr = (jour: string) => jour.split('-').reverse().join('/')
const env = async (route: unknown, methode: string, corps: object, statut: number, id?: number) => {
  const requete = new NextRequest('http://localhost/api/x', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
  const r = await (route as (r: NextRequest, c?: unknown) => Promise<Response>)(requete, { params: Promise.resolve({ id: String(id) }) })
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBe(statut)
  return json
}

describe.skipIf(!BASE_JETABLE)('soin et naissance de l’animal', () => {
  afterAll(async () => { await prisma.$disconnect() })

  /** Née il y a cinq jours ; une autre, née il y a deux mois ; un lot, sans date de naissance. */
  async function ferme() {
    const userId = await creerFerme('franchise-293b')
    const animal = (nom: string, jours: number | null) => prisma.animal.create({ data: { userId, nom, especeAnimaleId: 'poule_pondeuse', sexe: 'femelle', dateNaissance: jours === null ? null : new Date(`${iso(jours)}T00:00:00Z`), dateArrivee: jours === null ? null : new Date(`${iso(jours)}T00:00:00Z`) } })
    const [jeune, ainee, inconnue] = [await animal('Agnelle', -5), await animal('Aînée', -60), await animal('Inconnue', null)]
    const soin = (corps: object, statut = 201) => env(creer, 'POST', { type: 'Identification', date: iso(-5), fait: true, ...corps }, statut)
    const lu = (id: number) => prisma.soinAnimal.findUniqueOrThrow({ where: { id }, select: { date: true, datePrevue: true, fait: true, animalId: true, version: true } })
    return { userId, jeune, ainee, inconnue, soin, lu }
  }

  it('à la saisie : refusé la veille, accepté le jour même, fait, prévu ou en rappel', async () => {
    const f = await ferme()
    for (const corps of [{ date: iso(-6) }, { date: iso(-6), fait: false }]) {
      expect(await f.soin({ animalId: f.jeune.id, ...corps }, 422)).toMatchObject({ champ: 'date', code: 'AVANT_NAISSANCE', error: `Soin du ${fr(iso(-6))} : l'animal est né le ${fr(iso(-5))}. Choisissez une date à partir du ${fr(iso(-5))}, ou corrigez sa date de naissance.` })
    }
    expect(await f.soin({ animalId: f.jeune.id, datePrevue: iso(-7) }, 422)).toMatchObject({ champ: 'datePrevue' })
    expect(await prisma.soinAnimal.count({ where: { userId: f.userId } })).toBe(0)
    await f.soin({ animalId: f.jeune.id })
    await f.soin({ animalId: f.inconnue.id, date: iso(-400) })
  })

  it('à la correction : date, animal, passage à « fait », injection et report en arrière', async () => {
    const f = await ferme()
    const { data: { id } } = await f.soin({ animalId: f.jeune.id })
    const avant = await f.lu(id)
    expect(await env(modifier, 'PATCH', { id, date: iso(-6) }, 422)).toMatchObject({ champ: 'date' })
    const { data: ancien } = await f.soin({ animalId: f.ainee.id, date: iso(-30) })
    expect(await env(modifier, 'PATCH', { id: ancien.id, animalId: f.jeune.id, lotId: null }, 422)).toMatchObject({ champ: 'date' })
    expect((await mettreAJourProtocoleSoin(f.userId, id, { date: iso(-6) }))).toMatchObject({ ok: false, status: 422 })
    expect(await f.lu(id)).toEqual(avant)

    const { data: prevu } = await f.soin({ animalId: f.jeune.id, type: 'Vermifuge', date: iso(0), datePrevue: iso(0), fait: false, nbInjections: 2, intervalleInjectionsHeures: 24, tempsAttenteViandeJ: 0, tempsAttenteOeufsJ: 0 })
    const [premiere] = await prisma.injectionSoin.findMany({ where: { soinId: prevu.id }, orderBy: { numero: 'asc' } })
    expect((await env(daterInjection, 'PATCH', { injectionId: premiere.id, statut: 'realisee', dateRealisee: `${iso(-6)}T08:00:00.000Z` }, 422, prevu.id)).error).toMatch(/^Injection du /)
    expect((await env(reporter, 'POST', { ids: [id, prevu.id], days: -9 }, 422)).error).toMatch(/Aucun soin n’a été reporté\.$/)
    expect((await f.lu(prevu.id)).datePrevue!.toISOString().slice(0, 10)).toBe(iso(0))
    await env(reporter, 'POST', { ids: [prevu.id], days: -5 }, 200)

    // Fiche déjà incohérente avant la règle : ses notes se corrigent encore, sa date aussi, dans le bon sens.
    await prisma.soinAnimal.update({ where: { id }, data: { date: new Date(`${iso(-8)}T00:00:00Z`) } })
    await env(modifier, 'PATCH', { id, notes: 'Boucle verte', date: iso(-8), fait: true }, 200)
    await env(modifier, 'PATCH', { id, date: iso(-4) }, 200)
  })

  it('la naissance ne se corrige pas après un soin donné ; un soin encore à faire ne l’empêche pas', async () => {
    const f = await ferme()
    await f.soin({ animalId: f.jeune.id })
    for (const corriger of [
      (jour: string, statut: number) => env(corrigerAnimal, 'PATCH', { id: f.jeune.id, dateNaissance: jour, dateArrivee: jour }, statut),
      (jour: string, statut: number) => env(corrigerFiche, 'PUT', { nom: 'Agnelle', especeAnimaleId: 'poule_pondeuse', dateNaissance: jour, dateArrivee: jour }, statut, f.jeune.id),
    ]) {
      expect(await corriger(iso(-3), 422)).toMatchObject({ champ: 'dateNaissance', error: expect.stringContaining(`Un soin est noté fait le ${fr(iso(-5))} sur cet animal`) })
      expect((await prisma.animal.findUniqueOrThrow({ where: { id: f.jeune.id } })).dateNaissance!.toISOString().slice(0, 10)).toBe(iso(-5))
    }
    await env(corrigerAnimal, 'PATCH', { id: f.jeune.id, dateNaissance: iso(-6) }, 200)
    await f.soin({ animalId: f.ainee.id, date: iso(-50), fait: false })
    await env(corrigerAnimal, 'PATCH', { id: f.ainee.id, dateNaissance: iso(-40), dateArrivee: iso(-40) }, 200)
  })
})
