/**
 * Défauts relevés par la seconde contre-revue du bilan de fumure (2026-12-31),
 * sur PostgreSQL jetable : chaque essai rejoue le scénario du relecteur et
 * attend le comportement corrigé. Seule l'identité de session est simulée ;
 * l'horloge est figée au 31 décembre 2026.
 *
 * Les scénarios sont ceux d'origine : les cultures y sont créées sans aucune
 * étape cochée, comme le fait un utilisateur qui oublie de les cocher. Deux
 * essais ont changé avec les règles. Une clôture se date par `terminee_le`, la
 * colonne ajoutée par la correction. Et un fraisier prévu, jamais planté, puis
 * clos des années plus tard ne se distingue pas d'un fraisier planté sans
 * cocher l'étape : il compte jusqu'à sa clôture, sauf clos avant sa date ou
 * marqué « non significative ».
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
import { PUT as modifierCulture } from '@/app/api/cultures/[id]/route'
import { PUT as modifierEspece } from '@/app/api/especes/[id]/route'
import { POST as creerEspece } from '@/app/api/especes/route'
import { GET as exporter } from '@/app/api/export/route'
import { POST as importer } from '@/app/api/import/route'
import { lectureBilan } from '@/lib/fertilisation/affichage'
import { chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import { conseilRotationPlanche } from '@/lib/rotation/planche-advice'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const propre = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ')
const arrondi = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100)

describe.skipIf(!active)('bilan de fumure : défauts de la seconde contre-revue, PostgreSQL', () => {
  const ferme = randomUUID(), voisine = randomUUID(), m = ferme.slice(0, 8)
  const e: Record<string, string> = {}
  let compost = ''
  const planche = async (nom: string, extra: Record<string, unknown> = { largeur: 1, longueur: 100, surface: 100 }) =>
    (await prisma.planche.create({ data: { userId: ferme, nom: `${nom} ${m}`, ...extra } })).id
  const culture = (especeId: string, plancheId: string, annee: number | null, debut: string | null, fin: string | null, extra: Record<string, unknown> = {}) =>
    prisma.culture.create({ data: { userId: ferme, especeId, plancheId, annee, datePlantation: debut ? jour(debut) : null, dateRecolte: fin ? jour(fin) : null, finRecolte: fin ? jour(fin) : null, ...extra } as never })
  /** Clore une fiche tel jour : la base date la clôture de l'instant de l'écriture, sauf date fournie. */
  const clore = (id: number, le: string, marque = 'x') => prisma.$executeRaw`UPDATE cultures SET terminee = ${marque}, terminee_le = ${new Date(`${le}T10:00:00Z`)} WHERE id = ${id}`
  const epandre = (plancheId: string, date: string, kg: number) =>
    prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, date: jour(date), plancheId, fertilisantId: compost, intrantQuantite: kg, intrantUnite: 'kg' } as never })
  const bilan = async (p: string, annee: number, userId = ferme) => (await chargerBilansDePlanche(prisma, userId, p, [annee]))[0]
  const surfaces = (b: Awaited<ReturnType<typeof bilan>>) => b.cultures.map((c) => `${c.especeNom.split(' ')[0]} ${arrondi(c.surfaceM2)}`).sort()
  const historique = async (p: string) => (await lireHistorique(new NextRequest(`http://localhost/api/planches/${p}/history`), { params: Promise.resolve({ id: p }) })).json()

  beforeAll(async () => {
    session.userId = ferme
    for (const id of [ferme, voisine]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    for (const [nom, vivace, n, p, k] of [['Tomate', false, 110, 30, 160], ['Laitue', false, 90, 30, 90], ['Radis', false, 40, 10, 40], ['Fraisier', true, 80, 40, 130], ['Oignon', false, 100, 35, 90], ['Persil', false, 100, 40, 160]] as const) {
      e[nom] = (await prisma.espece.create({ data: { userId: ferme, nom: `${nom} ${m}`, partageCommunaute: true, vivace, besoinN: 3, besoinP: 3, besoinK: 3, besoinNKgHa: n, besoinP2o5KgHa: p, besoinK2oKgHa: k } })).id
    }
    e.Crosne = (await prisma.espece.create({ data: { userId: ferme, nom: `Crosne ${m}` } })).id
    compost = (await prisma.fertilisant.create({ data: { userId: ferme, nom: `Compost ${m}`, nomNormalise: `compost ${m}`, type: 'amendement_organique', n: 1, p: 0.5, k: 1 } })).id
  })
  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: [ferme, voisine] } } })
      await prisma.espece.deleteMany({ where: { id: { startsWith: `Catalogue ${m}` } } })
    } finally { await prisma.$disconnect() }
  })
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') }); Object.assign(session, { userId: ferme, role: 'USER' }) })
  afterEach(() => { vi.useRealTimers() })

  // ---- Vivaces closes -------------------------------------------------------
  it('fraisier avec une fiche par campagne, celle de 2025 close en février 2026 : 100 m² ne demandent pas deux fumures en 2026', async () => {
    const p = await planche('V1')
    const f25 = await culture(e.Fraisier, p, 2025, '2025-03-01', '2025-06-30')
    await culture(e.Fraisier, p, 2026, '2026-03-01', '2026-06-30')
    await clore(f25.id, '2026-02-20')
    const b = await bilan(p, 2026)
    expect({ surfaces: surfaces(b), k: arrondi(b.elements.k2o.besoin) }).toEqual({ surfaces: ['Fraisier 100'], k: 1.3 })
  })
  it('la même fiche de 2025 marquée « Vivace (continue) » : toujours une seule fumure en 2026', async () => {
    const p = await planche('V1b')
    const f25 = await culture(e.Fraisier, p, 2025, '2025-03-01', '2025-06-30')
    await culture(e.Fraisier, p, 2026, '2026-03-01', '2026-06-30')
    await clore(f25.id, '2025-11-15', 'v')
    expect(arrondi((await bilan(p, 2026)).elements.k2o.besoin)).toBe(1.3)
  })
  it('fiches 2023, 2024 et 2025 closes d’un coup fin 2026 : pas quatre fumures en 2026', async () => {
    const p = await planche('V1t')
    for (const a of [2023, 2024, 2025]) await clore((await culture(e.Fraisier, p, a, `${a}-03-01`, `${a}-06-30`)).id, '2026-12-30')
    await culture(e.Fraisier, p, 2026, '2026-03-01', '2026-06-30')
    expect(arrondi((await bilan(p, 2026)).elements.k2o.besoin)).toBe(1.3)
  })
  it('fraisier arraché le 15 février 2026, tomate en mai : 2026 ne demande pas une année entière de fraisier en plus', async () => {
    const p = await planche('V2')
    await clore((await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')).id, '2026-02-15')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    // Tomate 1,6 kg ; un mois et demi de fraisier ferait 0,16 kg de plus au pire.
    expect((await bilan(p, 2026)).elements.k2o.besoin).toBeLessThan(1.8)
  })
  it('clore un fraisier fin 2026 ne change pas les surfaces de 2025, où une laitue lui prenait de la place', async () => {
    const p = await planche('V3')
    const f = await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    await culture(e.Laitue, p, 2025, '2025-04-01', '2025-06-01')
    const ouvert = surfaces(await bilan(p, 2025))
    await clore(f.id, '2026-11-30')
    const clos = surfaces(await bilan(p, 2025))
    await clore(f.id, '2026-11-30', 'v')
    expect({ clos, continue_: surfaces(await bilan(p, 2025)) }).toEqual({ clos: ouvert, continue_: ouvert })
  })
  it('fraisier clos : la laitue de 2023 ne lui retire pas la moitié de ses 100 m² en 2025', async () => {
    const p = await planche('V4')
    const f = await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    await culture(e.Laitue, p, 2023, '2023-04-01', '2023-06-15')
    await clore(f.id, '2026-11-30')
    expect(surfaces(await bilan(p, 2025))).toEqual(['Fraisier 100'])
  })
  it('fraisier arraché en octobre 2024, note corrigée en 2026 : 2025 et 2026 ne redemandent pas sa fumure', async () => {
    const p = await planche('V5')
    const f = await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    await clore(f.id, '2024-10-01')
    const annees = async () => Promise.all([2024, 2025, 2026].map(async (a) => (await bilan(p, a)).cultures.length))
    const avant = await annees()
    const r = await modifierCulture(new NextRequest(`http://localhost/api/cultures/${f.id}`, { method: 'PUT', body: JSON.stringify({ notes: 'Arraché à l’automne 2024, plants donnés.', versionLue: f.version }), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: String(f.id) }) })
    expect(r.status, JSON.stringify(await r.clone().json()).slice(0, 300)).toBe(200)
    expect({ avant, apres: await annees() }).toEqual({ avant: [1, 0, 0], apres: [1, 0, 0] })
  })
  it('export puis import (fichier partiel) : la vivace close en 2024 ne redemande pas sa fumure jusqu’en 2026', async () => {
    const source = randomUUID(), cible = randomUUID()
    for (const id of [source, cible]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    try {
      const pl = await prisma.planche.create({ data: { userId: source, nom: `V6 ${m}`, largeur: 1, longueur: 100, surface: 100 } })
      const c = await prisma.culture.create({ data: { userId: source, especeId: e.Fraisier, plancheId: pl.id, annee: 2023, datePlantation: jour('2023-04-01') } })
      await clore(c.id, '2024-10-01')
      session.userId = source
      const fichier = await (await exporter(new NextRequest('http://localhost/api/export?format=json'))).text()
      session.userId = cible
      const corps = new FormData()
      corps.append('file', new File([fichier], 'export.json', { type: 'application/json' }))
      const r = await importer(new NextRequest('http://localhost/api/import', { method: 'POST', body: corps }))
      expect(r.status, JSON.stringify(await r.clone().json()).slice(0, 400)).toBe(200)
      const copie = await prisma.planche.findFirstOrThrow({ where: { userId: cible } })
      const annees = await Promise.all([2024, 2025, 2026].map(async (a) => (await bilan(copie.id, a, cible)).cultures.length))
      expect(annees).toEqual([1, 0, 0])
    } finally { await prisma.user.deleteMany({ where: { id: { in: [source, cible] } } }) }
  })
  it('persil (espèce non marquée vivace) déclaré « Vivace (continue) » en 2024 : il compte encore en 2025, comme sur le plan', async () => {
    const p = await planche('V7')
    await clore((await culture(e.Persil, p, 2024, '2024-04-01', '2024-10-30')).id, '2024-11-15', 'v')
    expect((await bilan(p, 2025)).cultures).toHaveLength(1)
  })

  it('fraisier prévu, jamais planté : clos avant sa date de plantation, ou marqué « non significative », il ne demande rien', async () => {
    const p = await planche('V8')
    // Prévu pour avril 2024, abandonné dès mars : la date n'a jamais été atteinte.
    const f = await culture(e.Fraisier, p, 2024, '2024-04-01', '2024-06-15')
    await clore(f.id, '2024-03-10')
    const annees = async () => Promise.all([2024, 2025, 2026].map(async (a) => (await bilan(p, a)).cultures.length))
    expect(await annees()).toEqual([0, 0, 0])
    // Laissé ouvert puis clos en mars 2026 : rien ne le distingue d'un fraisier planté sans cocher l'étape
    // (un oubli courant), il compte donc jusqu'à sa clôture.
    await clore(f.id, '2026-03-10')
    expect(await annees()).toEqual([1, 1, 1])
    // « Non significative » dit qu'il n'a jamais existé.
    await clore(f.id, '2026-03-10', 'NS')
    expect(await annees()).toEqual([0, 0, 0])
  })
  it('deux fiches de campagne laissées ouvertes se partagent la planche, une seule fumure', async () => {
    const p = await planche('V9')
    await culture(e.Fraisier, p, 2025, '2025-03-01', '2025-06-30')
    await culture(e.Fraisier, p, 2026, '2026-03-01', '2026-06-30')
    const b = await bilan(p, 2026)
    // La fiche de 2026 remplace celle de 2025 : une seule culture, toute la planche.
    expect({ surfaces: surfaces(b), k: arrondi(b.elements.k2o.besoin) }).toEqual({ surfaces: ['Fraisier 100'], k: 1.3 })
  })
  it('le partage de V1 avec la date de plantation recopiée d’une fiche à l’autre', async () => {
    const p = await planche('V10')
    const f25 = await culture(e.Fraisier, p, 2025, '2024-03-01', '2025-06-30')
    await culture(e.Fraisier, p, 2026, '2024-03-01', '2026-06-30')
    await clore(f25.id, '2026-02-20')
    expect(arrondi((await bilan(p, 2026)).elements.k2o.besoin)).toBe(1.3)
  })
  it('ail d’octobre 2025 (saison 2025) puis laitue de juillet 2026 : 200 kg de compost en mars 2026 sont à l’ail', async () => {
    const p = await planche('A3')
    const ail = (await prisma.espece.create({ data: { userId: ferme, nom: `Ail ${m}`, besoinNKgHa: 130, besoinP2o5KgHa: 45, besoinK2oKgHa: 200 } })).id
    await culture(ail, p, 2025, '2025-10-20', '2026-06-25')
    await culture(e.Laitue, p, 2026, '2026-07-10', '2026-09-10')
    await epandre(p, '2026-03-01', 200)
    const lu = async (a: number) => { const l = lectureBilan((await bilan(p, a)).elements.k2o); return propre(`${a} : ${l.titre} (${l.detail})`) }
    expect([await lu(2025), await lu(2026)]).toEqual(['2025 : Besoin couvert (besoin de 2 kg · apport de 2 kg)', '2026 : Il manque 0,9 kg (besoin de 0,9 kg · apport de 0 kg)'])
  })
  it('300 planches, 3 000 cultures, 3 000 apports', async () => {
    const u = randomUUID()
    await prisma.user.create({ data: { id: u, email: `${u}@example.invalid` } })
    try {
      await prisma.planche.createMany({ data: Array.from({ length: 300 }, (_, i) => ({ id: `${u}-${i}`, userId: u, nom: `P${i}`, largeur: 1, longueur: 20, surface: 20 })) })
      await prisma.culture.createMany({ data: Array.from({ length: 3000 }, (_, i) => ({ userId: u, especeId: i % 10 === 0 ? e.Fraisier : e.Tomate, plancheId: `${u}-${i % 300}`, annee: 2017 + Math.floor(i / 300), datePlantation: jour(`${2017 + Math.floor(i / 300)}-05-01`), dateRecolte: jour(`${2017 + Math.floor(i / 300)}-09-01`) })) })
      await prisma.intervention.createMany({ data: Array.from({ length: 3000 }, (_, i) => ({ userId: u, type: 'fertilisation', fait: true, date: jour(`${2022 + (i % 5)}-04-01`), plancheId: `${u}-${i % 300}`, fertilisantId: compost, intrantQuantite: 5, intrantUnite: 'kg' })) as never })
      const { chargerBilan } = await import('@/lib/fertilisation/charger-bilan')
      const t = performance.now(); const b = await chargerBilan(prisma, u, 2026)
      expect(b.planches.length).toBe(300)
      // Ordre de grandeur : quelques centaines de millisecondes ; une lecture qui dériverait en secondes se verrait ici.
      expect(performance.now() - t).toBeLessThan(5000)
    } finally { await prisma.user.deleteMany({ where: { id: u } }) }
  })

  // ---- Surfaces -------------------------------------------------------------
  it('une laitue prévue en 2027 sans dates ne redivise pas par deux la tomate de 2026 (radis intercalé trois semaines)', async () => {
    const p = await planche('S1')
    await culture(e.Tomate, p, 2026, '2026-05-01', '2026-09-30')
    await culture(e.Radis, p, 2026, '2026-05-01', '2026-05-22')
    const avant = surfaces(await bilan(p, 2026))
    await culture(e.Laitue, p, 2027, null, null)
    expect(surfaces(await bilan(p, 2026))).toEqual(avant)
  })
  it('un oignon de 2021 sans date de récolte ne retire pas la moitié du fraisier de 2026 (laitue en 2024)', async () => {
    const p = await planche('S2')
    await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    await culture(e.Laitue, p, 2024, '2024-08-01', '2024-10-01')
    const avant = surfaces(await bilan(p, 2026))
    await culture(e.Oignon, p, 2021, '2021-03-01', null)
    expect({ avant, apres: surfaces(await bilan(p, 2026)) }).toEqual({ avant: ['Fraisier 100'], apres: ['Fraisier 100'] })
  })
  it('planche de 100 m² occupée en entier par un crosne sans repère, laitue semée dessous : pas « Surface de la planche inconnue »', async () => {
    const p = await planche('S3')
    await culture(e.Crosne, p, 2026, '2026-04-01', '2026-10-30', { longueur: 100 })
    await culture(e.Laitue, p, 2026, '2026-04-01', '2026-06-15')
    const b = await bilan(p, 2026)
    expect(b.surfaceM2).toBe(100)
    expect(lectureBilan(b.elements.n).titre).not.toBe('Surface de la planche inconnue')
  })
  it('culture à longueur propre, planche sans dimensions, tomate seule', async () => {
    const [a, b] = [await planche('S4a'), await planche('S4b', {})]
    await culture(e.Tomate, a, 2026, '2026-05-10', '2026-09-30', { longueur: 40 })
    await culture(e.Laitue, a, 2026, '2026-05-10', '2026-09-30')
    await culture(e.Tomate, b, 2026, '2026-05-10', '2026-09-30')
    expect(surfaces(await bilan(a, 2026))).toEqual(['Laitue 60', 'Tomate 40'])
    expect(lectureBilan((await bilan(b, 2026)).elements.n).titre).toBe('Surface de la planche inconnue')
  })

  // ---- Campagne, état du sol, historique ------------------------------------
  it('couvert créé par la ferme (type « engrais vert », repères laissés vides) : le fumier de novembre sert la tomate suivante', async () => {
    const p = await planche('A1')
    const seigle = (await prisma.espece.create({ data: { userId: ferme, nom: `Seigle ${m}`, type: 'engrais_vert' } })).id
    await culture(seigle, p, 2025, '2025-09-10', '2026-04-01')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    await epandre(p, '2025-11-10', 160)
    expect(propre(lectureBilan((await bilan(p, 2026)).elements.k2o).titre)).toBe('Besoin couvert')
  })
  it('la ferme commence à noter en 2026, au juste besoin : trois tomates, un apport, pas « appauvri » d’après le bilan', async () => {
    const p = await planche('A2')
    for (const a of [2024, 2025, 2026]) await culture(e.Tomate, p, a, `${a}-05-10`, `${a}-09-30`)
    await epandre(p, '2026-04-01', 60) // 0,3 kg de P2O5 : tout le besoin de 2026
    expect(propre(lectureBilan((await bilan(p, 2026)).elements.p2o5).titre)).toBe('Besoin couvert')
    const sol = (await conseilRotationPlanche(p, ferme, 2027))!.advice.soilStatus
    expect({ p: sol.estimatedP, source: sol.sources?.p }).not.toEqual({ p: 'depleted', source: 'bilan' })
  })
  it('historique d’un fraisier de 2023 : les campagnes 2024 et 2025, où il demandait sa fumure, se choisissent aussi', async () => {
    const p = await planche('H1')
    await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    expect((await historique(p)).yearsAvailable).toEqual([2026, 2025, 2024, 2023])
  })

  // ---- Droits sur les repères -----------------------------------------------
  it('un membre n’écrit ni le catalogue commun ni l’espèce d’une autre ferme ; il écrit les siennes', async () => {
    const catalogue = await prisma.espece.create({ data: { id: `Catalogue ${m}`, nom: `Catalogue ${m}`, besoinNKgHa: 50 } })
    const put = (id: string, corps: object) => modifierEspece(new NextRequest(`http://localhost/api/especes/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id }) })
    expect((await put(catalogue.id, { besoinNKgHa: 999, version: catalogue.version })).status).toBe(403)
    session.userId = voisine
    const privee = await prisma.espece.findUniqueOrThrow({ where: { id: e.Crosne } }), partagee = await prisma.espece.findUniqueOrThrow({ where: { id: e.Tomate } })
    expect((await put(privee.id, { besoinNKgHa: 999, version: privee.version })).status).toBe(404)
    expect((await put(partagee.id, { besoinNKgHa: 999, version: partagee.version })).status).toBe(403)
    const cree = await creerEspece(new NextRequest('http://localhost/api/especes', { method: 'POST', body: JSON.stringify({ id: `Oca ${m}`, type: 'legume', vivace: false, aPlanifier: true, besoinNKgHa: 60, besoinP2o5KgHa: 0, besoinK2oKgHa: null, besoinRendementRef: 2 }), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({}) } as never)
    expect(cree.status, JSON.stringify(await cree.clone().json()).slice(0, 300)).toBe(201)
    const lue = await prisma.espece.findFirstOrThrow({ where: { userId: voisine, nom: `Oca ${m}` } })
    expect([lue.besoinNKgHa, lue.besoinP2o5KgHa, lue.besoinK2oKgHa, lue.besoinRendementRef]).toEqual([60, 0, null, 2])
    const refus = await Promise.all([{ besoinNKgHa: -1 }, { besoinK2oKgHa: 1501 }, { besoinRendementRef: 0 }].map(async (c) => { const r = await put(lue.id, { ...c, version: lue.version }); return [r.status, JSON.stringify((await r.json()).details?.fieldErrors)] }))
    expect(refus.map(([s]) => s)).toEqual([400, 400, 400])
    expect((await prisma.espece.findMany({ where: { id: { in: [catalogue.id, e.Crosne, e.Tomate] } }, select: { besoinNKgHa: true }, orderBy: { besoinNKgHa: 'asc' } })).map((x) => x.besoinNKgHa)).toEqual([50, 110, null])
  })
  it('import par un administrateur : écrit les repères, refuse un négatif sans rien écrire, et un vieux fichier ne les efface pas ; un membre ne les écrit pas', async () => {
    const id = `Catalogue ${m} import`
    const envoyer = async (espece: object, role: string) => {
      Object.assign(session, { userId: voisine, role })
      const corps = new FormData()
      corps.append('file', new File([JSON.stringify({ especes: [{ id, type: 'legume', vivace: false, ...espece }] })], 'f.json', { type: 'application/json' }))
      return (await importer(new NextRequest('http://localhost/api/import', { method: 'POST', body: corps }))).status
    }
    const lu = async () => { const x = await prisma.espece.findUnique({ where: { id } }); return x && [x.besoinNKgHa, x.besoinP2o5KgHa, x.besoinK2oKgHa, x.besoinRendementRef] }
    const etapes: unknown[] = []
    etapes.push([await envoyer({ besoinNKgHa: 10 }, 'USER') < 500, await lu()])
    etapes.push([await envoyer({ besoinNKgHa: 110, besoinP2o5KgHa: 30, besoinK2oKgHa: 160, besoinRendementRef: 5 }, 'ADMIN'), await lu()])
    etapes.push([await envoyer({ besoinNKgHa: -1 }, 'ADMIN'), await lu()])
    etapes.push([await envoyer({ besoinN: 4 }, 'ADMIN'), await lu()])
    expect(etapes).toEqual([[true, null], [200, [110, 30, 160, 5]], [400, [110, 30, 160, 5]], [200, [110, 30, 160, 5]]])
  })
})
