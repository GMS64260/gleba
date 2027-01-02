/**
 * Planches complétées depuis deux appareils (fiches du 2027-01-02) : la grille du téléphone remplaçait le sol relevé
 * au bureau, et le conseil d'irrigation gardait l'ancien abri deux minutes après un enregistrement en masse.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { irrigationCache, irrigationCacheKey } from '@/lib/irrigation-cache'
import { PUT } from './[id]/route'
import { POST } from './bulk-update/route'

const demande = (methode: string, corps: object) =>
  new NextRequest('http://localhost/api/planches/x', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
const completer = (...updates: object[]) => POST(demande('POST', { updates }))
const modifier = (id: string, corps: object) => PUT(demande('PUT', corps), { params: Promise.resolve({ id }) })
async function lire(r: Response, statut: number) {
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBe(statut)
  return json
}

describe.skipIf(!BASE_JETABLE)('planches : valeurs lues et conseil d’irrigation', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = await creerFerme('franchise-293b')
    const [a, b] = await Promise.all(['P1', 'P2'].map((nom) => prisma.planche.create({ data: { userId, nom, type: 'Plein champ', largeur: 1, longueur: 10 } })))
    const cle = irrigationCacheKey(userId, null, { nombre: 1, modifiee: null })
    const sol = async (id: string) => prisma.planche.findUniqueOrThrow({ where: { id }, select: { type: true, typeSol: true, retentionEau: true, ilot: true } })
    return { userId, a, b, sol, enMemoire: () => irrigationCache.get(cle) !== null, garder: () => irrigationCache.set(cle, { recommandations: [] }) }
  }

  it('recalcule le conseil après un enregistrement en masse', async () => {
    const { a, sol, enMemoire, garder } = await ferme()
    garder()
    expect(enMemoire()).toBe(true)
    expect(await lire(await completer({ id: a.id, type: 'Serre', lu: { type: 'Plein champ' } }), 200)).toMatchObject({ updated: 1, refused: 0 })
    expect((await sol(a.id)).type).toBe('Serre')
    expect(enMemoire()).toBe(false)
  })

  it('ne remplace pas une cellule corrigée ailleurs, et n’écrit alors rien', async () => {
    const { a, b, sol, enMemoire, garder } = await ferme()
    await lire(await completer({ id: a.id, typeSol: 'Argileux', retentionEau: 'Élevée', lu: { typeSol: null, retentionEau: null } }), 200)
    garder()
    const refus = await lire(await completer(
      { id: b.id, typeSol: 'Sableux', lu: { typeSol: null } },
      { id: a.id, typeSol: 'Sableux', retentionEau: 'Faible', ilot: 'Nord', lu: { typeSol: null, retentionEau: null, ilot: null } },
    ), 409)
    expect(refus).toMatchObject({ code: 'FICHE_CHANGEE', ecarts: [
      { id: a.id, nom: 'P1', champ: 'typeSol', valeur: 'Argileux' }, { id: a.id, nom: 'P1', champ: 'retentionEau', valeur: 'Élevée' },
    ] })
    expect(await sol(a.id)).toMatchObject({ typeSol: 'Argileux', retentionEau: 'Élevée', ilot: null })
    expect((await sol(b.id)).typeSol).toBeNull()
    expect(enMemoire()).toBe(true)
    // La personne a vu « Argileux » et maintient sa valeur ; l'autre cellule reste celle du bureau.
    await lire(await completer({ id: a.id, typeSol: 'Sableux', ilot: 'Nord', lu: { typeSol: 'Argileux', ilot: null } }), 200)
    expect(await sol(a.id)).toMatchObject({ typeSol: 'Sableux', retentionEau: 'Élevée', ilot: 'Nord' })
  })

  it('accepte deux personnes sur des colonnes différentes et le renvoi d’un même enregistrement', async () => {
    const { a, sol } = await ferme()
    await lire(await completer({ id: a.id, typeSol: 'Limoneux', lu: { typeSol: null } }), 200)
    const envoi = { id: a.id, retentionEau: 'Moyenne', lu: { retentionEau: '' } }
    await lire(await completer(envoi), 200)
    await lire(await completer(envoi), 200)
    expect(await sol(a.id)).toMatchObject({ typeSol: 'Limoneux', retentionEau: 'Moyenne' })
    // Écran resté ouvert depuis l'ancienne version : aucune valeur lue, l'écriture passe comme avant.
    await lire(await completer({ id: a.id, typeSol: 'Mixte' }), 200)
    expect((await sol(a.id)).typeSol).toBe('Mixte')
  })

  it('deux grilles enregistrées au même instant : une seule passe', async () => {
    const { a, sol } = await ferme()
    const reponses = await Promise.all(['Argileux', 'Sableux'].map((typeSol) => completer({ id: a.id, typeSol, lu: { typeSol: null } })))
    expect(reponses.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await sol(a.id)).typeSol).toBe(['Argileux', 'Sableux'][reponses.findIndex((r) => r.status === 200)])
  })

  it('ignore la planche d’un autre compte', async () => {
    const autre = await ferme()
    const { a } = await ferme()
    expect(await lire(await completer({ id: a.id, typeSol: 'Mixte', lu: { typeSol: null } }, { id: autre.a.id, typeSol: 'Mixte', lu: { typeSol: 'x' } }), 200))
      .toMatchObject({ updated: 1, refused: 1, refusedIds: [autre.a.id] })
    expect((await autre.sol(autre.a.id)).typeSol).toBeNull()
  })

  it('suit la même règle sur la fiche d’une planche', async () => {
    const { a, sol } = await ferme()
    await lire(await modifier(a.id, { typeSol: 'Argileux', lu: { typeSol: null } }), 200)
    const refus = await lire(await modifier(a.id, { typeSol: 'Sableux', lu: { typeSol: null } }), 409)
    expect(refus.error).toContain('Sol : « Argileux »')
    await lire(await modifier(a.id, { largeur: 1.2, lu: { largeur: 1 } }), 200)
    await lire(await modifier(a.id, { typeSol: 'Sableux', lu: { typeSol: 'Argileux' } }), 200)
    await lire(await modifier(a.id, { typeSol: 'Mixte' }), 200)
    expect((await sol(a.id)).typeSol).toBe('Mixte')
    expect(await prisma.planche.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ largeur: 1.2, surface: 12 })
  })
})
