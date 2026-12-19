import { ErreurElevage } from './erreurs'

/**
 * Le lait ne s'affecte à un fromage qu'à la création de la fabrication, qui
 * contrôle l'écartement, la chronologie, le volume du lot et le lait
 * disponible. Revue du 2026-12-19 : la route des collectes acceptait de
 * rattacher après coup une traite (même écartée) à un lot existant, sans aucun
 * de ces contrôles ; le bilan matière et l'économie du lait divergeaient.
 * Une collecte libre ne reçoit donc jamais de lot par cette route.
 */
export function refuserAffectationHorsFabrication(lotFromageId: string | null | undefined) {
  if (!lotFromageId) return
  throw new ErreurElevage(
    'Le lait s’affecte à une fabrication au moment où elle est créée (Lait, puis Nouvelle fabrication) : une traite ne se rattache pas après coup à un fromage existant.',
    409,
    'AFFECTATION_PAR_FABRICATION',
  )
}

/** Une correction de traite ne peut pas réutiliser du lait déjà transformé. */
export function protegerCollecteAffectee(
  collecte: { lotFromageId: string | null; quantiteLitres: unknown; date: Date; traite: string },
  updates: { lotFromageId?: string | null; quantiteLitres?: number; date?: Date; traite?: string },
) {
  if (!collecte.lotFromageId) {
    refuserAffectationHorsFabrication(updates.lotFromageId)
    return
  }
  if (
    (updates.lotFromageId !== undefined && updates.lotFromageId !== collecte.lotFromageId) ||
    (updates.quantiteLitres !== undefined && updates.quantiteLitres !== Number(collecte.quantiteLitres)) ||
    (updates.date !== undefined && updates.date.getTime() !== collecte.date.getTime()) ||
    (updates.traite !== undefined && updates.traite !== collecte.traite)
  ) throw new ErreurElevage('Cette collecte est déjà affectée à une fabrication. Annulez cette fabrication avant de corriger sa quantité, sa date ou son affectation.', 409, 'COLLECTE_DEJA_TRANSFORMEE')
}
