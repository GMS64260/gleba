import { describe, expect, it } from 'vitest'
import { chargeParParcelle } from './charge-parcelles'

describe('chargeParParcelle', () => {
  // D361 — lot de 3 chèvres en P1, une chèvre du lot isolée en P2.
  it("compte une fiche isolée sur sa parcelle et la retire de celle du lot", () => {
    const charges = chargeParParcelle(
      [{ id: 1, parcelleGeoId: 'P1', effectif: 3, ugbParTete: 0.15 }],
      [{ parcelleGeoId: 'P2', lotId: 1, ugbParTete: 0.15 }],
    )
    expect(charges.get('P1')).toMatchObject({ tetes: 2, individuels: 0 })
    expect(charges.get('P1')?.ugb).toBeCloseTo(0.3, 10)
    expect(charges.get('P1')?.tetesParLot.get(1)).toBe(2)
    expect(charges.get('P2')).toMatchObject({ tetes: 1, individuels: 1 })
    expect(charges.get('P2')?.ugb).toBeCloseTo(0.15, 10)
  })

  it('laisse le lot entier quand aucune fiche n’est posée sur une parcelle', () => {
    const charges = chargeParParcelle(
      [{ id: 1, parcelleGeoId: 'P1', effectif: 3, ugbParTete: 0.15 }],
      [{ parcelleGeoId: null, lotId: 1, ugbParTete: 0.15 }],
    )
    expect(charges.get('P1')).toMatchObject({ tetes: 3, individuels: 0 })
    expect(charges.size).toBe(1)
  })

  it('compte un animal sans lot et ignore un lot sans parcelle', () => {
    const charges = chargeParParcelle(
      [{ id: 2, parcelleGeoId: null, effectif: 10, ugbParTete: 1 }],
      [{ parcelleGeoId: 'P3', lotId: null, ugbParTete: 1 }, { parcelleGeoId: 'P3', lotId: 2, ugbParTete: 1 }],
    )
    expect(charges.get('P3')).toMatchObject({ tetes: 2, individuels: 2, ugb: 2 })
    expect(charges.size).toBe(1)
  })
})
