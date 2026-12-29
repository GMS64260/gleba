/**
 * Associations entre planches voisines, sur les dates réelles des cultures
 * (FB-R5U369). Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { getAssociations } from '@/lib/planification'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'

const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)

/** Deux planches côte à côte et deux espèces qui ne s'aiment pas ; rend de quoi les cultiver et lire leurs scores. */
async function voisines() {
  const userId = await creerFerme()
  const suffixe = randomUUID().slice(0, 8)
  const [a, b] = await Promise.all(['A', 'B'].map(async (nom) => (await prisma.espece.create({ data: { id: `${nom}-${suffixe}`, nom, userId } as never })).id))
  await prisma.association.create({ data: { id: `assoc-${suffixe}`, nom: 'A et B', type: 'incompatible', details: { create: [{ especeId: a }, { especeId: b }] } } })
  const [p1, p2] = [await prisma.planche.create({ data: { nom: 'P1', userId, posX: 0, posY: 0, largeur: 1.2, longueur: 10 } as never }), await prisma.planche.create({ data: { nom: 'P2', userId, posX: 1.6, posY: 0, largeur: 1.2, longueur: 10 } as never })]
  const cultiver = (plancheId: string, especeId: string, champs: Record<string, unknown>) => prisma.culture.create({ data: { userId, plancheId, especeId, annee: 2027, ...champs } as never })
  const scores = async () => (await getAssociations(userId, 2027)).map((l) => l.scoreAssociation)
  return { userId, a, b, p1: p1.id, p2: p2.id, cultiver, scores }
}

describe.skipIf(!BASE_JETABLE)('associations et cultures d’hiver', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('une vivace reste voisine après sa récolte', async () => {
    const { a, b, p1, p2, cultiver, scores } = await voisines()
    await prisma.espece.update({ where: { id: a }, data: { vivace: true } })
    await cultiver(p1, a, { datePlantation: jour('2027-03-22'), plantationFaite: true, dateRecolte: jour('2027-05-17'), finRecolte: jour('2027-06-14') })
    await cultiver(p2, b, { datePlantation: jour('2027-10-04'), dateRecolte: jour('2028-07-03'), finRecolte: jour('2028-07-25') })
    expect(await scores()).toEqual(['defavorable', 'defavorable'])
  })

  it('un semis en pépinière n’occupe pas encore la planche', async () => {
    const { userId, a, b, p1, p2, cultiver, scores } = await voisines()
    const itp = await prisma.iTP.create({ data: { id: `itp-${randomUUID()}`, especeId: a, userId, semaineSemis: 9, semainePlantation: 20, semaineRecolte: 30, dureeRecolte: 56 } as never })
    await cultiver(p1, a, { itpId: itp.id, dateSemis: jour('2027-03-01'), semisFait: true })
    const epinard = await cultiver(p2, b, { datePlantation: jour('2027-02-08'), dateRecolte: jour('2027-04-05'), finRecolte: jour('2027-04-26') })
    expect(await scores()).toEqual(['neutre', 'neutre'])
    // Témoin : encore là à la plantation, l'épinard la côtoie.
    await prisma.culture.update({ where: { id: epinard.id }, data: { finRecolte: jour('2027-05-31') } })
    expect(await scores()).toEqual(['defavorable', 'defavorable'])
  })

  it('l’ail d’octobre n’est comparé ni à la fève de mai, ni à la carotte de juillet, mais à celle d’automne', async () => {
    const userId = await creerFerme()
    const suffixe = randomUUID().slice(0, 8)
    const espece = async (nom: string) => (await prisma.espece.create({ data: { id: `${nom}-${suffixe}`, nom, userId } as never })).id
    const [ail, feve, carotte] = [await espece('Ail'), await espece('Fève'), await espece('Carotte')]
    for (const [type, autre] of [['incompatible', feve], ['favorable', carotte]]) await prisma.association.create({ data: {
      id: `assoc-${type}-${suffixe}`, nom: `Ail et ${autre}`, type, details: { create: [{ especeId: ail }, { especeId: autre }] },
    } })
    const planche = async (nom: string, posX: number) => (await prisma.planche.create({ data: { nom, userId, posX, posY: 0, largeur: 1.2, longueur: 40 } as never })).id
    const [b9, b10, b11] = [await planche('B9', 0), await planche('B10', 2.4), await planche('B11', 4.8)]
    const cultiver = (plancheId: string, especeId: string, debut: string, recolte: string, fin: string) => prisma.culture.create({ data: {
      userId, plancheId, especeId, annee: 2027, datePlantation: jour(debut), dateRecolte: jour(recolte), finRecolte: jour(fin),
    } as never })
    await cultiver(b9, feve, '2027-02-01', '2027-05-14', '2027-05-29')
    await cultiver(b10, ail, '2027-10-04', '2028-07-03', '2028-07-25')
    await cultiver(b11, carotte, '2027-04-12', '2027-06-28', '2027-07-28')

    const scores = async () => Object.fromEntries((await getAssociations(userId, 2027)).map((l) => [l.plancheId, l.scoreAssociation]))
    expect(await scores()).toEqual({ B9: 'neutre', B10: 'neutre', B11: 'neutre' })

    // Témoin : une carotte encore en terre en octobre côtoie bien l'ail.
    await prisma.culture.updateMany({ where: { userId, plancheId: b11 }, data: { datePlantation: jour('2027-08-23'), dateRecolte: jour('2027-11-15'), finRecolte: jour('2027-12-05') } })
    expect(await scores()).toEqual({ B9: 'neutre', B10: 'favorable', B11: 'favorable' })
  })
})
