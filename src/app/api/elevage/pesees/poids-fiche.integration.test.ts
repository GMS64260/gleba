/**
 * Poids saisi sur la fiche et historique de pesées (FB-PGZ8LN), par les routes
 * sur PostgreSQL. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { PATCH as modifierAnimal } from '@/app/api/elevage/animaux/route'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { DELETE, POST } from './route'

const URL_PESEES = 'http://localhost/api/elevage/pesees'
let userId = ''
let especeAnimaleId = ''

async function animal(poidsActuel: number | null = null) {
  return (await prisma.animal.create({ data: { userId, especeAnimaleId, nom: 'Plume', poidsActuel } })).id
}
async function peser(animalId: number, date: string, poidsKg: number): Promise<string> {
  const r = await POST(new NextRequest(URL_PESEES, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ animalId, date, poidsKg }),
  }))
  expect(r.status).toBe(201)
  return (await r.json()).data.id
}
async function retirer(id: string) {
  expect((await DELETE(new NextRequest(`${URL_PESEES}?id=${id}`, { method: 'DELETE' }))).status).toBe(200)
}
async function saisir(id: number, poidsActuel: number) {
  const r = await modifierAnimal(new NextRequest('http://localhost/api/elevage/animaux', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, poidsActuel }),
  }))
  expect(r.status).toBe(200)
}
const poids = async (id: number) => (await prisma.animal.findUniqueOrThrow({ where: { id } })).poidsActuel

describe.skipIf(!BASE_JETABLE)('poids de la fiche et pesées', () => {
  beforeAll(async () => {
    userId = await creerFerme()
    especeAnimaleId = (await prisma.especeAnimale.create({ data: { id: `oiseau_${randomUUID().slice(0, 8)}`, nom: 'Calopsitte', type: 'volaille', production: 'compagnie' } })).id
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('retirer une ancienne pesée garde le poids saisi ensuite sur la fiche', async () => {
    const id = await animal()
    const pesee = await peser(id, '2026-12-24', 0.095)
    expect(await poids(id)).toBe(0.095)
    await saisir(id, 0.102)
    await retirer(pesee)
    expect(await poids(id)).toBe(0.102)
  })

  it.each([0.092, 0.095])('retirer la première pesée rend le poids de départ (%s kg)', async (depart) => {
    const id = await animal(depart)
    const pesee = await peser(id, '2026-12-24', 0.095)
    expect(await poids(id)).toBe(0.095)
    await retirer(pesee)
    expect(await poids(id)).toBe(depart)
  })

  it('le retrait de la dernière revient à la précédente, puis à une fiche sans poids', async () => {
    const id = await animal()
    const premiere = await peser(id, '2026-11-01', 10)
    const seconde = await peser(id, '2026-12-01', 12)
    await retirer(seconde)
    expect(await poids(id)).toBe(10)
    await retirer(premiere)
    expect(await poids(id)).toBeNull()
  })

  it('un poids saisi entre deux pesées revient, même si la première est retirée avant', async () => {
    const id = await animal(9)
    const premiere = await peser(id, '2026-11-01', 10)
    const seconde = await peser(id, '2026-12-01', 12)
    await retirer(premiere)
    expect(await poids(id)).toBe(12)
    await retirer(seconde)
    expect(await poids(id)).toBe(9)

    const autre = await animal()
    await peser(autre, '2026-11-01', 10)
    await saisir(autre, 11)
    await retirer(await peser(autre, '2026-12-01', 12))
    expect(await poids(autre)).toBe(11)
  })

  it('une pesée ajoutée avant une autre reprend le poids de fiche que celle-ci retenait', async () => {
    const id = await animal(9)
    const seconde = await peser(id, '2026-12-01', 12)
    const premiere = await peser(id, '2026-11-01', 10)
    await retirer(seconde)
    expect(await poids(id)).toBe(10)
    await retirer(premiere)
    expect(await poids(id)).toBe(9)
  })

  it('une pesée ancienne ajoutée après coup ne change pas le poids courant', async () => {
    const id = await animal()
    await peser(id, '2026-12-01', 12)
    await saisir(id, 12.5)
    const ancienne = await peser(id, '2026-10-01', 8)
    expect(await poids(id)).toBe(12.5)
    await retirer(ancienne)
    expect(await poids(id)).toBe(12.5)
  })
})
