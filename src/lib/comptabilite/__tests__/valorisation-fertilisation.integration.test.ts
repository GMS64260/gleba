/**
 * Une fertilisation a la même valeur partout : coût unitaire saisi, sinon prix
 * de la ferme, sinon prix du catalogue, sinon inconnue. C'est un coût de
 * gestion, jamais une dépense comptable de plus (FB-0SPJNI).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as depensesRoute } from '@/app/api/comptabilite/depenses/route'
import { GET as registreRoute } from '@/app/api/interventions/route'
import { createDepenseFromFertilisation } from '@/lib/auto-compta'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const MAINTENANT = new Date('2026-12-24T10:00:00.000Z')

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('valeur d’une fertilisation', () => {
  const fertilisants: string[] = []
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => {
    await prisma.fertilisation.deleteMany({ where: { fertilisantId: { in: fertilisants } } })
    await prisma.fertilisant.deleteMany({ where: { id: { in: fertilisants } } })
    await prisma.$disconnect()
  })

  it.each([
    ['coût unitaire saisi', { catalogue: 1, ferme: 3, unitaire: 4 }, 40],
    ['sans coût unitaire, le prix de la ferme', { catalogue: 1, ferme: 3, unitaire: null }, 30],
    ['sans prix de la ferme, le prix du catalogue', { catalogue: 1, ferme: null, unitaire: null }, 10],
    ['aucun prix connu', { catalogue: null, ferme: null, unitaire: null }, null],
  ])('10 kg, %s : le même montant aux cinq lectures', async (_cas, prix, valeur) => {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
      regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const fertilisant = await prisma.fertilisant.create({ data: { ...ficheNommee(`Compost fictif ${userId}`), prix: prix.catalogue,
      userStocks: { create: { userId, prix: prix.ferme, coutUnitaire: prix.unitaire } } } })
    fertilisants.push(fertilisant.id)
    const espece = await prisma.espece.create({ data: { userId, nom: 'Poireau fictif', uniteRendement: 'kg_m2' } })
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 10 } })
    await prisma.culture.create({ data: { userId, especeId: espece.id, plancheId: planche.id, annee: 2026, datePlantation: new Date('2026-05-02') } })
    const apport = await prisma.fertilisation.create({ data: { userId, plancheId: planche.id, fertilisantId: fertilisant.id, quantite: 10, date: new Date('2026-04-20') } })
    await createDepenseFromFertilisation(userId, apport)

    const ecriture = await prisma.depenseManuelle.findFirst({ where: { userId, sourceType: 'fertilisation', sourceId: apport.id } })
    const transactions = await (await depensesRoute(new NextRequest('http://localhost/api/comptabilite/depenses?year=2026'))).json()
    const { parCulture } = await computeCoutsProduction(userId, 2026)
    const { stats } = await calculerStatsExercice(userId, 2026, MAINTENANT)
    const registre = await (await registreRoute(new NextRequest('http://localhost/api/interventions?annee=2026'))).json()

    expect({
      ecriture: ecriture?.montant ?? null,
      transactions: transactions.stats.totalAnalytique,
      coutsProduction: parCulture[0].coutFertilisation,
      atelier: stats.depensesParModule.potager,
      registre: registre.data.find((l: { source: string }) => l.source === 'fertilisation').coutTotal,
    }).toEqual({ ecriture: valeur, transactions: valeur ?? 0, coutsProduction: valeur ?? 0, atelier: valeur ?? 0, registre: valeur })
    // L'achat de l'engrais est la dépense : l'apport n'en ajoute pas.
    expect([ecriture?.comptable ?? false, transactions.stats.totalComptable, stats.depenses]).toEqual([false, 0, 0])
  })
})
