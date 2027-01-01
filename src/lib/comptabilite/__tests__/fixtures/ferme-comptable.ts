/**
 * Ferme fictive et lecture des écrans de la comptabilité, sur PostgreSQL.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { expect } from 'vitest'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
export const BASE_JETABLE = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const identite = { userId: '' }
/** À rendre par `vi.mock('@/lib/auth-utils', …)` : la session de la dernière ferme créée. */
export const authFictive = {
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}

export async function creerFerme(regimeTva = 'reel-normal') {
  const userId = randomUUID()
  identite.userId = userId
  await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
  await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva, territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  return userId
}

type Route = (r: NextRequest, contexte: { params: Promise<{ id: string }> }) => Promise<Response>
/** Appelle une route comme l'écran et rend son JSON ; `id` : celui du chemin `[id]`. */
export async function appeler(route: unknown, chemin: string, methode = 'GET', corps?: object, id = '') {
  const r = await (route as Route)(new NextRequest(`http://localhost/api/${chemin}`, corps
    ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode }), { params: Promise.resolve({ id }) })
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBeLessThan(300)
  return json
}

/** Solde débiteur de chaque compte du FEC téléchargé, en euros. */
export async function soldesFec(annee = 2026): Promise<Record<string, number>> {
  // Chargée ici : ce fichier sert à simuler `auth-utils`, que la route importe.
  const { GET } = await import('@/app/api/comptabilite/export/fec/route')
  const r = await (GET as unknown as Route)(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${annee}`), { params: Promise.resolve({ id: '' }) })
  const texte = await r.text()
  expect(r.status, texte.slice(0, 300)).toBe(200)
  const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
  const lu = (l: string[], nom: string) => l[entete.indexOf(nom)]
  const centimes = (montant: string) => Math.round(Number(montant.replace(',', '.')) * 100)
  const soldes = new Map<string, number>()
  for (const l of lignes) soldes.set(lu(l, 'CompteNum'), (soldes.get(lu(l, 'CompteNum')) ?? 0) + centimes(lu(l, 'Debit')) - centimes(lu(l, 'Credit')))
  return Object.fromEntries([...soldes].sort(([a], [b]) => a.localeCompare(b)).map(([compte, c]) => [compte, c / 100]))
}

/** Somme de montants, au centime. */
export const total = (montants: ReadonlyArray<number | null | undefined>) =>
  Math.round(montants.reduce<number>((s, m) => s + (m ?? 0), 0) * 100) / 100
