import { describe, expect, it } from 'vitest'
import { annuellesEnPlace, culturesDuJour, culturesDuTravail } from './occupation-du-jour'
import { chargerPlantesRestees } from './plantes-restees'

const d = (s: string) => new Date(`${s}T00:00:00Z`)
const culture = (id: number, debut: string | null, fin: string | null, plus = {}) => ({ id, datePlantation: debut ? d(debut) : null, dateRecolte: fin ? d(fin) : null, ...plus })
const laitue = culture(1, '2026-03-01', '2026-06-20'), poireau = culture(2, '2026-08-01', '2026-11-30')

describe('cultures concernées par un travail de planche', () => {
  it('un travail de juillet revient à la suivante, pas à celle finie en juin', () => {
    expect(['2026-02-10', '2026-06-20', '2026-07-10', '2026-08-01', '2026-12-05'].map((j) => culturesDuJour([laitue, poireau], d(j)))).toEqual([[1], [1], [2], [2], [2]])
  })
  it('deux cultures en place ensemble le partagent ; une vivace reste en place', () => {
    const fraisier = culture(3, '2023-09-01', '2024-06-30', { espece: { vivace: true } })
    expect(culturesDuJour([laitue, poireau, fraisier], d('2026-04-01'))).toEqual([1, 3])
    expect(culturesDuJour([laitue, poireau, fraisier], d('2026-07-10'))).toEqual([3])
    expect(culturesDuJour([poireau, { ...fraisier, terminee: 'x' }], d('2026-07-10'))).toEqual([2])
  })
  it('sans date de mise en place, aucune n’est désignée ; sans fin connue, elle est encore là', () => {
    expect(culturesDuJour([culture(4, null, '2026-06-01')], d('2026-05-01'))).toEqual([])
    expect(culturesDuJour([culture(5, '2026-03-01', null)], d('2026-10-01'))).toEqual([5])
  })
})

// Fiche du 2027-01-01 et ses contre-relectures : les frais d'une vivace lui restent sans pesée, sans qu'une vieille
// annuelle jamais close, ou les anciennes fiches de la même plante, en prennent une part.
describe('plantes restées d’une année sur l’autre', () => {
  const le = d('2027-01-15')
  const vivace = (id: number, annee: number, plus = {}) => ({
    ...culture(id, `${annee}-04-10`, `${annee}-09-30`), annee, especeId: 'artichaut', longueur: null, terminee: null, termineeLe: null, dateSemis: null, finRecolte: null,
    semisFait: false, plantationFaite: true, recolteFaite: false, _count: { recoltes: 0 }, espece: { vivace: true }, ...plus,
  })
  const restees = async (cultures: object[], date = le, longueur = 10) => {
    const db = { planche: { findMany: async () => [{ id: 'P', largeur: 1, longueur, surface: null, cultures }] } }
    return (await chargerPlantesRestees(db as never, 'u1', ['P']))('P', date).sort()
  }
  it('une vivace ouverte ou « continue » est là ; close avant ce jour, non ; close après, encore', async () => {
    expect(await restees([vivace(1, 2025)])).toEqual([1])
    expect(await restees([vivace(1, 2025, { terminee: 'v' })])).toEqual([1])
    expect(await restees([vivace(1, 2025, { terminee: 'x', termineeLe: d('2026-11-02') })])).toEqual([])
    expect(await restees([vivace(1, 2025, { terminee: 'x', termineeLe: d('2027-03-01') })])).toEqual([1])
    expect(await restees([vivace(2, 2025, { terminee: 'NS' })])).toEqual([])
  })
  it('une annuelle sans date de récolte, même jamais close, n’en est pas', async () => {
    expect(await restees([vivace(1, 2025, { dateRecolte: null, especeId: 'salade', espece: { vivace: false } })])).toEqual([])
  })
  it('une fiche par campagne : la plus récente porte la plante, pas celle encore à venir', async () => {
    expect(await restees([vivace(1, 2024), vivace(2, 2025, { terminee: 'v' }), vivace(3, 2026)])).toEqual([3])
    expect(await restees([vivace(3, 2026), vivace(4, 2027)], d('2027-05-01'))).toEqual([4])
  })
  it('arrachée sur sa dernière fiche, la plante est partie : l’ancienne fiche « continue » ne la ramène pas', async () => {
    expect(await restees([vivace(1, 2025, { terminee: 'v' }), vivace(2, 2026, { terminee: 'x', termineeLe: d('2026-11-02') })], d('2027-04-01'))).toEqual([])
  })
  it('avant l’arrivée de la fiche de l’année, la plante est sur celle du 31 décembre', async () => {
    const [ancienne, nouvelle] = [vivace(1, 2026), vivace(2, 2027)]
    expect(await restees([ancienne, nouvelle], d('2027-02-10'))).toEqual([1])
    expect(await restees([{ ...ancienne, terminee: 'v' }, nouvelle], d('2027-02-10'))).toEqual([1])
    expect(await restees([ancienne, nouvelle], d('2027-04-10'))).toEqual([2])
  })
  it('deux plantations qui tiennent côte à côte sont là toutes les deux', async () => {
    expect(await restees([vivace(1, 2025, { longueur: 5 }), vivace(2, 2026, { longueur: 5 })])).toEqual([1, 2])
    expect(await restees([vivace(1, 2025, { longueur: 5 }), vivace(2, 2026, { longueur: 8 })])).toEqual([2])
  })
  it('avec elle, la planche n’est pas nue : le travail ne va pas à la culture suivante, ni à une ancienne fiche ouverte', () => {
    const tomate = culture(9, '2027-05-01', '2027-09-30'), ancienne = vivace(1, 2024)
    expect(culturesDuTravail([ancienne, tomate], [3], le)).toEqual([3])
    expect(culturesDuTravail([ancienne, tomate], [3], d('2027-06-01'))).toEqual([3, 9])
    expect(culturesDuTravail([tomate], [], le)).toEqual([9])
  })
  it('planche nue après l’arrachage : une fiche « continue » ou close ne cache pas la culture suivante', () => {
    const salade = culture(9, '2027-05-01', '2027-07-15')
    for (const plus of [{ terminee: 'v' }, { terminee: 'x', dateRecolte: null }]) expect(culturesDuTravail([vivace(1, 2025, plus), salade], [], d('2027-04-01'))).toEqual([9])
  })
  it('l’ail d’octobre désherbé en mars est en place ; sans fin connue, close avant, ou hors dates, non', () => {
    const ail = culture(5, '2026-10-15', '2027-06-20'), mars = d('2027-03-10')
    expect(annuellesEnPlace([ail], mars)).toEqual([5])
    expect(annuellesEnPlace([{ ...ail, terminee: 'x', termineeLe: d('2027-06-25') }], mars)).toEqual([5])
    expect(annuellesEnPlace([{ ...ail, terminee: 'x', termineeLe: d('2026-12-01') }], mars)).toEqual([])
    expect(annuellesEnPlace([{ ...ail, terminee: 'NS' }, culture(6, '2025-03-01', null)], mars)).toEqual([])
    expect(annuellesEnPlace([ail], d('2027-08-01'))).toEqual([])
  })
})
