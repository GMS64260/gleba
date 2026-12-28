/** Le contrôle d'accès charge `prisma.ts` hors de Node, où Prisma interdit tout usage de son client. */
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllEnvs(); vi.doUnmock('@prisma/client'); vi.resetModules() })

describe('client Prisma dans l’environnement du contrôle d’accès', () => {
  it('se charge sans être touché', async () => {
    vi.resetModules()
    vi.stubEnv('NEXT_RUNTIME', 'edge')
    delete (globalThis as { prisma?: unknown }).prisma
    // Le client que Prisma livre pour cet environnement.
    class PrismaClient { constructor() { return new Proxy(this, { get(_, champ) { throw new Error(`PrismaClient is not configured to run in Edge Runtime (${String(champ)})`) } }) } }
    vi.doMock('@prisma/client', () => ({ PrismaClient, Prisma: {} }))
    await expect(import('@/lib/prisma').then(() => 'chargé')).resolves.toBe('chargé')
    delete (globalThis as { prisma?: unknown }).prisma
  })
})
