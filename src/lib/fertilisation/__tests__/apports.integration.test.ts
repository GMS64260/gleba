/**
 * Apports d'une ferme lus sur PostgreSQL : fertilisations du journal et lignes
 * importées réunies, planche retrouvée par identifiant, par ancien nom ou par
 * la culture, et rien d'une autre ferme.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { chargerApports } from '@/lib/fertilisation/charger-apports'
import { chargerSyntheseApports } from '@/lib/fertilisation/synthese'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const jour = (iso: string) => new Date(`${iso}T10:00:00.000Z`)

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('apports d’une ferme, PostgreSQL', () => {
  const ferme = randomUUID()
  const voisine = randomUUID()
  const compost = `Compost fictif ${ferme}`
  const ids = { p1: '', p2: '', culture: 0, lie: 0, parNom: 0, libre: 0, importe: 0 }

  beforeAll(async () => {
    for (const id of [ferme, voisine]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    await prisma.fertilisant.create({ data: { ...ficheNommee(compost), type: 'Amendement', n: 1.5, p: 0.8, k: 1.2 } })
    const espece = await prisma.espece.create({ data: { userId: ferme, nom: 'Courge fictive', uniteRendement: 'kg_m2' } })
    const p1 = await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 1', largeur: 1, longueur: 10 } })
    const p2 = await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 2', surface: 25 } })
    const culture = await prisma.culture.create({ data: { userId: ferme, especeId: espece.id, plancheId: p2.id, annee: 2026 } })
    Object.assign(ids, { p1: p1.id, p2: p2.id, culture: culture.id })

    const noter = (data: Record<string, unknown>) =>
      prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, date: jour('2026-03-10'), intrantUnite: 'kg', ...data } as never })
    ids.lie = (await noter({ plancheId: p1.id, fertilisantId: compost, intrantNom: compost, intrantQuantite: 20 })).id
    // Ancienne saisie : la planche est désignée par son nom, le type porte une majuscule.
    ids.parNom = (await noter({ type: 'Fertilisation', plancheId: 'Nord 1', fertilisantId: compost, intrantNom: compost, intrantQuantite: 500, intrantUnite: 'g', date: jour('2026-04-02') })).id
    // Notée sur la culture seule, avec un produit hors catalogue.
    ids.libre = (await noter({ cultureId: culture.id, intrantNom: 'Compost du voisin', intrantQuantite: 10, date: jour('2026-05-20') })).id
    // Ne comptent pas : prévue, autre type, autre année.
    await noter({ plancheId: p1.id, fertilisantId: compost, intrantQuantite: 99, fait: false, datePrevue: jour('2026-06-01') })
    await noter({ type: 'paillage', plancheId: p1.id, fertilisantId: compost, intrantQuantite: 99 })
    await noter({ plancheId: p1.id, fertilisantId: compost, intrantQuantite: 7, date: jour('2025-03-10') })
    ids.importe = (await prisma.fertilisation.create({ data: { userId: ferme, plancheId: p1.id, fertilisantId: compost, quantite: 100, date: jour('2026-02-01') } })).id

    const ailleurs = await prisma.planche.create({ data: { userId: voisine, nom: 'Nord 1', largeur: 1, longueur: 10 } })
    await prisma.intervention.create({ data: { userId: voisine, type: 'fertilisation', fait: true, date: jour('2026-03-10'), plancheId: ailleurs.id, fertilisantId: compost, intrantQuantite: 999, intrantUnite: 'kg' } })
    await prisma.fertilisation.create({ data: { userId: voisine, plancheId: ailleurs.id, fertilisantId: compost, quantite: 999, date: jour('2026-03-10') } })
  })

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [ferme, voisine] } } })
    await prisma.fertilisant.deleteMany({ where: { id: compost } })
    await prisma.$disconnect()
  })

  it('réunit saisies et imports de l’année, du plus récent au plus ancien, sans rien de la ferme voisine', async () => {
    const apports = await chargerApports(prisma, ferme, { annee: 2026 })
    expect(apports.map((a) => a.cle)).toEqual([`intervention:${ids.libre}`, `intervention:${ids.parNom}`, `intervention:${ids.lie}`, `import:${ids.importe}`])
    expect(apports.map((a) => a.plancheId)).toEqual([ids.p2, ids.p1, ids.p1, ids.p1])
    expect(apports.map((a) => a.kg)).toEqual([10, 0.5, 20, 100])
    expect(apports[0]).toMatchObject({ libelle: 'Compost du voisin', fertilisantId: null, nonCalcule: 'sans_fertilisant', n: null })
    expect(apports[2].n).toBeCloseTo(0.3, 10)
    expect(apports[2].p2o5).toBeCloseTo(0.16, 10)
    expect(apports[3]).toMatchObject({ source: 'import', unite: 'kg', nonCalcule: null })
    expect(apports[3].k2o).toBeCloseTo(1.2, 10)
  })

  it('borne par planche et par première année', async () => {
    const dePlanche = await chargerApports(prisma, ferme, { plancheIds: [ids.p1], depuisAnnee: 2025 })
    expect(dePlanche).toHaveLength(4)
    expect(dePlanche.every((a) => a.plancheId === ids.p1)).toBe(true)
    expect(await chargerApports(prisma, ferme, { plancheIds: [ids.p2], annee: 2025 })).toEqual([])
  })

  it('totalise par planche, avec la surface et les apports non comptés', async () => {
    const synthese = await chargerSyntheseApports(prisma, ferme, 2026)
    expect(synthese.planches.map((l) => [l.plancheNom, l.surfaceM2, l.total.apports, l.nonComptes])).toEqual([
      ['Nord 1', 10, 3, 0],
      ['Nord 2', 25, 1, 1],
    ])
    // 120,5 kg de compost à 1,5 % d'azote.
    expect(synthese.planches[0].total.n).toBeCloseTo(1.8075, 10)
    expect(synthese.planches[1].total).toMatchObject({ n: 0, partiels: ['n', 'p2o5', 'k2o'] })
    expect(synthese.total.apports).toBe(4)
    expect(synthese.nonComptes).toBe(1)
  })

  it('un fertilisant retiré du catalogue laisse la saisie, son nom et sa quantité', async () => {
    const autre = `Engrais fictif ${ferme}`
    await prisma.fertilisant.create({ data: { ...ficheNommee(autre), n: 5, p: 3, k: 2 } })
    const saisie = await prisma.intervention.create({
      data: { userId: ferme, type: 'fertilisation', fait: true, date: jour('2024-03-10'), plancheId: ids.p1, fertilisantId: autre, intrantNom: autre, intrantQuantite: 4, intrantUnite: 'kg' },
    })
    await prisma.fertilisant.delete({ where: { id: autre } })
    expect(await prisma.intervention.findUnique({ where: { id: saisie.id }, select: { fertilisantId: true, intrantNom: true, intrantQuantite: true } }))
      .toEqual({ fertilisantId: null, intrantNom: autre, intrantQuantite: 4 })
    const [apport] = await chargerApports(prisma, ferme, { annee: 2024 })
    expect(apport).toMatchObject({ libelle: autre, kg: 4, nonCalcule: 'sans_fertilisant', n: null })
  })
})
