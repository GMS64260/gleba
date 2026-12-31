/**
 * Une fertilisation reliée au catalogue traverse la sauvegarde du compte : le
 * lien suit sur un autre compte, et la saisie n'est pas perdue quand la fiche
 * n'existe pas à l'arrivée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { exportAccount, importAccount, type ExportResult } from '@/lib/account-transfer'
import { chargerApports } from '@/lib/fertilisation/charger-apports'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('sauvegarde d’une fertilisation reliée au catalogue, PostgreSQL', () => {
  const comptes: string[] = []
  const fiches: string[] = []
  const membre = async () => {
    const id = randomUUID()
    comptes.push(id)
    await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
    return id
  }
  const fermeAvecFertilisation = async () => {
    const userId = await membre()
    const fertilisant = `Compost fictif ${randomUUID()}`
    fiches.push(fertilisant)
    await prisma.fertilisant.create({ data: { ...ficheNommee(fertilisant), type: 'Amendement', n: 1.5, p: 0.8, k: 1.2 } })
    const planche = await prisma.planche.create({ data: { userId, nom: 'Nord 1', largeur: 1, longueur: 10 } })
    await prisma.intervention.create({
      data: { userId, type: 'fertilisation', fait: true, date: new Date('2026-03-10T10:00:00.000Z'), plancheId: planche.id, fertilisantId: fertilisant, intrantNom: fertilisant, intrantQuantite: 20, intrantUnite: 'kg' },
    })
    const fichier: ExportResult = JSON.parse(JSON.stringify(await exportAccount(userId)))
    return { userId, fertilisant, fichier }
  }

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.fertilisant.deleteMany({ where: { id: { in: fiches } } })
    await prisma.$disconnect()
  })

  it('le lien suit la saisie sur un autre compte, et l’apport s’y compte', async () => {
    const { fertilisant, fichier } = await fermeAvecFertilisation()
    const cible = await membre()
    await importAccount(cible, fichier)

    const planche = await prisma.planche.findFirstOrThrow({ where: { userId: cible } })
    const [apport] = await chargerApports(prisma, cible, { annee: 2026 })
    expect(apport).toMatchObject({ plancheId: planche.id, fertilisantId: fertilisant, kg: 20, nonCalcule: null })
    expect(apport.n).toBeCloseTo(0.3, 10)
  })

  it('une fiche absente à l’arrivée ne fait perdre ni la saisie, ni son nom, ni sa quantité', async () => {
    const { userId, fertilisant, fichier } = await fermeAvecFertilisation()
    // La fiche quitte le catalogue après la sauvegarde.
    await prisma.intervention.deleteMany({ where: { userId } })
    await prisma.fertilisant.delete({ where: { id: fertilisant } })
    const cible = await membre()
    await importAccount(cible, fichier)

    const saisie = await prisma.intervention.findFirstOrThrow({ where: { userId: cible } })
    expect(saisie).toMatchObject({ type: 'fertilisation', intrantNom: fertilisant, intrantQuantite: 20, intrantUnite: 'kg' })
    // Le catalogue d'ici n'est pas touché : la fiche citée revient comme fiche de la ferme,
    // avec ses teneurs, et la saisie reste comptée.
    expect(await prisma.fertilisant.findUnique({ where: { id: fertilisant } })).toBeNull()
    const reprise = await prisma.fertilisant.findFirstOrThrow({ where: { userId: cible }, select: { id: true, nom: true, n: true } })
    expect(reprise).toMatchObject({ nom: fertilisant, n: 1.5 })
    expect(saisie.fertilisantId).toBe(reprise.id)
    const [apport] = await chargerApports(prisma, cible, { annee: 2026 })
    expect(apport).toMatchObject({ libelle: fertilisant, kg: 20, nonCalcule: null })
    expect(apport.n).toBeCloseTo(0.3, 10)
  })
})
