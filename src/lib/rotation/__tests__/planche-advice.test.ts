import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Revue du 2026-11-11 — l'espèce à vérifier était lue par son seul identifiant :
 * avec l'identifiant de l'espèce privée d'un autre compte, le conseil se
 * calculait sur sa famille et son besoin en azote. Elle est lue sous la règle
 * de visibilité du référentiel, comme à la création d'une culture.
 */
const mocks = vi.hoisted(() => ({
  plancheFindUnique: vi.fn(),
  cultureFindMany: vi.fn(),
  familleFindMany: vi.fn(),
  especeFindFirst: vi.fn(),
  especeFindUnique: vi.fn(),
  checkRotationViolation: vi.fn(),
  chargerBilansDePlanche: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  default: {
    planche: { findUnique: mocks.plancheFindUnique },
    culture: { findMany: mocks.cultureFindMany },
    famille: { findMany: mocks.familleFindMany },
    espece: { findFirst: mocks.especeFindFirst, findUnique: mocks.especeFindUnique },
  },
}))
vi.mock('@/lib/planches/resolution', () => ({ resoudreIdPlanche: vi.fn().mockResolvedValue('planche-1') }))
vi.mock('@/lib/rotation-check', () => ({ checkRotationViolation: mocks.checkRotationViolation }))
// Le bilan de fumure se lit en base ailleurs (`charger-bilan.ts`, prouvé sur PostgreSQL).
vi.mock('@/lib/fertilisation/charger-bilan', () => ({ chargerBilansDePlanche: mocks.chargerBilansDePlanche }))

import { conseilRotationPlanche } from '../planche-advice'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.plancheFindUnique.mockResolvedValue({ id: 'planche-1', nom: 'A1' })
  mocks.cultureFindMany.mockResolvedValue([])
  mocks.familleFindMany.mockResolvedValue([])
  mocks.checkRotationViolation.mockResolvedValue(null)
  mocks.chargerBilansDePlanche.mockResolvedValue([])
})

describe('conseilRotationPlanche — espèce à vérifier', () => {
  it("lit l'espèce sous la règle de visibilité du référentiel", async () => {
    mocks.especeFindFirst.mockResolvedValue({ id: 'Tomate', familleId: 'Solanaceae', besoinN: 4 })
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027, 'Tomate')
    expect(mocks.especeFindUnique).not.toHaveBeenCalled()
    expect(mocks.especeFindFirst.mock.calls[0][0].where).toEqual({
      AND: [
        { id: 'Tomate' },
        { OR: [{ userId: null }, { partageCommunaute: true }, { userId: 'exploitation-1' }] },
      ],
    })
    expect(mocks.checkRotationViolation).toHaveBeenCalledWith('planche-1', 'Tomate', 2027, 'exploitation-1')
    expect(conseil?.advice.planRotation).toEqual({ conforme: true })
  })

  it("ne dit rien d'une espèce que le compte ne voit pas", async () => {
    mocks.especeFindFirst.mockResolvedValue(null)
    mocks.especeFindUnique.mockResolvedValue({ id: 'espece-privee', familleId: 'Solanaceae', besoinN: 4 })
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027, 'espece-privee')
    expect(conseil).not.toBeNull()
    expect(mocks.checkRotationViolation).not.toHaveBeenCalled()
    expect(conseil?.advice.planRotation).toBeUndefined()
  })
})

// D339 — l'identifiant d'une espèce personnelle est une clé technique : les
// conseils de rotation l'affichaient à la place de son nom.
describe('conseilRotationPlanche — libellé des espèces', () => {
  const especePerso = {
    id: 'cmx0especeperso0000000001', nom: 'Légume témoin fictif', familleId: 'Brassicaceae',
    famille: { id: 'Brassicaceae', intervalle: 4, couleur: null }, besoinN: 5, besoinP: 3, besoinK: 3,
  }

  it('donne le nom des cultures récentes et du dernier gros consommateur, la clé restant l’identifiant', async () => {
    mocks.cultureFindMany.mockResolvedValue([{ annee: 2026, especeId: especePerso.id, espece: especePerso }])
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(conseil?.advice.recentCultures).toEqual([
      expect.objectContaining({ annee: 2026, especeId: especePerso.id, especeNom: 'Légume témoin fictif' }),
    ])
    expect(conseil?.advice.soilStatus.lastHeavyFeeder).toEqual(
      { year: 2026, especeId: especePerso.id, especeNom: 'Légume témoin fictif' })
  })

  it("nomme l'espèce vérifiée dans l'avertissement sur l'azote", async () => {
    mocks.cultureFindMany.mockResolvedValue([{ annee: 2026, especeId: especePerso.id, espece: especePerso }])
    mocks.especeFindFirst.mockResolvedValue({ id: 'cmx0especeperso0000000002', nom: 'Courge témoin fictive', familleId: 'Cucurbitaceae', besoinN: 5 })
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027, 'cmx0especeperso0000000002')
    expect(mocks.especeFindFirst.mock.calls[0][0].select).toMatchObject({ nom: true })
    expect(conseil?.advice.especeAdvice?.status).toBe('warning')
    expect(conseil?.advice.especeAdvice?.details[0]).toBe('Courge témoin fictive a un besoin élevé en azote (5/5)')
  })
})

// L'état du sol ne voyait aucun apport : une planche bien fumée après des
// cultures gourmandes s'affichait « appauvrie ». Il lit le bilan quand il est sûr.
describe('conseilRotationPlanche — état du sol', () => {
  const gourmande = {
    id: 'Tomate', nom: 'Tomate', familleId: 'Solanaceae',
    famille: { id: 'Solanaceae', intervalle: 4, couleur: null }, besoinN: 5, besoinP: 5, besoinK: 5,
  }
  const ligne = (besoin: number, apport: number, extra = {}) =>
    ({ besoin, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport, apportsComptes: 1, apportPartiel: false, ecart: apport - besoin, ...extra })

  beforeEach(() => {
    mocks.cultureFindMany.mockResolvedValue([2024, 2025, 2026].map((annee) => ({ annee, especeId: 'Tomate', espece: gourmande })))
  })

  it("sans bilan, garde l'estimation tirée des cultures : trois années de cultures gourmandes appauvrissent", async () => {
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(conseil?.advice.soilStatus).toMatchObject({ estimatedN: 'depleted', estimatedP: 'depleted', estimatedK: 'depleted' })
    expect(conseil?.advice.soilStatus.sources).toBeUndefined()
    // Le bilan demandé est celui des trois campagnes qui précèdent l'année visée.
    expect(mocks.chargerBilansDePlanche).toHaveBeenCalledWith(expect.anything(), 'exploitation-1', 'planche-1', [2026])
  })

  it('lit le phosphore et la potasse sur le bilan quand il est sûr ; l’azote reste une estimation', async () => {
    mocks.chargerBilansDePlanche.mockResolvedValue([{ cumul: { campagnes: [2024, 2025, 2026], campagnesSansNote: [], elements: {
      n: ligne(3, 3.2),                                // même couvert, l'azote ne se lit pas sur un cumul
      p2o5: ligne(1, 2),                               // deux fois les besoins : enrichi
      k2o: ligne(4, 1, { apportPartiel: true }),       // un apport non compté : pas sûr
    } } }])
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(conseil?.advice.soilStatus).toMatchObject({
      estimatedN: 'depleted', estimatedP: 'enriched', estimatedK: 'depleted',
      sources: { n: 'cultures', p: 'bilan', k: 'cultures' },
      suggestion: 'Sol appauvri en azote — privilégiez les légumineuses (Fabacées) pour régénérer',
    })
  })

  it('ne conclut rien d’un bilan sans aucune fertilisation notée : ne pas noter n’est pas ne rien épandre', async () => {
    const rienDeNote = ligne(3, 0, { apportsComptes: 0 })
    mocks.chargerBilansDePlanche.mockResolvedValue([{ cumul: { campagnes: [2024, 2025, 2026], campagnesSansNote: [], elements: { n: rienDeNote, p2o5: rienDeNote, k2o: rienDeNote } } }])
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(conseil?.advice.soilStatus.sources).toBeUndefined()
  })

  it('ne dit pas « appauvri » quand la ferme n’a commencé à noter que la dernière année', async () => {
    // Trois campagnes de besoins, un tiers couvert : seule 2026 a été notée, 2024 et 2025 ont pu être fumées sans l'être.
    const unTiers = ligne(0.9, 0.3)
    const cumul = (campagnesSansNote: number[]) => [{ cumul: { campagnes: [2024, 2025, 2026], campagnesSansNote, elements: { n: unTiers, p2o5: unTiers, k2o: ligne(1, 2) } } }]
    mocks.chargerBilansDePlanche.mockResolvedValue(cumul([2024, 2025]))
    const debutante = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    // Le phosphore reste sur l'estimation ; la potasse, déjà au double des besoins avec ce qui est noté, est bien « enrichie ».
    expect(debutante?.advice.soilStatus.sources).toEqual({ n: 'cultures', p: 'cultures', k: 'bilan' })
    expect(debutante?.advice.soilStatus.estimatedK).toBe('enriched')
    // La même planche chez une ferme qui note depuis trois ans : le manque est prouvé.
    mocks.chargerBilansDePlanche.mockResolvedValue(cumul([]))
    const assidue = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(assidue?.advice.soilStatus).toMatchObject({ estimatedP: 'depleted', sources: { p: 'bilan' } })
  })

  it('ne lit jamais une campagne qui n’a pas commencé', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') })
    try {
      await conseilRotationPlanche('planche-1', 'exploitation-1', 2030)
      expect(mocks.chargerBilansDePlanche).toHaveBeenLastCalledWith(expect.anything(), 'exploitation-1', 'planche-1', [2026])
    } finally { vi.useRealTimers() }
  })

  it("un bilan sans aucun élément sûr ne change rien, et n'annonce pas de source", async () => {
    const inconnu = ligne(0, 0, { besoinInconnu: true, ecart: null })
    mocks.chargerBilansDePlanche.mockResolvedValue([{ cumul: { campagnes: [2024, 2025, 2026], campagnesSansNote: [], elements: { n: inconnu, p2o5: inconnu, k2o: inconnu } } }])
    const conseil = await conseilRotationPlanche('planche-1', 'exploitation-1', 2027)
    expect(conseil?.advice.soilStatus.estimatedN).toBe('depleted')
    expect(conseil?.advice.soilStatus.sources).toBeUndefined()
  })
})
