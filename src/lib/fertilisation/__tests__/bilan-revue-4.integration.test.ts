/**
 * Défauts relevés par la quatrième relecture du bilan de fumure (2027-01-01),
 * sur PostgreSQL jetable : les chiffres de la base au bilan, le champ
 * « Terminée le » et l'historique. Chaque essai rejoue le scénario du relecteur
 * et attend le comportement corrigé. Une attente a changé : de petites longueurs
 * refaites chaque année, fiches laissées ouvertes, comptent comme autant de
 * plantations, jusqu'à ce qu'on termine les anciennes fiches.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '', role: 'USER' }))
vi.mock('@/lib/auth-utils', async (original) => ({
  ...(await original<object>()),
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: session.role, estProprietaireExploitation: true } } }),
}))

import { GET as lireHistorique } from '@/app/api/planches/[id]/history/route'
import { PATCH as actionRapide, PUT as modifierCulture } from '@/app/api/cultures/[id]/route'
import { chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const arrondi = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100)

describe.skipIf(!active)('bilan de fumure : défauts de la quatrième relecture, PostgreSQL', () => {
  const ferme = randomUUID(), m = ferme.slice(0, 8)
  const e: Record<string, string> = {}
  let compost = ''
  const planche = async (nom: string, longueur = 100) => (await prisma.planche.create({ data: { userId: ferme, nom: `${nom} ${m}`, largeur: 1, longueur, surface: longueur } })).id
  const culture = (especeId: string, plancheId: string | null, annee: number | null, debut: string | null, fin: string | null, extra: Record<string, unknown> = {}) =>
    prisma.culture.create({ data: { userId: ferme, especeId, plancheId, annee, datePlantation: debut ? jour(debut) : null, dateRecolte: fin ? jour(fin) : null, finRecolte: fin ? jour(fin) : null, plantationFaite: true, ...extra } as never })
  const epandre = (plancheId: string, date: string, kg: number, extra: Record<string, unknown> = {}) =>
    prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, date: jour(date), plancheId, fertilisantId: compost, intrantQuantite: kg, intrantUnite: 'kg', ...extra } as never })
  const k2o = async (p: string, annees: number[]) => (await chargerBilansDePlanche(prisma, ferme, p, annees)).map((b) => arrondi(b.elements.k2o.besoin))
  const historique = async (p: string) => (await lireHistorique(new NextRequest(`http://localhost/api/planches/${p}/history`), { params: Promise.resolve({ id: p }) })).json()
  const date = async (id: number) => (await prisma.culture.findUniqueOrThrow({ where: { id } })).termineeLe
  const envoyer = async (methode: 'PUT' | 'PATCH', id: number, corps: object) => {
    const r = await (methode === 'PUT' ? modifierCulture : actionRapide)(new NextRequest(`http://localhost/api/cultures/${id}`, { method: methode, body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: String(id) }) })
    return { status: r.status, corps: await r.json() }
  }
  const version = async (id: number) => (await prisma.culture.findUniqueOrThrow({ where: { id } })).version

  beforeAll(async () => {
    session.userId = ferme
    await prisma.user.create({ data: { id: ferme, email: `${ferme}@example.invalid` } })
    for (const [nom, vivace, n, p, k] of [['Tomate', false, 110, 30, 160], ['Persil', false, 90, 30, 130], ['Fraisier', true, 80, 40, 130], ['Rhubarbe', true, 140, 30, 130]] as const) {
      e[nom] = (await prisma.espece.create({ data: { userId: ferme, nom: `${nom} ${m}`, partageCommunaute: true, vivace, besoinN: 3, besoinP: 3, besoinK: 3, besoinNKgHa: n, besoinP2o5KgHa: p, besoinK2oKgHa: k } })).id
    }
    compost = (await prisma.fertilisant.create({ data: { userId: ferme, nom: `Compost ${m}`, nomNormalise: `compost ${m}`, type: 'amendement_organique', n: 1, p: 0.5, k: 1 } })).id
  })
  afterAll(async () => { try { await prisma.user.deleteMany({ where: { id: ferme } }) } finally { await prisma.$disconnect() } })
  beforeEach(() => { Object.assign(session, { userId: ferme, role: 'USER' }); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })

  // ---- Chiffres, de la base au bilan
  it('fraisier de 2024 en place, fiche 2025 close sans étape : 1,3 kg chaque année, 2026 compris', async () => {
    const p = await planche('B1')
    await culture(e.Fraisier, p, 2024, '2024-03-15', '2024-06-15')
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { plantationFaite: false, terminee: 'x', termineeLe: jour('2025-11-15') })
    expect(await k2o(p, [2024, 2025, 2026])).toEqual([1.3, 1.3, 1.3])
  })
  it('persil 2024 « vivace (continue) », fiche 2025 en cours, 100 m chacune : 1,3 kg en 2025, pas 2,6', async () => {
    const p = await planche('B2')
    await culture(e.Persil, p, 2024, '2024-04-01', '2024-06-01', { longueur: 100, terminee: 'v', termineeLe: jour('2024-11-15') })
    await culture(e.Persil, p, 2025, '2025-04-01', '2025-06-01', { longueur: 100 })
    expect(await k2o(p, [2025])).toEqual([1.3])
  })
  it('3 m de fraisiers sur 10 m, une fiche par campagne : le même besoin chaque année dès que les anciennes fiches sont terminées', async () => {
    const p = await planche('B3', 10)
    const fiches = []
    for (const a of [2024, 2025, 2026]) fiches.push(await culture(e.Fraisier, p, a, `${a}-03-15`, `${a}-06-15`, { longueur: 3 }))
    // Laissées ouvertes, avec chacune sa date : trois plantations de 3 m côte à côte, on ne peut pas dire autrement.
    expect(await k2o(p, [2024, 2025, 2026])).toEqual([0.04, 0.08, 0.12])
    for (const f of fiches.slice(0, 2)) await prisma.culture.update({ where: { id: f.id }, data: { terminee: 'x', termineeLe: jour(`${f.annee}-12-20`) } })
    expect(await k2o(p, [2024, 2025, 2026])).toEqual([0.04, 0.04, 0.04])
  })
  it('moitié de 2023 en place, moitié de 2024 arrachée en octobre 2024 puis replantée en 2025 : 1,3 kg en 2025', async () => {
    const p = await planche('B4')
    await culture(e.Fraisier, p, 2023, '2023-03-15', '2023-06-15', { longueur: 50 })
    await culture(e.Fraisier, p, 2024, '2024-03-15', '2024-06-15', { longueur: 50, terminee: 'x', termineeLe: jour('2024-10-15') })
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { longueur: 50 })
    expect(await k2o(p, [2024, 2025])).toEqual([1.3, 1.3])
  })
  it('apport de mars 2026 noté sur l’ancienne fiche (2024) encore ouverte, fiche 2026 créée : il compte en 2026', async () => {
    const p = await planche('B5')
    const vieille = await culture(e.Fraisier, p, 2024, '2024-03-15', '2024-06-15')
    await culture(e.Fraisier, p, 2026, '2026-03-15', '2026-06-15')
    await epandre(p, '2026-03-20', 100, { cultureId: vieille.id })
    const [b25, b26] = await chargerBilansDePlanche(prisma, ferme, p, [2025, 2026])
    expect([b25.apports, b26.apports]).toEqual([0, 1])
  })

  // ---- Champ « Terminée le »
  it('date seule : sur une fiche ouverte, sans effet ; avec « terminee » à null, la fiche se rouvre sans date', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01')
    expect([(await envoyer('PUT', c.id, { termineeLe: '2025-05-05', versionLue: await version(c.id) })).status, await date(c.id)]).toEqual([200, null])
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: 'x', termineeLe: jour('2025-10-01') } })
    expect([(await envoyer('PUT', c.id, { terminee: null, termineeLe: '2025-09-01', versionLue: await version(c.id) })).status, await date(c.id)]).toEqual([200, null])
  })
  it('dates illisibles ou absurdes refusées (400), rien d’écrit', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'x', termineeLe: jour('2025-10-01') })
    const codes: Record<string, unknown> = {}
    for (const valeur of ['pas une date', 'demain', 12, '2026-02-31', '0026-05-01', '+012026-01-01']) {
      const r = await envoyer('PUT', c.id, { termineeLe: valeur, versionLue: await version(c.id) })
      codes[String(valeur)] = [r.status, (await date(c.id))?.toISOString().slice(0, 12) ?? null]
      await prisma.culture.update({ where: { id: c.id }, data: { termineeLe: jour('2025-10-01') } })
    }
    expect(codes).toEqual(Object.fromEntries(Object.keys(codes).map((v) => [v, [400, '2025-10-01T0']])))
  })
  it('fiche modifiée ailleurs : 409, la date ne bouge pas ; la version avance après une correction', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'x', termineeLe: jour('2025-10-01') })
    const lue = await version(c.id)
    expect((await envoyer('PUT', c.id, { termineeLe: '2025-09-01', versionLue: lue })).status).toBe(200)
    expect(await version(c.id)).toBe(lue + 1)
    expect((await envoyer('PUT', c.id, { termineeLe: '2025-08-01', versionLue: lue })).status).toBe(409)
    expect(await date(c.id)).toEqual(jour('2025-09-01'))
  })
  it('le PATCH n’accepte pas la date', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'x', termineeLe: jour('2025-10-01') })
    expect((await envoyer('PATCH', c.id, { termineeLe: '2024-01-01' })).status).toBe(400)
    expect((await envoyer('PATCH', c.id, { notes: 'x', termineeLe: '2024-01-01' })).status).toBe(200)
    expect(await date(c.id)).toEqual(jour('2025-10-01'))
  })
  it('instant proche de minuit (0 h 30 à Paris) : le jour lu à Paris, renvoyé, ne change pas l’instant', async () => {
    const instant = new Date('2026-12-30T23:30:00.000Z')
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'x', termineeLe: instant })
    for (const valeur of ['2026-12-31', instant.toISOString()]) expect((await envoyer('PUT', c.id, { notes: valeur, termineeLe: valeur, versionLue: await version(c.id) })).status).toBe(200)
    expect(await date(c.id)).toEqual(instant)
  })
  it('une date déjà en base dans le futur, renvoyée telle quelle, n’empêche pas de corriger une note', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'x', termineeLe: jour('2027-06-01') })
    expect((await envoyer('PUT', c.id, { notes: 'Paillé.', termineeLe: '2027-06-01T00:00:00.000Z', versionLue: await version(c.id) })).status).toBe(200)
  })
  it('clôture datée d’avant la plantation (année mal tapée) : refusée, ou au moins signalée', async () => {
    const p = await planche('T7')
    const c = await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { plantationFaite: false })
    const r = await envoyer('PUT', c.id, { terminee: 'x', termineeLe: '2024-11-15', versionLue: await version(c.id) })
    expect({ status: r.status, avertie: !!r.corps.warnings, besoin2025: await k2o(p, [2025]) }).not.toEqual({ status: 200, avertie: false, besoin2025: [0] })
  })
  it('clore sans jour par le formulaire (champ vide) : la base date de maintenant', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01')
    vi.useRealTimers()
    expect((await envoyer('PUT', c.id, { terminee: 'x', termineeLe: null, versionLue: await version(c.id) })).status).toBe(200)
    expect(Math.abs((await date(c.id))!.getTime() - Date.now())).toBeLessThan(120_000)
  })

  // ---- Historique
  it('vivace de 2020 sans année sur la fiche (ancienne ligne) : 2020 à 2026 se choisissent', async () => {
    const p = await planche('H1')
    await culture(e.Rhubarbe, p, null, '2020-04-01', null)
    expect((await historique(p)).yearsAvailable).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020])
  })
  it('rhubarbe de 1990 : la fenêtre lue (2016) borne les années ; une planche vide ne propose rien de faux', async () => {
    const p = await planche('H2'), vide = await planche('H2 vide')
    await culture(e.Rhubarbe, p, 1990, '1990-04-01', null)
    const a = (await historique(p)).yearsAvailable
    expect([a[0], a.at(-1), a.length, (await historique(vide)).yearsAvailable]).toEqual([2026, 2016, 11, []])
  })
})
