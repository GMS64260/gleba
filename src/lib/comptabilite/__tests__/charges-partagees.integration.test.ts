/**
 * Charge commune partagée entre ateliers (évolution E65) : 600 € à 50, 30 et
 * 20 % pèsent 300, 180 et 120 €, et restent une seule facture, une seule TVA et
 * un seul règlement ; un travail de juillet ne pèse pas sur une culture finie en juin.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, name: 'Personne fictive', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as lireCouts, PATCH as valoriserTemps } from '@/app/api/comptabilite/couts-production/route'
import { DELETE as retirer, GET as lirePartage, PUT as partager } from '@/app/api/comptabilite/depenses/[id]/repartition/route'
import { GET as lireDepenses } from '@/app/api/comptabilite/depenses/route'
import { POST as creerIntervention } from '@/app/api/interventions/route'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('charges partagées entre ateliers', () => {
  let userId: string
  beforeEach(async () => {
    userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const depenser = (montant: number, plus: object = {}) => prisma.depenseManuelle.create({ data: { userId, categorie: 'carburant', description: 'Gazole', date: jour('2025-06-10'), montant, montantHT: montant / 1.2, montantTVA: montant - montant / 1.2, tauxTVA: 20, paye: true, comptable: true, auto: false, ...plus } })
  const contexte = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
  const requete = (methode: string, corps?: object, plus = '') => new NextRequest(`http://localhost/api/essai${plus}`, { method: methode, ...(corps && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }) })
  const repartir = async (id: number, corps: object) => { const r = await partager(requete('PUT', { base: 'pourcentage', du: '2025-01-01', au: '2025-12-31', ...corps }), contexte(id)); return { statut: r.status, corps: await r.json() } }
  const trois = (potager: number, verger: number, elevage: number) => [{ atelier: 'potager', valeur: potager }, { atelier: 'verger', valeur: verger }, { atelier: 'elevage', valeur: elevage }]
  const depenses = async (plus = '') => { const r = await lireDepenses(requete('GET', undefined, `?year=2025${plus}`)); expect(r.status).toBe(200); return r.json() }
  const couts = (annee = 2025) => computeCoutsProduction(userId, annee)

  it('partage 600 € en 300, 180 et 120 €, sans dédoubler la dépense, sa TVA ni son règlement', async () => {
    const d = await depenser(600)
    const avant = await calculerStatsExercice(userId, 2025)
    expect((await repartir(d.id, { parts: trois(50, 30, 20) })).statut).toBe(200)

    const { parModule, totaux } = await couts()
    expect([parModule.potager.couts, parModule.verger.couts, parModule.elevage.couts, parModule.general.couts, totaux.coutTotal]).toEqual([300, 180, 120, 0, 600])
    // Avant partage, la dépense sans atelier ne pesait sur aucun des trois.
    expect([parModule.potager.margeAvantPartage, parModule.potager.marge, parModule.general.chargesPartagees]).toEqual([0, -300, -600])

    const liste = await depenses()
    expect(liste.data).toHaveLength(1)
    expect([liste.stats.total, liste.stats.parModule]).toEqual([600, { potager: 300, verger: 180, elevage: 120, autre: 0 }])
    const verger = await depenses('&module=verger')
    expect([verger.data[0].montant, verger.data[0].montantAtelier, verger.stats.total]).toEqual([600, 180, 180])

    const apres = await calculerStatsExercice(userId, 2025)
    expect([apres.stats.depenses, apres.stats.depensesParModule]).toEqual([600, { potager: 300, verger: 180, elevage: 120, autre: 0 }])
    expect([avant.stats.depenses, avant.stats.depensesParModule]).toEqual([600, { potager: 0, verger: 0, elevage: 0, autre: 600 }])
    expect(await prisma.depenseManuelle.count({ where: { userId } })).toBe(1)
    expect(await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ montant: 600, montantTVA: 100, paye: true, module: null })
  })

  it('garde le solde non affecté dans les frais généraux, au centime près', async () => {
    const d = await depenser(100)
    await repartir(d.id, { parts: trois(33.33, 33.33, 0) })
    const { parModule, totaux } = await couts()
    expect([parModule.potager.couts, parModule.verger.couts, parModule.elevage.couts, parModule.general.couts]).toEqual([33.33, 33.33, 0, 33.34])
    expect(totaux.coutTotal).toBe(100)
    // En heures, les parts sont des poids : trois tiers de 100 € font bien 100 €.
    await repartir(d.id, { base: 'heures', parts: trois(7, 7, 7), motif: 'Compteur relevé' })
    const heures = (await couts()).parModule
    expect([heures.potager.couts + heures.verger.couts + heures.elevage.couts, heures.general.couts]).toEqual([100, 0])
  })

  it('garde les anciennes clés avec leur auteur et leur motif, et refuse une clé fausse', async () => {
    const d = await depenser(600)
    expect((await repartir(d.id, { parts: trois(60, 30, 20) })).statut).toBe(400)
    expect((await repartir(d.id, { base: 'montant', parts: trois(500, 200, 0) })).statut).toBe(400)
    expect((await repartir(d.id, { du: '2025-12-31', au: '2025-01-01', parts: trois(50, 50, 0) })).statut).toBe(400)
    await repartir(d.id, { parts: trois(50, 30, 20) })
    expect((await repartir(d.id, { parts: trois(40, 40, 20) })).corps.error).toMatch(/pourquoi/)
    const { corps } = await repartir(d.id, { parts: trois(40, 40, 20), motif: 'Relevé corrigé' })
    expect(corps.data.active).toMatchObject({ auteur: 'Personne fictive', parAtelier: { potager: 240, verger: 240, elevage: 120, autre: 0 } })
    expect(corps.data.historique).toMatchObject([{ remplaceePar: 'Personne fictive', remplaceeMotif: 'Relevé corrigé', parAtelier: { potager: 300 } }])

    expect((await retirer(requete('DELETE'), contexte(d.id))).status).toBe(400)
    expect((await retirer(requete('DELETE', undefined, '?motif=Erreur'), contexte(d.id))).status).toBe(200)
    expect((await couts()).parModule.general.couts).toBe(600)
    expect((await (await lirePartage(requete('GET'), contexte(d.id))).json()).data).toMatchObject({ active: null, historique: [{}, {}] })
  })

  it('la part non affectée de semences partagées reste dans les frais généraux', async () => {
    const espece = await prisma.espece.create({ data: { userId, nom: 'Légume fictif', uniteRendement: 'kg_m2' } })
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 10 } })
    await prisma.culture.create({ data: { userId, especeId: espece.id, plancheId: planche.id, annee: 2025, dateSemis: jour('2025-04-01'), semisFait: true } })
    const d = await depenser(600, { categorie: 'semences', description: 'Semences', module: 'potager' })
    expect((await couts()).parModule.potager.couts).toBe(600)
    expect((await repartir(d.id, { parts: trois(50, 30, 0) })).statut).toBe(200)
    const { parModule, totaux } = await couts()
    expect([parModule.potager.couts, parModule.verger.couts, parModule.general.couts, totaux.coutTotal]).toEqual([300, 180, 120, 600])
  })

  it('l’élagueur payé au verger n’est pas du temps sans salaire', async () => {
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier', type: 'fruitier', posX: 0, posY: 0 } })
    const operer = (plus: object) => prisma.operationArbre.create({ data: { userId, arbreId: arbre.id, type: 'taille', date: jour('2025-02-10'), fait: true, ...plus } })
    await operer({ tempsHeures: 3, cout: 150 })
    await operer({ tempsHeures: 2 })
    await operer({ tempsHeures: 1, cout: 30, produit: 'Bouillie' })
    expect((await couts()).parModule.verger).toMatchObject({ heuresPayees: 3, heuresSansSalaire: 3 })
  })

  it('refuse une dépense générée, un coût interne et la dépense d’une autre ferme', async () => {
    const generee = await depenser(50, { auto: true, sourceType: 'soin', sourceId: 1 }), interne = await depenser(50, { comptable: false })
    for (const id of [generee.id, interne.id]) expect((await repartir(id, { parts: trois(50, 50, 0) })).statut).toBe(409)
    const autre = randomUUID()
    await prisma.user.create({ data: { id: autre, email: `${autre}@example.invalid` } })
    const ailleurs = await prisma.depenseManuelle.create({ data: { userId: autre, categorie: 'carburant', description: 'Gazole', date: jour('2025-06-10'), montant: 10 } })
    expect((await repartir(ailleurs.id, { parts: trois(50, 50, 0) })).statut).toBe(404)
    expect((await lirePartage(requete('GET'), contexte(ailleurs.id))).status).toBe(404)
  })

  it('ne fait pas peser un travail de juillet sur une culture finie en juin', async () => {
    const espece = await prisma.espece.create({ data: { userId, nom: 'Légume fictif', uniteRendement: 'kg_m2' } })
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 10 } })
    const cultiver = (datePlantation: string, finRecolte: string | null) => prisma.culture.create({ data: { userId, especeId: espece.id, plancheId: planche.id, annee: 2025, datePlantation: jour(datePlantation), plantationFaite: true, finRecolte: finRecolte ? jour(finRecolte) : null, terminee: finRecolte ? 'x' : null } })
    const finie = await cultiver('2025-03-01', '2025-06-15'), enPlace = await cultiver('2025-06-20', null)
    const travailler = (date: string, coutMainOeuvre: number) => prisma.intervention.create({ data: { userId, type: 'binage', date: jour(date), plancheId: planche.id, fait: true, dureeMinutes: 60, nbPersonnes: 1, coutMainOeuvre, coutTotal: coutMainOeuvre } })
    await travailler('2025-05-10', 20)
    await travailler('2025-07-10', 30)
    const { parCulture, parModule } = await couts()
    const cout = (id: number) => parCulture.find((c) => c.cultureId === id)!.coutMainOeuvre
    expect([cout(finie.id), cout(enPlace.id), parModule.potager.couts]).toEqual([20, 30, 50])
  })

  it('montre le temps sans salaire à part, valorisé sans devenir une charge', async () => {
    // Par le formulaire : le travail payé entre aussi en comptabilité, le temps sans salaire non.
    for (const champs of [{ date: '2025-05-10', dureeMinutes: 120, coutMainOeuvre: 40 }, { date: '2025-05-11', dureeMinutes: 180, coutMainOeuvre: null }])
      expect((await creerIntervention(requete('POST', { type: 'binage', cultureId: null, plancheId: null, description: '', nbPersonnes: 1, fait: true, intrantNom: '', intrantQuantite: null, intrantUnite: 'kg', intrantCout: null, intrantNumLot: '', notes: '', arbreId: null, observationLieeId: null, justification: null, ...champs }))).ok).toBe(true)
    await prisma.venteManuelle.create({ data: { userId, categorie: 'legumes', description: 'Paniers', date: jour('2025-06-01'), montant: 140, module: 'potager', paye: true } })
    expect((await valoriserTemps(requete('PATCH', { tauxHoraireFamilial: 15 }))).status).toBe(200)
    const { potager } = (await couts()).parModule
    expect(potager).toMatchObject({ couts: 40, marge: 100, heuresPayees: 2, heuresSansSalaire: 3, margeParHeure: 20, tempsValorise: 45, margeApresTemps: 55 })
    expect((await calculerStatsExercice(userId, 2025)).stats.depenses).toBe(40)
  })

  it('la valeur d’une heure changée ailleurs se lit avant d’être remplacée', async () => {
    const valoriser = async (corps: object) => { const r = await valoriserTemps(requete('PATCH', corps)); return [r.status, await r.json()] as const }
    expect((await valoriser({ tauxHoraireFamilial: 15, vu: null }))[0]).toBe(200)
    const [statut, refus] = await valoriser({ tauxHoraireFamilial: 12, vu: null })
    expect([statut, refus.code, refus.actuel]).toEqual([409, 'FICHE_CHANGEE', { tauxHoraireFamilial: 15 }])
    expect(refus.error).toMatch(/elle est maintenant de 15,00\s*€/)
    // La même valeur des deux côtés ne demande rien ; lue, elle se remplace ; sans `vu`, rien n'est comparé.
    for (const corps of [{ tauxHoraireFamilial: 15, vu: null }, { tauxHoraireFamilial: 12, vu: 15 }, { tauxHoraireFamilial: null, vu: 12 }, { tauxHoraireFamilial: 18 }]) expect((await valoriser(corps))[0]).toBe(200)
    expect(await prisma.exploitation.findUniqueOrThrow({ where: { userId } })).toMatchObject({ tauxHoraireFamilial: 18 })
  })

  it('détaille chaque atelier jusqu’à ses pièces, dont la somme est son coût', async () => {
    const commune = await depenser(600, { numeroPiece: 'F-12' })
    await repartir(commune.id, { parts: trois(50, 30, 15) })
    await depenser(80, { categorie: 'engrais', description: 'Compost', module: null })
    await depenser(45.55, { categorie: 'aliments', description: 'Blé', module: 'elevage' })
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 10 } })
    await prisma.fertilisation.create({ data: { userId, plancheId: planche.id, date: jour('2025-04-01'), fertilisantId: (await prisma.fertilisant.create({ data: { ...ficheNommee(`compost-${userId}`) } })).id, quantite: 10 } })
    const { parModule } = await couts()
    const cout = { potager: parModule.potager.couts, verger: parModule.verger.couts, elevage: parModule.elevage.couts, autre: parModule.general.couts }
    for (const [atelier, attendu] of Object.entries(cout)) {
      const r = await lireCouts(requete('GET', undefined, `?annee=2025&detail=${atelier}`)), corps = await r.json()
      expect([atelier, corps.total]).toEqual([atelier, attendu])
    }
    const verger = await (await lireCouts(requete('GET', undefined, '?annee=2025&detail=verger'))).json()
    expect(verger.data).toMatchObject([{ type: 'depense', id: commune.id, montant: 180, total: 600, piece: { numero: 'F-12' } }])
    expect((await lireCouts(requete('GET', undefined, '?annee=2025&detail=inconnu'))).status).toBe(400)
  })
})
