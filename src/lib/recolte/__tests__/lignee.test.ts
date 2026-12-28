import { describe, expect, it, vi } from 'vitest'
import { cederLaLignee, cleLignee, compterLignees, compterRecoltesSaisies } from '../lignee'

describe('lignée des lots de récolte', () => {
  it('une récolte saisie est sa propre lignée, une part pointe la sienne', () => {
    expect(cleLignee({ id: 10, recolteOrigineId: null })).toBe(10)
    expect(cleLignee({ id: 11, recolteOrigineId: 10 })).toBe(10)
    expect(cleLignee({ id: 12 })).toBe(12)
  })

  it('compte les récoltes saisies, pas les lignes', () => {
    // 10 kg dont 1 kg perdu puis 2 kg donnés : trois lignes, une récolte ; plus une autre récolte.
    expect(compterLignees([
      { id: 10, recolteOrigineId: null }, { id: 11, recolteOrigineId: 10 }, { id: 12, recolteOrigineId: 10 },
      { id: 20, recolteOrigineId: null },
    ])).toBe(2)
    expect(compterLignees([])).toBe(0)
  })

  it('ne vaut jamais 0 quand des lignes existent : une part dont la racine est ailleurs compte', () => {
    expect(compterLignees([{ id: 11, recolteOrigineId: 10 }])).toBe(1)
  })

  it('lit les lignes de la culture du compte', async () => {
    const findMany = vi.fn(async () => [{ id: 1, recolteOrigineId: null }, { id: 2, recolteOrigineId: 1 }])
    expect(await compterRecoltesSaisies({ recolte: { findMany } }, 7, 'u1')).toBe(1)
    expect(findMany).toHaveBeenCalledWith({ where: { cultureId: 7, userId: 'u1' }, select: { id: true, recolteOrigineId: true } })
  })
})

describe('cederLaLignee', () => {
  const client = (parts: Array<{ id: number }>) => {
    const recolte = { findMany: vi.fn(async () => parts), updateMany: vi.fn(async () => ({ count: 1 })) }
    const actionApplication = { findMany: vi.fn(async () => [] as Array<{ id: string; cibles: unknown }>), update: vi.fn() }
    const blocageLot = { findMany: vi.fn(async () => [] as object[]), create: vi.fn(), updateMany: vi.fn() }
    return { recolte, actionApplication, blocageLot, tx: { recolte, actionApplication, blocageLot } as never }
  }

  it('sans part, n’écrit rien', async () => {
    const { recolte, tx } = client([])
    expect(await cederLaLignee(tx, 'u1', 10)).toBe(0)
    expect(recolte.updateMany).not.toHaveBeenCalled()
  })

  it('une seule part redevient une récolte saisie', async () => {
    const { recolte, tx } = client([{ id: 11 }])
    expect(await cederLaLignee(tx, 'u1', 10)).toBe(1)
    expect(recolte.updateMany.mock.calls.map(([appel]) => appel)).toEqual([{ where: { userId: 'u1', id: 11 }, data: { recolteOrigineId: null } }])
  })

  it('la part la plus ancienne hérite des autres', async () => {
    const { recolte, tx } = client([{ id: 11 }, { id: 12 }, { id: 13 }])
    expect(await cederLaLignee(tx, 'u1', 10)).toBe(3)
    expect(recolte.findMany).toHaveBeenCalledWith({ where: { userId: 'u1', recolteOrigineId: 10 }, orderBy: { id: 'asc' }, select: { id: true } })
    expect(recolte.updateMany.mock.calls.map(([appel]) => appel)).toEqual([
      { where: { userId: 'u1', recolteOrigineId: 10, id: { not: 11 } }, data: { recolteOrigineId: 11 } },
      { where: { userId: 'u1', id: 11 }, data: { recolteOrigineId: null } },
    ])
  })

  // `[genre, id, nom, avant?]` : ce que l'annulation d'une saisie d'application retrouve.
  it.each([
    ['disparaît : la part qui hérite prend sa place dans la saisie', true, [['recolte', '11', '10 kg', { chiffre: '10 kg' }]]],
    ['est rattachée ailleurs : la saisie suit les deux', false, [['recolte', '10', '10 kg', { chiffre: '10 kg' }], ['recolte', '11', '10 kg', { chiffre: '10 kg' }]]],
  ])('la récolte notée par une application %s', async (_, supprimee, attendu) => {
    const { actionApplication, tx } = client([{ id: 11 }])
    const planche = ['planche', '10', 'P1']
    actionApplication.findMany.mockResolvedValue([{ id: 's1', cibles: [planche, ['recolte', '10', '10 kg', { chiffre: '10 kg' }]] }])
    await cederLaLignee(tx, 'u1', 10, supprimee)
    expect(actionApplication.findMany).toHaveBeenCalledWith({ where: { userId: 'u1', annuleeLe: null, cibles: { array_contains: [['recolte', '10']] } }, select: { id: true, cibles: true } })
    expect(actionApplication.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { cibles: [planche, ...attendu] } })
  })

  it('un lot bloqué le reste quand sa récolte saisie disparaît ou part ailleurs', async () => {
    const pose = { nom: 'Tomate du 12/12/2026', type: 'recolte', date: new Date('2026-12-28'), motif: 'Doute', auteur: 'Camille', avecDerives: true }
    const supprimee = client([{ id: 11 }])
    await cederLaLignee(supprimee.tx, 'u1', 10, true)
    expect(supprimee.blocageLot.updateMany).toHaveBeenCalledWith({ where: { userId: 'u1', recolteId: 10 }, data: { recolteId: 11 } })
    const reclassee = client([{ id: 11 }])
    reclassee.blocageLot.findMany.mockResolvedValue([{ id: 'b1', userId: 'u1', leveLe: null, recolteId: 10, ...pose }])
    await cederLaLignee(reclassee.tx, 'u1', 10, false)
    expect(reclassee.blocageLot.create).toHaveBeenCalledWith({ data: { userId: 'u1', ...pose, recolteId: 11 } })
    expect(reclassee.blocageLot.updateMany).not.toHaveBeenCalled()
  })
})
