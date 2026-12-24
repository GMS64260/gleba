/**
 * Un soin restant à faire ne vaut que pour un animal encore dans le cheptel.
 *
 * Ticket cmv294whk (QA 2026-10-10) — une agnelle déclarée morte gardait sa
 * vaccination de rappel dans les échéances, sa semaine affichait l'injection
 * avec un bouton « Fait », et le compteur la comptait parmi les soins à faire.
 * L'historique (soins faits, injections réalisées) reste intact : seules les
 * lignes à faire d'un animal sorti (mort, vendu, abattu) quittent les listes
 * d'actions. Les soins de lot restent portés, comme pour les délais
 * d'attente (`attentes-query.ts`). Un animal remis « actif » les retrouve.
 */
import { Prisma } from '@prisma/client'
import { STATUT_ACTIF } from './sortie-animal'

/** Filtre Prisma `SoinAnimal` : soin de lot, ou d'un animal encore actif. */
export function whereSoinAnimalPresent(): Prisma.SoinAnimalWhereInput {
  return { OR: [{ animalId: null }, { animal: { statut: STATUT_ACTIF } }] }
}

/**
 * Même règle en SQL brut, pour les requêtes sur `injections_soins` :
 * alias `s` = soins_animaux, `a` = animaux (LEFT JOIN sur s.animal_id).
 */
export const sqlSoinAnimalPresent = Prisma.sql`(s.animal_id IS NULL OR a.statut = ${STATUT_ACTIF})`

/**
 * Injections à présenter à côté des soins déjà listés.
 *
 * Tout soin porte au moins une ligne `injections_soins` (la n° 1, datée du
 * soin). Pour un soin simple, cette ligne EST le soin : la lister à sa place
 * l'affichait « Injection 1/1 » à la date du soin au lieu de son rappel, et le
 * rendait non reportable (D94, après QA cmsqlj7bn pour l'agenda). Seules les
 * injections d'un vrai protocole (plusieurs injections) portent une
 * information que le soin n'a pas ; une injection dont le soin n'est pas dans
 * la liste reste affichée, faute d'autre ligne pour la représenter.
 *
 * Exception : un soin simple À FAIRE qui porte un rappel est représenté par ce
 * rappel, dans la semaine de son échéance. Son injection n° 1 reste datée du
 * jour du soin : après un report, elle réapparaissait seule dans l'ancienne
 * semaine, « Injection 1/1 », et le soin était compté deux fois (équipe debug,
 * D118 et D298). `soinFait` et `soinDatePrevue` viennent de la requête ; sans
 * eux, la règle d'avant s'applique.
 */
export function injectionsHorsSoinsListes<I extends {
  soinId: number
  nombreInjections: number
  soinFait?: boolean | null
  soinDatePrevue?: Date | string | null
}>(
  injections: I[],
  idsSoinsListes: Iterable<number>,
): I[] {
  const listes = new Set(idsSoinsListes)
  return injections.filter((i) => {
    if (i.nombreInjections > 1) return true
    if (listes.has(i.soinId)) return false
    return !(i.soinFait === false && i.soinDatePrevue != null)
  })
}
