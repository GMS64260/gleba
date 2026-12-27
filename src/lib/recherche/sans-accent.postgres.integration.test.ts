/**
 * Recherche sans accent dans les textes libres du compte (FB-8V5XOQ) : le SQL est
 * écrit à la main, seule une vraie base prouve que chaque table et chaque colonne
 * existent. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId } } }),
}))

import prisma from '@/lib/prisma'
import { listerForum } from '@/lib/encyclopedie/forum'
import { GET as listerCultures } from '@/app/api/cultures/route'
import { GET as listerItps } from '@/app/api/itps/route'
import { idsSansAccent, type TypeTexte } from './sans-accent.server'

const TOUS: TypeTexte[] = [
  'planche', 'arbre', 'animal', 'lot', 'client', 'parcelle', 'facture', 'document', 'soin', 'produit',
  'vente', 'venteElevage', 'depense', 'reglement', 'dossier', 'operation',
]
const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('textes du compte cherchés sans accent', () => {
  const moi = randomUUID(), autre = randomUUID()
  const ids = {} as Record<'pecher' | 'helene' | 'planche' | 'vente' | 'sujet' | 'culture', string>

  beforeAll(async () => {
    identite.userId = moi
    await prisma.user.createMany({ data: [moi, autre].map((id) => ({ id, email: `${id}@example.invalid` })) })
    const arbre = { nom: 'Rangée fictive 1', espece: 'Pêcher', type: 'fruitier', posX: 0, posY: 0 }
    ids.pecher = String((await prisma.arbre.create({ data: { ...arbre, userId: moi } })).id)
    await prisma.arbre.create({ data: { ...arbre, userId: autre } })
    ids.helene = String((await prisma.client.create({ data: { userId: moi, nom: 'Hélène Fictive' } })).id)
    ids.planche = (await prisma.planche.create({ data: { userId: moi, nom: 'Châssis-nord 10%' } })).id
    ids.vente = String((await prisma.venteManuelle.create({ data: { userId: moi, categorie: 'autre', description: 'Panier d’œufs', montant: 5 } })).id)
    ids.sujet = (await prisma.discussionEncyclopedie.create({ data: { userId: moi, signature: 'Essai', titre: 'Épinards montés', contenu: 'Texte fictif' } })).id
    const espece = await prisma.espece.create({ data: { userId: moi, nom: 'Espèce fictive', nomNormalise: `espece fictive ${moi}`, type: 'legume' } })
    ids.culture = String((await prisma.culture.create({ data: { userId: moi, especeId: espece.id, plancheId: ids.planche, annee: 2026 } })).id)
  })
  afterAll(async () => {
    if (active) {
      await prisma.discussionEncyclopedie.deleteMany({ where: { userId: moi } })
      await prisma.user.deleteMany({ where: { id: { in: [moi, autre] } } })
    }
    await prisma.$disconnect()
  })

  it('lit les seize familles et ne rend que les lignes du compte', async () => {
    const trouves = await idsSansAccent(moi, 'pecher', TOUS)
    expect(Object.keys(trouves).sort()).toEqual([...TOUS].sort())
    expect(trouves.arbre).toEqual([ids.pecher])
    expect((await idsSansAccent(moi, 'HELENE', TOUS)).client).toEqual([ids.helene])
    expect((await idsSansAccent(moi, 'oeufs', TOUS)).vente).toEqual([ids.vente])
    expect((await idsSansAccent(autre, 'helene', TOUS)).client).toEqual([])
  })

  it('rapproche tiret et espace, garde « % » littéral, et une saisie vide ne rend rien', async () => {
    expect((await idsSansAccent(moi, 'chassis nord', ['planche'])).planche).toEqual([ids.planche])
    expect((await idsSansAccent(moi, '10%', ['planche'])).planche).toEqual([ids.planche])
    expect((await idsSansAccent(moi, 'c%d', ['planche'])).planche).toEqual([])
    for (const vide of ['', '  ', '— —']) expect((await idsSansAccent(moi, vide, ['planche'])).planche).toEqual([])
  })

  it('borne chaque famille quand l’appelant le demande', async () => {
    await prisma.client.createMany({ data: [1, 2, 3].map((n) => ({ userId: moi, nom: `Élise ${n}` })) })
    expect((await idsSansAccent(moi, 'elise', ['client'], 2)).client).toHaveLength(2)
    expect((await idsSansAccent(moi, 'elise', ['client'])).client).toHaveLength(3)
  })

  it('les notes d’un itinéraire se cherchent sans accents, celles d’un autre compte ne sortent pas', async () => {
    const note = (userId: string) => ({ userId, nom: `Essai ${userId}`, nomNormalise: `essai ${userId}`, notes: 'Semis serré, rendement élevé en année tempérée' })
    const mien = await prisma.iTP.create({ data: note(moi) })
    await prisma.iTP.create({ data: note(autre) })
    for (const saisie of ['rendement eleve', 'ANNÉE TEMPÉRÉE']) {
      const { data } = await (await listerItps(new NextRequest(`http://localhost/api/itps?search=${encodeURIComponent(saisie)}`))).json()
      expect(data.map((i: { id: string }) => i.id)).toEqual([mien.id])
    }
  })

  it('le forum et la liste des cultures s’en servent', async () => {
    const forum = await listerForum(new URLSearchParams({ q: 'epinards montes' }), moi, false)
    expect(forum.sujets.map((s) => s.id)).toContain(ids.sujet)
    const cultures = await (await listerCultures(new NextRequest('http://localhost/api/cultures?search=chassis'))).json()
    expect(cultures.data.map((c: { id: number }) => String(c.id))).toEqual([ids.culture])
  })
})
