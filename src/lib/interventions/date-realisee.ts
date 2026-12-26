/**
 * Une intervention réalisée ne se date pas dans le futur (ticket QA
 * cmv3jatw8 : un arrosage du 12/10 coché « réalisé » le 11/10 brouillait le
 * dernier arrosage du conseil d'irrigation). Seule règle de la route
 * Interventions, de « Noter » avec quantité et de l'assistant.
 *
 * Un jour de marge : le jour civil du serveur (Paris) retarde sur l'Outre-mer
 * de l'Est (Nouvelle-Calédonie UTC+11, La Réunion) ; l'écran, lui, compare au
 * jour du navigateur, sans marge.
 */
import { jourLocalISO } from '@/lib/accueil/classement'
import { jourCivilStocke } from '@/lib/jour-civil'

export function apresDemain(date: Date, maintenant: Date = new Date()): boolean {
  const demain = new Date(maintenant)
  demain.setDate(demain.getDate() + 1)
  // Une date de calendrier stockée à minuit UTC se lit en UTC (`jourCivilStocke`) :
  // lue en local, elle reculait d'un jour sur un serveur à l'ouest d'UTC.
  return (jourCivilStocke(date) ?? jourLocalISO(date)) > jourLocalISO(demain)
}

export const MESSAGE_SOIN_FAIT_FUTUR =
  "Un soin fait se date au plus tard aujourd'hui. Datez-le du jour où il a été administré, ou laissez-le « à faire » pour un rappel."

export const MESSAGE_REALISEE_FUTURE =
  "Une intervention réalisée se date au plus tard aujourd'hui. Datez-la du jour où elle a été faite, ou laissez-la planifiée."

/** Même règle pour une récolte : le lot entre au stock et l'étape passe faite. */
export const MESSAGE_RECOLTE_FUTURE =
  "Une récolte se date au plus tard aujourd'hui : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite."

/**
 * Même règle pour une sortie manuelle de stock (œufs, ruche, cave, aliment) : la
 * quantité part dès l'enregistrement, quelle que soit la date écrite. Une casse
 * datée de la semaine suivante retirait des œufs encore présents, une
 * consommation de janvier réduisait l'autonomie de décembre (FB-52QCNC,
 * FB-Z6ZX12).
 */
export const MESSAGE_SORTIE_STOCK_FUTURE =
  "Une sortie de stock se date au plus tard aujourd'hui : la quantité est retirée dès son enregistrement. Notez-la le jour où elle a lieu."

export const MESSAGE_CONSOMMATION_ALIMENT_FUTURE =
  "Une consommation se date au plus tard aujourd'hui : l'aliment sort du stock dès son enregistrement. Notez-la le jour de la distribution."

/**
 * Même règle pour ce qui n'a eu lieu qu'une fois passé (FB-Z6ZX12) : datés de
 * la semaine suivante, une naissance créait déjà ses petits, un décès sortait
 * l'animal, une injection faite levait son rappel et ouvrait le délai d'attente.
 */
export const MESSAGE_NAISSANCE_FUTURE =
  "Une naissance se date au plus tard aujourd'hui : les effectifs changent dès son enregistrement. Notez-la le jour où elle a lieu."

export const MESSAGE_DECES_FUTUR =
  "Un décès se date au plus tard aujourd'hui."

export const MESSAGE_INJECTION_FUTURE =
  "Une injection faite se date au plus tard aujourd'hui. Laissez-la planifiée tant qu'elle n'a pas eu lieu."

export const MESSAGE_FABRICATION_FUTURE =
  "Une fabrication se date au plus tard aujourd'hui : le lait utilisé sort du disponible dès son enregistrement."
