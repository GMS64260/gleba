/**
 * Défauts relevés par la troisième contre-revue du bilan de fumure
 * (2026-12-31), sur PostgreSQL jetable : le déclencheur de la date de clôture
 * dans toutes ses transitions, la migration rejouée sur une table peuplée,
 * l'import, puis les chiffres du bilan. Chaque essai rejoue le scénario du
 * relecteur et attend le comportement corrigé.
 *
 * Deux essais ont changé avec la correction : le jour de clôture se donne et se
 * corrige désormais dans la fiche (il n'était écrit que par la base), et une
 * fiche rouverte puis refermée se redate du jour, jusqu'à ce qu'on la corrige.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '', role: 'USER' }))
vi.mock('@/lib/auth-utils', async (original) => ({
  ...(await original<object>()),
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: session.role, estProprietaireExploitation: true } } }),
}))

import { GET as lireHistorique } from '@/app/api/planches/[id]/history/route'
import { PATCH as actionRapide, PUT as modifierCulture } from '@/app/api/cultures/[id]/route'
import { GET as exporter } from '@/app/api/export/route'
import { POST as importer } from '@/app/api/import/route'
import { chargerBilan, chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import { conseilRotationPlanche } from '@/lib/rotation/planche-advice'
import { ensurePlaceholderVariete } from '@/lib/varietes'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const arrondi = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100)
const MIGRATION = readFileSync(join(process.cwd(), 'prisma/migrations/20261231130000_cultures_date_cloture/migration.sql'), 'utf8')

describe.skipIf(!active)('bilan de fumure : défauts de la troisième contre-revue, PostgreSQL', () => {
  const ferme = randomUUID(), voisine = randomUUID(), m = ferme.slice(0, 8)
  const e: Record<string, string> = {}
  let compost = ''
  const planche = async (nom: string, userId = ferme) => (await prisma.planche.create({ data: { userId, nom: `${nom} ${m}`, largeur: 1, longueur: 100, surface: 100 } })).id
  const culture = (especeId: string, plancheId: string | null, annee: number | null, debut: string | null, fin: string | null, extra: Record<string, unknown> = {}) =>
    prisma.culture.create({ data: { userId: ferme, especeId, plancheId, annee, datePlantation: debut ? jour(debut) : null, dateRecolte: fin ? jour(fin) : null, finRecolte: fin ? jour(fin) : null, plantationFaite: true, ...extra } as never })
  const epandre = (plancheId: string | null, date: string, kg: number, extra: Record<string, unknown> = {}) =>
    prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, date: jour(date), plancheId, fertilisantId: compost, intrantQuantite: kg, intrantUnite: 'kg', ...extra } as never })
  const bilan = async (p: string, annee: number, userId = ferme) => (await chargerBilansDePlanche(prisma, userId, p, [annee]))[0]
  const historique = async (p: string) => (await lireHistorique(new NextRequest(`http://localhost/api/planches/${p}/history`), { params: Promise.resolve({ id: p }) })).json()
  const date = async (id: number) => (await prisma.culture.findUniqueOrThrow({ where: { id } })).termineeLe
  const requete = (id: number, methode: string, corps: object) => new NextRequest(`http://localhost/api/cultures/${id}`, { method: methode, body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } })

  beforeAll(async () => {
    session.userId = ferme
    for (const id of [ferme, voisine]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    for (const [nom, vivace, n, p, k] of [['Tomate', false, 110, 30, 160], ['Laitue', false, 90, 30, 90], ['Fraisier', true, 80, 40, 130], ['Asperge', true, 140, 30, 130]] as const) {
      e[nom] = (await prisma.espece.create({ data: { userId: ferme, nom: `${nom} ${m}`, partageCommunaute: true, vivace, besoinN: 3, besoinP: 3, besoinK: 3, besoinNKgHa: n, besoinP2o5KgHa: p, besoinK2oKgHa: k } })).id
    }
    compost = (await prisma.fertilisant.create({ data: { userId: ferme, nom: `Compost ${m}`, nomNormalise: `compost ${m}`, type: 'amendement_organique', n: 1, p: 0.5, k: 1 } })).id
  })
  afterAll(async () => { try { await prisma.user.deleteMany({ where: { id: { in: [ferme, voisine] } } }) } finally { await prisma.$disconnect() } })
  beforeEach(() => { Object.assign(session, { userId: ferme, role: 'USER' }) })
  afterEach(() => { vi.useRealTimers() })
  const le31decembre = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') })

  // ---- Déclencheur ----------------------------------------------------------
  it('toutes les transitions de la marque s’écrivent, et la date suit la règle annoncée', async () => {
    const MARQUES = [null, 'x', 'v', 'NS', '', 'X'] as const
    const ancienne = new Date('2024-05-05T08:00:00.000Z')
    const recente = (d: Date | null) => d !== null && Math.abs(Date.now() - d.getTime()) < 120_000
    const fautes: string[] = []
    for (const avant of MARQUES) for (const apres of MARQUES) for (const mode of ['update', 'updateMany', 'sql'] as const) {
      const c = await culture(e.Fraisier, null, 2024, null, null, { terminee: avant, termineeLe: ancienne })
      if (mode === 'update') await prisma.culture.update({ where: { id: c.id }, data: { terminee: apres } })
      else if (mode === 'updateMany') await prisma.culture.updateMany({ where: { id: c.id }, data: { terminee: apres } })
      else await prisma.$executeRaw`UPDATE cultures SET terminee = ${apres} WHERE id = ${c.id}`
      const d = await date(c.id)
      const juste = apres === null ? d === null : apres === avant ? d?.getTime() === ancienne.getTime() : recente(d)
      if (!juste) fautes.push(`${avant} → ${apres} (${mode}) : ${d?.toISOString()}`)
    }
    expect(fautes).toEqual([])
  })
  it('date fournie avec la clôture, date corrigée seule, date vidée, date posée sur une fiche ouverte', async () => {
    const c = await culture(e.Fraisier, null, 2024, null, null)
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: 'x', termineeLe: jour('2024-10-01') } })
    const fournie = await date(c.id)
    await prisma.culture.update({ where: { id: c.id }, data: { termineeLe: jour('2024-11-02') } })
    const corrigee = await date(c.id)
    await prisma.culture.update({ where: { id: c.id }, data: { termineeLe: null } })
    const videe = await date(c.id)
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: null, termineeLe: jour('2024-11-02') } })
    expect([fournie, corrigee, videe, await date(c.id)]).toEqual([jour('2024-10-01'), jour('2024-11-02'), jour('2024-11-02'), null])
  })
  it('l’instant posé est en UTC quel que soit le fuseau de la connexion', async () => {
    const c = await culture(e.Fraisier, null, 2024, null, null)
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE 'Pacific/Auckland'`)
      await tx.culture.update({ where: { id: c.id }, data: { terminee: 'x' } })
    })
    expect(Math.abs((await date(c.id))!.getTime() - Date.now())).toBeLessThan(120_000)
  })
  it('par l’application : clore en donnant le jour, arroser, rouvrir, refermer', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01')
    const appeler = async (methode: 'PUT' | 'PATCH', corps: object) => {
      const version = (await prisma.culture.findUniqueOrThrow({ where: { id: c.id } })).version
      const r = await (methode === 'PUT' ? modifierCulture : actionRapide)(requete(c.id, methode, { ...corps, ...(methode === 'PUT' ? { versionLue: version } : {}) }), { params: Promise.resolve({ id: String(c.id) }) })
      expect(r.status, JSON.stringify(await r.clone().json()).slice(0, 300)).toBe(200)
      return date(c.id)
    }
    // Le champ « Terminée le » de la fiche : le jour donné avec la clôture est retenu.
    const close = await appeler('PUT', { terminee: 'x', termineeLe: '2024-10-01' })
    const arrosee = await appeler('PATCH', { derniereIrrigation: '2026-05-01', aIrriguer: true })
    const rouverte = await appeler('PATCH', { terminee: null })
    const refermee = await appeler('PATCH', { terminee: 'v' })
    expect(close).toEqual(jour('2024-10-01'))
    expect(arrosee).toEqual(close)
    expect(rouverte).toBeNull()
    // Refermée par l'action rapide, sans jour donné : la base date de l'instant.
    expect(Math.abs(refermee!.getTime() - Date.now())).toBeLessThan(120_000)
  })
  it('le jour de clôture se corrige dans la fiche ; renvoyé tel quel il ne change rien, donné avec une nouvelle marque il est retenu, dans le futur il est refusé', async () => {
    const c = await culture(e.Fraisier, null, 2024, '2024-03-01', '2024-06-01', { terminee: 'v', termineeLe: new Date('2024-11-15T08:30:00.000Z') })
    const envoyer = async (corps: object) => {
      const version = (await prisma.culture.findUniqueOrThrow({ where: { id: c.id } })).version
      return modifierCulture(requete(c.id, 'PUT', { ...corps, versionLue: version }), { params: Promise.resolve({ id: String(c.id) }) })
    }
    // Le formulaire renvoie le jour qu'il a lu avec le reste : une note corrigée ne touche pas à l'instant en base.
    expect((await envoyer({ notes: 'Paillé.', termineeLe: '2024-11-15' })).status).toBe(200)
    expect(await date(c.id)).toEqual(new Date('2024-11-15T08:30:00.000Z'))
    // La « vivace continue » qu'on arrache sans donner de jour (le formulaire vide le champ) : la base date de l'instant.
    expect((await envoyer({ terminee: 'x', termineeLe: null })).status).toBe(200)
    expect(Math.abs((await date(c.id))!.getTime() - Date.now())).toBeLessThan(120_000)
    // Le même jour qu'en base, donné avec une nouvelle marque : c'est un choix, il est gardé.
    expect((await envoyer({ terminee: 'x', termineeLe: '2024-11-15' })).status).toBe(200)
    for (const terminee of ['v', 'x']) {
      expect((await envoyer({ terminee, termineeLe: '2024-11-15' })).status).toBe(200)
      expect((await date(c.id))!.toISOString().slice(0, 10)).toBe('2024-11-15')
    }
    // Corrigé à la main : un autre jour, retenu tel quel.
    expect((await envoyer({ terminee: 'x', termineeLe: '2025-10-20' })).status).toBe(200)
    expect(await date(c.id)).toEqual(jour('2025-10-20'))
    // Vidé, il garde sa valeur ; futur, il est refusé avec son message.
    expect((await envoyer({ termineeLe: null })).status).toBe(200)
    expect(await date(c.id)).toEqual(jour('2025-10-20'))
    const refus = await envoyer({ termineeLe: '2031-01-01' })
    expect([refus.status, (await refus.json()).error]).toEqual([400, 'La date de clôture ne peut pas être dans le futur.'])
    expect(await date(c.id)).toEqual(jour('2025-10-20'))
  })
  it('la migration entière se rejoue sur une table déjà peuplée (schéma d’essai, tout est annulé)', async () => {
    const sql = MIGRATION.split('\n').filter((l) => !l.startsWith('--')).join('\n')
    const [avantFonction, reste] = sql.split('CREATE FUNCTION'), [fonction, declencheur] = reste.split('$corps$;')
    const ordres = [...avantFonction.split(';'), `CREATE FUNCTION${fonction}$corps$`, ...declencheur.split(';')].map((o) => o.trim()).filter((o) => o && o !== 'BEGIN' && o !== 'COMMIT')
    let lu: unknown
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA essai_cloture_${m}`)
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO essai_cloture_${m}`)
      await tx.$executeRawUnsafe(`CREATE TABLE cultures (id int, terminee text, updated_at timestamp(3) NOT NULL)`)
      await tx.$executeRawUnsafe(`INSERT INTO cultures VALUES (1, 'x', '2024-10-01'), (2, NULL, '2024-10-01'), (3, 'v', '2023-01-01'), (4, '', '2022-01-01')`)
      for (const o of ordres) await tx.$executeRawUnsafe(o)
      await tx.$executeRawUnsafe(`UPDATE cultures SET updated_at = '2026-01-01'`)
      await tx.$executeRawUnsafe(`UPDATE cultures SET terminee = 'x' WHERE id = 2`)
      lu = await tx.$queryRawUnsafe(`SELECT id, to_char(terminee_le, 'YYYY-MM-DD') AS le, terminee_le > now() - interval '1 day' AS recente FROM cultures ORDER BY id`)
      throw new Error('annulation voulue')
    }).catch((err: Error) => { if (err.message !== 'annulation voulue') throw err })
    expect(ordres).toHaveLength(5)
    expect(lu).toMatchObject([{ id: 1, le: '2024-10-01' }, { id: 2, recente: true }, { id: 3, le: '2023-01-01' }, { id: 4, le: '2022-01-01' }])
    expect(await prisma.$queryRaw`SELECT 1 FROM pg_namespace WHERE nspname LIKE 'essai_cloture_%'`).toEqual([])
  })

  // ---- Import, export -------------------------------------------------------
  it('relire dans la même ferme un fichier d’avant la colonne, ou le sien, ne crée aucun doublon et ne déplace pas la clôture', async () => {
    const u = randomUUID()
    await prisma.user.create({ data: { id: u, email: `${u}@example.invalid` } })
    try {
      const p = await planche('I1', u)
      await prisma.culture.create({ data: { userId: u, especeId: e.Fraisier, plancheId: p, annee: 2023, datePlantation: jour('2023-04-01'), plantationFaite: true, terminee: 'x', termineeLe: jour('2024-10-01') } })
      session.userId = u
      const fichier = JSON.parse(await (await exporter(new NextRequest('http://localhost/api/export?format=json'))).text())
      expect((fichier.cultures ?? fichier.data?.cultures)[0].termineeLe).toBe('2024-10-01T00:00:00.000Z')
      const envoyer = async (contenu: object) => {
        const corps = new FormData()
        corps.append('file', new File([JSON.stringify(contenu)], 'f.json', { type: 'application/json' }))
        return (await importer(new NextRequest('http://localhost/api/import', { method: 'POST', body: corps }))).status
      }
      const ancien = JSON.parse(JSON.stringify(fichier))
      for (const c of ancien.cultures ?? ancien.data.cultures) delete c.termineeLe
      const sansCreation = JSON.parse(JSON.stringify(ancien))
      for (const c of sansCreation.cultures ?? sansCreation.data.cultures) delete c.createdAt
      const codes = [await envoyer(fichier), await envoyer(ancien), await envoyer(sansCreation)]
      const lues = await prisma.culture.findMany({ where: { userId: u } })
      expect({ codes, dates: lues.map((c) => c.termineeLe) }).toEqual({ codes: [200, 200, 200], dates: [jour('2024-10-01')] })
    } finally { await prisma.user.deleteMany({ where: { id: u } }) }
  })

  // ---- Chiffres du bilan ----------------------------------------------------
  it('fraisiers plantés en deux fois sur 100 m (50 m en 2024, 50 m en 2025) : 1,3 kg de potasse en 2026, pas 0,65', async () => {
    le31decembre()
    const p = await planche('B1')
    await culture(e.Fraisier, p, 2024, '2024-03-15', '2024-06-15', { longueur: 50 })
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { longueur: 50 })
    const b = await bilan(p, 2026)
    expect({ surfaces: b.cultures.map((c) => c.surfaceM2), k: arrondi(b.elements.k2o.besoin) }).toEqual({ surfaces: [50, 50], k: 1.3 })
  })
  it('fiche 2025 close sans étape cochée, fraisier de 2024 en place : 1,3 kg de potasse en 2025, pas 2,6', async () => {
    le31decembre()
    const p = await planche('B2')
    await culture(e.Fraisier, p, 2024, '2024-03-15', '2024-06-15')
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { plantationFaite: false, terminee: 'x', termineeLe: jour('2025-11-15') })
    expect(arrondi((await bilan(p, 2025)).elements.k2o.besoin)).toBe(1.3)
  })
  it('fraisier arraché le 15 avril 2026 pour une tomate du 10 mai : 2026 ne demande pas une année entière de fraisier en plus', async () => {
    le31decembre()
    const p = await planche('B3')
    await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15', { terminee: 'x', termineeLe: jour('2026-04-15') })
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    // Tomate 1,6 kg ; trois mois et demi de fraisier : 0,38 kg au pire.
    expect((await bilan(p, 2026)).elements.k2o.besoin).toBeLessThan(2)
  })

  it('une fiche par campagne sur toute la planche, variété vide sur l’une, « Non spécifiée » (posée par l’application) sur l’autre : une seule fumure en 2026', async () => {
    le31decembre()
    const p = await planche('B4')
    const repli = await ensurePlaceholderVariete(e.Fraisier, prisma as never)
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { longueur: 100 })
    await culture(e.Fraisier, p, 2026, '2026-03-15', '2026-06-15', { longueur: 100, varieteId: repli })
    const b = await bilan(p, 2026)
    expect({ surfaces: b.cultures.map((c) => c.surfaceM2), k: arrondi(b.elements.k2o.besoin) }).toEqual({ surfaces: [100], k: 1.3 })
  })
  it('la même variété sur les deux fiches', async () => {
    le31decembre()
    const p = await planche('B5')
    await culture(e.Fraisier, p, 2025, '2025-03-15', '2025-06-15', { longueur: 100 })
    await culture(e.Fraisier, p, 2026, '2026-03-15', '2026-06-15', { longueur: 100 })
    expect(arrondi((await bilan(p, 2026)).elements.k2o.besoin)).toBe(1.3)
  })
  it('fraisier arraché en 2024, fiche rouverte puis refermée plus tard : corriger « Terminée le » rend leurs bilans à 2025 et 2026', async () => {
    const p = await planche('B6')
    const c = await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15', { terminee: 'x', termineeLe: jour('2024-10-01') })
    const annees = async () => Promise.all([2024, 2025, 2026].map(async (a) => (await bilan(p, a)).cultures.length))
    for (const terminee of [null, 'x']) expect((await actionRapide(requete(c.id, 'PATCH', { terminee }), { params: Promise.resolve({ id: String(c.id) }) })).status).toBe(200)
    // Refermée aujourd'hui, la fiche dit que le fraisier est resté jusqu'à aujourd'hui.
    expect(await annees()).toEqual([1, 1, 1])
    const version = (await prisma.culture.findUniqueOrThrow({ where: { id: c.id } })).version
    expect((await modifierCulture(requete(c.id, 'PUT', { termineeLe: '2024-10-01', versionLue: version }), { params: Promise.resolve({ id: String(c.id) }) })).status).toBe(200)
    expect(await annees()).toEqual([1, 0, 0])
  })

  // ---- Historique -----------------------------------------------------------
  it('aspergeraie de 2014 encore en place : 2020 à 2025 se choisissent, comme 2026', async () => {
    le31decembre()
    const p = await planche('H1')
    await culture(e.Asperge, p, 2014, '2014-04-01', null)
    expect((await historique(p)).yearsAvailable).toEqual(expect.arrayContaining([2026, 2025, 2024, 2023, 2022, 2021, 2020]))
  })
  it('la même, plantée en 2018, se lit chaque année', async () => {
    le31decembre()
    const p = await planche('H2')
    await culture(e.Asperge, p, 2018, '2018-04-01', null)
    expect((await historique(p)).yearsAvailable).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018])
  })

  // ---- Cloisonnement, état du sol, coût --------------------------------------
  it('les fertilisations d’une autre ferme ne disent rien de celle-ci ; celles de la ferme, sur une autre planche, si', async () => {
    le31decembre()
    const p = await planche('S1'), autre = await planche('S1 autre'), chezElle = await planche('S1 voisine', voisine)
    for (const a of [2024, 2025, 2026]) await culture(e.Tomate, p, a, `${a}-05-10`, `${a}-09-30`)
    await epandre(p, '2026-04-01', 60)
    for (const a of [2024, 2025]) await epandre(chezElle, `${a}-04-01`, 60, { userId: voisine })
    // La voisine note aussi, par erreur ou par malice, sur la planche de cette ferme.
    await epandre(p, '2025-04-02', 500, { userId: voisine })
    const lu = async () => { const b = await bilan(p, 2026); const s = (await conseilRotationPlanche(p, ferme, 2027))!.advice.soilStatus; return { sansNote: b.cumul.campagnesSansNote, apport: arrondi(b.cumul.elements.p2o5.apport), p: s.sources?.p ?? null } }
    const avant = await lu()
    for (const a of [2024, 2025]) await epandre(autre, `${a}-04-01`, 60)
    expect({ avant, apres: await lu(), chezElle: (await chargerBilansDePlanche(prisma, voisine, p, [2026])).length }).toEqual({
      avant: { sansNote: [2024, 2025], apport: 0.3, p: null }, apres: { sansNote: [], apport: 0.3, p: 'bilan' }, chezElle: 0,
    })
    await prisma.intervention.deleteMany({ where: { userId: voisine } })
  })
  it('ferme et historique d’une planche donnent le même bilan ; coût d’un historique de 30 ans', async () => {
    const u = randomUUID()
    await prisma.user.create({ data: { id: u, email: `${u}@example.invalid` } })
    try {
      await prisma.planche.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ id: `${u}-${i}`, userId: u, nom: `P${i}`, largeur: 1, longueur: 20, surface: 20 })) })
      await prisma.culture.createMany({ data: Array.from({ length: 4000 }, (_, i) => { const a = 1997 + Math.floor(i / 200) + (i % 11); return { userId: u, especeId: i % 7 === 0 ? e.Fraisier : e.Tomate, plancheId: `${u}-${i % 200}`, annee: a, datePlantation: jour(`${a}-05-01`), dateRecolte: jour(`${a}-09-01`), plantationFaite: true } }) })
      await prisma.intervention.createMany({ data: Array.from({ length: 6000 }, (_, i) => ({ userId: u, type: 'fertilisation', fait: true, date: jour(`${1997 + (i % 30)}-04-01`), plancheId: `${u}-${i % 200}`, fertilisantId: compost, intrantQuantite: 5, intrantUnite: 'kg' })) as never })
      let t = performance.now()
      const parFerme = (await chargerBilan(prisma, u, 2020)).planches.find((x) => x.plancheId === `${u}-14`)!
      const msFerme = Math.round(performance.now() - t)
      t = performance.now()
      const historiques = await chargerBilansDePlanche(prisma, u, `${u}-14`, Array.from({ length: 31 }, (_, i) => 2026 - i))
      // Ordre de grandeur : une à deux centaines de millisecondes chacun.
      expect(Math.max(msFerme, performance.now() - t)).toBeLessThan(5000)
      expect(historiques.find((b) => b.annee === 2020)).toEqual(parFerme)
    } finally { await prisma.user.deleteMany({ where: { id: u } }) }
  })
})
