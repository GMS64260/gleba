/**
 * Suppression d'un compte sur PostgreSQL (revue du 2026-12-22) : ce qui la
 * faisait échouer en erreur 500, et ce qu'elle ôtait chez les autres membres.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { GET as lireStocks, PATCH as ecrireStock } from '@/app/api/stocks/route'
import { COMMUNAUTE_USER_ID, purgerFichesDetachees, reprendreReferentielCommunaute, supprimerFichiersUtilisateur } from '@/lib/account-lifecycle'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { normalizeReferentielKey } from '@/lib/normalize'
import prisma from '@/lib/prisma'
import { PROPRIETAIRE_COMMUNAUTE } from '@/lib/referentiel-communaute'
import { refusSuppressionImpossible, supprimerCompteEnBase } from '@/lib/suppression-compte'
import { enregistrerStockVariete } from '@/lib/stocks/stock-variete'
import { ensurePlaceholderVariete } from '@/lib/varietes'

const session = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId } } }) }))

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname.startsWith('/gleba_tests')

const suite = `suppression-${randomUUID().slice(0, 8)}`
const comptes: string[] = []
async function membre() {
  const id = randomUUID()
  comptes.push(id)
  await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: 'Membre fictif' } })
  return id
}
const nom = (libelle: string) => {
  const n = `${libelle} ${suite} ${randomUUID().slice(0, 8)}`
  return { nom: n, nomNormalise: normalizeReferentielKey(n) }
}
const prive = (userId: string) => ({ userId, partageCommunaute: false })
const espece = (auteur: { userId: string; partageCommunaute: boolean } | object = {}) =>
  prisma.espece.create({ data: { ...nom('Espèce'), ...auteur } })
const especeAnimale = (userId: string) =>
  prisma.especeAnimale.create({ data: { id: randomUUID(), nom: `Animal ${suite}`, type: 'essai', production: 'essai', ...prive(userId) } })

/** Crée un usage chez le voisin et rend de quoi relire sa ligne. */
type Usage = (voisin: string, ficheId: string) => Promise<() => Promise<unknown>>
const lu = async <T extends { id: string | number }>(ligne: Promise<T>, relire: (id: T['id']) => Promise<unknown>) => {
  const { id } = await ligne
  return () => relire(id)
}

const USAGES_ESPECE: Array<[string, Usage]> = [
  ['une culture', (userId, especeId) => lu(prisma.culture.create({ data: { userId, especeId } }), (id) => prisma.culture.findUnique({ where: { id } }))],
  ['une récolte', (userId, especeId) => lu(prisma.recolte.create({ data: { userId, especeId, quantite: 2, date: new Date() } }), (id) => prisma.recolte.findUnique({ where: { id } }))],
  ['une sortie de stock', (userId, especeId) => lu(prisma.consommation.create({ data: { userId, especeId, quantite: 1, date: new Date() } }), (id) => prisma.consommation.findUnique({ where: { id } }))],
  ['un arbre', (userId, especeId) => lu(prisma.arbre.create({ data: { userId, especeId, nom: 'Arbre fictif', type: 'fruitier', posX: 1, posY: 1 } }), (id) => prisma.arbre.findUnique({ where: { id } }))],
  ['une campagne de plantation', (userId, especeId) => lu(prisma.campagnePlantation.create({ data: { userId, especeId, nom: 'Campagne fictive', typeFormation: 'verger' } }), (id) => prisma.campagnePlantation.findUnique({ where: { id } }))],
  ['un stock d’espèce', (userId, especeId) => lu(prisma.userStockEspece.create({ data: { userId, especeId } }), (id) => prisma.userStockEspece.findUnique({ where: { id } }))],
  ['une variété', (userId, especeId) => lu(prisma.variete.create({ data: { ...nom('Variété'), especeId, ...prive(userId) } }), (id) => prisma.variete.findUnique({ where: { id } }))],
  ['un itinéraire', (userId, especeId) => lu(prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId, ...prive(userId) } }), (id) => prisma.iTP.findUnique({ where: { id } }))],
]
const USAGES_ESPECE_ANIMALE: Array<[string, Usage]> = [
  ['un animal', (userId, especeAnimaleId) => lu(prisma.animal.create({ data: { userId, especeAnimaleId } }), (id) => prisma.animal.findUnique({ where: { id } }))],
  ['un lot', (userId, especeAnimaleId) => lu(prisma.lotAnimaux.create({ data: { userId, especeAnimaleId, quantiteInitiale: 3, quantiteActuelle: 3 } }), (id) => prisma.lotAnimaux.findUnique({ where: { id } }))],
  ['une campagne de reproduction', (userId, especeAnimaleId) => lu(prisma.campagneReproduction.create({ data: { userId, especeAnimaleId, nom: 'Campagne fictive', typeConduite: 'Monte naturelle', dateDebut: new Date() } }), (id) => prisma.campagneReproduction.findUnique({ where: { id } }))],
  ['une race', (userId, especeAnimaleId) => lu(prisma.raceAnimale.create({ data: { nom: `Race ${suite}`, especeAnimaleId, ...prive(userId) } }), (id) => prisma.raceAnimale.findUnique({ where: { id } }))],
]

/** Même geste que les routes : répétition à blanc, puis suppression. */
async function supprimer(userId: string) {
  expect(await refusSuppressionImpossible(userId)).toBeNull()
  const suppression = await supprimerCompteEnBase(userId)
  if (suppression instanceof NextResponse) throw new Error((await suppression.json()).error)
  expect(await prisma.user.count({ where: { id: userId } })).toBe(0)
  return suppression
}
const DETACHEE = { userId: COMMUNAUTE_USER_ID, partageCommunaute: false }

describe.skipIf(!active)('suppression d’un compte sur PostgreSQL', () => {
  afterAll(async () => {
    const dansLaSuite = { nom: { contains: suite } }
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.iTP.deleteMany({ where: dansLaSuite })
    await prisma.variete.deleteMany({ where: dansLaSuite })
    await prisma.raceAnimale.deleteMany({ where: dansLaSuite })
    await prisma.espece.deleteMany({ where: dansLaSuite })
    await prisma.especeAnimale.deleteMany({ where: dansLaSuite })
    await prisma.porteGreffe.deleteMany({ where: dansLaSuite })
    await prisma.$disconnect()
  })

  describe('fiche privée dont un autre membre se sert : détachée, toujours privée, rien ne change chez lui', () => {
    it.each(USAGES_ESPECE)('espèce citée par %s', async (_, usage) => {
      const [partant, voisin] = [await membre(), await membre()]
      const fiche = await espece(prive(partant))
      const relire = await usage(voisin, fiche.id)
      const avant = await relire()

      await supprimer(partant)

      expect(avant).toBeTruthy()
      expect(await relire()).toEqual(avant)
      expect(await prisma.espece.findUnique({ where: { id: fiche.id } })).toMatchObject(DETACHEE)
    })

    it.each(USAGES_ESPECE_ANIMALE)('espèce animale citée par %s', async (_, usage) => {
      const [partant, voisin] = [await membre(), await membre()]
      const fiche = await especeAnimale(partant)
      const relire = await usage(voisin, fiche.id)
      const avant = await relire()

      await supprimer(partant)

      expect(avant).toBeTruthy()
      expect(await relire()).toEqual(avant)
      expect(await prisma.especeAnimale.findUnique({ where: { id: fiche.id } })).toMatchObject(DETACHEE)
    })

    it('variété, itinéraire et race : la culture, le stock et l’animal du voisin les gardent, avec leur espèce', async () => {
      const [partant, voisin] = [await membre(), await membre()]
      const fiche = await espece(prive(partant))
      const enCulture = await prisma.variete.create({ data: { ...nom('Variété'), especeId: fiche.id, ...prive(partant) } })
      const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: fiche.id, ...prive(partant) } })
      const culture = await prisma.culture.create({ data: { userId: voisin, especeId: fiche.id, varieteId: enCulture.id, itpId: itp.id } })
      // Seul un stock du voisin retient cette variété et, par elle, son espèce.
      const autreFiche = await espece(prive(partant))
      const enStock = await prisma.variete.create({ data: { ...nom('Variété'), especeId: autreFiche.id, ...prive(partant) } })
      const stock = await prisma.userStockVariete.create({ data: { userId: voisin, varieteId: enStock.id } })
      const animale = await especeAnimale(partant)
      const race = await prisma.raceAnimale.create({ data: { nom: `Race ${suite}`, especeAnimaleId: animale.id, ...prive(partant) } })
      const animal = await prisma.animal.create({ data: { userId: voisin, especeAnimaleId: animale.id, raceAnimaleId: race.id } })

      await supprimer(partant)

      expect(await prisma.culture.findUnique({ where: { id: culture.id } })).toEqual(culture)
      expect(await prisma.userStockVariete.findUnique({ where: { id: stock.id } })).toEqual(stock)
      expect(await prisma.animal.findUnique({ where: { id: animal.id } })).toEqual(animal)
      for (const id of [enCulture.id, enStock.id]) expect(await prisma.variete.findUnique({ where: { id } })).toMatchObject(DETACHEE)
      for (const id of [fiche.id, autreFiche.id]) expect(await prisma.espece.findUnique({ where: { id } })).toMatchObject(DETACHEE)
      expect(await prisma.iTP.findUnique({ where: { id: itp.id } })).toMatchObject(DETACHEE)
      expect(await prisma.raceAnimale.findUnique({ where: { id: race.id } })).toMatchObject(DETACHEE)
    })

    it('porte-greffe : l’arbre et la campagne de plantation du voisin le gardent', async () => {
      const [partant, voisin] = [await membre(), await membre()]
      const porteGreffe = (libelle: string) =>
        prisma.porteGreffe.create({ data: { nom: nom(libelle).nom, vigueur: 3, precocite: 3, ...prive(partant) } })
      const [deLArbre, deLaCampagne, sansUsage] = [await porteGreffe('Arbre'), await porteGreffe('Campagne'), await porteGreffe('Seul')]
      const arbre = await prisma.arbre.create({ data: { userId: voisin, porteGreffeId: deLArbre.id, nom: 'Arbre fictif', type: 'fruitier', posX: 1, posY: 1 } })
      const campagne = await prisma.campagnePlantation.create({ data: { userId: voisin, porteGreffeId: deLaCampagne.id, nom: 'Campagne fictive', typeFormation: 'verger' } })
      await prisma.arbre.create({ data: { userId: partant, porteGreffeId: sansUsage.id, nom: 'Arbre fictif', type: 'fruitier', posX: 1, posY: 1 } })

      await supprimer(partant)

      expect(await prisma.arbre.findUnique({ where: { id: arbre.id } })).toEqual(arbre)
      expect(await prisma.campagnePlantation.findUnique({ where: { id: campagne.id } })).toEqual(campagne)
      for (const id of [deLArbre.id, deLaCampagne.id]) expect(await prisma.porteGreffe.findUnique({ where: { id } })).toMatchObject(DETACHEE)
      expect(await prisma.porteGreffe.count({ where: { id: sansUsage.id } })).toBe(0)
    })
  })

  // La variété « Non spécifiée » naît d'office, avec le partage de l'espèce ; le retrait de l'espèce ne la change pas.
  it('une espèce repassée en privé ne revient pas dans le catalogue commun par sa variété « Non spécifiée »', async () => {
    const [partant, voisin] = [await membre(), await membre()]
    const partagee = { userId: partant, partageCommunaute: true }
    const [servie, seule] = [await espece(partagee), await espece(partagee)]
    const [varieteServie, varieteSeule] = [await ensurePlaceholderVariete(servie.id), await ensurePlaceholderVariete(seule.id)]
    const culture = await prisma.culture.create({ data: { userId: voisin, especeId: servie.id, varieteId: varieteServie } })
    await prisma.culture.create({ data: { userId: partant, especeId: seule.id, varieteId: varieteSeule } })
    await prisma.espece.updateMany({ where: { userId: partant }, data: { partageCommunaute: false } })

    await supprimer(partant)

    expect(await prisma.culture.findUnique({ where: { id: culture.id } })).toEqual(culture)
    expect(await prisma.espece.findUnique({ where: { id: servie.id } })).toMatchObject(DETACHEE)
    expect(await prisma.variete.findUnique({ where: { id: varieteServie } })).toMatchObject(DETACHEE)
    // Personne d'autre ne s'en servait : effacées avec le compte.
    expect(await prisma.espece.count({ where: { id: seule.id } })).toBe(0)
    expect(await prisma.variete.count({ where: { id: varieteSeule } })).toBe(0)
  })

  it('stock de semences : le voisin garde à l’écran les variétés dont il se sert, après le départ de l’auteur', async () => {
    const [partant, voisin, tiers] = [await membre(), await membre(), await membre()]
    const partagee = { userId: partant, partageCommunaute: true }
    const fiche = await espece(partagee)
    const variete = () => prisma.variete.create({ data: { ...nom('Variété'), especeId: fiche.id, ...partagee } })
    const [nonSpecifiee, proposee, retiree] = [await ensurePlaceholderVariete(fiche.id), (await variete()).id, (await variete()).id]
    const enStock = [nonSpecifiee, proposee, retiree]
    // Sans stock saisi : celle d'une de ses cultures, et la sienne.
    const cultivee = (await variete()).id
    await prisma.culture.create({ data: { userId: voisin, especeId: fiche.id, varieteId: cultivee } })
    const sienne = (await prisma.variete.create({ data: { ...nom('Variété'), especeId: fiche.id, ...prive(voisin) } })).id
    const utilisees = [...enStock, cultivee, sienne]
    for (const varieteId of enStock) await prisma.userStockVariete.create({ data: { userId: voisin, varieteId, stockGraines: 200 } })
    await prisma.variete.update({ where: { id: retiree }, data: { partageCommunaute: false } })
    await prisma.espece.update({ where: { id: fiche.id }, data: { partageCommunaute: false } })
    await supprimer(partant)

    const adresse = 'http://localhost/api/stocks'
    const lus = async (userId: string) => {
      session.userId = userId
      const lignes: Array<{ id: string; stockGraines: number | null }> = (await (await lireStocks(new NextRequest(adresse))).json()).graines
      return Object.fromEntries(lignes.filter((l) => utilisees.includes(l.id)).map((l) => [l.id, l.stockGraines]))
    }
    const corriger = async (userId: string, id: string) => {
      session.userId = userId
      return (await ecrireStock(new NextRequest(adresse, { method: 'PATCH', body: JSON.stringify({ type: 'graines', id, stock: 150 }) }))).status
    }
    expect(await lus(voisin)).toEqual({ [nonSpecifiee]: 200, [proposee]: 200, [retiree]: 200, [cultivee]: null, [sienne]: null })
    for (const id of utilisees) expect(await corriger(voisin, id)).toBe(200)
    expect(await lus(voisin)).toEqual(Object.fromEntries(utilisees.map((id) => [id, 150])))
    // Un autre membre n'y lit pas le nom d'une espèce privée, et ne peut pas y poser de stock.
    expect(await lus(tiers)).toEqual({})
    for (const id of utilisees) expect(await corriger(tiers, id)).toBe(404)
  })

  it('un itinéraire, une variété et une race restés partagés gardent leur espèce, qui reste privée', async () => {
    const partant = await membre()
    const partagee = { userId: partant, partageCommunaute: true }
    const [fiche, autreFiche, animale] = [await espece(prive(partant)), await espece(prive(partant)), await especeAnimale(partant)]
    const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: fiche.id, ...partagee } })
    const variete = await prisma.variete.create({ data: { ...nom('Variété'), especeId: autreFiche.id, ...partagee } })
    const race = await prisma.raceAnimale.create({ data: { nom: nom('Race').nom, especeAnimaleId: animale.id, ...partagee } })

    await supprimer(partant)

    const reprise = { userId: COMMUNAUTE_USER_ID, partageCommunaute: true }
    expect(await prisma.iTP.findUnique({ where: { id: itp.id } })).toMatchObject({ ...reprise, especeId: fiche.id })
    expect(await prisma.variete.findUnique({ where: { id: variete.id } })).toMatchObject({ ...reprise, especeId: autreFiche.id })
    expect(await prisma.raceAnimale.findUnique({ where: { id: race.id } })).toMatchObject({ ...reprise, especeAnimaleId: animale.id })
    for (const id of [fiche.id, autreFiche.id]) expect(await prisma.espece.findUnique({ where: { id } })).toMatchObject(DETACHEE)
    expect(await prisma.especeAnimale.findUnique({ where: { id: animale.id } })).toMatchObject(DETACHEE)
  })

  it('une fiche détachée part quand plus personne ne s’en sert, sauf si la modération l’a retirée', async () => {
    const [partant, voisin] = [await membre(), await membre()]
    const especes = [await espece(prive(partant)), await espece(prive(partant)), await espece(prive(partant)), await espece(prive(partant))]
    const [quittee, encoreServie, signalee, innocentee] = especes
    const variete = await prisma.variete.create({ data: { ...nom('Variété'), especeId: quittee.id, ...prive(partant) } })
    const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: quittee.id, ...prive(partant) } })
    const porteGreffe = await prisma.porteGreffe.create({
      data: { nom: nom('Porte-greffe').nom, vigueur: 3, precocite: 3, ...prive(partant), especes: { create: { especeId: quittee.id } } },
    })
    const animale = await especeAnimale(partant)
    const race = await prisma.raceAnimale.create({ data: { nom: nom('Race').nom, especeAnimaleId: animale.id, ...prive(partant) } })
    await prisma.culture.create({ data: { userId: voisin, especeId: quittee.id, varieteId: variete.id, itpId: itp.id } })
    await prisma.culture.createMany({ data: [signalee, innocentee].map((e) => ({ userId: voisin, especeId: e.id })) })
    await prisma.arbre.create({ data: { userId: voisin, porteGreffeId: porteGreffe.id, nom: 'Arbre fictif', type: 'fruitier', posX: 1, posY: 1 } })
    await prisma.animal.create({ data: { userId: voisin, especeAnimaleId: animale.id, raceAnimaleId: race.id } })
    await prisma.recolte.create({ data: { userId: voisin, especeId: encoreServie.id, quantite: 2, date: new Date() } })
    const signalement = { userId: voisin, refType: 'ESPECE' as const, motif: 'Essai' }
    await prisma.signalement.create({ data: { ...signalement, refId: signalee.id, statut: 'traite' } })
    await prisma.signalement.create({ data: { ...signalement, refId: innocentee.id, statut: 'rejete' } })
    const partagee = await espece({ userId: partant, partageCommunaute: true })
    await supprimer(partant)
    const restent = async () => ({
      especes: await prisma.espece.count({ where: { id: { in: especes.map((e) => e.id) } } }),
      autres: await prisma.variete.count({ where: { id: variete.id } }) + await prisma.iTP.count({ where: { id: itp.id } })
        + await prisma.porteGreffe.count({ where: { id: porteGreffe.id } }) + await prisma.raceAnimale.count({ where: { id: race.id } })
        + await prisma.especeAnimale.count({ where: { id: animale.id } }),
    })

    await purgerFichesDetachees(prisma)
    expect(await restent()).toEqual({ especes: 4, autres: 5 })

    await prisma.culture.deleteMany({ where: { userId: voisin } })
    await prisma.arbre.deleteMany({ where: { userId: voisin } })
    await prisma.animal.deleteMany({ where: { userId: voisin } })
    await purgerFichesDetachees(prisma)

    expect(await restent()).toEqual({ especes: 2, autres: 0 })
    expect(await prisma.espece.count({ where: { id: { in: [quittee.id, innocentee.id] } } })).toBe(0)
    // Les fiches partagées ne sont pas concernées, même sans usage.
    expect(await prisma.espece.count({ where: { id: partagee.id } })).toBe(1)
  })

  describe('sauvegarde d’un membre qui se sert d’une fiche retirée du partage', () => {
    const sauvegarde = async (userId: string) => JSON.parse(JSON.stringify(await exportAccount(userId)))
    const copie = (userId: string) => ({ userId, partageCommunaute: false })

    it('il la restaure sur un compte neuf : cultures, stocks et animaux reviennent sur ses propres copies', async () => {
      const [partant, voisin, neuf] = [await membre(), await membre(), await membre()]
      const fiche = await espece(prive(partant))
      // Un itinéraire dont les semaines ne passent plus le contrôle n'empêche rien : il n'est pas dans le fichier.
      const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: fiche.id, semaineSemis: 10, semainePlantation: 10, semaineRecolte: 30, ...prive(partant) } })
      await prisma.espece.update({ where: { id: fiche.id }, data: { typeCultureSemis: 'pepiniere_puis_repiquage' } })
      await prisma.culture.create({ data: { userId: voisin, especeId: fiche.id, itpId: itp.id } })
      // Le stock ne cite que la variété : son espèce doit suivre.
      const autreFiche = await espece(prive(partant))
      const enStock = await prisma.variete.create({ data: { ...nom('Variété'), especeId: autreFiche.id, ...prive(partant) } })
      await prisma.userStockVariete.create({ data: { userId: voisin, varieteId: enStock.id } })
      const animale = await especeAnimale(partant)
      await prisma.animal.create({ data: { userId: voisin, especeAnimaleId: animale.id } })
      // Sa propre variété, sans usage, sous une espèce retirée.
      const sousFiche = await espece(prive(partant))
      const sienne = await prisma.variete.create({ data: { ...nom('Variété'), especeId: sousFiche.id, ...prive(voisin) } })
      await supprimer(partant)

      const fichier = await sauvegarde(voisin)
      expect(fichier.stats.Espece).toBe(fichier.data.Espece.length)
      await importAccount(neuf, fichier)

      const culture = await prisma.culture.findFirstOrThrow({ where: { userId: neuf }, include: { espece: true } })
      expect(culture).toMatchObject({ itpId: null, espece: { ...copie(neuf), nom: fiche.nom } })
      const stock = await prisma.userStockVariete.findFirstOrThrow({ where: { userId: neuf }, include: { variete: { include: { espece: true } } } })
      expect(stock.variete).toMatchObject({ ...copie(neuf), nom: enStock.nom, espece: { ...copie(neuf), nom: autreFiche.nom } })
      const animal = await prisma.animal.findFirstOrThrow({ where: { userId: neuf }, include: { especeAnimale: true } })
      expect(animal.especeAnimale).toMatchObject({ ...copie(neuf), nom: animale.nom, type: animale.type })
      expect(await prisma.variete.findFirst({ where: { userId: neuf, nom: sienne.nom }, include: { espece: true } }))
        .toMatchObject({ espece: { ...copie(neuf), nom: sousFiche.nom } })
    })

    it('le fichier n’en donne que le nom et les unités, jamais l’auteur ni ses notes, et ignore les fiches que l’application masque', async () => {
      const [auteur, voisin] = [await membre(), await membre()]
      const fiche = await espece({ userId: auteur, partageCommunaute: true })
      const varieteId = await ensurePlaceholderVariete(fiche.id)
      await prisma.espece.update({ where: { id: fiche.id }, data: { partageCommunaute: false, description: 'Note privée', prixKg: 9 } })
      await enregistrerStockVariete(prisma, voisin, varieteId, { stockGraines: 5 })
      const porteGreffe = await prisma.porteGreffe.create({ data: { nom: nom('Porte-greffe').nom, vigueur: 2, precocite: 2, ...prive(auteur) } })
      const deLArbre = await espece(prive(auteur))
      await prisma.arbre.create({ data: { userId: voisin, especeId: deLArbre.id, porteGreffeId: porteGreffe.id, nom: 'Arbre fictif', type: 'fruitier', posX: 1, posY: 1 } })
      const etrangere = await espece(prive(auteur))

      const { data } = await sauvegarde(voisin)

      const lue = data.Espece.find((e: { id: string }) => e.id === fiche.id)
      expect(lue).toEqual({ id: fiche.id, nom: fiche.nom, type: fiche.type, uniteRendement: fiche.uniteRendement, userId: PROPRIETAIRE_COMMUNAUTE, partageCommunaute: false })
      for (const id of [deLArbre.id, etrangere.id]) expect(data.Espece.some((e: { id: string }) => e.id === id)).toBe(false)
      expect(data.PorteGreffe.some((p: { id: string }) => p.id === porteGreffe.id)).toBe(false)
      expect(JSON.stringify(data.Espece.filter((e: { id: string }) => e.id === fiche.id))).not.toContain(auteur)
    })

    it('sa propre espèce du même nom et la fiche retirée restent deux espèces, à chaque restauration', async () => {
      const [auteur, voisin, neuf] = [await membre(), await membre(), await membre()]
      const oca = nom('Oca')
      const retiree = await prisma.espece.create({ data: { ...oca, ...prive(auteur) } })
      const sienne = await prisma.espece.create({ data: { ...oca, ...prive(voisin) } })
      const stocks: Array<[string, number]> = [[retiree.id, 3], [sienne.id, 7]]
      for (const [especeId, inventaire] of stocks) await prisma.userStockEspece.create({ data: { userId: voisin, especeId, inventaire } })
      const fichier = await sauvegarde(voisin)
      const attendu = [{ inventaire: 3, espece: { nom: `${oca.nom} (restauré)` } }, { inventaire: 7, espece: { nom: oca.nom } }]
      const relire = (userId: string) => prisma.userStockEspece.findMany({ where: { userId }, orderBy: { inventaire: 'asc' }, select: { inventaire: true, espece: { select: { nom: true } } } })

      for (const userId of [neuf, voisin]) {
        for (let passage = 1; passage <= 2; passage++) {
          await prisma.userStockEspece.deleteMany({ where: { userId } })
          await importAccount(userId, fichier)
          expect(await relire(userId)).toEqual(attendu)
          expect(await prisma.espece.count({ where: { userId } })).toBe(2)
        }
      }
    })

    it('l’espèce copiée emmène la variété utilisée, officielle, partagée ou à lui ; un itinéraire visible reste où il est', async () => {
      const [auteur, voisin, neuf] = [await membre(), await membre(), await membre()]
      const retiree = await espece(prive(auteur))
      const variete = (proprietaire: object) => prisma.variete.create({ data: { ...nom('Variété'), especeId: retiree.id, ...proprietaire } })
      const itineraire = (proprietaire: object, semaineSemis: number) => prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: retiree.id, semaineSemis, ...proprietaire } })
      const partage = { userId: auteur, partageCommunaute: true }
      const varietes = [await variete({}), await variete(partage), await variete(prive(voisin))]
      const itineraires = [await itineraire({}, 9), await itineraire(partage, 10), await itineraire(prive(voisin), 11)]
      for (const [i, { id }] of varietes.entries()) {
        await prisma.culture.create({ data: { userId: voisin, especeId: retiree.id, varieteId: id, itpId: itineraires[i].id, annee: 2024 + i } })
        await enregistrerStockVariete(prisma, voisin, id, { stockGraines: 10 + i })
      }
      const [avantVarietes, avantItineraires] = [await prisma.variete.findMany({ where: { especeId: retiree.id } }), await prisma.iTP.findMany({ where: { especeId: retiree.id } })]
      const fichier = await sauvegarde(voisin)

      await importAccount(neuf, fichier)
      await prisma.culture.deleteMany({ where: { userId: voisin } })
      await prisma.userStockVariete.deleteMany({ where: { userId: voisin } })
      await importAccount(voisin, fichier)

      for (const userId of [neuf, voisin]) {
        const cultures = await prisma.culture.findMany({ where: { userId }, orderBy: { annee: 'asc' }, include: { espece: true, variete: true, itp: true } })
        expect(cultures.map((c) => c.variete?.nom)).toEqual(varietes.map((v) => v.nom))
        for (const { especeId, espece: copiee, variete: v } of cultures) {
          expect(copiee).toMatchObject({ ...copie(userId), nom: retiree.nom })
          expect(v).toMatchObject({ ...copie(userId), especeId })
        }
        expect(cultures.map((c) => c.itp?.nom)).toEqual(itineraires.map((i) => i.nom))
        expect(cultures.slice(0, 2).map((c) => c.itpId)).toEqual(itineraires.slice(0, 2).map((i) => i.id))
        // Le sien : gardé sur son compte ; sur un compte neuf, qui ne le voit pas, recréé sous l'espèce copiée.
        if (userId === voisin) expect(cultures[2].itpId).toBe(itineraires[2].id)
        else expect(cultures[2].itp).toMatchObject({ ...copie(neuf), especeId: cultures[2].especeId })
        const stocks = await prisma.userStockVariete.findMany({ where: { userId }, orderBy: { stockGraines: 'asc' } })
        expect(stocks.map((s) => s.varieteId)).toEqual(cultures.map((c) => c.varieteId))
      }
      // Les fiches d'origine n'ont pas bougé.
      expect(await prisma.espece.findUnique({ where: { id: retiree.id } })).toEqual(retiree)
      expect(await prisma.variete.findMany({ where: { especeId: retiree.id } })).toEqual(avantVarietes)
      expect(await prisma.iTP.findMany({ where: { especeId: retiree.id } })).toEqual(avantItineraires)
    })

    it('un itinéraire dont les semaines ne passent plus le contrôle n’empêche pas de restaurer', async () => {
      const [auteur, voisin] = [await membre(), await membre()]
      const partagee = await espece({ userId: auteur, partageCommunaute: true })
      const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: partagee.id, semaineSemis: 10, semainePlantation: 10, semaineRecolte: 30, ...prive(voisin) } })
      await prisma.culture.create({ data: { userId: voisin, especeId: partagee.id, itpId: itp.id } })
      await prisma.espece.update({ where: { id: partagee.id }, data: { typeCultureSemis: 'pepiniere_puis_repiquage' } })
      const fichier = await sauvegarde(voisin)
      await prisma.espece.update({ where: { id: partagee.id }, data: { partageCommunaute: false } })
      await prisma.culture.deleteMany({ where: { userId: voisin } })

      await importAccount(voisin, fichier)

      expect(await prisma.culture.findFirstOrThrow({ where: { userId: voisin }, include: { espece: true } })).toMatchObject({ itpId: itp.id, espece: copie(voisin) })
      expect(await prisma.iTP.findUnique({ where: { id: itp.id } })).toEqual(itp)
    })

    it('le même fichier se restaure deux fois, même si la base vide la plantation d’un semis direct', async () => {
      const [auteur, voisin] = [await membre(), await membre()]
      const [commune, printemps] = [await espece(), nom('Printemps')]
      const sien = await prisma.iTP.create({ data: { ...printemps, especeId: commune.id, semaineSemis: 20, semaineRecolte: 40, ...prive(voisin) } })
      const autre = await prisma.iTP.create({ data: { ...printemps, especeId: commune.id, semaineSemis: 10, semainePlantation: 15, semaineRecolte: 30, userId: auteur, partageCommunaute: true } })
      for (const [i, itp] of [sien, autre].entries()) await prisma.culture.create({ data: { userId: voisin, especeId: commune.id, itpId: itp.id, annee: 2025 + i } })
      await prisma.espece.update({ where: { id: commune.id }, data: { typeCultureSemis: 'semis_direct' } })
      const fichier = await sauvegarde(voisin)
      await prisma.iTP.update({ where: { id: autre.id }, data: { partageCommunaute: false } })

      for (let passage = 1; passage <= 3; passage++) {
        await prisma.culture.deleteMany({ where: { userId: voisin } })
        await importAccount(voisin, fichier)
        const cultures = await prisma.culture.findMany({ where: { userId: voisin }, orderBy: { annee: 'asc' }, include: { itp: true } })
        expect(cultures.map((c) => [c.itp?.nom, c.itp?.semaineSemis])).toEqual([[printemps.nom, 20], [`${printemps.nom} (restauré)`, 10]])
        expect(await prisma.iTP.count({ where: { userId: voisin } })).toBe(2)
      }
    })

    it('ses réglages ne sont pas remplacés par ceux d’un autre membre, à semaines ou à nom égaux', async () => {
      const [auteur, voisin, neuf] = [await membre(), await membre(), await membre()]
      const partagee = await espece({ userId: auteur, partageCommunaute: true })
      const semaines = { especeId: partagee.id, semaineSemis: 12, semainePlantation: 18, semaineRecolte: 40 }
      const deLAuteur = await prisma.iTP.create({ data: { ...nom('Itinéraire'), ...semaines, userId: auteur, partageCommunaute: true } })
      const sien = await prisma.iTP.create({ data: { ...nom('Itinéraire'), ...semaines, espacement: 55, ...prive(voisin) } })
      const rouge = nom('Rouge')
      const varietes = [await prisma.variete.create({ data: { ...rouge, especeId: partagee.id, userId: auteur, partageCommunaute: true } }),
        await prisma.variete.create({ data: { ...rouge, especeId: partagee.id, ...prive(voisin) } })]
      for (const [i, itp] of [deLAuteur, sien].entries()) await prisma.culture.create({ data: { userId: voisin, especeId: partagee.id, varieteId: varietes[i].id, itpId: itp.id, annee: 2025 + i } })
      const fichier = await sauvegarde(voisin)
      await prisma.espece.update({ where: { id: partagee.id }, data: { partageCommunaute: false } })
      await prisma.culture.deleteMany({ where: { userId: voisin } })

      for (const userId of [neuf, voisin]) {
        await importAccount(userId, fichier)
        const cultures = await prisma.culture.findMany({ where: { userId }, orderBy: { annee: 'asc' }, include: { itp: true, variete: true } })
        expect(cultures.map((c) => [c.itp?.nom, c.itp?.espacement])).toEqual([[deLAuteur.nom, null], [sien.nom, 55]])
        expect(cultures.map((c) => c.variete?.nom)).toEqual([`${rouge.nom} (restauré)`, rouge.nom])
      }
    })

    it('sauvegarder, vider et restaurer plusieurs fois le même compte n’ajoute pas de fiche à chaque passage', async () => {
      const [auteur, voisin] = [await membre(), await membre()]
      const [utilisee, sansUsage] = [await espece(prive(auteur)), await espece(prive(auteur))]
      const [sienne] = [await prisma.variete.create({ data: { ...nom('Variété'), especeId: utilisee.id, ...prive(voisin) } }),
        await prisma.variete.create({ data: { ...nom('Variété'), especeId: sansUsage.id, ...prive(voisin) } })]
      const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: utilisee.id, semaineSemis: 9, ...prive(voisin) } })
      await prisma.culture.create({ data: { userId: voisin, especeId: utilisee.id, varieteId: sienne.id, itpId: itp.id } })

      for (let passage = 1; passage <= 3; passage++) {
        const fichier = await sauvegarde(voisin)
        await prisma.culture.deleteMany({ where: { userId: voisin } })
        const { warnings } = await importAccount(voisin, fichier)

        expect(warnings).toEqual([])
        expect((await prisma.espece.findMany({ where: { userId: voisin } })).map((e) => e.nom)).toEqual([utilisee.nom])
        // Les deux siennes, et la copie qui suit l'espèce copiée.
        expect(await prisma.variete.count({ where: { userId: voisin } })).toBe(3)
        expect((await prisma.iTP.findMany({ where: { userId: voisin } })).map((i) => i.id)).toEqual([itp.id])
      }
    })

    it('un administrateur qui restaure la sienne ne réécrit ni ne republie la fiche d’un autre membre', async () => {
      const [auteur, parti, admin] = [await membre(), await membre(), await membre()]
      const privee = await espece({ ...prive(auteur), description: 'Note privée' })
      const partagee = await espece({ userId: auteur, partageCommunaute: true })
      const duParti = await espece({ userId: parti, partageCommunaute: true })
      const sienne = await espece(prive(admin))
      await prisma.variete.create({ data: { ...nom('Variété'), especeId: duParti.id, ...prive(admin) } })
      const especes = [privee, partagee, duParti, sienne].map((e) => e.id)
      for (const especeId of especes) await prisma.culture.create({ data: { userId: admin, especeId } })
      const officielle = await prisma.especeAnimale.create({ data: { id: `chevre_${randomUUID()}`, nom: `Animal ${suite}`, type: 'essai', production: 'essai' } })
      const race = await prisma.raceAnimale.create({ data: { nom: `Race ${suite}`, especeAnimaleId: officielle.id } })
      await prisma.animal.create({ data: { userId: admin, especeAnimaleId: officielle.id, raceAnimaleId: race.id } })
      const fichier = await sauvegarde(admin)
      fichier.data = {
        EspeceAnimale: fichier.data.EspeceAnimale.filter((e: { id: string }) => e.id === officielle.id),
        RaceAnimale: fichier.data.RaceAnimale.filter((r: { id: string }) => r.id === race.id),
        Animal: fichier.data.Animal,
        Espece: fichier.data.Espece.filter((e: { id: string }) => especes.includes(e.id)),
        Variete: fichier.data.Variete.filter((v: { userId: string }) => v.userId === admin),
        Culture: fichier.data.Culture,
      }
      // Depuis la sauvegarde : une fiche retirée du partage et corrigée, un auteur parti.
      const corrigee = await prisma.espece.update({ where: { id: partagee.id }, data: { partageCommunaute: false, description: 'Corrigée' } })
      await supprimer(parti)
      // Et une fiche officielle effacée, dont un membre a repris l'identifiant lisible.
      await prisma.animal.deleteMany({ where: { userId: admin } })
      await prisma.especeAnimale.delete({ where: { id: officielle.id } })
      const reprise = await prisma.especeAnimale.create({ data: { id: officielle.id, nom: `À lui ${suite}`, type: 'essai', production: 'essai', ...prive(auteur) } })
      await prisma.culture.deleteMany({ where: { userId: admin } })

      await importAccount(admin, fichier, { isAdmin: true })

      expect(await prisma.especeAnimale.findUnique({ where: { id: reprise.id } })).toEqual(reprise)
      expect(await prisma.raceAnimale.count({ where: { especeAnimaleId: reprise.id } })).toBe(0)
      expect(await prisma.animal.findFirstOrThrow({ where: { userId: admin }, include: { especeAnimale: true, raceAnimale: true } }))
        .toMatchObject({ especeAnimale: { ...copie(admin), nom: officielle.nom }, raceAnimale: { ...copie(admin), nom: race.nom } })
      expect(await prisma.espece.findUnique({ where: { id: privee.id } })).toEqual(privee)
      expect(await prisma.espece.findUnique({ where: { id: partagee.id } })).toEqual(corrigee)
      expect(await prisma.espece.findUnique({ where: { id: duParti.id } })).toMatchObject({ userId: COMMUNAUTE_USER_ID, partageCommunaute: true })
      const cultures = await prisma.culture.findMany({ where: { userId: admin }, include: { espece: true } })
      expect(cultures.map((c) => c.espece.nom).sort()).toEqual([privee.nom, partagee.nom, duParti.nom, sienne.nom].sort())
      expect(cultures.filter((c) => c.espece.userId === admin)).toHaveLength(3)
    })

    it('un administrateur garde sa fiche du même nom, et ne déplace pas ce qui est officiel sous l’espèce d’un autre', async () => {
      const [auteur, voisin, admin] = [await membre(), await membre(), await membre()]
      const oca = nom('Oca')
      const sienne = await prisma.espece.create({ data: { ...oca, ...prive(admin) } })
      const retiree = await prisma.espece.create({ data: { ...oca, ...prive(auteur) } })
      const variete = await prisma.variete.create({ data: { ...nom('Variété'), especeId: retiree.id } })
      const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: retiree.id, semaineSemis: 9 } })
      const lies = { especeId: retiree.id, varieteId: variete.id, itpId: itp.id }
      const duVoisin = await prisma.culture.create({ data: { userId: voisin, ...lies } })
      await prisma.culture.create({ data: { userId: admin, annee: 2025, especeId: sienne.id } })
      await prisma.culture.create({ data: { userId: admin, annee: 2026, ...lies } })
      // Officiel aussi, mais son espèce n'est pas sur l'instance qui restaure.
      const ailleurs = await espece(prive(auteur))
      const orpheline = await prisma.variete.create({ data: { ...nom('Variété'), especeId: ailleurs.id } })
      // Rien ne s'en sert : elles reviennent quand même, sous l'espèce de l'auteur.
      const sansUsage = [await prisma.variete.create({ data: { ...nom('Variété'), especeId: retiree.id } }), await prisma.variete.create({ data: { ...nom('Variété'), especeId: retiree.id, ...prive(admin) } })]
      const fichier = await sauvegarde(admin)
      const gardees = [sienne.id, retiree.id, variete.id, itp.id, orpheline.id, ...sansUsage.map((v) => v.id)]
      fichier.data = {
        Espece: fichier.data.Espece.filter((e: { id: string }) => gardees.includes(e.id)),
        Variete: fichier.data.Variete.filter((v: { id: string }) => gardees.includes(v.id)),
        ITP: fichier.data.ITP.filter((i: { id: string }) => gardees.includes(i.id)),
        Culture: fichier.data.Culture,
      }
      await prisma.espece.delete({ where: { id: ailleurs.id } })
      await prisma.variete.delete({ where: { id: sansUsage[0].id } })
      await prisma.variete.update({ where: { id: sansUsage[1].id }, data: { nbGrainesG: 3 } })
      await prisma.culture.deleteMany({ where: { userId: admin } })

      await importAccount(admin, fichier, { isAdmin: true })

      const [aLui, copiee] = await prisma.culture.findMany({ where: { userId: admin }, orderBy: { annee: 'asc' }, include: { espece: true, variete: true, itp: true } })
      expect(aLui.especeId).toBe(sienne.id)
      expect(copiee.espece).toMatchObject({ ...copie(admin), nom: `${oca.nom} (restauré)` })
      expect(copiee.variete).toMatchObject({ ...copie(admin), nom: variete.nom, especeId: copiee.especeId })
      expect(copiee.itpId).toBe(itp.id)
      for (const v of sansUsage) expect(await prisma.variete.findUnique({ where: { id: v.id } })).toMatchObject({ especeId: retiree.id, userId: v.userId, nbGrainesG: null })
      expect(await prisma.culture.findUnique({ where: { id: duVoisin.id } })).toEqual(duVoisin)
      expect(await prisma.variete.findUnique({ where: { id: variete.id } })).toEqual(variete)
      expect(await prisma.iTP.findUnique({ where: { id: itp.id } })).toEqual(itp)
      expect(await prisma.variete.count({ where: { id: orpheline.id } })).toBe(0)
    })
  })

  it('les fiches privées sans autre usage partent avec le compte, les fiches partagées passent à la communauté', async () => {
    const partant = await membre()
    const privee = await espece(prive(partant))
    const variete = await prisma.variete.create({ data: { ...nom('Variété'), especeId: privee.id, ...prive(partant) } })
    // Ses propres usages ne retiennent rien.
    await prisma.culture.create({ data: { userId: partant, especeId: privee.id, varieteId: variete.id } })
    const animale = await especeAnimale(partant)
    await prisma.animal.create({ data: { userId: partant, especeAnimaleId: animale.id } })
    const partagee = await espece({ userId: partant, partageCommunaute: true })

    await supprimer(partant)

    expect(await prisma.espece.count({ where: { id: privee.id } })).toBe(0)
    expect(await prisma.variete.count({ where: { id: variete.id } })).toBe(0)
    expect(await prisma.especeAnimale.count({ where: { id: animale.id } })).toBe(0)
    expect(await prisma.espece.findUnique({ where: { id: partagee.id } })).toMatchObject({ userId: COMMUNAUTE_USER_ID, partageCommunaute: true })
  })

  it('deux membres qui avaient partagé le même scénario d’itinéraire partent l’un après l’autre', async () => {
    const officielle = await espece()
    const scenario = { especeId: officielle.id, semaineSemis: 10, semainePlantation: 16, semaineRecolte: 26, typePlanche: 'Plein champ' }
    const membres = [await membre(), await membre()]
    for (const userId of membres) await prisma.iTP.create({ data: { ...nom('Itinéraire'), ...scenario, userId, partageCommunaute: true } })

    for (const userId of membres) await supprimer(userId)

    expect(await prisma.iTP.count({ where: { especeId: officielle.id, userId: COMMUNAUTE_USER_ID } })).toBe(2)
    // Un même scénario reste unique chez un membre.
    const autre = await membre()
    await prisma.iTP.create({ data: { ...nom('Itinéraire'), ...scenario, userId: autre } })
    await expect(prisma.iTP.create({ data: { ...nom('Itinéraire'), ...scenario, userId: autre } })).rejects.toMatchObject({ code: 'P2002' })
  })

  it('un itinéraire partagé dont l’espèce a changé de mode d’implantation est repris avec ses semaines', async () => {
    const partant = await membre()
    const officielle = await espece()
    const semaines = { semaineSemis: 10, semainePlantation: 10, semaineRecolte: 30 }
    const itp = await prisma.iTP.create({ data: { ...nom('Itinéraire'), especeId: officielle.id, ...semaines, userId: partant, partageCommunaute: true } })
    await prisma.espece.update({ where: { id: officielle.id }, data: { typeCultureSemis: 'pepiniere_puis_repiquage' } })

    await supprimer(partant)

    expect(await prisma.iTP.findUnique({ where: { id: itp.id } })).toMatchObject({ ...semaines, userId: COMMUNAUTE_USER_ID })
    // Le contrôle reste entier dès qu'une semaine est écrite.
    await expect(prisma.iTP.update({ where: { id: itp.id }, data: { semainePlantation: 10 } })).rejects.toThrow(/doit suivre le semis/)
  })

  it('une version publiée dans l’encyclopédie reste, signée « Ancien membre » et sans lien vers le compte', async () => {
    const partant = await membre()
    const officielle = await espece()
    const texte = { especeId: officielle.id, section: 'CULTURE', contenu: 'Contenu fictif', source: 'Source fictive', signature: 'Membre fictif' }
    const proposition = await prisma.contributionEncyclopedie.create({ data: { ...texte, userId: partant, motif: 'Essai', statut: 'PUBLIEE' } })
    const version = await prisma.revisionEncyclopedie.create({ data: { ...texte, version: 1, authorId: partant, contributionId: proposition.id } })
    const detachee = { signature: 'Ancien membre', authorId: null, contributionId: null, contenu: 'Contenu fictif' }

    // Dès la reprise : laissé aux cascades, le détachement échouait selon leur ordre.
    await expect(prisma.$transaction(async (tx) => {
      await reprendreReferentielCommunaute(tx, partant)
      expect(await tx.revisionEncyclopedie.findUnique({ where: { id: version.id } })).toMatchObject(detachee)
      throw new Error('essai annulé')
    })).rejects.toThrow('essai annulé')

    await supprimer(partant)

    expect(await prisma.revisionEncyclopedie.findUnique({ where: { id: version.id } })).toMatchObject(detachee)
    expect(await prisma.contributionEncyclopedie.count({ where: { id: proposition.id } })).toBe(0)
  })

  it('photos de l’encyclopédie : restent celles qui y sont publiées, partent celles que personne n’y voit, lignes et fichiers', async () => {
    const [partant, voisin] = [await membre(), await membre()]
    const officielle = await espece()
    const [quiPart, quiReste, duVoisin] = [await espece(prive(partant)), await espece(prive(partant)), await espece(prive(voisin))]
    await prisma.culture.create({ data: { userId: voisin, especeId: quiReste.id } })
    const dossier = path.join(process.cwd(), 'public', 'uploads', 'referentiel', 'membre')
    await mkdir(dossier, { recursive: true })
    const photo = async (especeId: string, statut: 'PROPOSE' | 'VALIDE' | 'REJETE', contributeurId = partant) => {
      const id = randomUUID()
      const fichiers = [`${id}-1200.jpg`, `${id}-360.jpg`]
      for (const fichier of fichiers) await writeFile(path.join(dossier, fichier), 'essai')
      const [url, miniatureUrl] = fichiers.map((fichier) => `/uploads/referentiel/membre/${fichier}`)
      await prisma.mediaReferentiel.create({
        data: {
          id, especeId, source: 'MEMBRE', statut, url, miniatureUrl, contributeurId, auteur: 'Nom fictif',
          licence: 'CC BY 4.0', urlLicence: 'https://creativecommons.org/licenses/by/4.0/', citation: 'Nom fictif / Gleba, CC BY 4.0',
        },
      })
      return { id, fichiers, presents: () => fichiers.filter((fichier) => existsSync(path.join(dossier, fichier))).length }
    }
    const gardees = [await photo(officielle.id, 'VALIDE'), await photo(officielle.id, 'PROPOSE', voisin), await photo(quiReste.id, 'VALIDE', voisin)]
    const retirees = [
      await photo(officielle.id, 'PROPOSE'), await photo(officielle.id, 'REJETE'),
      // Une fiche privée n'est plus dans l'encyclopédie : la photo du membre n'y sert plus.
      await photo(quiReste.id, 'VALIDE'), await photo(duVoisin.id, 'VALIDE'), await photo(quiPart.id, 'VALIDE'), await photo(quiPart.id, 'VALIDE', voisin),
    ]
    const enBase = () => prisma.mediaReferentiel.count({ where: { id: { in: [...gardees, ...retirees].map((p) => p.id) } } })

    // La répétition à blanc ne touche ni aux lignes ni aux fichiers.
    expect(await refusSuppressionImpossible(partant)).toBeNull()
    expect(await enBase()).toBe(9)
    const { photos } = await supprimer(partant)
    await supprimerFichiersUtilisateur(partant, photos)

    expect(await enBase()).toBe(3)
    expect(await prisma.mediaReferentiel.count({ where: { id: { in: gardees.map((p) => p.id) } } })).toBe(3)
    expect(gardees.map((p) => p.presents())).toEqual([2, 2, 2])
    expect(retirees.map((p) => p.presents())).toEqual([0, 0, 0, 0, 0, 0])
    await supprimerFichiersUtilisateur(partant, gardees.flatMap((p) => p.fichiers))
  })

  it('un compte qu’une autre demande vient de supprimer : répondre qu’il l’est déjà, pas que rien n’a été effacé', async () => {
    const partant = await membre()
    await supprimer(partant)

    for (const reponse of [await refusSuppressionImpossible(partant), await supprimerCompteEnBase(partant)]) {
      if (!(reponse instanceof NextResponse)) throw new Error('refus attendu')
      expect(reponse.status).toBe(404)
      expect((await reponse.json()).error).toBe('Ce compte est déjà supprimé.')
    }
  })

  it('la répétition à blanc ne modifie rien, et rend le refus quand la base bloquerait', async () => {
    const [partant, voisin] = [await membre(), await membre()]
    const partagee = await espece({ userId: partant, partageCommunaute: true })
    const culture = await prisma.culture.create({ data: { userId: partant, especeId: partagee.id } })
    const intact = async () => {
      expect(await prisma.user.count({ where: { id: partant } })).toBe(1)
      expect(await prisma.espece.findUnique({ where: { id: partagee.id } })).toEqual(partagee)
      expect(await prisma.culture.findUnique({ where: { id: culture.id } })).toEqual(culture)
    }
    expect(await refusSuppressionImpossible(partant)).toBeNull()
    await intact()

    // Lien que l'application ne crée pas : un lot d'arbres du voisin sur une parcelle du partant (clé `Restrict`).
    const geometry = JSON.stringify({ type: 'Polygon', coordinates: [[[0, 45], [0.001, 45], [0.001, 45.001], [0, 45]]] })
    const parcelle = await prisma.parcelleGeo.create({ data: { userId: partant, nom: 'Parcelle fictive', geometry } })
    await prisma.lotArbres.create({ data: { userId: voisin, nom: 'Lot fictif', espece: 'Pommier', effectif: 1, parcelleGeoId: parcelle.id } })
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    const refus = await refusSuppressionImpossible(partant)
    expect(journal).toHaveBeenCalled()
    journal.mockRestore()
    expect(refus?.status).toBe(500)
    expect((await refus!.json()).error).toContain('Rien n’a été effacé')
    await intact()
    await prisma.lotArbres.deleteMany({ where: { userId: voisin } })
  })

  it('la répétition à blanc voit aussi un refus que la base ne prononce qu’à la validation', async () => {
    const partant = await membre()
    await prisma.$executeRawUnsafe(`CREATE FUNCTION essai_refus_differe() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF OLD.id = '${partant}' THEN RAISE EXCEPTION 'refus différé'; END IF; RETURN NULL; END $$`)
    await prisma.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER essai_refus_differe AFTER DELETE ON users
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION essai_refus_differe()`)
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await refusSuppressionImpossible(partant))?.status).toBe(500)
      const suppression = await supprimerCompteEnBase(partant)
      expect(suppression instanceof NextResponse && suppression.status).toBe(500)
      expect(await prisma.user.count({ where: { id: partant } })).toBe(1)
    } finally {
      journal.mockRestore()
      await prisma.$executeRawUnsafe('DROP TRIGGER essai_refus_differe ON users')
      await prisma.$executeRawUnsafe('DROP FUNCTION essai_refus_differe()')
    }
  })
})
