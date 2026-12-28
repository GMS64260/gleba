import { describe, expect, it } from 'vitest'
import { EcritureParLots } from './ecriture-par-lots'
import { identifiantsAEcrire } from './identifiants-pris'

type Ligne = Record<string, unknown>

/** Une base de poche : refuse un lot entier si une de ses lignes porte `refus`. */
function banc({ pkType = 'String', actif = true, versSoi = [] as string[] } = {}) {
  const lots: number[] = [], seules: unknown[] = [], ecrites: [unknown, unknown][] = [], ordres: string[] = []
  let numero = 100
  const parLots = new EcritureParLots<unknown>({
    tx: {
      $executeRawUnsafe: async (sql: string) => { ordres.push(sql.split(' ')[0]); return 0 },
      $queryRawUnsafe: async (_sql: string, _table: string, _colonne: string, n: number) => Array.from({ length: n }, () => ({ id: ++numero })),
    } as never,
    delegue: { createMany: async ({ data }: { data: Ligne[] }) => { if (data.some((l) => l.refus)) throw new Error('refus'); lots.push(data.length) } },
    modele: { name: 'Animal', pkField: 'id', pkType },
    versSoi, actif,
    uneSeule: async (donnees, suite) => { seules.push(suite); if (!donnees.refus) ecrites.push(['seule', suite]) },
    ecrite: (pk, suite) => { ecrites.push([pk, suite]) },
  })
  return { parLots, lots, seules, ecrites, ordres }
}

describe('écriture par lots d’une sauvegarde', () => {
  it('écrit 1 200 lignes en trois lots, dans l’ordre, et rend chaque identifiant', async () => {
    const b = banc()
    for (let i = 0; i < 1200; i++) await b.parLots.ajouter({ id: `l${i}` }, i)
    await b.parLots.vider()
    expect([b.lots, b.seules.length]).toEqual([[500, 500, 200], 0])
    expect(b.ecrites.every(([pk, suite], i) => pk === `l${i}` && suite === i)).toBe(true)
    // Un seul point de reprise par lot : un par ligne épuisait les verrous de la base.
    expect(b.ordres.filter((o) => o === 'SAVEPOINT')).toHaveLength(3)
  })

  it('prend d’avance les numéros donnés par la base', async () => {
    const b = banc({ pkType: 'Int' })
    for (const suite of ['a', 'b']) await b.parLots.ajouter({ nom: suite }, suite)
    await b.parLots.vider()
    expect(b.ecrites).toEqual([[101, 'a'], [102, 'b']])
  })

  it('un lot refusé se reprend ligne par ligne : une seule manque', async () => {
    const b = banc()
    for (const suite of ['a', 'b', 'c']) await b.parLots.ajouter({ id: suite, refus: suite === 'b' }, suite)
    await b.parLots.vider()
    expect([b.ordres, b.seules]).toEqual([['SAVEPOINT', 'ROLLBACK'], ['a', 'b', 'c']])
    expect(b.ecrites.map(([, suite]) => suite)).toEqual(['a', 'c'])
  })

  it('écrit ce qui attend avant une ligne qui cite son propre tableau (avoir, retour, mère)', async () => {
    const b = banc({ versSoi: ['mereId'] })
    await b.parLots.ajouter({ id: 'mere' }, 'mere')
    await b.parLots.avant({ mereId: null })
    expect(b.ecrites).toEqual([])
    await b.parLots.avant({ mereId: 'mere' })
    expect(b.ecrites).toEqual([['mere', 'mere']])
  })

  it('petit tableau, ou compte qui porte encore des lignes : une par une, comme avant', async () => {
    const b = banc({ actif: false })
    await b.parLots.ajouter({ id: 'a' }, 'a')
    await b.parLots.vider()
    expect([b.lots, b.seules, b.ordres]).toEqual([[], ['a'], []])
  })
})

describe('identifiant déjà pris sur cette installation', () => {
  it('en reçoit un nouveau, les autres gardent le leur', async () => {
    const pris = async ({ where }: { where: Ligne }) => ((where.id as { in: string[] }).in).filter((id) => id === 'pris').map((id) => ({ id }))
    const identifiant = await identifiantsAEcrire({ findMany: pris }, 'id', [{ id: 'pris' }, { id: 'libre' }, { id: 7 }])
    expect(identifiant('pris')).toMatch(/^c[0-9a-z]{24}$/)
    expect(identifiant('pris')).toBe(identifiant('pris'))
    expect([identifiant('libre'), identifiant(7)]).toEqual(['libre', 7])
  })
})
