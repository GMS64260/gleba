/**
 * Report d'une échéance resté ouvert sur un poste pendant qu'un autre la
 * déplace (fiche du 2026-12-31). Sur PostgreSQL, par la route de l'écran ;
 * seule l'identité est simulée.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, name: 'Camille Essai', acteurId: auth.id, role: 'USER', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { POST as REPORTER } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const midi = (n: number) => new Date(`${jour(n)}T12:00:00Z`)
const jourDe = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }) : null)

describe.skipIf(!active)('report d’une échéance déplacée entre-temps', () => {
  let cultureId: number
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid` } })
    const especeId = `radis-${auth.id.slice(0, 8)}`
    await db.espece.create({ data: { id: especeId, nom: 'Radis fictif', userId: auth.id } })
    // Semis prévu aujourd'hui, plantation dans 8 jours, récolte dans 42.
    cultureId = (await db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)), dateSemis: midi(0), datePlantation: midi(8), dateRecolte: midi(42) } })).id
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }).catch(() => null); await db.$disconnect() })

  const reporter = (corps: object) => REPORTER(
    new NextRequest(`http://localhost/api/cultures/${cultureId}/reporter`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ etape: 'semis', ...corps }) }),
    { params: Promise.resolve({ id: String(cultureId) }) },
  )
  const cycle = async () => {
    const c = await db.culture.findUniqueOrThrow({ where: { id: cultureId } })
    return [jourDe(c.dateSemis), jourDe(c.datePlantation), jourDe(c.dateRecolte)]
  }

  it('le report demandé sur l’ancienne échéance n’écrase pas celui validé depuis', async () => {
    const vue = midi(0).toISOString()
    // Au bureau : reporté de 9 jours, tout le cycle suit.
    expect((await reporter({ date: jour(9), dateVue: vue })).status).toBe(200)
    expect(await cycle()).toEqual([jour(9), jour(17), jour(51)])
    // Le téléphone, resté sur l'échéance d'origine, demande le surlendemain.
    const refus = await reporter({ date: jour(2), dateVue: vue })
    expect(refus.status).toBe(409)
    const corps = await refus.json()
    expect(corps.code).toBe('FICHE_CHANGEE')
    expect(corps.error).toBe(`Le semis a été déplacé depuis l’ouverture du report : il est maintenant au ${jour(9).split('-').reverse().join('/')}. Rien n’est reporté. Vérifiez le calendrier, puis reportez de nouveau si besoin.`)
    expect(await cycle()).toEqual([jour(9), jour(17), jour(51)])
    // Relue, la même demande passe : c'est un choix fait en voyant le 9.
    expect((await reporter({ date: jour(11), dateVue: midi(9).toISOString() })).status).toBe(200)
    expect(await cycle()).toEqual([jour(11), jour(19), jour(53)])
  })

  // Contre-relecture : le report appliqué, sa réponse perdue, la même demande recevait « déplacé… rien n'est reporté ».
  it('le même report redemandé après une réponse perdue répond succès, sans décaler une seconde fois', async () => {
    const vue = midi(0).toISOString()
    expect((await reporter({ date: jour(9), dateVue: vue })).status).toBe(200)
    const repris = await reporter({ date: jour(9), dateVue: vue })
    expect(repris.status).toBe(200)
    expect(await repris.json()).toMatchObject({ dejaReportee: true, decalages: [], culture: { id: cultureId } })
    expect(await cycle()).toEqual([jour(9), jour(17), jour(51)])
  })

  // Contre-relecture du 2026-12-31 : le semis coché fait entre-temps au jour demandé passait pour « déjà reporté ».
  it('une étape cochée faite entre-temps n’est pas « déjà reportée » : le report est refusé et se relit', async () => {
    const vue = midi(0).toISOString()
    // Au bureau : le semis est fait, daté du jour même que le téléphone s'apprête à demander.
    await db.culture.update({ where: { id: cultureId }, data: { dateSemis: midi(3), semisFait: true } })
    const refus = await reporter({ date: jour(3), dateVue: vue })
    expect(refus.status).toBeGreaterThanOrEqual(400)
    expect(await refus.json()).not.toHaveProperty('dejaReportee')
    expect(await cycle()).toEqual([jour(3), jour(8), jour(42)])
  })

  it('sans échéance vue (écran d’avant la mise à jour), le report s’applique comme avant', async () => {
    expect((await reporter({ date: jour(3) })).status).toBe(200)
    expect(await cycle()).toEqual([jour(3), jour(11), jour(45)])
  })

  it('une échéance sans date affichée se reporte ; une date vue illisible ou un jour inexistant sont refusés', async () => {
    await db.culture.update({ where: { id: cultureId }, data: { dateSemis: null } })
    expect((await reporter({ date: jour(4), dateVue: null })).status).toBe(200)
    expect((await reporter({ date: jour(5), dateVue: 'pas une date' })).status).toBe(400)
    const inexistant = await reporter({ date: '2027-02-29' })
    expect(inexistant.status).toBe(400)
    expect((await inexistant.json()).error).toMatch(/n’existe pas au calendrier/)
  })
})
