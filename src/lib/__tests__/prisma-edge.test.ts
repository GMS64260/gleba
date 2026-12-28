/** Hors de Node (contrôle d'accès, navigateur), Prisma interdit tout usage de son client. */
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.doUnmock('@prisma/client'); vi.resetModules() })

describe('client Prisma hors de Node', () => {
  it.each([
    ['le contrôle d’accès', () => vi.stubEnv('NEXT_RUNTIME', 'edge')],
    ['le navigateur', () => vi.stubGlobal('window', {})],
  ])('se charge sans être touché dans %s', async (_, entrer) => {
    vi.resetModules()
    entrer()
    delete (globalThis as { prisma?: unknown }).prisma
    // Le client que Prisma livre pour cet environnement.
    class PrismaClient { constructor() { return new Proxy(this, { get(_, champ) { throw new Error(`PrismaClient is not configured to run in Edge Runtime (${String(champ)})`) } }) } }
    vi.doMock('@prisma/client', () => ({ PrismaClient, Prisma: {} }))
    await expect(import('@/lib/prisma').then(() => 'chargé')).resolves.toBe('chargé')
    delete (globalThis as { prisma?: unknown }).prisma
  })
})
