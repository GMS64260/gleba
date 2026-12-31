/**
 * Défauts relevés par la contre-revue du bilan de fumure (2026-12-31), sur
 * PostgreSQL jetable : chaque essai rejoue le scénario du relecteur et attend
 * le comportement corrigé. Seule l'identité de session est simulée ; l'horloge
 * est figée au 31 décembre 2026 (l'état du sol et l'historique lisent l'année
 * en cours).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', async (original) => ({
  ...(await original<object>()),
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: 'USER', estProprietaireExploitation: true } } }),
}))

import { GET as lireHistorique } from '@/app/api/planches/[id]/history/route'
import { GET as lireFertilisation } from '@/app/api/maraichage/fertilisation/route'
import { lectureBilan } from '@/lib/fertilisation/affichage'
import { chargerBilan, chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import { REPERES_ESPECES } from '@/lib/fertilisation/reperes-especes'
import { conseilRotationPlanche } from '@/lib/rotation/planche-advice'
import { calculateRotationAdvice } from '@/lib/rotation'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const propre = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ')

describe.skipIf(!active)('bilan de fumure : défauts de la contre-revue, PostgreSQL', () => {
  const ferme = randomUUID(), voisine = randomUUID(), m = ferme.slice(0, 8)
  const e: Record<string, string> = {}
  let compost = ''
  const planche = async (nom: string, longueur = 100, userId = ferme) => (await prisma.planche.create({ data: { userId, nom: `${nom} ${m}`, largeur: 1, longueur, surface: longueur } })).id
  const culture = (especeId: string, plancheId: string, annee: number | null, debut: string | null, fin: string | null, extra: Record<string, unknown> = {}) =>
    prisma.culture.create({ data: { userId: ferme, especeId, plancheId, annee, datePlantation: debut ? jour(debut) : null, dateRecolte: fin ? jour(fin) : null, finRecolte: fin ? jour(fin) : null, plantationFaite: true, ...extra } as never })
  const epandre = (plancheId: string, date: string, kg: number, extra: Record<string, unknown> = {}) =>
    prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, date: jour(date), plancheId, fertilisantId: compost, intrantQuantite: kg, intrantUnite: 'kg', ...extra } as never })
  /** Conseil d'AVANT le lot : la même fonction, sans le bilan. */
  const avant = async (plancheId: string, annee: number, especeToCheck?: { id: string; familleId: string | null; besoinN: number | null }) => {
    const cultures = await prisma.culture.findMany({ where: { plancheId, userId: ferme, annee: { gte: annee - 10, lte: annee } }, include: { espece: { include: { famille: true } } } })
    return calculateRotationAdvice({ plancheId, targetYear: annee, allFamilies: [{ id: 'Fabaceae', intervalle: 4, couleur: null }], especeToCheck,
      cultures: cultures.map((c) => ({ annee: c.annee!, especeId: c.especeId, espece: { id: c.especeId, nom: c.espece.nom, familleId: c.espece.familleId, famille: null, besoinN: c.espece.besoinN, besoinP: c.espece.besoinP, besoinK: c.espece.besoinK } })) }).soilStatus
  }
  const etats = (s: { estimatedN: string; estimatedP: string; estimatedK: string; suggestion: string }) => ({ n: s.estimatedN, p: s.estimatedP, k: s.estimatedK, suggestion: s.suggestion })

  beforeAll(async () => {
    for (const id of [ferme, voisine]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    for (const f of ['Fabaceae', 'Solanaceae', 'Brassicaceae', 'Asteraceae']) await prisma.famille.upsert({ where: { id: f }, update: {}, create: { id: f } })
    const reperes = new Map(REPERES_ESPECES.map((r) => [r[0] as string, r]))
    // Espèces fictives aux repères du catalogue et aux notes 1-5 du catalogue.
    for (const [nom, familleId, n, p, k, vivace] of [['Tomate', 'Solanaceae', 4, 3, 4, false], ['Laitue', 'Asteraceae', 3, 2, 2, false], ['Radis', 'Brassicaceae', 2, 2, 2, false], ['Haricot', 'Fabaceae', 1, 2, 2, false], ['Pois', 'Fabaceae', 1, 2, 2, false], ['Fraisier', null, 3, 3, 4, true], ['Ail', null, 2, 2, 3, false]] as const) {
      const r = reperes.get(nom)!
      e[nom] = (await prisma.espece.create({ data: { userId: ferme, nom: `${nom} ${m}`, familleId, besoinN: n, besoinP: p, besoinK: k, vivace, besoinNKgHa: r[1], besoinP2o5KgHa: r[2], besoinK2oKgHa: r[3], besoinRendementRef: r[4] } })).id
    }
    compost = (await prisma.fertilisant.create({ data: { userId: ferme, nom: `Compost ${m}`, nomNormalise: `compost ${m}`, type: 'amendement_organique', n: 1, p: 0.5, k: 1 } })).id
  })
  afterAll(async () => { try { await prisma.user.deleteMany({ where: { id: { in: [ferme, voisine] } } }) } finally { await prisma.$disconnect() } })
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })

  it('ferme qui ne note pas ses fertilisations : l’état du sol ne bascule pas en « appauvri » partout', async () => {
    const p = await planche('I1')
    await culture(e.Laitue, p, 2024, '2024-04-01', '2024-06-01')
    await culture(e.Radis, p, 2025, '2025-04-01', '2025-05-10')
    await culture(e.Laitue, p, 2026, '2026-04-01', '2026-06-01')
    const conseil = await conseilRotationPlanche(p, ferme, 2027, e.Tomate)
    expect(etats(conseil!.advice.soilStatus)).toEqual(etats(await avant(p, 2027)))
    expect(conseil!.advice.especeAdvice!.status).toBe('safe')
  })

  it('deux légumineuses puis une tomate, rien d’épandu : pas « appauvri en azote, privilégiez les légumineuses »', async () => {
    const p = await planche('I2')
    await culture(e.Haricot, p, 2024, '2024-05-10', '2024-08-01')
    await culture(e.Pois, p, 2025, '2025-03-10', '2025-06-20')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    const s = (await conseilRotationPlanche(p, ferme, 2027))!.advice.soilStatus
    expect(s.estimatedN).not.toBe('depleted')
  })

  it('30 t/ha de compost à 1 % d’azote chaque année (300 kg N/ha/an) sur tomate : pas « appauvri en azote »', async () => {
    const p = await planche('I3')
    for (const a of [2024, 2025, 2026]) { await culture(e.Tomate, p, a, `${a}-05-10`, `${a}-09-30`); await epandre(p, `${a}-04-01`, 300) }
    const s = (await conseilRotationPlanche(p, ferme, 2027))!.advice.soilStatus
    expect(s.estimatedN).not.toBe('depleted')
  })

  it('fraisier seul sur sa planche en 2026 : la laitue de 2024 (ou celle prévue en 2028) ne lui retire pas la moitié de ses 100 m²', async () => {
    const [a, b] = [await planche('I4a'), await planche('I4b')]
    await culture(e.Fraisier, a, 2023, '2023-04-01', '2023-06-15')
    await culture(e.Laitue, a, 2024, '2024-08-01', '2024-10-01')
    await culture(e.Fraisier, b, 2023, '2023-04-01', '2023-06-15')
    await culture(e.Laitue, b, 2028, '2028-04-01', '2028-06-01')
    const lu = [a, b].map(async (p) => { const [bilan] = await chargerBilansDePlanche(prisma, ferme, p, [2026]); return { surface: bilan.cultures.map((c) => c.surfaceM2), n: propre(lectureBilan(bilan.elements.n).titre) } })
    expect(await Promise.all(lu)).toEqual([{ surface: [100], n: 'Il manque 0,8 kg' }, { surface: [100], n: 'Il manque 0,8 kg' }])
  })

  it('une culture « non significative » (NS) ne prend pas la moitié de la surface sans rien demander', async () => {
    const p = await planche('I5')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    await culture(e.Laitue, p, 2026, '2026-05-10', '2026-09-30', { terminee: 'NS' })
    const [b] = await chargerBilansDePlanche(prisma, ferme, p, [2026])
    expect(b.cultures.map((c) => [c.surfaceM2, c.besoin.n])).toEqual([[100, expect.closeTo(1.1, 6)]])
  })

  it('radis intercalé trois semaines dans une tomate de cinq mois : la tomate ne perd pas la moitié de son besoin', async () => {
    const p = await planche('I6')
    await culture(e.Tomate, p, 2026, '2026-05-01', '2026-09-30')
    await culture(e.Radis, p, 2026, '2026-05-01', '2026-05-22')
    const [b] = await chargerBilansDePlanche(prisma, ferme, p, [2026])
    // Attendu : au moins 90 % du besoin de la tomate seule (1,1 kg).
    expect(b.elements.n.besoin).toBeGreaterThan(1)
  })

  it('même campagne, deux écrans : le cumul de trois campagnes est le même', async () => {
    const p = await planche('I7')
    await culture(e.Tomate, p, 2021, '2021-05-10', '2021-09-30')
    // Ail de la campagne 2024, planté en octobre 2023 ; compost épandu en novembre 2022, sans culture entre les deux.
    await culture(e.Ail, p, 2024, '2023-10-20', '2024-06-20')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    await epandre(p, '2022-11-05', 300)
    session.userId = ferme
    const histo = await (await lireHistorique(new NextRequest(`http://localhost/api/planches/${p}/history`), { params: Promise.resolve({ id: p }) })).json()
    const page = await (await lireFertilisation(new NextRequest('http://localhost/api/maraichage/fertilisation?annee=2026'))).json()
    const parHistorique = histo.bilans.find((b: { annee: number }) => b.annee === 2026).cumul.elements.k2o.apport
    const parFerme = page.bilan.planches.find((b: { plancheId: string }) => b.plancheId === p).cumul.elements.k2o.apport
    expect(parFerme).toBeCloseTo(parHistorique, 6)
  })

  it('historique : une vivace de 2023 sans autre fiche se lit chaque année jusqu’à la campagne en cours, et un plan 2028 n’y ajoute que 2028', async () => {
    session.userId = ferme
    const lu = async (p: string) => (await lireHistorique(new NextRequest(`http://localhost/api/planches/${p}/history`), { params: Promise.resolve({ id: p }) })).json()
    const a = await planche('I8a'); await culture(e.Fraisier, a, 2023, '2023-04-01', '2023-06-15')
    const b = await planche('I8b'); await culture(e.Tomate, b, 2026, '2026-05-10', '2026-09-30'); await culture(e.Tomate, b, 2028, '2028-05-10', '2028-09-30')
    expect((await lu(a)).yearsAvailable).toEqual([2026, 2025, 2024, 2023])
    // Le plan de 2028 est proposé, 2027 (ni culture ni apport) ne l'est pas ; chaque année proposée a son bilan.
    // Quelle campagne l'écran montre par défaut se vérifie dans PlancheHistory.test.ts.
    const avecPlan = await lu(b)
    expect(avecPlan.yearsAvailable).toEqual([2028, 2026])
    expect(avecPlan.bilans.map((x: { annee: number; cultures: unknown[] }) => [x.annee, x.cultures.length])).toEqual([[2028, 1], [2026, 1]])
  })

  it('étanchéité : culture, apport et planche d’une autre ferme n’entrent pas dans le bilan', async () => {
    const p = await planche('I9')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    const chez = await planche('I9', 100, voisine)
    // Lignes forgées : la voisine vise la planche de la ferme.
    await prisma.culture.create({ data: { userId: voisine, especeId: e.Laitue, plancheId: p, annee: 2026, datePlantation: jour('2026-05-10'), dateRecolte: jour('2026-09-30') } })
    await prisma.intervention.create({ data: { userId: voisine, type: 'fertilisation', fait: true, date: jour('2026-06-01'), plancheId: p, fertilisantId: compost, intrantQuantite: 999, intrantUnite: 'kg' } })
    await prisma.fertilisation.create({ data: { userId: voisine, date: jour('2026-06-01'), plancheId: p, fertilisantId: compost, quantite: 999 } })
    const [b] = await chargerBilansDePlanche(prisma, ferme, p, [2026])
    expect([b.cultures.length, b.cultures[0].surfaceM2, b.apports]).toEqual([1, 100, 0])
    expect(await chargerBilansDePlanche(prisma, voisine, p, [2026])).toEqual([])
    expect((await chargerBilan(prisma, voisine, 2026)).planches.map((x) => x.plancheId)).not.toContain(p)
    expect(await conseilRotationPlanche(p, voisine, 2027)).toBeNull()
    expect(chez).toBeTruthy()
  })

  it('fuseaux : 31/12 à 23 h UTC (1er janvier à Paris) compte en 2027, aux deux bouts', async () => {
    const p = await planche('I10')
    await epandre(p, '2026-01-01', 10, { date: new Date('2026-12-31T23:00:00.000Z') })
    await epandre(p, '2026-01-01', 10, { date: new Date('2025-12-31T23:00:00.000Z') })
    const bilans = await chargerBilansDePlanche(prisma, ferme, p, [2025, 2026, 2027])
    expect(bilans.map((b) => b.apports)).toEqual([0, 1, 1])
  })

  it('clore un fraisier de 2023 fin 2026 ne réécrit pas le bilan de 2025 ni celui de 2026', async () => {
    const p = await planche('I13')
    const f = await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15')
    await epandre(p, '2025-03-01', 100)
    const lu = async () => (await chargerBilansDePlanche(prisma, ferme, p, [2025, 2026])).map((b) => propre(`${b.annee} : ${lectureBilan(b.elements.n).titre} (${lectureBilan(b.elements.n).detail})`))
    const ouvert = await lu()
    await prisma.culture.update({ where: { id: f.id }, data: { terminee: 'x' } })
    const clos = await lu()
    await prisma.culture.update({ where: { id: f.id }, data: { terminee: 'v' } })
    const continue_ = await lu()
    expect({ clos, continue_ }).toEqual({ clos: ouvert, continue_: ouvert })
  })

  it('fraisier clos remplacé par une tomate bien fumée au juste besoin des fraisiers : pas « enrichi » par oubli du fraisier', async () => {
    const p = await planche('I14')
    await culture(e.Fraisier, p, 2023, '2023-04-01', '2023-06-15', { terminee: 'x' })
    await culture(e.Radis, p, 2026, '2026-09-01', '2026-10-15')
    // Potasse apportée chaque printemps au besoin du fraisier : 1,3 kg (130 kg de compost à 1 % de K2O).
    for (const a of [2024, 2025, 2026]) await epandre(p, `${a}-03-01`, 130)
    const conseil = (await conseilRotationPlanche(p, ferme, 2027))!.advice.soilStatus
    expect(conseil.estimatedK).not.toBe('enriched')
  })

  it('moutarde d’hiver puis tomate : le fumier du 15 mars compte pour la tomate', async () => {
    const p = await planche('I15')
    const moutarde = (await prisma.espece.create({ data: { userId: ferme, nom: `Moutarde ${m}`, type: 'engrais_vert', besoinNKgHa: 0, besoinP2o5KgHa: 0, besoinK2oKgHa: 0 } })).id
    await culture(moutarde, p, 2025, '2025-09-10', '2026-04-01')
    await culture(e.Tomate, p, 2026, '2026-05-10', '2026-09-30')
    await epandre(p, '2026-03-15', 160)
    const lu = (await chargerBilansDePlanche(prisma, ferme, p, [2025, 2026])).map((b) => propre(`${b.annee} : ${lectureBilan(b.elements.k2o).titre} (${lectureBilan(b.elements.k2o).detail})`))
    expect(lu[1]).toBe('2026 : Besoin couvert (besoin de 1,6 kg · apport de 1,6 kg)')
  })

  it('planche sans dimensions, espèce au repère connu : la page de la ferme ne dit pas « Besoin non renseigné »', async () => {
    const pl = (await prisma.planche.create({ data: { userId: ferme, nom: `I17 ${m}` } })).id
    await culture(e.Tomate, pl, 2026, '2026-05-10', '2026-09-30')
    const [b] = await chargerBilansDePlanche(prisma, ferme, pl, [2026])
    expect(lectureBilan(b.elements.n).titre).not.toBe('Besoin non renseigné')
  })

  it('conseil pour 2028 demandé fin 2026 : la campagne 2027, pas commencée, ne fait pas basculer une planche fumée au besoin', async () => {
    const p = await planche('I18')
    // Phosphore : 300 g demandés par an, 60 kg de compost à 0,5 % = 300 g apportés en 2025 ; 2026 et 2027 : même besoin.
    for (const a of [2025, 2026, 2027]) await culture(e.Tomate, p, a, `${a}-05-10`, `${a}-09-30`)
    await epandre(p, '2025-04-01', 60); await epandre(p, '2026-04-01', 24)
    const [de2027, de2028] = [await conseilRotationPlanche(p, ferme, 2027), await conseilRotationPlanche(p, ferme, 2028)]
    expect(de2028!.advice.soilStatus.estimatedP).toBe(de2027!.advice.soilStatus.estimatedP)
  })
})
