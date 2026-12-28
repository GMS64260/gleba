/**
 * PATCH /api/elevage/saillies — la campagne de lutte se revalide comme au POST.
 *
 * Audit 2026-10-19 : le POST vérifiait que `campagneId` appartient au compte,
 * le PATCH l'écrivait tel quel et rattachait la saillie à la campagne d'un
 * autre compte (dont les statistiques de réussite étaient alors faussées).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  saillieFindFirst: vi.fn(),
  saillieUpdate: vi.fn(),
  campagneFindFirst: vi.fn(),
  animalFindFirst: vi.fn(),
  duree: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/reproduction', () => ({
  dateMiseBasAttendue: (date: Date, jours: number) => new Date(date.getTime() + jours * 86_400_000),
  dateTarissementPrevue: vi.fn(),
  estVolaille: (e: { type?: string }) => e.type === 'volaille',
  detecterConsanguinite: vi.fn(),
  dureeGestationEspece: mocks.duree,
}))
vi.mock('@/lib/prisma', () => ({
  default: {
    saillie: { findFirst: mocks.saillieFindFirst, update: mocks.saillieUpdate },
    campagneReproduction: { findFirst: mocks.campagneFindFirst },
    animal: { findFirst: mocks.animalFindFirst },
  },
}))

import { PATCH, POST } from './route'

const patch = (body: object) => PATCH(new NextRequest('http://localhost/api/elevage/saillies', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
  mocks.saillieFindFirst.mockResolvedValue({
    id: 's1',
    statut: 'En attente',
    miseBas: null,
    femelle: { especeAnimale: { id: 'chevre' } },
  })
  mocks.saillieUpdate.mockImplementation(async ({ data }: { data: object }) => ({ id: 's1', ...data }))
})

// Fiche du 2026-12-27 : saillie du 17/04 redatée au 15/10 alors que la mise-bas datait du 14/09.
describe('PATCH /api/elevage/saillies — date et suites', () => {
  const saillie = (plus: object) => mocks.saillieFindFirst.mockResolvedValue({
    id: 's1', statut: 'Mise-bas réalisée', date: new Date('2026-04-17'), miseBas: null, confirmationGestation: null, femelle: { especeAnimale: { id: 'chevre' } }, ...plus,
  })
  it('refuse une date postérieure à la mise-bas rattachée', async () => {
    saillie({ miseBas: { id: 4, date: new Date('2026-09-14') } })
    const res = await patch({ id: 's1', date: '2026-10-15' })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ champ: 'date', error: expect.stringContaining('14/09/2026') })
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
    expect((await patch({ id: 's1', date: '2026-04-20' })).status).toBe(200)
  })
  it('refuse une date postérieure à la gestation constatée, et laisse corriger le reste d’une fiche ancienne', async () => {
    saillie({ statut: 'Gestante', confirmationGestation: new Date('2026-05-21') })
    expect((await patch({ id: 's1', date: '2026-06-01' })).status).toBe(422)
    saillie({ date: new Date('2026-10-15'), miseBas: { id: 4, date: new Date('2026-09-14') } })
    expect((await patch({ id: 's1', date: '2026-10-15', notes: 'IA' })).status).toBe(200)
  })
})

describe('PATCH /api/elevage/saillies — campagneId', () => {
  it('refuse la campagne d’un autre compte, nomme le champ et n’écrit rien', async () => {
    mocks.campagneFindFirst.mockResolvedValue(null)

    const res = await patch({ id: 's1', campagneId: 'campagne-autre-compte' })

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Campagne introuvable', champ: 'campagneId' })
    expect(mocks.campagneFindFirst).toHaveBeenCalledWith({
      where: { id: 'campagne-autre-compte', userId: 'user-1' },
      select: { id: true, especeAnimaleId: true },
    })
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
  })

  it('rattache à une campagne du compte', async () => {
    mocks.campagneFindFirst.mockResolvedValue({ id: 'campagne-1' })

    const res = await patch({ id: 's1', campagneId: 'campagne-1' })

    expect(res.status).toBe(200)
    expect(mocks.saillieUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ campagneId: 'campagne-1' }),
    }))
  })

  it('détacher la campagne (null) ne demande aucune vérification', async () => {
    const res = await patch({ id: 's1', campagneId: null })

    expect(res.status).toBe(200)
    expect(mocks.campagneFindFirst).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/elevage/saillies — date et naissance des reproducteurs (D347)', () => {
  const existante = (plus: object = {}) => ({
    id: 's1',
    statut: 'En attente',
    date: new Date('2026-06-10T00:00:00.000Z'),
    miseBas: null,
    femelle: { especeAnimale: { id: 'chevre' }, dateNaissance: new Date('2026-03-01T00:00:00.000Z') },
    male: { dateNaissance: new Date('2018-03-01T00:00:00.000Z') },
    ...plus,
  })

  it('refuse une date antérieure à la naissance de la femelle et n’écrit rien', async () => {
    mocks.saillieFindFirst.mockResolvedValue(existante())

    const res = await patch({ id: 's1', date: '2026-02-28' })

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({
      error: "Saillie du 28/02/2026 : la femelle est née le 01/03/2026. Corrigez l'une des deux dates.",
      champ: 'date',
    })
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
  })

  it('refuse une date antérieure à la naissance du mâle', async () => {
    mocks.saillieFindFirst.mockResolvedValue(existante({
      femelle: { especeAnimale: { id: 'chevre' }, dateNaissance: new Date('2015-03-01T00:00:00.000Z') },
    }))

    const res = await patch({ id: 's1', date: '2017-05-01' })

    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain('le mâle est né le 01/03/2018')
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
  })

  it('laisse modifier les notes d’une saillie ancienne déjà incohérente, date renvoyée inchangée', async () => {
    mocks.saillieFindFirst.mockResolvedValue(existante({ date: new Date('2026-02-28T00:00:00.000Z') }))

    const res = await patch({ id: 's1', date: '2026-02-28', notes: 'Relue' })

    expect(res.status).toBe(200)
    expect(mocks.saillieUpdate).toHaveBeenCalled()
  })
})

// Le formulaire proposait déjà la femelle, le mâle et le type : la modification
// répondait « enregistré » sans les écrire.
describe('PATCH /api/elevage/saillies : femelle ou mâle corrigé', () => {
  const espece = (id: string) => ({ id, nom: id, categorie: 'mammifere' })
  const existante = (plus: object = {}) => ({
    id: 's1', statut: 'En attente', date: new Date('2026-06-10T00:00:00.000Z'), miseBas: null, campagneId: null,
    femelleId: 1, maleId: 2,
    femelle: { especeAnimaleId: 'chevre', especeAnimale: espece('chevre'), dateNaissance: null },
    male: { dateNaissance: null },
    ...plus,
  })
  const ecrit = () => mocks.saillieUpdate.mock.calls[0][0].data

  beforeEach(() => {
    mocks.saillieFindFirst.mockResolvedValue(existante())
    mocks.duree.mockImplementation((e: { id: string }) => (e.id === 'chevre' ? 150 : e.id === 'jument' ? 340 : null))
  })

  it('écrit la femelle et recalcule la mise-bas attendue avec la durée de son espèce', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, sexe: 'femelle', especeAnimaleId: 'jument', especeAnimale: espece('jument'), dateNaissance: null })
    const res = await patch({ id: 's1', femelleId: 7, type: 'IA' })
    expect(res.status).toBe(200)
    expect(ecrit()).toMatchObject({ femelleId: 7, type: 'IA', dateMiseBasAttendue: new Date('2027-05-16T00:00:00.000Z') })
  })

  it('refuse un mâle à la place de la femelle, un animal d’un autre compte et une espèce sans durée', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, sexe: 'male', especeAnimale: espece('chevre') })
    expect((await patch({ id: 's1', femelleId: 7 })).status).toBe(400)
    mocks.animalFindFirst.mockResolvedValue(null)
    expect(await (await patch({ id: 's1', maleId: 9 })).json()).toEqual({ error: 'Mâle introuvable', champ: 'maleId' })
    expect(mocks.animalFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 9, userId: 'user-1' } }))
    mocks.animalFindFirst.mockResolvedValue({ id: 7, sexe: 'femelle', especeAnimaleId: 'lama', especeAnimale: espece('lama') })
    expect((await patch({ id: 's1', femelleId: 7 })).status).toBe(400)
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
  })

  it('refuse un mâle d’une autre espèce, à la création comme à la correction', async () => {
    const refus = { error: "Ce mâle n'est pas de la même espèce que la femelle : choisissez-en un autre.", champ: 'maleId' }
    const bete = (id: number, sexe: string, id_espece: string) => ({ id, sexe, especeAnimaleId: id_espece, especeAnimale: espece(id_espece), dateNaissance: null })
    mocks.animalFindFirst.mockImplementation(async ({ where }: { where: { id: number } }) => (where.id === 9 ? bete(9, 'male', 'chien') : bete(where.id, 'femelle', 'chat')))
    const creation = await POST(new NextRequest('http://localhost/api/elevage/saillies', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: '2026-12-26', femelleId: 7, maleId: 9, type: 'Monte naturelle' }),
    }))
    expect([creation.status, await creation.json()]).toEqual([422, refus])
    // La chèvre du dossier garde son bouc : seul le nouveau mâle est jugé.
    const correction = await patch({ id: 's1', maleId: 9 })
    expect([correction.status, await correction.json()]).toEqual([422, refus])
    expect(mocks.saillieUpdate).not.toHaveBeenCalled()
  })

  it('ne change pas la femelle d’une saillie dont la mise-bas est enregistrée', async () => {
    mocks.saillieFindFirst.mockResolvedValue(existante({ miseBas: { id: 'mb' } }))
    mocks.animalFindFirst.mockResolvedValue({ id: 7, sexe: 'femelle', especeAnimale: espece('chevre') })
    const res = await patch({ id: 's1', femelleId: 7 })
    expect(res.status).toBe(409)
    expect((await res.json()).champ).toBe('femelleId')
  })

  it('une fiche ancienne dont la femelle est partie garde ses notes corrigeables', async () => {
    const res = await patch({ id: 's1', femelleId: 1, maleId: 2, notes: 'Relue' })
    expect(res.status).toBe(200)
    expect(mocks.animalFindFirst).not.toHaveBeenCalled()
  })
})
