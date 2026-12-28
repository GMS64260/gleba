/**
 * QA cmy7qy3ll (2026-12-28) : une seule qualification sur une maladie du catalogue
 * commun faisait refuser toute la restauration. Base jetable `gleba_tests` uniquement.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { exportAccount, importAccount, type ExportResult } from '@/lib/account-transfer'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname.startsWith('/gleba_tests')
const comptes: string[] = [], especes: string[] = [], communes: string[] = []

async function membre() {
  const id = randomUUID()
  comptes.push(id)
  await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: 'Membre fictif' } })
  return id
}

describe.skipIf(!active)('qualification sanitaire restaurée', () => {
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.maladieElevage.deleteMany({ where: { id: { in: communes } } })
    await prisma.especeAnimale.deleteMany({ where: { id: { in: especes } } })
    await prisma.$disconnect()
  })

  it('suit la maladie commune sur place, et la maladie personnelle recréée', async () => {
    const source = await membre(), cible = await membre()
    const espece = await prisma.especeAnimale.create({ data: { id: `essai_${randomUUID()}`, nom: `Chèvre ${randomUUID()}`, type: 'mammifere_grand', production: 'lait' } })
    especes.push(espece.id)
    const commune = await prisma.maladieElevage.create({ data: { code: `ESSAI_${randomUUID()}`, nom: 'Maladie commune fictive', especesCibles: ['caprin'] } })
    communes.push(commune.id)
    const perso = await prisma.maladieElevage.create({ data: { userId: source, code: 'PERSO', nom: 'Maladie personnelle fictive' } })
    const animal = await prisma.animal.create({ data: { userId: source, nom: 'Chèvre fictive', especeAnimaleId: espece.id } })
    for (const maladieId of [commune.id, perso.id]) {
      await prisma.statutSanitaireElevage.create({ data: { userId: source, animalId: animal.id, maladieId, statut: 'en_cours', dateControle: new Date('2026-12-24') } })
    }
    const fichier: ExportResult = JSON.parse(JSON.stringify(await exportAccount(source)))
    expect(fichier.data.MaladieElevage).toHaveLength(1)

    const { warnings } = await importAccount(cible, fichier)
    expect(warnings).toEqual([])

    const chevre = await prisma.animal.findFirstOrThrow({ where: { userId: cible } })
    const statuts = await prisma.statutSanitaireElevage.findMany({ where: { userId: cible }, include: { maladie: true } })
    expect(statuts.map((s) => [s.maladie.nom, s.maladie.userId, s.animalId]).sort()).toEqual([
      ['Maladie commune fictive', null, chevre.id],
      ['Maladie personnelle fictive', cible, chevre.id],
    ])
    expect(statuts.find((s) => s.maladie.userId === null)?.maladieId).toBe(commune.id)
    expect(statuts.find((s) => s.maladie.userId === cible)?.maladieId).not.toBe(perso.id)
  })

  it('ne rattache jamais la fiche à la maladie personnelle d’un autre compte', async () => {
    const source = await membre(), cible = await membre(), autre = await membre()
    const espece = await prisma.especeAnimale.create({ data: { id: `essai_${randomUUID()}`, nom: `Chèvre ${randomUUID()}`, type: 'mammifere_grand', production: 'lait' } })
    especes.push(espece.id)
    const privee = await prisma.maladieElevage.create({ data: { userId: autre, code: 'PRIVEE', nom: 'Maladie d’un autre membre' } })
    const animal = await prisma.animal.create({ data: { userId: source, nom: 'Chèvre fictive', especeAnimaleId: espece.id } })
    const maladie = await prisma.maladieElevage.create({ data: { userId: source, code: 'PERSO', nom: 'Maladie personnelle fictive' } })
    await prisma.statutSanitaireElevage.create({ data: { userId: source, animalId: animal.id, maladieId: maladie.id } })
    const fichier: ExportResult = JSON.parse(JSON.stringify(await exportAccount(source)))
    fichier.data.StatutSanitaireElevage[0].maladieId = privee.id

    await importAccount(cible, fichier).catch(() => null)

    expect(await prisma.statutSanitaireElevage.count({ where: { userId: cible, maladieId: privee.id } })).toBe(0)
  })
})
