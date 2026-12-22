import { describe, expect, it, vi } from 'vitest'
import { ErreurRegimeTva, collecteTvaAu, collecteTvaEntre, enregistrerChangementRegimeTva, periodesEntre, regimeTvaAu, validerHistoriqueRegimeTva, type HistoriqueRegimeTva } from './regime-tva-historique'

const H: HistoriqueRegimeTva = [{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: '2026-07-01' }]

describe('régime de TVA à une date', () => {
  it('change au jour civil de Paris, pas à minuit UTC', () => {
    expect(regimeTvaAu(H, new Date('2026-06-30T21:59:59Z'), 'franchise-293b')).toBe('reel-simplifie')
    expect(regimeTvaAu(H, new Date('2026-06-30T22:00:00Z'), 'franchise-293b')).toBe('franchise-293b')
    expect(collecteTvaAu(H, new Date('2025-06-15T10:00:00Z'), 'franchise-293b')).toBe(true)
    expect(collecteTvaAu(H, new Date('2026-12-19T10:00:00Z'), 'franchise-293b')).toBe(false)
  })
  it('sans historique, le régime de la fiche vaut pour toutes les dates', () => {
    expect(regimeTvaAu([], new Date('2020-01-01T10:00:00Z'), 'reel-normal')).toBe('reel-normal')
    expect(regimeTvaAu([], new Date('2020-01-01T10:00:00Z'), null)).toBeNull()
  })
  it('étend la première période connue vers le passé', () => {
    expect(regimeTvaAu([{ regimeTva: 'franchise-293b', dateEffet: '2026-07-01' }], '2026-01-01', 'reel-normal')).toBe('franchise-293b')
  })
  it('découpe un exercice en périodes', () => {
    expect(periodesEntre(H, '2026-01-01', '2026-12-31', 'franchise-293b')).toEqual([
      { regimeTva: 'reel-simplifie', du: '2026-01-01', au: '2026-06-30' },
      { regimeTva: 'franchise-293b', du: '2026-07-01', au: '2026-12-31' },
    ])
    expect(collecteTvaEntre(H, '2026-01-01', '2026-12-31', 'franchise-293b')).toBe(true)
    expect(collecteTvaEntre(H, '2027-01-01', '2027-12-31', 'franchise-293b')).toBe(false)
  })
})

describe('historique saisi', () => {
  const o = { regimeCourant: 'franchise-293b', regimesPermis: ['franchise-293b', 'reel-simplifie', 'reel-normal', 'rfa'], maintenant: new Date('2026-12-19T10:00:00Z') }
  it('accepte une suite cohérente qui finit au régime de la fiche', () => {
    expect(validerHistoriqueRegimeTva(H, o)).toEqual(H)
  })
  it.each([
    ['vide', []],
    ['première période datée', [{ regimeTva: 'franchise-293b', dateEffet: '2026-01-01' }]],
    ['dates en désordre', [{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'rfa', dateEffet: '2026-07-01' }, { regimeTva: 'franchise-293b', dateEffet: '2026-07-01' }]],
    ['date future', [{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: '2026-12-20' }]],
    ['date impossible', [{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: '2026-02-30' }]],
    ['même régime deux fois de suite', [{ regimeTva: 'franchise-293b', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: '2026-07-01' }]],
    ['régime inconnu', [{ regimeTva: 'inconnu', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: '2026-07-01' }]],
    ['dernière période différente de la fiche', [{ regimeTva: 'franchise-293b', dateEffet: null }, { regimeTva: 'reel-simplifie', dateEffet: '2026-07-01' }]],
  ])('refuse : %s', (_nom, periodes) => {
    expect(() => validerHistoriqueRegimeTva(periodes, o)).toThrow(ErreurRegimeTva)
  })
})

describe('changement de régime sur la fiche', () => {
  const maintenant = new Date('2026-12-19T10:00:00Z')
  function base(lignes: Array<{ regimeTva: string; dateEffet: Date | null }>) {
    const table = { findMany: vi.fn(async () => lignes), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }
    return { tx: { regimeTvaPeriode: table } as never, table }
  }
  it('crée la reprise puis la période du jour quand rien n’existe', async () => {
    const { tx, table } = base([])
    await enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'reel-simplifie', nouveau: 'franchise-293b', maintenant })
    expect(table.create).toHaveBeenNthCalledWith(1, { data: { userId: 'u1', regimeTva: 'reel-simplifie', dateEffet: null, origine: 'reprise' } })
    expect(table.create).toHaveBeenNthCalledWith(2, { data: { userId: 'u1', regimeTva: 'franchise-293b', dateEffet: new Date('2026-12-19T00:00:00Z'), origine: 'profil' } })
  })
  it('n’écrit rien si le régime ne change pas', async () => {
    const { tx, table } = base([])
    await enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'rfa', nouveau: 'rfa', maintenant })
    expect(table.findMany).not.toHaveBeenCalled()
  })
  it('refuse une date future et une date antérieure au dernier changement', async () => {
    const { tx } = base([{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: new Date('2026-07-01T00:00:00Z') }])
    await expect(enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'franchise-293b', nouveau: 'reel-normal', dateEffet: '2026-12-20', maintenant })).rejects.toMatchObject({ status: 400 })
    await expect(enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'franchise-293b', nouveau: 'reel-normal', dateEffet: '2026-06-01', maintenant })).rejects.toMatchObject({ status: 409 })
  })
  it('date un changement dans le passé, après le dernier connu', async () => {
    const { tx, table } = base([{ regimeTva: 'reel-simplifie', dateEffet: null }])
    await enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'reel-simplifie', nouveau: 'franchise-293b', dateEffet: '2026-07-01', maintenant })
    expect(table.create).toHaveBeenCalledWith({ data: { userId: 'u1', regimeTva: 'franchise-293b', dateEffet: new Date('2026-07-01T00:00:00Z'), origine: 'profil' } })
  })
  it('un retour au régime précédent le même jour efface la période', async () => {
    const { tx, table } = base([{ regimeTva: 'reel-simplifie', dateEffet: null }, { regimeTva: 'franchise-293b', dateEffet: new Date('2026-12-19T00:00:00Z') }])
    await enregistrerChangementRegimeTva(tx, 'u1', { ancien: 'franchise-293b', nouveau: 'reel-simplifie', maintenant })
    expect(table.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1', dateEffet: new Date('2026-12-19T00:00:00Z') } })
    expect(table.create).not.toHaveBeenCalled()
  })
})

describe('premier choix du régime à l’inscription', () => {
  const ecritures = (o: { vente?: boolean; depense?: boolean; facture?: boolean } = {}) => {
    const lire = (existe?: boolean) => ({ findFirst: vi.fn(async () => (existe ? { id: 1 } : null)) })
    return { $executeRaw: vi.fn(async () => 0), venteManuelle: lire(o.vente), depenseManuelle: lire(o.depense), facture: lire(o.facture) }
  }
  it('remplace la valeur par défaut de la fiche : le régime choisi vaut depuis l’origine', async () => {
    const table = { findMany: vi.fn(async () => []), count: vi.fn(async () => 0), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }
    await enregistrerChangementRegimeTva({ regimeTvaPeriode: table, ...ecritures() } as never, 'u1', { ancien: 'franchise-293b', nouveau: 'reel-simplifie', depuisOrigine: true })
    expect(table.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } })
    expect(table.create).toHaveBeenCalledTimes(1)
    expect(table.create).toHaveBeenCalledWith({ data: { userId: 'u1', regimeTva: 'reel-simplifie', dateEffet: null, origine: 'profil' } })
  })
  it('garde la règle commune quand un changement daté existe déjà', async () => {
    const table = { findMany: vi.fn(async () => [{ regimeTva: 'franchise-293b', dateEffet: null }, { regimeTva: 'reel-simplifie', dateEffet: new Date('2026-07-01T00:00:00Z') }]), count: vi.fn(async () => 1), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }
    await enregistrerChangementRegimeTva({ regimeTvaPeriode: table, ...ecritures() } as never, 'u1', { ancien: 'reel-simplifie', nouveau: 'franchise-293b', depuisOrigine: true, maintenant: new Date('2026-12-19T10:00:00Z') })
    expect(table.deleteMany).not.toHaveBeenCalled()
    expect(table.create).toHaveBeenCalledWith({ data: { userId: 'u1', regimeTva: 'franchise-293b', dateEffet: new Date('2026-12-19T00:00:00Z'), origine: 'profil' } })
  })

  // Revue du 2026-12-19 : refaire l'accueil en franchise ramenait à
  // 500 € une paie de janvier déjà comptabilisée 527,50 €.
  it.each([['une vente', { vente: true }], ['une dépense', { depense: true }], ['une facture', { facture: true }]])('avec %s enregistrée, demande une date et n’écrit rien', async (_cas, o) => {
    const table = { findMany: vi.fn(async () => []), count: vi.fn(async () => 0), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }
    const tx = { regimeTvaPeriode: table, ...ecritures(o) }
    await expect(enregistrerChangementRegimeTva(tx as never, 'u1', { ancien: 'reel-normal', nouveau: 'franchise-293b', depuisOrigine: true })).rejects.toMatchObject({ status: 409, message: expect.stringContaining('à partir de quelle date') })
    expect(table.create).not.toHaveBeenCalled()
    expect(table.deleteMany).not.toHaveBeenCalled()
    expect(tx.depenseManuelle.findFirst).toHaveBeenCalledWith({ where: { userId: 'u1', comptable: true }, select: { id: true } })
    expect(tx.facture.findFirst).toHaveBeenCalledWith({ where: { userId: 'u1', statut: { not: 'brouillon' } }, select: { id: true } })
  })
  it('la date fournie gagne : le passé garde l’ancien régime', async () => {
    const table = { findMany: vi.fn(async () => []), count: vi.fn(async () => 0), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }
    await enregistrerChangementRegimeTva({ regimeTvaPeriode: table, ...ecritures({ vente: true }) } as never, 'u1', { ancien: 'reel-normal', nouveau: 'franchise-293b', depuisOrigine: true, dateEffet: '2026-06-01', maintenant: new Date('2026-12-19T10:00:00Z') })
    expect(table.create.mock.calls.map(([a]) => [a.data.regimeTva, a.data.dateEffet])).toEqual([['reel-normal', null], ['franchise-293b', new Date('2026-06-01T00:00:00Z')]])
  })
})
