import { describe, expect, it } from 'vitest'
import { debutPresence, motifArriveeAvantNaissance, motifSortieAvantEntree, refusDatesFiche, refuserSortieAvantEntree } from './chronologie'

const libelles = { evenement: 'Abattage', sujet: 'du lot' }

describe('chronologie du cheptel (D97)', () => {
  it('refuse une sortie datée avant l’arrivée du lot', () => {
    const motif = motifSortieAvantEntree('2026-11-25', { dateArrivee: new Date('2026-11-26T00:00:00Z') }, libelles)
    expect(motif).toContain('25/11/2026')
    expect(motif).toContain("l'arrivée du lot (26/11/2026)")
    expect(() => refuserSortieAvantEntree('2026-11-25', { dateArrivee: '2026-11-26' }, libelles)).toThrow(/précède/)
  })

  it('accepte le jour même de l’arrivée, quelle que soit l’heure', () => {
    expect(motifSortieAvantEntree(new Date('2026-11-26T00:00:00Z'), { dateArrivee: new Date('2026-11-26T00:00:00Z') }, libelles)).toBeNull()
    expect(motifSortieAvantEntree('2026-11-27', { dateArrivee: '2026-11-26' }, libelles)).toBeNull()
  })

  it('se rabat sur la naissance, et ne contrôle rien sans date d’entrée', () => {
    expect(debutPresence({ dateArrivee: null, dateNaissance: '2026-03-01' })).toBe('2026-03-01')
    expect(motifSortieAvantEntree('2026-02-01', { dateNaissance: '2026-03-01' }, { evenement: 'Abattage', sujet: "de l'animal" })).toContain('la naissance')
    expect(motifSortieAvantEntree('2020-01-01', {}, libelles)).toBeNull()
  })
})

describe('arrivée et naissance d’un animal (D220)', () => {
  it('refuse une arrivée datée avant la naissance', () => {
    const motif = motifArriveeAvantNaissance({ dateNaissance: '2026-11-20', dateArrivee: new Date('2026-11-19T00:00:00Z') })
    expect(motif).toContain('19/11/2026')
    expect(motif).toContain('naissance de l\'animal (20/11/2026)')
  })

  it('accepte le jour de la naissance et ne contrôle rien sans les deux dates', () => {
    expect(motifArriveeAvantNaissance({ dateNaissance: '2026-11-20', dateArrivee: '2026-11-20' })).toBeNull()
    expect(motifArriveeAvantNaissance({ dateNaissance: null, dateArrivee: '2026-11-19' })).toBeNull()
    expect(motifArriveeAvantNaissance({ dateNaissance: '2026-11-20', dateArrivee: null })).toBeNull()
  })
})

describe('mise-bas, saillie et dates futures (D106, D135)', () => {
  it('refuse une mise-bas antérieure à la saillie rattachée, accepte le jour même', async () => {
    const { motifMiseBasAvantSaillie } = await import('./chronologie')
    expect(motifMiseBasAvantSaillie('2026-11-20', '2026-11-25')).toContain('précède la saillie choisie (25/11/2026)')
    expect(motifMiseBasAvantSaillie('2026-11-25', '2026-11-25')).toBeNull()
  })
})

describe('saillie et naissance des reproducteurs (D347)', () => {
  it('refuse une saillie datée de la veille ou du jour de la naissance de la femelle', async () => {
    const { motifSaillieAvantNaissance } = await import('./chronologie')
    expect(motifSaillieAvantNaissance('2026-02-28', { dateNaissance: '2026-03-01' }, 'femelle')).toBe(
      "Saillie du 28/02/2026 : la femelle est née le 01/03/2026. Corrigez l'une des deux dates.",
    )
    expect(motifSaillieAvantNaissance('2026-03-01', { dateNaissance: '2026-03-01' }, 'femelle')).not.toBeNull()
    expect(motifSaillieAvantNaissance('2026-03-02', { dateNaissance: '2026-03-01' }, 'femelle')).toBeNull()
  })

  it('nomme le mâle, et ne regarde pas la date d’arrivée (femelle achetée pleine)', async () => {
    const { motifSaillieAvantNaissance } = await import('./chronologie')
    expect(motifSaillieAvantNaissance('2017-01-01', { dateNaissance: '2018-03-01' }, 'mâle')).toContain('le mâle est né le 01/03/2018')
    expect(
      motifSaillieAvantNaissance('2026-02-28', { dateNaissance: '2024-03-01', dateArrivee: '2026-04-01' }, 'femelle'),
    ).toBeNull()
  })

  it('ne refuse rien sans date de naissance connue', async () => {
    const { motifSaillieAvantNaissance } = await import('./chronologie')
    expect(motifSaillieAvantNaissance('2026-02-28', { dateNaissance: null }, 'femelle')).toBeNull()
    expect(motifSaillieAvantNaissance('2026-02-28', null, 'mâle')).toBeNull()
  })
})

describe('dates d’une fiche animal (QA-159)', () => {
  const j = (d: string) => new Date(`2027-01-${d}T00:00:00Z`)
  const vendue = { dateNaissance: j('02'), dateArrivee: j('02'), dateSortie: j('05') }
  it('refuse une sortie corrigée avant l’entrée, et une entrée corrigée après la sortie', () => {
    expect(refusDatesFiche(vendue, { ...vendue, dateSortie: j('01') })).toMatchObject({ champ: 'dateSortie', error: expect.stringContaining('Sortie du 01/01/2027') })
    expect(refusDatesFiche(vendue, { ...vendue, dateArrivee: j('06') })).toMatchObject({ champ: 'dateArrivee', error: expect.stringContaining("précède l'arrivée") })
    expect(refusDatesFiche({ ...vendue, dateArrivee: null }, { ...vendue, dateArrivee: null, dateNaissance: j('06') })).toMatchObject({ champ: 'dateArrivee', error: expect.stringContaining('précède la naissance') })
    expect(refusDatesFiche(vendue, { ...vendue, dateSortie: j('02') })).toBeNull()
  })
  it('laisse modifier le reste d’une fiche déjà incohérente, et remettre un animal actif', () => {
    const ancienne = { ...vendue, dateSortie: j('01') }
    expect(refusDatesFiche(ancienne, { ...ancienne })).toBeNull()
    expect(refusDatesFiche(ancienne, { ...ancienne, dateSortie: null })).toBeNull()
  })
})
