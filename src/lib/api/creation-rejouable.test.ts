import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ lignes: new Map<string, { data: unknown; createdAt: Date }>(), userId: 'ferme-1' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: m.userId } } }) }))
vi.mock('@/lib/prisma', () => ({ default: { genericCache: {
  createMany: async ({ data: [ligne] }: { data: { key: string; data: unknown }[] }) => {
    if (m.lignes.has(ligne.key)) return { count: 0 }
    m.lignes.set(ligne.key, { data: ligne.data, createdAt: new Date() })
    return { count: 1 }
  },
  findUnique: async ({ where }: { where: { key: string } }) => m.lignes.get(where.key) ?? null,
  update: async ({ where, data }: { where: { key: string }; data: { data: unknown } }) => { m.lignes.get(where.key)!.data = data.data },
  deleteMany: async ({ where }: { where: { key: string } }) => { m.lignes.delete(where.key) },
} } }))

import { avecCleDeCreation, DEJA_ENREGISTRE, ENTETE_CREATION_EN_COURS } from '@/lib/creation-cliente'
import { creationRejouable, empreinteSaisie } from './creation-rejouable'

let lots: { id: number; quantite: number }[]
const enregistrer = async (request: NextRequest) => {
  const { quantite } = await request.json()
  if (!(quantite > 0)) return NextResponse.json({ error: 'Quantité invalide' }, { status: 400 })
  lots.push({ id: lots.length + 1, quantite })
  return NextResponse.json(lots.at(-1), { status: 201 })
}
const creer = vi.fn(enregistrer)
const POST = creationRejouable(creer)
/** Écran relié à la route ; `perdre` : la réponse n'arrive pas. */
let perdre: boolean
const serveur = (async (url: string, init: RequestInit) => {
  const reponse = await POST(new NextRequest(`http://localhost${url}`, init as never))
  if (perdre) { perdre = false; throw new TypeError('Failed to fetch') }
  return reponse
}) as typeof fetch
let ecran: typeof fetch
const peser = (quantite: number, plus: object = {}) => ecran('/api/recoltes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ quantite, ...plus }) })

beforeEach(() => { lots = []; m.lignes.clear(); m.userId = 'ferme-1'; perdre = false; ecran = avecCleDeCreation(serveur); creer.mockReset().mockImplementation(enregistrer) })

describe('une création dont la réponse se perd (fiche du 2026-12-27)', () => {
  it('recommencée, elle rend le premier lot au lieu d’en créer un second', async () => {
    perdre = true
    await expect(peser(0.64)).rejects.toThrow('Failed to fetch')
    const reprise = await peser(0.64)
    expect(reprise.status).toBe(201)
    expect(await reprise.json()).toEqual({ id: 1, quantite: 0.64 })
    expect(lots).toHaveLength(1)
  })

  it('deux pesées identiques voulues restent deux lots', async () => {
    await peser(0.64)
    await peser(0.64)
    expect(lots).toHaveLength(2)
  })

  it('corrigée avant d’être recommencée, elle dit que la première est enregistrée', async () => {
    perdre = true
    await peser(0.64).catch(() => null)
    const correction = await peser(0.7)
    expect(correction.status).toBe(409)
    expect(await correction.json()).toMatchObject({ code: DEJA_ENREGISTRE, error: expect.stringContaining('avait bien été enregistré') })
    expect(lots).toEqual([{ id: 1, quantite: 0.64 }])
    // Averti, l'utilisateur peut vouloir ce second lot.
    expect((await peser(0.7)).status).toBe(201)
    expect(lots).toHaveLength(2)
  })

  it('l’instant du clic ne change pas la saisie', async () => {
    perdre = true
    await peser(0.64, { date: '2026-12-27T08:00:01.120Z' }).catch(() => null)
    expect((await peser(0.64, { date: '2026-12-27T08:00:09.004Z' })).status).toBe(201)
    expect(lots).toHaveLength(1)
    expect(empreinteSaisie('{"date":"2026-12-26T08:00:00.000Z"}')).not.toBe(empreinteSaisie('{"date":"2026-12-27T08:00:00.000Z"}'))
    expect(empreinteSaisie('{"cleIdempotence":"a","q":1}')).toBe(empreinteSaisie('{"cleIdempotence":"b","q":1}'))
  })

  it('un fichier renvoyé est reconnu malgré son nouveau séparateur', async () => {
    const envoyer = (separateur: string) => POST(new NextRequest('http://localhost/api/x', {
      method: 'POST', body: `--${separateur}\r\nligne\r\n--${separateur}--`,
      headers: { 'x-cle-creation': 'cle-de-creation-4', 'content-type': `multipart/form-data; boundary=${separateur}` },
    }))
    creer.mockImplementation(async () => { lots.push({ id: lots.length + 1, quantite: 1 }); return NextResponse.json(lots.at(-1), { status: 201 }) })
    await envoyer('----aaa')
    expect(await (await envoyer('----bbb')).json()).toMatchObject({ id: 1 })
    expect(lots).toHaveLength(1)
  })

  it('un refus ne retient rien : la saisie corrigée passe', async () => {
    expect((await peser(-1)).status).toBe(400)
    expect(m.lignes.size).toBe(0)
    expect((await peser(1)).status).toBe(201)
  })

  // La panne peut suivre l'écriture (relecture qui échoue) : libérée, la clé laissait
  // le second essai créer un doublon (contre-revue du 2026-12-28).
  it.each([['une panne', async () => { throw new Error('base arrêtée') }], ['une réponse 500', async () => NextResponse.json({ error: 'base arrêtée' }, { status: 500 })]] as const)('après %s du serveur, le second essai invite à vérifier', async (_cas, echouer) => {
    creer.mockImplementationOnce(echouer)
    await peser(1).catch(() => null)
    const verification = await peser(1)
    expect(verification.status).toBe(409)
    expect(await verification.json()).toMatchObject({ error: expect.stringContaining('Vérifiez ce qui est déjà noté') })
    expect((await peser(1)).status).toBe(201)
    expect(lots).toHaveLength(1)
  })

  it('un second envoi pendant le premier attend sa réponse', async () => {
    let finir!: () => void
    const suspendue = new Promise<void>((r) => { finir = r })
    creer.mockImplementationOnce(async () => { await suspendue; lots.push({ id: 1, quantite: 2 }); return NextResponse.json(lots[0], { status: 201 }) })
    const envoyer = () => POST(new NextRequest('http://localhost/api/recoltes', { method: 'POST', body: '{"quantite":2}', headers: { 'x-cle-creation': 'cle-de-creation-1' } }))
    const [un, deux] = [envoyer(), envoyer()]
    setTimeout(finir, 50)
    expect((await un).status).toBe(201)
    expect(await (await deux).json()).toEqual({ id: 1, quantite: 2 })
    expect(lots).toHaveLength(1)
  })

  it('un premier envoi interrompu invite à vérifier, puis libère la clé', async () => {
    m.lignes.set('creation:ferme-1:/api/recoltes:cle-de-creation-2', { data: { empreinte: 'x' }, createdAt: new Date(Date.now() - 5 * 60_000) })
    const envoyer = () => POST(new NextRequest('http://localhost/api/recoltes', { method: 'POST', body: '{"quantite":2}', headers: { 'x-cle-creation': 'cle-de-creation-2' } }))
    const refus = await envoyer()
    expect(refus.status).toBe(409)
    expect(refus.headers.has(ENTETE_CREATION_EN_COURS)).toBe(true)
    expect((await envoyer()).status).toBe(201)
  })

  it('la clé d’une ferme ne rend jamais la réponse d’une autre', async () => {
    const envoyer = () => POST(new NextRequest('http://localhost/api/recoltes', { method: 'POST', body: '{"quantite":2}', headers: { 'x-cle-creation': 'cle-de-creation-3' } }))
    await envoyer()
    m.userId = 'ferme-2'
    expect(await (await envoyer()).json()).toMatchObject({ id: 2 })
  })

  it('sans clé, la route répond comme avant', async () => {
    const r = await POST(new NextRequest('http://localhost/api/recoltes', { method: 'POST', body: '{"quantite":2}' }))
    expect(r.status).toBe(201)
    expect(m.lignes.size).toBe(0)
  })
})

describe('l’écran pose la clé', () => {
  const cles: (string | null)[] = []
  const brut = vi.fn(async (_url: unknown, init?: RequestInit) => { cles.push(new Headers(init?.headers).get('x-cle-creation')); return Response.json({}) })
  beforeEach(() => { cles.length = 0; brut.mockClear() })

  it('sur les créations seulement', async () => {
    const f = avecCleDeCreation(brut as typeof fetch)
    await f('/api/recoltes?x=1', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    await f('/api/recoltes/1', { method: 'PATCH' })
    await f('/api/recoltes')
    await f('/api/auth/callback/credentials', { method: 'POST' })
    await f('https://ailleurs.example/api/x', { method: 'POST' })
    expect(cles[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(cles.slice(1)).toEqual([null, null, null, null])
    expect(new Headers(brut.mock.calls[0][1]!.headers).get('content-type')).toBe('application/json')
  })

  it('une par envoi, même lancés ensemble', async () => {
    const f = avecCleDeCreation(brut as typeof fetch)
    await Promise.all([1, 2, 3].map((n) => f('/api/recoltes', { method: 'POST', body: `${n}` })))
    expect(new Set(cles).size).toBe(3)
  })
})

/** Un second envoi n'y crée rien de plus, sans cette clé. */
const AUTREMENT: Record<string, string> = {
  'arbres/transformations': 'compare sa clé métier et son contenu (`transformation.ts`)',
  'comptabilite/banque': 'corps borné qui peut porter une clé Stripe ; un import relu ne double pas ses lignes',
  'comptabilite/documents': 'une reprise met le même brouillon à jour (`creerDocument`)',
  'comptabilite/reglements': 'compare sa clé métier et son contenu (`reglements.ts`)',
  'elevage/tournee': 'clé par tâche réalisée (`clientOperationId`), gardée hors ligne',
  'arbres/[id]/generer-calendrier': 'recalcule les travaux non faits : le second envoi retrouve ceux du premier',
  'elevage/collectes-lait': 'une collecte par animal ou lot, jour et traite : le second envoi met la même à jour',
  'planches/[id]/convertir-en-objet': 'la planche disparaît : le second envoi ne la trouve plus',
  'planification/commandes': 'compare sa clé métier et son contenu (`creerCommande`)',
}

it('toute route qui crée un enregistrement métier est rejouable', () => {
  const racine = 'src/app/api'
  const oubliees = (readdirSync(racine, { recursive: true }) as string[])
    .filter((f) => f.endsWith('route.ts') && /^(arbres|carte|comptabilite|consommations|cultures|elevage|interventions|irrigations|objets-jardin|planches|planification|recoltes|soins|verger)\b/.test(f))
    .filter((f) => {
      const source = readFileSync(path.join(racine, f), 'utf8')
      const route = path.dirname(f)
      if (!/export (async function|const) POST/.test(source) || source.includes('creationRejouable(')) return false
      if (AUTREMENT[route]) return false
      // Une création n'importe où dans le fichier : une fonction placée avant `POST` y
      // échappait (prophylaxies, revue du 2026-12-28).
      return /\b(prisma|tx|db)\.\w+\.create(Many)?\(/.test(source)
    })
  expect(oubliees).toEqual([])
  for (const route of Object.keys(AUTREMENT)) expect(existsSync(path.join(racine, route, 'route.ts')), route).toBe(true)
})
