import { describe, expect, it } from 'vitest'
import { culturesAvecCloses, estCultureDuPlan, whereCulturesDuPlan } from './cultures-du-plan'

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const culture = (c: Partial<Parameters<typeof estCultureDuPlan>[0]>) => ({
  annee: 2026, dateSemis: null, datePlantation: null, dateRecolte: null, finRecolte: null, itp: null, espece: { vivace: false }, ...c,
})

describe('cultures du plan au passage de l’année', () => {
  it('garde l’ail planté en octobre jusqu’à sa récolte de l’année suivante', () => {
    const ail = culture({ datePlantation: jour('2026-10-20'), dateRecolte: jour('2027-06-20') })
    expect(estCultureDuPlan(ail, 2026)).toBe(true)
    expect(estCultureDuPlan(ail, 2027)).toBe(true)
  })

  it('garde un semis direct d’automne récolté tout l’hiver', () => {
    expect(estCultureDuPlan(culture({ dateSemis: jour('2026-09-10'), dateRecolte: jour('2026-11-15'), finRecolte: jour('2027-02-28') }), 2027)).toBe(true)
  })

  it('écarte la courge récoltée en octobre et jamais close', () => {
    expect(estCultureDuPlan(culture({ datePlantation: jour('2026-05-15'), dateRecolte: jour('2026-09-15'), finRecolte: jour('2026-10-10') }), 2027)).toBe(false)
  })

  it('sans aucune date, une culture de l’année passée n’est pas supposée en terre', () => {
    expect(estCultureDuPlan(culture({}), 2027)).toBe(false)
    expect(estCultureDuPlan(culture({}), 2026)).toBe(true)
  })

  it('garde une culture de la saison 2026 plantée en février 2027, et toute vivace', () => {
    expect(estCultureDuPlan(culture({ datePlantation: jour('2027-02-10') }), 2027)).toBe(true)
    expect(estCultureDuPlan(culture({ datePlantation: jour('2023-04-01'), dateRecolte: jour('2023-05-05'), annee: 2023, espece: { vivace: true } }), 2027)).toBe(true)
  })

  it('ne lit que les cultures non closes du compte', () => {
    expect(whereCulturesDuPlan('u1', 2027)).toEqual({
      userId: 'u1', terminee: null, OR: [{ annee: 2027 }, { annee: 2026 }, { espece: { vivace: true } }],
    })
  })
})

describe('cultures terminées, pour le passé du plan 3D', () => {
  const aujourdhui = new Date(2026, 11, 25, 12)
  type Close = Parameters<typeof culturesAvecCloses>[0][number]
  /** Plantée le 10 avril 2026, close le 1er décembre, sans fin ni récolte pesée. */
  const close = (c: Partial<Close> = {}): Close => ({
    id: 1, annee: 2026, terminee: 'x', semisFait: true, plantationFaite: true, recolteFaite: true,
    dateSemis: null, datePlantation: jour('2026-04-10'), dateRecolte: null, finRecolte: null,
    updatedAt: new Date('2026-12-01T10:00:00Z'), itp: null, variete: null, espece: { id: 'Radis', vivace: false }, ...c,
  })
  const fraisier = (c: Partial<Close> = {}) =>
    close({ annee: 2023, datePlantation: jour('2022-09-15'), espece: { id: 'Fraisier', vivace: true }, ...c })
  const lire = (cultures: Close[], annee = 2026, pesees: Record<number, string> = {}) =>
    culturesAvecCloses(cultures, annee, new Map(Object.entries(pesees).map(([id, j]) => [Number(id), jour(j)])), aujourdhui)
  /** Dernier jour en place, s'il est estimé, et dernier jour possible. */
  const sejour = (c: Close, pesee?: string) => {
    const [lue] = lire([c], c.annee!, pesee ? { 1: pesee } : {})
    return lue ? [lue.sortie, lue.sortieEstimee, lue.jusque] : 'écartée'
  }

  it('date la sortie du plus sûr au moins sûr', () => {
    expect(sejour(close({ finRecolte: jour('2026-06-30') }), '2026-06-12')).toEqual(['2026-06-30', false, '2026-06-30'])
    expect(sejour(close({ finRecolte: jour('2026-06-30') }), '2026-07-08')).toEqual(['2026-07-08', false, '2026-07-08'])
    expect(sejour(close(), '2026-06-12')).toEqual(['2026-06-12', false, '2026-06-12'])
    // Règle du dessin : 90 jours de culture, 6 semaines de récolte. Elle a pu rester jusqu'à sa clôture.
    expect(sejour(close())).toEqual(['2026-08-20', true, '2026-12-01'])
  })

  it('n’affirme pas la fin d’une culture que ni récolte cochée ni pesée ne confirme', () => {
    const prevue = close({ recolteFaite: false, finRecolte: jour('2026-06-30') })
    expect(sejour(prevue)).toEqual(['2026-06-30', true, '2026-12-01'])
    expect(sejour(prevue, '2026-06-12')).toEqual(['2026-06-30', false, '2026-06-30'])
  })

  it('ne montre pas sur la planche un plant dont rien ne dit qu’il a quitté la pépinière', () => {
    const semee = { plantationFaite: false, recolteFaite: false, dateSemis: jour('2026-03-01') }
    expect(sejour(close(semee))).toEqual([null, true, '2026-12-01'])
    expect(sejour(close(semee), '2026-06-12')).toEqual(['2026-06-12', false, '2026-06-12'])
    expect(sejour(close({ ...semee, recolteFaite: true }))).toEqual(['2026-08-20', true, '2026-12-01'])
    // Semée en place : le semis coché suffit.
    expect(sejour(close({ ...semee, datePlantation: null }))).toEqual(['2026-07-11', true, '2026-12-01'])
  })

  it('ne la garde pas en place après sa clôture, ni aujourd’hui', () => {
    const abandonnee = { finRecolte: jour('2026-10-15'), updatedAt: new Date('2026-07-10T09:00:00Z') }
    expect(sejour(close(abandonnee))).toEqual(['2026-07-10', false, '2026-07-10'])
    expect(sejour(close({ ...abandonnee, finRecolte: null }))).toEqual(['2026-07-10', true, '2026-07-10'])
    expect(sejour(close({ finRecolte: jour('2027-02-01'), updatedAt: aujourdhui }))).toEqual(['2026-12-24', false, '2026-12-24'])
    expect(sejour(close(), '2026-12-25')).toEqual(['2026-12-24', false, '2026-12-24'])
  })

  it('écarte celle qui n’a jamais occupé la planche', () => {
    const rien = { semisFait: false, plantationFaite: false, recolteFaite: false }
    expect(sejour(close(rien))).toBe('écartée')
    // Semée en pépinière, abandonnée avant sa plantation.
    expect(sejour(close({ ...rien, semisFait: true, updatedAt: new Date('2026-03-20T09:00:00Z') }))).toBe('écartée')
    expect(sejour(close({ datePlantation: jour('2027-03-01') }))).toBe('écartée')
    // Une seule étape cochée, ou une récolte pesée, suffit.
    expect(sejour(close({ ...rien, plantationFaite: true }))).toEqual(['2026-08-20', true, '2026-12-01'])
    expect(sejour(close({ ...rien, semisFait: true, datePlantation: null, dateSemis: jour('2026-04-10') }))).toEqual(['2026-08-20', true, '2026-12-01'])
    expect(sejour(close(rien), '2026-06-12')).toEqual(['2026-06-12', false, '2026-06-12'])
  })

  it('garde, sans inventer de sortie, celle qui n’a aucune date', () => {
    const sansDate = close({ annee: 2025, datePlantation: null })
    expect(sejour(sansDate)).toEqual([null, false, '2025-12-31'])
    expect(lire([sansDate], 2026)).toEqual([])
  })

  it('suit les règles de campagne : l’année d’avant seulement si elle était encore là au 1er janvier', () => {
    const mache = close({ annee: 2025, datePlantation: null, dateSemis: jour('2025-09-20') })
    expect(lire([mache], 2026, { 1: '2026-01-25' })).toMatchObject([{ sortie: '2026-01-25' }])
    expect(lire([mache], 2026, { 1: '2025-12-31' })).toEqual([])
    expect(lire([mache], 2025, { 1: '2025-12-31' })).toHaveLength(1)
  })

  it('envoie encore l’année suivante celle qui a pu y rester, close plus tard ou jamais close', () => {
    const tomate = { annee: 2025, datePlantation: jour('2025-04-10') }
    const attendue = { terminee: true, sortie: '2025-08-20', sortieEstimee: true }
    expect(lire([close({ ...tomate, updatedAt: new Date('2025-12-20T09:00:00Z') })], 2026)).toEqual([])
    expect(lire([close({ ...tomate, updatedAt: new Date('2026-03-15T09:00:00Z') })], 2026)).toMatchObject([{ ...attendue, jusque: '2026-03-15' }])
    // Jamais close, sa fin n'est qu'un calcul : elle n'est pas rendue comme une culture en cours, le plan du jour ne la montre pas.
    expect(lire([close({ ...tomate, terminee: null })], 2026)).toMatchObject([{ ...attendue, jusque: '2026-12-24' }])
    expect(lire([close({ ...tomate, terminee: null, finRecolte: jour('2025-08-01') })], 2026)).toEqual([])
  })

  it('garde une vivace arrachée jusqu’à sa clôture, dans chaque année où elle était là', () => {
    // La fin de récolte de 2023 n'est pas celle du plant.
    const arrachee = fraisier({ finRecolte: jour('2023-06-30'), updatedAt: new Date('2025-10-01T09:00:00Z') })
    expect(lire([arrachee], 2024)).toMatchObject([{ sortie: '2025-10-01', sortieEstimee: true, jusque: '2025-10-01' }])
    expect(lire([arrachee], 2021)).toEqual([])
    expect(lire([arrachee], 2026)).toEqual([])
  })

  it('« vivace (continue) » : la plante reste après la clôture de sa fiche', () => {
    const continue_ = fraisier({ terminee: 'v', updatedAt: new Date('2023-11-01T09:00:00Z') })
    expect(lire([continue_], 2025)).toMatchObject([{ terminee: true, sortie: '2026-12-24', sortieEstimee: true, jusque: null, vivaceContinue: true }])
    expect(lire([continue_], 2027)).toHaveLength(1)
    expect(lire([continue_], 2021)).toEqual([])
    // Même si l'espèce n'est pas marquée vivace.
    expect(sejour(close({ terminee: 'v', finRecolte: jour('2026-06-30') }))).toEqual(['2026-12-24', true, null])
  })

  it('ne dessine pas deux fois la vivace reprise par la fiche de la campagne suivante', () => {
    const premiere = fraisier({ terminee: 'v' })
    const suivante = fraisier({ id: 2, annee: 2024, datePlantation: jour('2024-03-01'), terminee: null })
    const [relayee] = lire([premiere, suivante], 2024)
    expect(relayee).toMatchObject({ id: 1, sortie: '2024-02-29', jusque: '2024-02-29' })
    expect(lire([premiere, suivante], 2025).map(c => c.id)).toEqual([2])
    // Date de plantation recopiée d'une fiche à l'autre, récoltes pesées sur chacune.
    const recopiee = { ...suivante, datePlantation: premiere.datePlantation }
    expect(lire([premiere, recopiee], 2023, { 1: '2023-06-01', 2: '2024-06-01' }).map(c => c.id)).toEqual([2])
    // En cours sans date : le plan la montre à toute date.
    expect(lire([premiere, { ...suivante, datePlantation: null }], 2023).map(c => c.id)).toEqual([2])
    // Pas de relais : autre variété, autre espèce, ou replantation prévue plus tard.
    expect(lire([premiere, { ...suivante, variete: { id: 'Gariguette' } }], 2025).map(c => c.id)).toEqual([1, 2])
    const prevue = { ...suivante, annee: 2027, datePlantation: jour('2027-03-01') }
    expect(lire([premiere, prevue, close({ id: 3, annee: 2024, datePlantation: jour('2024-03-01') })], 2025)[0])
      .toMatchObject({ id: 1, sortie: '2026-12-24', jusque: null })
  })

  it('laisse passer les cultures en cours, avec leurs étapes, sans sortir le code ni la date d’écriture', () => {
    const [enCours, terminee] = lire([close({ terminee: null, recolteFaite: false }), close({ id: 2, terminee: 'NS' })])
    expect(enCours).toMatchObject({ id: 1, semisFait: true, plantationFaite: true, recolteFaite: false })
    expect(Object.keys(enCours)).not.toContain('terminee')
    expect(terminee).toMatchObject({ id: 2, terminee: true })
    for (const c of [enCours, terminee]) expect(Object.keys(c)).not.toContain('updatedAt')
  })

  it('ne lit les cultures closes que sur demande', () => {
    expect(whereCulturesDuPlan('u1', 2027, true)).toEqual({
      userId: 'u1', OR: [{ annee: 2027 }, { annee: 2026 }, { espece: { vivace: true } }, { terminee: 'v' }],
    })
  })
})
