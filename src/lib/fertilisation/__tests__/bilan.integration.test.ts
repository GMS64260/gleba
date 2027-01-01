/**
 * Bilan de fumure lu sur PostgreSQL : besoins des cultures d'une planche,
 * apports rangés dans leur campagne, azote compté en azote disponible, et
 * rien d'une autre ferme. Seule l'identité de session est simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', async (original) => ({
  ...(await original<object>()),
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: 'USER', estProprietaireExploitation: true } } }),
}))

import { GET as lireFertilisation } from '@/app/api/maraichage/fertilisation/route'
import { GET as lireHistorique } from '@/app/api/planches/[id]/history/route'
import { PUT as modifierEspece } from '@/app/api/especes/[id]/route'
import { lectureBilan } from '@/lib/fertilisation/affichage'
import { chargerBilan, chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import { conseilRotationPlanche } from '@/lib/rotation/planche-advice'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const jour = (iso: string) => new Date(`${iso}T10:00:00.000Z`)
const propre = (texte: string) => texte.replace(/[\u00a0\u202f]/g, ' ')

describe.skipIf(!active)('bilan de fumure, PostgreSQL', () => {
  const ferme = randomUUID()
  const voisine = randomUUID()
  const marque = ferme.slice(0, 8)
  const ids = { planche: '', nue: '', sansDimension: '', tomate26: 0 }

  beforeAll(async () => {
    for (const id of [ferme, voisine]) await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    const espece = (nom: string, extra: Record<string, unknown> = {}) =>
      prisma.espece.create({ data: { userId: ferme, nom: `${nom} ${marque}`, ...extra } })
    const tomate = await espece('Tomate fictive', { besoinNKgHa: 110, besoinP2o5KgHa: 30, besoinK2oKgHa: 160, besoinRendementRef: 5 })
    const haricot = await espece('Haricot fictif', { familleId: null, besoinNKgHa: 30, besoinP2o5KgHa: 60, besoinK2oKgHa: 200, besoinRendementRef: 1.5 })
    const inconnue = await espece('Crosne fictif')
    // La famille des légumineuses existe ou non dans la base d'essai : on la pose pour le haricot.
    await prisma.famille.upsert({ where: { id: 'Fabaceae' }, update: {}, create: { id: 'Fabaceae' } })
    await prisma.espece.update({ where: { id: haricot.id }, data: { familleId: 'Fabaceae' } })

    const planche = await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 1', largeur: 1, longueur: 100 } })
    const nue = await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 2', largeur: 1, longueur: 20 } })
    const sansDimension = await prisma.planche.create({ data: { userId: ferme, nom: 'Nord 3' } })
    Object.assign(ids, { planche: planche.id, nue: nue.id, sansDimension: sansDimension.id })
    const culture = (especeId: string, plancheId: string, annee: number, debut: string, fin: string) =>
      prisma.culture.create({ data: { userId: ferme, especeId, plancheId, annee, datePlantation: jour(debut), dateRecolte: jour(fin), finRecolte: jour(fin) } })
    // 100 m² de tomate en 2025 puis en 2026, haricot en dérobé à l'automne 2026.
    await culture(tomate.id, planche.id, 2025, '2025-05-10', '2025-09-30')
    ids.tomate26 = (await culture(tomate.id, planche.id, 2026, '2026-05-10', '2026-09-15')).id
    await culture(haricot.id, planche.id, 2026, '2026-09-25', '2026-11-20')
    await culture(inconnue.id, nue.id, 2026, '2026-04-01', '2026-06-01')
    await culture(tomate.id, sansDimension.id, 2026, '2026-05-10', '2026-09-15')

    // Compost à 1 % d'azote dont un dixième disponible, 0,5 % de P2O5, 1 % de K2O.
    const compost = await prisma.fertilisant.create({ data: { userId: ferme, nom: `Compost ${marque}`, nomNormalise: `compost ${marque}`, type: 'amendement_organique', n: 1, p: 0.5, k: 1, nDisponiblePct: 10 } })
    // Engrais sans part disponible ni nature : tout son azote est compté.
    const engrais = await prisma.fertilisant.create({ data: { userId: ferme, nom: `Engrais ${marque}`, nomNormalise: `engrais ${marque}`, n: 10, p: 0, k: 0 } })
    const noter = (data: Record<string, unknown>) =>
      prisma.intervention.create({ data: { userId: ferme, type: 'fertilisation', fait: true, intrantUnite: 'kg', plancheId: planche.id, ...data } as never })
    // Fumure d'automne 2025, après la tomate 2025 : elle sert la tomate 2026.
    await noter({ date: jour('2025-11-05'), fertilisantId: compost.id, intrantQuantite: 100 })
    // Pendant la tomate 2026.
    await noter({ date: jour('2026-06-15'), fertilisantId: engrais.id, intrantQuantite: 5 })
    // Pendant la tomate 2025 : campagne 2025.
    await noter({ date: jour('2025-06-15'), fertilisantId: engrais.id, intrantQuantite: 3 })
    // Produit sans fiche, pendant la tomate 2026 : apport non compté.
    await noter({ date: jour('2026-07-01'), intrantNom: 'Purin du voisin', intrantQuantite: 10, intrantUnite: 'L' })
    // Seulement prévue : n'a rien apporté.
    await noter({ date: jour('2026-07-10'), fertilisantId: engrais.id, intrantQuantite: 99, fait: false })

    // La ferme voisine a une planche du même nom, bien fumée : rien ne doit en venir.
    const ailleurs = await prisma.planche.create({ data: { userId: voisine, nom: 'Nord 1', largeur: 1, longueur: 100 } })
    await prisma.intervention.create({ data: { userId: voisine, type: 'fertilisation', fait: true, date: jour('2026-06-15'), plancheId: ailleurs.id, fertilisantId: engrais.id, intrantQuantite: 500, intrantUnite: 'kg' } })
  })

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: [ferme, voisine] } } })
    } finally { await prisma.$disconnect() }
  })

  it('dit, par planche, le besoin des cultures de la campagne, ce qui a été reçu, et l’écart', async () => {
    const bilan = await chargerBilan(prisma, ferme, 2026)
    expect(bilan.planches.map((p) => [p.plancheNom, p.cultures.map((c) => c.especeNom.replace(` ${marque}`, ''))])).toEqual([
      ['Nord 1', ['Tomate fictive', 'Haricot fictif']],
      ['Nord 2', ['Crosne fictif']],
      ['Nord 3', ['Tomate fictive']],
    ])
    const [nord1, nord2, nord3] = bilan.planches

    // Azote : 110 kg/ha sur 100 m² de tomate = 1,1 kg ; le haricot, légumineuse, n'en demande pas.
    // Reçu : 100 kg de compost à 1 % dont 10 % disponibles = 0,1 kg, plus 5 kg d'engrais à 10 % comptés en entier = 0,5 kg.
    expect(nord1.elements.n.besoin).toBeCloseTo(1.1, 6)
    expect(nord1.elements.n.apport).toBeCloseTo(0.6, 6)
    expect(nord1.elements.n).toMatchObject({ besoinPartiel: false, apportPartiel: true })
    expect(propre(lectureBilan(nord1.elements.n).titre)).toBe('Il manque au plus 0,5 kg')
    // Phosphore : tomate 0,3 kg + haricot 60 kg/ha sur 100 m² = 0,6 kg ; reçu 0,5 kg du compost.
    expect(nord1.elements.p2o5.besoin).toBeCloseTo(0.9, 6)
    expect(nord1.elements.p2o5.apport).toBeCloseTo(0.5, 6)
    // Potasse : 1,6 + 2 = 3,6 kg ; reçu 1 kg.
    expect(nord1.elements.k2o.besoin).toBeCloseTo(3.6, 6)
    expect(nord1.elements.k2o.apport).toBeCloseTo(1, 6)
    // Trois apports rangés en 2026 : la fumure d'automne, l'engrais de juin, le purin non compté. Pas la saisie seulement prévue.
    expect(nord1.apports).toBe(3)
    expect(nord1.surfaceM2).toBe(100)

    // Espèce sans repère : besoin inconnu, pas nul.
    expect(nord2.elements.n).toMatchObject({ besoinInconnu: true, ecart: null })
    expect(lectureBilan(nord2.elements.n).titre).toBe('Besoin non renseigné')
    // Planche sans dimensions : la surface est inconnue, le besoin aussi.
    expect(nord3.cultures[0]).toMatchObject({ surfaceM2: null, besoin: { n: null, p2o5: null, k2o: null } })
    expect(nord3.elements.k2o.besoinInconnu).toBe(true)
  })

  it('range chaque apport dans sa campagne : l’engrais de juin 2025 ne compte pas en 2026, et inversement', async () => {
    const [b2025, b2026] = await chargerBilansDePlanche(prisma, ferme, ids.planche, [2025, 2026])
    expect(b2025.apports).toBe(1)
    expect(b2025.elements.n.apport).toBeCloseTo(0.3, 6)
    expect(b2025.elements.n.besoin).toBeCloseTo(1.1, 6)
    expect(b2026.apports).toBe(3)
    // Cumul des trois campagnes 2024 à 2026 : 2024 n'a ni culture ni apport.
    expect(b2026.cumul.campagnes).toEqual([2024, 2025, 2026])
    expect(b2026.cumul.elements.k2o.besoin).toBeCloseTo(1.6 + 3.6, 6)
    expect(b2026.cumul.elements.k2o.apport).toBeCloseTo(1, 6)
    expect(await chargerBilansDePlanche(prisma, voisine, ids.planche, [2026])).toEqual([])
  })

  it('la page Fertilisation rend le bilan de la campagne avec les apports de l’année', async () => {
    session.userId = ferme
    const reponse = await lireFertilisation(new NextRequest('http://localhost/api/maraichage/fertilisation?annee=2026'))
    expect(reponse.status).toBe(200)
    const corps = await reponse.json()
    expect(corps.bilan.annee).toBe(2026)
    expect(corps.bilan.planches.map((p: { plancheNom: string }) => p.plancheNom)).toEqual(['Nord 1', 'Nord 2', 'Nord 3'])
    // Les apports de l'année civile restent ceux de 2026 seulement : la fumure de novembre 2025 n'y est pas.
    expect(corps.total.apports).toBe(2)
    expect(JSON.stringify(corps)).not.toContain(voisine)

    session.userId = voisine
    const ailleurs = await (await lireFertilisation(new NextRequest('http://localhost/api/maraichage/fertilisation?annee=2026'))).json()
    expect(ailleurs.bilan.planches.map((p: { plancheNom: string; cultures: unknown[] }) => [p.plancheNom, p.cultures.length])).toEqual([['Nord 1', 0]])
    expect(ailleurs.bilan.planches[0].elements.n).toMatchObject({ sansCulture: true, ecart: null })
  })

  it('l’historique de la planche porte le bilan de chaque année affichable', async () => {
    session.userId = ferme
    const reponse = await lireHistorique(new NextRequest(`http://localhost/api/planches/${ids.planche}/history`), { params: Promise.resolve({ id: ids.planche }) })
    expect(reponse.status).toBe(200)
    const corps = await reponse.json()
    expect(corps.bilans.map((b: { annee: number }) => b.annee)).toEqual(corps.yearsAvailable)
    const de2026 = corps.bilans.find((b: { annee: number }) => b.annee === 2026)
    expect(de2026.cultures.map((c: { id: number }) => c.id)).toContain(ids.tomate26)
    expect(de2026.elements.k2o.besoin).toBeCloseTo(3.6, 6)
  })

  it('l’état du sol lit le bilan des trois campagnes précédentes quand il est sûr', async () => {
    // Visée 2027 : campagnes 2024 à 2026. Le purin sans fiche de 2026 n'est compté pour aucun élément :
    // le cumul est partiel, il ne prouve rien.
    const conseil = await conseilRotationPlanche(ids.planche, ferme, 2027)
    expect(conseil?.advice.soilStatus.sources).toBeUndefined()

    // Une fois le purin relié à une fiche, les trois apports comptent : le bilan devient sûr.
    const purin = await prisma.fertilisant.create({ data: { userId: ferme, nom: `Purin ${marque}`, nomNormalise: `purin ${marque}`, type: 'liquide', n: 0.08, p: 0.02, k: 0.15, densite: 1, nDisponiblePct: 60 } })
    await prisma.intervention.updateMany({ where: { userId: ferme, intrantNom: 'Purin du voisin' }, data: { fertilisantId: purin.id } })
    const apres = await conseilRotationPlanche(ids.planche, ferme, 2027)
    // Potasse : besoins 5,2 kg, reçus 1 kg : appauvri. Phosphore : 1,2 kg demandés, 0,5 reçus : appauvri.
    // L'azote ne se lit pas sur un cumul : il reste sur l'estimation par les cultures.
    expect(apres?.advice.soilStatus).toMatchObject({ estimatedN: 'normal', estimatedP: 'depleted', estimatedK: 'depleted', sources: { n: 'cultures', p: 'bilan', k: 'bilan' } })
  })

  it('une ferme renseigne la fumure de sa propre espèce : son besoin cesse d’être inconnu', async () => {
    session.userId = ferme
    const crosne = await prisma.espece.findFirstOrThrow({ where: { userId: ferme, nom: { startsWith: 'Crosne fictif' } }, select: { id: true, version: true, type: true, vivace: true, aPlanifier: true } })
    const corps = { type: crosne.type, vivace: crosne.vivace, aPlanifier: crosne.aPlanifier, version: crosne.version, besoinNKgHa: 80, besoinP2o5KgHa: 40, besoinK2oKgHa: 120, besoinRendementRef: 2 }
    const reponse = await modifierEspece(
      new NextRequest(`http://localhost/api/especes/${crosne.id}`, { method: 'PUT', body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }),
      { params: Promise.resolve({ id: crosne.id }) },
    )
    expect(reponse.status, JSON.stringify(await reponse.clone().json()).slice(0, 300)).toBe(200)
    const nord2 = (await chargerBilan(prisma, ferme, 2026)).planches.find((p) => p.plancheNom === 'Nord 2')!
    // 80 kg/ha sur 20 m² : 0,16 kg d'azote, là où le bilan disait « Besoin non renseigné ».
    expect(nord2.elements.n).toMatchObject({ besoinInconnu: false, besoinPartiel: false })
    expect(nord2.elements.n.besoin).toBeCloseTo(0.16, 6)
    expect(nord2.cultures[0].rendementRef).toBe(2)
    // Un repère négatif ou démesuré est refusé, avec un message.
    const refus = await modifierEspece(
      new NextRequest(`http://localhost/api/especes/${crosne.id}`, { method: 'PUT', body: JSON.stringify({ ...corps, version: crosne.version + 1, besoinNKgHa: -5 }), headers: { 'content-type': 'application/json' } }),
      { params: Promise.resolve({ id: crosne.id }) },
    )
    expect(refus.status).toBe(400)
  })
})