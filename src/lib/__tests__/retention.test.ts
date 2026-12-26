import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ default: {} }))
// Éprouvée sur PostgreSQL : src/lib/suppression-compte.integration.test.ts.
vi.mock('@/lib/account-lifecycle', () => ({ purgerFichesDetachees: vi.fn(async () => 2) }))

import { purgerDonneesExpirees } from '@/lib/retention'

describe('purgerDonneesExpirees — durées de /confidentialite (revue du 2026-11-04)', () => {
  it('purge les connexions de plus de 12 mois et les choix de cookies arrivés à échéance', async () => {
    const db = {
      loginLog: { deleteMany: vi.fn(async () => ({ count: 4 })) },
      cookieConsent: { deleteMany: vi.fn(async () => ({ count: 1 })) },
      // Applications connectées : éprouvé sur PostgreSQL, src/lib/oauth/connexions.integration.test.ts.
      actionApplication: { deleteMany: vi.fn(async () => ({ count: 3 })) },
      connexionApplication: { deleteMany: vi.fn(async () => ({ count: 1 })) },
      $executeRaw: vi.fn(async () => 0),
    }
    const res = await purgerDonneesExpirees(new Date(2026, 10, 4, 3, 27), db as never)
    expect(db.loginLog.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date(2025, 10, 4, 3, 27) } } })
    expect(db.cookieConsent.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: new Date(2026, 10, 4, 3, 27) } } })
    expect(db.actionApplication.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date(2025, 10, 4, 3, 27) } } })
    expect(res).toEqual({ connexions: 4, consentements: 1, fiches: 2, applications: 4 })
  })
})
