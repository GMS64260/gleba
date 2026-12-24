/**
 * Bétail présent par parcelle, pour le chargement des pâtures (D361).
 *
 * Même règle que la carte (`src/app/api/carte/route.ts`) : un lot compte sur sa
 * parcelle, sauf ses fiches posées individuellement sur une parcelle
 * (`Animal.parcelleGeoId`), qui comptent là où elles sont. Une chèvre isolée
 * quitte donc le chargement de la parcelle du lot et entre dans celui de la
 * sienne.
 */
export interface LotPourCharge {
  id: number
  parcelleGeoId: string | null
  /** Effectif reconstitué du lot, fiches rattachées comprises. */
  effectif: number
  ugbParTete: number
}

export interface FichePourCharge {
  parcelleGeoId: string | null
  lotId: number | null
  ugbParTete: number
}

export interface ChargeParcelle {
  tetes: number
  ugb: number
  /** Têtes suivies en fiche individuelle sur cette parcelle. */
  individuels: number
  /** Têtes de chaque lot réellement sur la parcelle (fiches isolées déduites). */
  tetesParLot: Map<number, number>
}

export function chargeParParcelle(lots: readonly LotPourCharge[], fiches: readonly FichePourCharge[]): Map<string, ChargeParcelle> {
  const charges = new Map<string, ChargeParcelle>()
  const charge = (parcelleId: string): ChargeParcelle => {
    let c = charges.get(parcelleId)
    if (!c) { c = { tetes: 0, ugb: 0, individuels: 0, tetesParLot: new Map() }; charges.set(parcelleId, c) }
    return c
  }
  const placees = fiches.filter((f) => f.parcelleGeoId)
  const placeesParLot = new Map<number, number>()
  for (const f of placees) {
    if (f.lotId != null) placeesParLot.set(f.lotId, (placeesParLot.get(f.lotId) ?? 0) + 1)
  }
  for (const lot of lots) {
    if (!lot.parcelleGeoId) continue
    const tetes = Math.max(0, lot.effectif - (placeesParLot.get(lot.id) ?? 0))
    const c = charge(lot.parcelleGeoId)
    c.tetes += tetes
    c.ugb += tetes * lot.ugbParTete
    c.tetesParLot.set(lot.id, tetes)
  }
  for (const f of placees) {
    const c = charge(f.parcelleGeoId as string)
    c.tetes += 1
    c.individuels += 1
    c.ugb += f.ugbParTete
  }
  return charges
}
