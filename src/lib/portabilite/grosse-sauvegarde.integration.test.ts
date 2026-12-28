/**
 * QA cmy7qsol4 (2026-12-28) : la sauvegarde d'une ferme de plusieurs exercices, plus de
 * 10 Mo, se restaure sur un compte vierge. Base jetable `gleba_tests` uniquement.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/account/import/route'
import { exportAccount } from '@/lib/account-transfer'
import { CORPS_MAX } from '@/lib/api/corps-coupe'
import prisma from '@/lib/prisma'
import { allegerSauvegarde } from './alleger-sauvegarde'

const session = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: 'USER', estProprietaireExploitation: true } } }),
}))

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname.startsWith('/gleba_tests')
const LIGNES = Number(process.env.ESSAI_LIGNES ?? 17_000)
const comptes: string[] = [], especes: string[] = []

async function membre() {
  const id = randomUUID()
  comptes.push(id)
  await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: 'Membre fictif' } })
  return id
}

describe.skipIf(!active)('sauvegarde de plus de 10 Mo', () => {
  afterAll(async () => {
    await prisma.collecteLait.deleteMany({ where: { userId: { in: comptes } } })
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.especeAnimale.deleteMany({ where: { id: { in: especes } } })
    await prisma.$disconnect()
  })

  it('se télécharge, part compressée et se restaure en entier', async () => {
    const source = await membre(), cible = await membre()
    const espece = await prisma.especeAnimale.create({ data: { id: `essai_${randomUUID()}`, nom: `Chèvre ${randomUUID()}`, type: 'mammifere_grand', production: 'lait' } })
    especes.push(espece.id)
    const troupeau = await Promise.all(Array.from({ length: 20 }, (_, i) => prisma.animal.create({ data: { userId: source, nom: `Chèvre ${i}`, especeAnimaleId: espece.id } })))
    await prisma.collecteLait.createMany({ data: Array.from({ length: LIGNES }, (_, i) => ({
      userId: source, animalId: troupeau[i % 20].id, traite: i % 40 < 20 ? 'Matin' : 'Soir', date: new Date(Date.UTC(2023, 0, 1 + Math.floor(i / 40))), quantiteLitres: 1 + (i % 7) / 10, notes: 'Traite du troupeau, salle de traite, lait refroidi en tank',
    })) })
    const texte = JSON.stringify(await exportAccount(source), null, 2)
    expect(Buffer.byteLength(texte)).toBeGreaterThan(CORPS_MAX)

    session.userId = cible
    const formulaire = new FormData()
    formulaire.append('file', await allegerSauvegarde(new File([texte], 'sauvegarde.json', { type: 'application/json' })))
    const debut = Date.now()
    const reponse = await POST(new NextRequest('http://localhost/api/account/import', { method: 'POST', body: formulaire }))

    const corps = await reponse.json()
    if (process.env.ESSAI_LIGNES) console.log(`MESURE ${LIGNES} lignes, ${(Buffer.byteLength(texte) / 1048576).toFixed(1)} Mo, restaurée en ${((Date.now() - debut) / 1000).toFixed(1)} s : ${reponse.status}`)
    expect([reponse.status, corps.error]).toEqual([200, undefined])
    expect(await prisma.collecteLait.count({ where: { userId: cible, animal: { userId: cible } } })).toBe(LIGNES)
  }, 180_000)
})
