import { describe, expect, it, vi } from 'vitest'
import { ecarterTraitesApresChangementLot, marquerEcartementsManuels, resyncEcartementLait } from '../attente-lait'

/**
 * Revue du 2026-12-19. Base simulée : `collecteLait.findMany` applique la
 * plage de dates demandée, comme PostgreSQL, et l'historique est rendu par
 * `$queryRaw`.
 */
type Traite = { id: string; date: Date; animalId: number | null; lotId: number | null; ecarteAttente: boolean; ecarteManuel?: boolean }
function base(traites: Traite[], soins: Array<{ date: Date; finAttenteLait: Date; animalId: number | null; lotId: number | null }>, historique: Array<{ animalId: number; lotId: number; dateDebut: Date; dateFin: Date | null }>) {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 })
  const findMany = vi.fn(async ({ where }: { where: { date: { gte: Date; lt?: Date; lte?: Date } } }) => traites.filter((t) =>
    t.date >= where.date.gte && (where.date.lt ? t.date < where.date.lt : t.date <= where.date.lte!)))
  return {
    updateMany, findMany,
    db: {
      collecteLait: { findMany, updateMany },
      soinAnimal: {
        findMany: vi.fn().mockResolvedValue(soins),
        aggregate: vi.fn(async () => ({ _max: { finAttenteLait: soins.map((s) => s.finAttenteLait).sort((a, b) => b.getTime() - a.getTime())[0] ?? null } })),
      },
      animal: { findMany: vi.fn().mockResolvedValue([]) },
      $queryRaw: vi.fn().mockResolvedValue(historique),
    },
  }
}

describe('écartement du lait, dernier jour d’attente', () => {
  it('le recalcul lit le dernier jour en entier, au jour de Paris', async () => {
    // Soin du lot 4 le 2 janvier à midi ; fin le 10 à minuit à Paris (9 à 23:00 UTC).
    const soin = { date: new Date('2026-01-02T11:00:00Z'), finAttenteLait: new Date('2026-01-09T23:00:00Z'), animalId: null, lotId: 4 }
    const t = (id: string, jour: string) => ({ id, date: new Date(`${jour}T00:00:00Z`), animalId: null, lotId: 4, ecarteAttente: false })
    const { db, updateMany, findMany } = base([t('c09', '2026-01-09'), t('c10', '2026-01-10'), t('c11', '2026-01-11')], [soin], [])
    await resyncEcartementLait(db as never, 'u', { animalIds: [], lotIds: [4] }, soin.date, soin.finAttenteLait)
    expect(findMany.mock.calls[0][0].where.date).toEqual({ gte: new Date('2026-01-02T00:00:00Z'), lt: new Date('2026-01-11T00:00:00Z') })
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'u', id: { in: ['c09', 'c10'] } }, data: { ecarteAttente: true, ecarteManuel: false } })
  })

  it('une ancienne traite horodatée le dernier jour reste couverte', async () => {
    const soin = { date: new Date('2026-01-02T11:00:00Z'), finAttenteLait: new Date('2026-01-09T23:00:00Z'), animalId: null, lotId: 4 }
    const { db, updateMany } = base([{ id: 'h', date: new Date('2026-01-10T10:00:00Z'), animalId: null, lotId: 4, ecarteAttente: false }], [soin], [])
    await resyncEcartementLait(db as never, 'u', { animalIds: [], lotIds: [4] }, soin.date, soin.finAttenteLait)
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'u', id: { in: ['h'] } }, data: { ecarteAttente: true, ecarteManuel: false } })
  })
})

describe('écartement du lait après un changement de lot', () => {
  // Chèvre 8 traitée seule le 8 mars, en attente jusqu'au 14 ; passe du lot 1
  // au lot 2 le 10 mars à 10:00 (Paris).
  const soin = { date: new Date('2026-03-08T08:00:00Z'), finAttenteLait: new Date('2026-03-14T00:00:00Z'), animalId: 8, lotId: null }
  const historique = [
    { animalId: 8, lotId: 2, dateDebut: new Date('2026-03-10T09:00:00Z'), dateFin: null },
    { animalId: 8, lotId: 1, dateDebut: new Date('2025-12-01T00:00:00Z'), dateFin: new Date('2026-03-10T09:00:00Z') },
  ]
  const t = (id: string, lotId: number, jour: string, ecarteAttente = false) => ({ id, date: new Date(`${jour}T00:00:00Z`), animalId: null, lotId, ecarteAttente })

  it('écarte la traite du lot d’arrivée déjà saisie, sans jamais réintégrer', async () => {
    const traites = [t('2-10', 2, '2026-03-10'), t('2-09', 2, '2026-03-09', true), t('1-11', 1, '2026-03-11', true), t('1-10', 1, '2026-03-10', true)]
    const { db, updateMany } = base(traites, [soin], historique)
    const n = await ecarterTraitesApresChangementLot(db as never, 'u', [{ animalId: 8, ancienLotId: 1, nouveauLotId: 2 }], new Date('2026-03-10T09:00:00Z'))
    expect(n).toEqual({ ecartees: ['2-10'], reintegrees: [] })
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'u', id: { in: ['2-10'] } }, data: { ecarteAttente: true, ecarteManuel: false } })
    expect(db.soinAnimal.aggregate).toHaveBeenCalledWith({ where: { userId: 'u', fait: true, finAttenteLait: { gte: new Date('2026-03-09T00:00:00Z') } }, _max: { finAttenteLait: true } })
  })

  it('ne lit rien sans changement réel, ni sans attente lait en cours', async () => {
    const { db, findMany } = base([t('2-10', 2, '2026-03-10')], [], historique)
    expect(await ecarterTraitesApresChangementLot(db as never, 'u', [{ animalId: 8, ancienLotId: 2, nouveauLotId: 2 }], new Date('2026-03-10T09:00:00Z'))).toEqual({ ecartees: [], reintegrees: [] })
    expect(db.soinAnimal.aggregate).not.toHaveBeenCalled()
    expect(await ecarterTraitesApresChangementLot(db as never, 'u', [{ animalId: 8, ancienLotId: 1, nouveauLotId: 2 }], new Date('2026-03-10T09:00:00Z'))).toEqual({ ecartees: [], reintegrees: [] })
    expect(findMany).not.toHaveBeenCalled()
  })

  // 10 mars à 00:30 à Paris = 9 mars à 23:30 UTC ; 10 juillet à 00:30 = 9 à 22:30.
  it.each([
    ['heure d’hiver', '2026-03', '2026-03-09T23:30:00Z'],
    ['heure d’été', '2026-07', '2026-07-09T22:30:00Z'],
  ])('un changement après minuit compte au jour de Paris, pas la veille (%s)', async (_, mois, instant) => {
    const attente = { date: new Date(`${mois}-08T08:00:00Z`), finAttenteLait: new Date(`${mois}-14T00:00:00Z`), animalId: 8, lotId: null }
    const lots = [
      { animalId: 8, lotId: 2, dateDebut: new Date(instant), dateFin: null },
      { animalId: 8, lotId: 1, dateDebut: new Date('2025-12-01T00:00:00Z'), dateFin: new Date(instant) },
    ]
    const traites = [t('1-09', 1, `${mois}-09`), t('2-09', 2, `${mois}-09`), t('1-10', 1, `${mois}-10`), t('2-10', 2, `${mois}-10`), t('1-11', 1, `${mois}-11`), t('2-11', 2, `${mois}-11`)]
    const { db } = base(traites, [attente], lots)
    // Le 9 : encore dans le lot 1. Le 10 : passée d'un tank à l'autre. Dès le 11 : lot 2.
    expect(await ecarterTraitesApresChangementLot(db as never, 'u', [{ animalId: 8, ancienLotId: 1, nouveauLotId: 2 }], new Date(instant)))
      .toEqual({ ecartees: ['1-09', '1-10', '2-10', '2-11'], reintegrees: [] })
  })

  it('un changement daté d’un jour seul ne compte que pour le lot d’arrivée', async () => {
    const lots = [
      { animalId: 8, lotId: 2, dateDebut: new Date('2026-03-10T00:00:00Z'), dateFin: null },
      { animalId: 8, lotId: 1, dateDebut: new Date('2025-12-01T00:00:00Z'), dateFin: new Date('2026-03-10T00:00:00Z') },
    ]
    const { db } = base([t('1-10', 1, '2026-03-10'), t('2-10', 2, '2026-03-10')], [soin], lots)
    expect((await ecarterTraitesApresChangementLot(db as never, 'u', [{ animalId: 8, ancienLotId: 1, nouveauLotId: 2 }], new Date('2026-03-10T00:00:00Z'))).ecartees)
      .toEqual(['2-10'])
  })
})

describe('écartement demandé par l’éleveur', () => {
  const t = (id: string, jour: string, plus: Partial<Traite> = {}) => ({ id, date: new Date(`${jour}T00:00:00Z`), animalId: null, lotId: 4, ecarteAttente: true, ecarteManuel: false, ...plus })

  it('corriger ou supprimer un soin voisin ne le lève pas', async () => {
    // Le soin vient d'être supprimé : plus rien ne couvre ces deux traites.
    const { db, updateMany } = base([t('soin', '2026-01-05'), t('main', '2026-01-06', { ecarteManuel: true })], [], [])
    expect(await resyncEcartementLait(db as never, 'u', { animalIds: [], lotIds: [4] }, new Date('2026-01-03T00:00:00Z'), new Date('2026-01-08T00:00:00Z')))
      .toEqual({ ecartees: [], reintegrees: ['soin'] })
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'u', id: { in: ['soin'] } }, data: { ecarteAttente: false } })
  })

  it('un ancien export ne marque que les traites qu’aucun soin ne couvre', async () => {
    const soin = { date: new Date('2026-01-03T00:00:00Z'), finAttenteLait: new Date('2026-01-08T00:00:00Z'), animalId: null, lotId: 4, produit: 'Antibio', type: 'Traitement vétérinaire', description: null, motif: null }
    const { updateMany, db } = base([], [soin], [])
    db.collecteLait.findMany = vi.fn(async () => [t('couverte', '2026-01-05'), t('main', '2026-01-20')]) as never
    expect(await marquerEcartementsManuels(db as never, 'u', ['couverte', 'main'])).toBe(1)
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'u', id: { in: ['main'] } }, data: { ecarteManuel: true } })
    updateMany.mockClear()
    expect(await marquerEcartementsManuels(db as never, 'u', [])).toBe(0)
    expect(updateMany).not.toHaveBeenCalled()
  })
})

describe('écartement du lait, premier jour d’attente', () => {
  it('la fenêtre commence au jour de Paris du soin, pas à son jour UTC', async () => {
    // 2 juillet à 00:30 à Paris = 1er juillet à 22:30 UTC.
    const soin = { date: new Date('2026-07-01T22:30:00Z'), finAttenteLait: new Date('2026-07-05T00:00:00Z'), animalId: null, lotId: 4 }
    const { db, findMany } = base([], [soin], [])
    await resyncEcartementLait(db as never, 'u', { animalIds: [], lotIds: [4] }, soin.date, soin.finAttenteLait)
    expect(findMany.mock.calls[0][0].where.date.gte).toEqual(new Date('2026-07-02T00:00:00Z'))
  })
})
