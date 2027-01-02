import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ cultures: vi.fn(), recolte: vi.fn(), culture: vi.fn(), transaction: vi.fn(), surcharges: vi.fn(), invalider: vi.fn() }))
// Règle réelle du rendement effectif ; seule la lecture des surcharges de la ferme
// (`userStockEspece`) est simulée, sans remplacer le module (test du dépôt public).
vi.mock('@/lib/prisma', () => ({ default: {
  culture: { findMany: mocks.cultures },
  userStockEspece: { findMany: mocks.surcharges },
  $transaction: mocks.transaction,
} }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: mocks.invalider }))
import { creerRecoltes, preparerRecoltes } from './creation'

const tomate = {
  id: 1, userId: 'ferme', especeId: 'tomate-id',
  espece: { nom: 'Tomate', rendement: 2, uniteRendement: 'kg_m2' },
  variete: { id: 'var-id', nom: 'Cœur de bœuf' },
  planche: { nom: 'A1', statutBio: 'AB', dateDebutConversion: null },
  dateSemis: new Date('2026-03-01'), datePlantation: new Date('2026-05-01'), dateRecolte: new Date('2026-11-01'), dateRecoltePlan: null,
  semisFait: true, plantationFaite: true, recolteFaite: false,
}
const entree = { cultureId: 1, especeId: 'tomate-id', quantite: 750, unite: 'g', date: '2026-10-26' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.cultures.mockResolvedValue([tomate])
  mocks.surcharges.mockResolvedValue([])
  mocks.transaction.mockImplementation(async fn => fn({ $queryRaw: vi.fn(async () => []), recolte: { create: mocks.recolte }, culture: { update: mocks.culture, findMany: vi.fn(async () => []) }, blocageLot: { findMany: vi.fn(async () => []) }, intervention: { findMany: vi.fn(async () => []) } }))
  mocks.recolte.mockImplementation(async ({ data }) => ({ id: 42, ...data, espece: tomate.espece }))
  mocks.culture.mockResolvedValue({})
})

describe('saisie de récoltes du formulaire et de l’assistant', () => {
  it('convertit 750 g en 0,75 kg, fige le bio et conserve la date prévisionnelle', async () => {
    const resultat = await creerRecoltes('ferme', [entree], true)
    expect(resultat.ok).toBe(true)
    expect(mocks.recolte).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ quantite: 0.75, unite: 'kg', userId: 'ferme', statutBioSnapshot: 'AB' }) }))
    expect(mocks.culture).toHaveBeenCalledWith({ where: { id: 1 }, data: { recolteFaite: true, dateRecolte: new Date('2026-10-26'), dateRecoltePlan: tomate.dateRecolte, version: { increment: 1 } } })
    expect(mocks.invalider).toHaveBeenCalledWith('ferme')
  })

  it('valide tout le lot avant toute écriture, y compris la propriété de la culture', async () => {
    const resultat = await creerRecoltes('ferme', [entree, { ...entree, cultureId: 99 }], true)
    expect(resultat).toMatchObject({ ok: false, error: expect.stringContaining('introuvable') })
    expect(mocks.cultures).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'ferme', id: { in: [1, 99] } } }))
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(mocks.recolte).not.toHaveBeenCalled()
  })

  it('dit laquelle des récoltes a une unité refusée', async () => {
    const enBottes = { ...entree, quantite: 3, unite: 'botte' }
    expect(await preparerRecoltes('ferme', [entree, enBottes])).toMatchObject({ ok: false, error: expect.stringMatching(/^Récolte 2, Tomate : cette culture se récolte en kg\./) })
    expect(await preparerRecoltes('ferme', [enBottes])).toMatchObject({ ok: false, error: expect.stringMatching(/^Cette culture se récolte en kg\./) })
  })

  it('une culture terminée ne reçoit plus de récolte après sa fin, le jour même compris dans la culture', async () => {
    mocks.cultures.mockResolvedValue([{ ...tomate, terminee: 'x', termineeLe: new Date('2026-10-25T09:30:00Z') }])
    expect(await creerRecoltes('ferme', [entree], true)).toMatchObject({ ok: false, champ: 'date', error: expect.stringContaining('terminée depuis le 25/10/2026') })
    expect((await creerRecoltes('ferme', [{ ...entree, date: '2026-10-25' }], true)).ok).toBe(true)
    // Marque ancienne sans jour, ou vivace laissée en place : rien à refuser.
    mocks.cultures.mockResolvedValue([{ ...tomate, terminee: 'x', termineeLe: null }])
    expect((await creerRecoltes('ferme', [entree], true)).ok).toBe(true)
    mocks.cultures.mockResolvedValue([{ ...tomate, terminee: 'v', termineeLe: new Date('2026-10-25T09:30:00Z') }])
    expect((await creerRecoltes('ferme', [entree], true)).ok).toBe(true)
  })

  it('enregistre deux légumes dans une seule transaction', async () => {
    mocks.cultures.mockResolvedValue([tomate, { ...tomate, id: 2, especeId: 'carotte-id' }])
    const resultat = await creerRecoltes('ferme', [entree, { ...entree, cultureId: 2, especeId: 'carotte-id' }], true)
    expect(resultat.ok).toBe(true)
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.recolte).toHaveBeenCalledTimes(2)
  })

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])('refuse la quantité %s sans écrire', async quantite => {
    expect((await creerRecoltes('ferme', [{ ...entree, quantite }], true)).ok).toBe(false)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each([[2.5678, undefined], [1.2345, 'kg'], [250.5, 'g'], [0, undefined]])('refuse %s (%s) : ni plus fin que le gramme, ni zéro', async (quantite, unite) => {
    expect((await creerRecoltes('ferme', [{ ...entree, quantite, unite }])).ok).toBe(false)
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect((await preparerRecoltes('ferme', [{ ...entree, quantite: 2.567, unite: undefined }])).ok).toBe(true)
  })

  it('refuse la récolte si la plantation a été repoussée entre la préparation et l’écriture', async () => {
    mocks.transaction.mockImplementation(async fn => fn({
      $queryRaw: vi.fn(async () => []), recolte: { create: mocks.recolte }, intervention: { findMany: vi.fn(async () => []) }, blocageLot: { findMany: vi.fn(async () => []) },
      culture: { update: mocks.culture, findMany: vi.fn(async () => [{ ...tomate, datePlantation: new Date('2026-11-05'), plantationFaite: false }]) },
    }))
    expect(await creerRecoltes('ferme', [entree], true)).toMatchObject({ ok: false, champ: 'date', error: expect.stringContaining('ne peut pas précéder la plantation') })
    expect(mocks.recolte).not.toHaveBeenCalled()
    expect(mocks.culture).not.toHaveBeenCalled()
  })

  it('refuse les pièces au lieu d’inventer leur poids', async () => {
    expect(await preparerRecoltes('ferme', [{ ...entree, quantite: 12, unite: 'piece' }], true)).toMatchObject({ ok: false, error: expect.stringContaining('Quelle quantité') })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('respecte les bottes déclarées par la ferme, sans nombre fractionnaire', async () => {
    mocks.surcharges.mockResolvedValue([{ especeId: 'tomate-id', rendement: null, uniteRendement: 'bottes_m2' }])
    const p = await preparerRecoltes('ferme', [{ ...entree, quantite: 3, unite: 'botte' }], true)
    expect(p.ok && p.recoltes[0].data).toMatchObject({ quantite: 3, unite: 'botte' })
    expect((await preparerRecoltes('ferme', [{ ...entree, quantite: 3.5, unite: 'botte' }], true)).ok).toBe(false)
  })

  it('refuse une date antérieure à la plantation, une date invalide et une espèce différente', async () => {
    for (const changement of [{ date: '2026-04-01' }, { date: 'invalide' }, { especeId: 'autre' }]) {
      expect((await creerRecoltes('ferme', [{ ...entree, ...changement }], true)).ok).toBe(false)
    }
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('refuse une péremption antérieure à la récolte et accepte le jour même', async () => {
    const refus = await creerRecoltes('ferme', [{ ...entree, datePeremption: '2026-10-25' }], true)
    expect(refus).toMatchObject({ ok: false, champ: 'datePeremption', error: expect.stringContaining('La péremption (25/10/2026) précède la récolte (26/10/2026)') })
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect((await preparerRecoltes('ferme', [{ ...entree, datePeremption: '2026-10-26' }])).ok).toBe(true)
  })

  it('refuse une récolte datée au-delà de demain, sans rien écrire', async () => {
    const dans5Jours = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
    const refus = await preparerRecoltes('ferme', [{ ...entree, date: dans5Jours }])
    expect(refus).toMatchObject({ ok: false, error: expect.stringContaining("au plus tard aujourd'hui") })
    expect(mocks.recolte).not.toHaveBeenCalled()
  })

  it('exige l’unité pour l’assistant et laisse le formulaire utiliser celle de la ferme', async () => {
    const sansUnite = { ...entree, unite: undefined }
    expect((await preparerRecoltes('ferme', [sansUnite], true)).ok).toBe(false)
    expect((await preparerRecoltes('ferme', [sansUnite])).ok).toBe(true)
  })
})

describe('délai avant récolte à la saisie', () => {
  it('enregistre la récolte et renvoie l’avertissement du traitement encore sous délai', async () => {
    const { ecrireRecoltesPreparees } = await import('./creation')
    const date = new Date('2026-06-10T00:00:00Z')
    const tx = {
      recolte: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 7, ...data })) },
      $queryRaw: vi.fn(async () => [{ id: 10 }]),
      blocageLot: { findMany: vi.fn(async () => []) },
      culture: { update: vi.fn(), findMany: vi.fn(async () => [{ id: 10, recolteFaite: true, dateRecolte: date, dateRecoltePlan: null }]) },
      intervention: { findMany: vi.fn(async (requete: { where: { userId: string } }) => [{
        cultureId: 10, plancheId: 'p1', date: new Date('2026-06-05T00:00:00Z'), dar: 7, produitPhyto: requete.where.userId ? 'Bouillie' : null, produitPhytoRef: null,
      }]) },
    }
    const preparee = {
      culture: { id: 10, plancheId: 'p1', recolteFaite: true },
      data: { userId: 'user-1', cultureId: 10, especeId: 'tomate', quantite: 3, unite: 'kg', date, statutBioSnapshot: null },
    }
    const [creee] = await ecrireRecoltesPreparees(tx as never, [preparee] as never)
    expect(tx.recolte.create).toHaveBeenCalledTimes(1)
    expect((creee as { warnings?: string[] }).warnings).toEqual([expect.stringContaining('Bouillie')])
    expect(tx.intervention.findMany.mock.calls[0][0].where.userId).toBe('user-1')
  })
})
