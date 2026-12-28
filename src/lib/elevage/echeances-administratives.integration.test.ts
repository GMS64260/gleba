/** Suivi des échéances administratives, par la route. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`). */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, name: 'Personne de test' } } }) }))
vi.mock('./justificatif-fichier.server', async (importer) => ({ ...(await importer<typeof import('./justificatif-fichier.server')>()), verifierFichierJustificatif: async () => ({ tailleOctets: 12, empreinteSha256: 'a'.repeat(64) }) }))

import db from '@/lib/prisma'
import { PATCH } from '@/app/api/elevage/administration/echeances/[id]/route'
import { chargerEcheancesAdministratives } from './echeances-administratives.server'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const geste = async (id: string, corps: object, statut = 200) => {
  const res = await PATCH(new NextRequest(`http://localhost/api/elevage/administration/echeances/${id}`, { method: 'PATCH', body: JSON.stringify({ date: '2026-12-20', ...corps }) }), { params: Promise.resolve({ id }) })
  const lu = await res.json()
  expect(res.status, JSON.stringify(lu)).toBe(statut)
  return lu
}
const FICHIER = `/api/upload/justificatif/${randomUUID()}.pdf`

describe.skipIf(!active)('échéance administrative', () => {
  let id = ''
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid`, emailVerified: true } })
    id = (await db.echeanceAdministrativeElevage.create({ data: { userId: auth.id, libelle: 'Déclaration PAC', categorie: 'PAC', dateEcheance: new Date('2026-05-15'), annuelle: true } })).id
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }) })

  it('rouverte puis refaite, elle garde sa suite et refuse d’en changer la date en silence', async () => {
    await geste(id, { geste: 'faite', suivante: '2027-05-15' })
    await geste(id, { geste: 'rouverte', motif: 'Dossier incomplet' })
    expect((await geste(id, { geste: 'faite', suivante: '2027-06-15' }, 409)).error).toContain('15 mai 2027')
    await geste(id, { geste: 'faite' })
    const lues = await chargerEcheancesAdministratives(auth.id)
    expect(lues.map((e) => [e.statut, e.dateEcheance.toISOString().slice(0, 10)])).toEqual([['fait', '2026-05-15'], ['a_faire', '2027-05-15']])
  })

  it('le justificatif reçu ensuite se joint sans rouvrir la démarche', async () => {
    await geste(id, { geste: 'annulee', motif: 'Aide arrêtée' })
    await geste(id, { geste: 'piece', fichierUrl: FICHIER, nomFichier: 'recepisse.pdf' })
    const [e] = await chargerEcheancesAdministratives(auth.id)
    expect(e).toMatchObject({ statut: 'annule', evenements: [{ type: 'piece', nomFichier: 'recepisse.pdf' }, { type: 'annulee' }] })
    expect(e.clotureLe?.toISOString().slice(0, 10)).toBe('2026-12-20')
  })
})
