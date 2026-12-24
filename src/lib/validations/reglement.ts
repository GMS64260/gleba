import { z } from 'zod'

export const MODES_REGLEMENT = ['Espèces', 'Chèque', 'Virement', 'CB', 'Prélèvement', 'À crédit'] as const
/** Modes par lesquels de l'argent entre ou sort (« À crédit » n'en est pas un). */
export const MODES_ENCAISSEMENT = MODES_REGLEMENT.filter((m) => m !== 'À crédit')
export const modeReglementSchema = z.enum(MODES_REGLEMENT).nullable().optional()

export function modePaiementDepuisReglement(mode: string | null | undefined): string | null {
  return ({ Espèces: 'especes', Chèque: 'cheque', Virement: 'virement', CB: 'cb', Prélèvement: 'prelevement' } as Record<string, string>)[mode ?? ''] ?? null
}

const REGLEMENT_PAR_MODE_FACTURE: Record<string, (typeof MODES_REGLEMENT)[number]> = {
  especes: 'Espèces', cheque: 'Chèque', virement: 'Virement', cb: 'CB', 'carte bancaire': 'CB', prelevement: 'Prélèvement',
}
/** Inverse de `modePaiementDepuisReglement` : clé ou libellé porté par une facture. `null` si le mode est inconnu ou « à crédit ». */
export function reglementDepuisModePaiement(mode: string | null | undefined): (typeof MODES_REGLEMENT)[number] | null {
  const cle = (mode ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
  return Object.hasOwn(REGLEMENT_PAR_MODE_FACTURE, cle) ? REGLEMENT_PAR_MODE_FACTURE[cle] : null
}
