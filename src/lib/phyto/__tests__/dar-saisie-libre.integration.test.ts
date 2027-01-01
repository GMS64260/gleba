/**
 * Contre-revue CR-DAR-01 (tour 2), sur PostgreSQL et par les routes réelles :
 * le parcours « saisie libre d'un traitement à la prêle → récolte ».
 *
 * La recette avait créé par l'interface une « Décoction de prêle » sans délai
 * avant récolte : aucune fiche au référentiel, donc aucune classification, et
 * la récolte du lendemain affichait le régime de l'AMM (défaut de 3 jours).
 * La nature se déclare désormais à la saisie ; le corps ci-dessous est celui
 * du formulaire Interventions (chaînes, champs vides compris).
 *
 * Base jetable du banc uniquement : lancer avec DATABASE_URL = TEST_DATABASE_URL
 * (base `gleba_tests`), sinon la suite est ignorée.
 *
 *   DATABASE_URL="$TEST_DATABASE_URL" lourd node node_modules/vitest/vitest.mjs run \
 *     src/lib/phyto/__tests__/dar-saisie-libre.integration.test.ts \
 *     --pool=threads --maxWorkers=1 --testTimeout=30000
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({
    error: null,
    session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } },
  }),
}))

import prisma from '@/lib/prisma'
import { PATCH as modifierIntervention, POST as creerIntervention } from '@/app/api/interventions/route'
import { POST as creerRecolte } from '@/app/api/recoltes/route'
import { creerLotTransforme } from '@/lib/verger/transformation'
import { GET as suivreLot } from '@/app/api/tracabilite/lot/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const json = (methode: string, chemin: string, corps: object) =>
  new NextRequest(`http://localhost${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })

describe.skipIf(!active)('CR-DAR-01 : traitement saisi librement, puis récolte', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID()
    identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    const espece = await prisma.espece.create({ data: { userId, nom: 'Carotte de contre-revue', uniteRendement: 'kg_m2' } })
    const culture = await prisma.culture.create({ data: { userId, especeId: espece.id } })
    /** Corps du formulaire Interventions pour un traitement réalisé, DAR laissé vide. */
    const traiter = (champs: Record<string, unknown>) => creerIntervention(json('POST', '/api/interventions', {
      date: '2026-06-09', type: 'traitement_phyto', cultureId: culture.id, plancheId: null, description: '',
      dureeMinutes: 30, nbPersonnes: 1, fait: true,
      produitPhyto: 'Décoction de prêle', natureProduit: '', numAMM: '', cibleTraitement: 'Mildiou',
      doseAppliquee: '2', uniteDose: 'L/ha', surfaceTraitee: '100', dar: '', conditionsMeteo: '',
      ...champs,
    }))
    /** Récolte du lendemain : renvoie les avertissements de la réponse. */
    const recolter = async (date = '2026-06-10') => {
      const reponse = await creerRecolte(json('POST', '/api/recoltes', { especeId: espece.id, cultureId: culture.id, date, quantite: 1 }))
      expect(reponse.status).toBe(201)
      return ((await reponse.json()).warnings ?? []) as string[]
    }
    return { userId, culture, traiter, recolter }
  }

  // Fiche du 2027-01-01 : traitement du 17 à trois jours de délai, noté après la vente d'un lot cueilli le 19.
  it('noté ou redaté après la vente, un traitement nomme les récoltes cueillies pendant son délai', async () => {
    const f = await ferme()
    const peser = (date: string, champs: object = {}) => prisma.recolte.create({ data: { userId: f.userId, especeId: f.culture.especeId, cultureId: f.culture.id, date: new Date(`${date}T12:00:00.000Z`), quantite: 2, unite: 'kg', ...champs } })
    const vendu = await peser('2026-03-19', { statut: 'vendu', dateVente: new Date('2026-03-24T12:00:00.000Z'), clientNom: 'Épicerie fictive', prixTotal: 4 })
    const reste = await peser('2026-03-19')
    await peser('2026-03-19', { statut: 'perte', dateSortie: new Date('2026-03-20T12:00:00.000Z') })
    await peser('2026-03-20')
    const cree = await (await f.traiter({ date: '2026-03-17', dar: '3', produitPhyto: 'Produit fictif' })).json()
    expect(cree.recoltesAVerifier.lots.map((l: { id: number; sorti: boolean }) => [l.id, l.sorti])).toEqual([[vendu.id, true], [reste.id, false]])
    expect(cree.recoltesAVerifier.message.replace(/\s/g, ' ')).toMatch(/^2 récoltes ont été cueillies pendant le délai de ce traitement : 2 kg récoltés le 19\/03\/2026, vendus le 24\/03\/2026 à Épicerie fictive ; 2 kg récoltés le 19\/03\/2026, encore en stock\. Un lot est déjà sorti/)
    expect(cree.recoltesAVerifier.message).toContain('par le suivi de chaque lot dans Récoltes')
    // Rien n'a changé sur la vente ; le suivi du lot le dit aussi.
    expect(await prisma.recolte.findUniqueOrThrow({ where: { id: vendu.id } })).toMatchObject({ statut: 'vendu', prixTotal: 4 })
    const suivi = await (await suivreLot(new NextRequest(`http://localhost/api/tracabilite/lot?type=recolte&id=${vendu.id}`))).json()
    expect(JSON.stringify(suivi)).toContain('Produit fictif')
    // Au 16, la récolte du 19 tombe le jour où elle redevient possible : plus rien à signaler. Retour au 17 : de nouveau.
    const redater = async (date: string, version: number) => (await modifierIntervention(json('PATCH', '/api/interventions', { id: cree.id, date, versionLue: version }))).json()
    const au16 = await redater('2026-03-16', cree.version)
    expect(au16).not.toHaveProperty('recoltesAVerifier')
    const au17 = await redater('2026-03-17', au16.version)
    expect(au17.recoltesAVerifier.lots).toHaveLength(2)
    // Une note corrigée ensuite ne répète pas l'alerte.
    expect(await (await modifierIntervention(json('PATCH', '/api/interventions', { id: cree.id, notes: 'Vent faible', versionLue: au17.version }))).json()).not.toHaveProperty('recoltesAVerifier')
  })

  it('lot suivi par le journal : ce qui est parti en don ou à la ferme se dit, même si le lot reste « en stock »', async () => {
    const f = await ferme()
    const lot = await prisma.recolte.create({ data: { userId: f.userId, especeId: f.culture.especeId, cultureId: f.culture.id, date: new Date('2026-03-19T12:00:00.000Z'), quantite: 5, unite: 'kg', stockDisponibleCommercial: 1 } })
    const sortir = (nature: string, quantite: number) => prisma.mouvementStockCommercial.create({ data: { userId: f.userId, recolteId: lot.id, nature, articleStockType: 'recolte', articleStockId: String(lot.id), sourceNom: 'Lot fictif', cleIdempotence: randomUUID(), unite: 'kg', quantite, date: new Date('2026-03-21T12:00:00.000Z') } })
    await sortir('don', 2); await sortir('consomme', 1); await sortir('perte', 1)
    const cree = await (await f.traiter({ date: '2026-03-17', dar: '3', produitPhyto: 'Produit fictif' })).json()
    expect(cree.recoltesAVerifier.lots).toMatchObject([{ id: lot.id, sorti: true }])
    expect(cree.recoltesAVerifier.message.replace(/\s/g, ' ')).toContain('5 kg récoltés le 19/03/2026, dont 2 kg donnés et 1 kg consommés à la ferme')
  })

  it('même alerte pour les fruits de l’arbre traité, et pour le jus qui en est fait', async () => {
    const f = await ferme()
    const arbre = (nom: string) => prisma.arbre.create({ data: { userId: f.userId, nom, type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const [traite, voisin] = [await arbre('Pommier traité'), await arbre('Pommier voisin')]
    const cueillir = (arbreId: number, date: string, quantite: number) => prisma.recolteArbre.create({ data: { userId: f.userId, arbreId, date: new Date(`${date}T12:00:00.000Z`), quantite } })
    const tot = await cueillir(traite.id, '2026-09-19', 8)
    await cueillir(traite.id, '2026-09-20', 5); await cueillir(voisin.id, '2026-09-19', 4)
    const jus = await creerLotTransforme(f.userId, { sources: [{ fruitId: tot.id, quantite: 6 }], produit: 'Jus fictif', quantite: 4, unite: 'bouteille', date: '2026-09-21', cleIdempotence: randomUUID() })
    const cree = await (await f.traiter({ date: '2026-09-17', dar: '3', cultureId: null, arbreId: traite.id, produitPhyto: 'Produit fictif' })).json()
    expect(cree.recoltesAVerifier.lots).toMatchObject([{ type: 'fruit', id: tot.id, sorti: true }])
    expect(cree.recoltesAVerifier.message.replace(/\s/g, ' ')).toContain('8 kg de fruits récoltés le 19/09/2026, dont 6 kg transformés')
    for (const [type, id] of [['fruit', tot.id], ['transforme', jus.id]] as const) {
      expect(JSON.stringify(await (await suivreLot(new NextRequest(`http://localhost/api/tracabilite/lot?type=${type}&id=${id}`))).json())).toContain('Produit fictif')
    }
  })

  it('prêle déclarée substance de base, sans délai : la récolte rappelle le délai inconnu, pas l’AMM ni les 3 jours', async () => {
    const f = await ferme()
    const reponse = await f.traiter({ natureProduit: 'substance_base' })
    expect(reponse.status).toBe(201)
    const cree = await reponse.json()
    expect(cree).toMatchObject({ produitPhyto: 'Décoction de prêle', natureProduit: 'substance_base', produitPhytoId: null, dar: null })

    const avertissements = await f.recolter()
    expect(avertissements).toHaveLength(1)
    expect(avertissements[0]).toContain('délai inconnu pour Décoction de prêle')
    expect(avertissements[0]).not.toMatch(/AMM|3 jours/)
  })

  it('même nom sans nature déclarée : produit inconnu, défaut légal de l’AMM (le nom libre ne classe rien)', async () => {
    const f = await ferme()
    expect((await f.traiter({})).status).toBe(201)
    const avertissements = await f.recolter()
    expect(avertissements).toHaveLength(1)
    expect(avertissements[0]).toMatch(/3 jours/)
  })

  it('délai connu : appliqué quelle que soit la nature ; zéro saisi pour une substance de base : rien', async () => {
    const f = await ferme()
    expect((await f.traiter({ natureProduit: 'substance_base', dar: '2' })).status).toBe(201)
    const avertissements = await f.recolter()
    expect(avertissements).toHaveLength(1)
    expect(avertissements[0]).toMatch(/2 jours/)

    const g = await ferme()
    expect((await g.traiter({ natureProduit: 'substance_base', dar: '0' })).status).toBe(201)
    expect(await g.recolter()).toEqual([])
  })

  it('biostimulant déclaré sans délai : aucun avertissement', async () => {
    const f = await ferme()
    expect((await f.traiter({ produitPhyto: 'Purin d’ortie', natureProduit: 'biostimulant' })).status).toBe(201)
    expect(await f.recolter()).toEqual([])
  })

  it('correction de la nature après coup : la récolte suivante suit la nature corrigée', async () => {
    const f = await ferme()
    const { id } = await (await f.traiter({})).json()
    const correction = await modifierIntervention(json('PATCH', '/api/interventions', { id, natureProduit: 'substance_base', motif: 'Nature précisée' }))
    expect(correction.status).toBe(200)
    expect(await prisma.intervention.findFirst({ where: { id, userId: f.userId }, select: { natureProduit: true } })).toEqual({ natureProduit: 'substance_base' })
    expect((await f.recolter())[0]).toContain('délai inconnu pour')
  })

  it('refus : nature inconnue, ou substance de base avec un numéro d’AMM (création et correction)', async () => {
    const f = await ferme()
    expect((await f.traiter({ natureProduit: 'homeopathie' })).status).toBe(400)
    const contredit = await f.traiter({ natureProduit: 'substance_base', numAMM: '2010001' })
    expect(contredit.status).toBe(400)
    expect(await contredit.json()).toMatchObject({ champ: 'natureProduit' })
    expect(await prisma.intervention.count({ where: { userId: f.userId } })).toBe(0)

    const { id } = await (await f.traiter({ numAMM: '2010001' })).json()
    const correction = await modifierIntervention(json('PATCH', '/api/interventions', { id, natureProduit: 'biostimulant' }))
    expect(correction.status).toBe(400)
    expect(await correction.json()).toMatchObject({ champ: 'natureProduit' })
    expect(await prisma.intervention.findFirst({ where: { id }, select: { natureProduit: true } })).toEqual({ natureProduit: null })
  })

  it('un autre compte ne reçoit pas l’avertissement de ce traitement', async () => {
    const f = await ferme()
    expect((await f.traiter({ natureProduit: 'substance_base' })).status).toBe(201)
    const voisin = await ferme()
    expect(await voisin.recolter()).toEqual([])
  })
})
