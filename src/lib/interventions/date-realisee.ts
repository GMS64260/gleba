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

export const apresDemain = (date: Date, maintenant: Date = new Date()): boolean => apresJour(date, 1, maintenant)

/**
 * Une vente se prépare la veille : une ferme saisit chaque soir les œufs livrés
 * le lendemain. Elle se date donc de demain au plus tard, avec le même jour de
 * marge pour l'Outre-mer de l'Est.
 */
export const venteTropEnAvance = (date: Date, maintenant: Date = new Date()): boolean => apresJour(date, 2, maintenant)

function apresJour(date: Date, jours: number, maintenant: Date): boolean {
  const limite = new Date(maintenant)
  limite.setDate(limite.getDate() + jours)
  // Une date de calendrier stockée à minuit UTC se lit en UTC (`jourCivilStocke`) :
  // lue en local, elle reculait d'un jour sur un serveur à l'ouest d'UTC.
  return (jourCivilStocke(date) ?? jourLocalISO(date)) > jourLocalISO(limite)
}

export const MESSAGE_SOIN_FAIT_FUTUR =
  "Un soin fait se date au plus tard aujourd'hui. Datez-le du jour où il a été administré, ou laissez-le « à faire » pour un rappel."

export const MESSAGE_REALISEE_FUTURE =
  "Une intervention réalisée se date au plus tard aujourd'hui. Datez-la du jour où elle a été faite, ou laissez-la planifiée."

/** Observation de santé du verger, et traitement appliqué qu'elle porte. */
export const MESSAGE_OBSERVATION_FUTURE =
  "Une observation se date au plus tard aujourd'hui : indiquez le jour où vous l'avez faite."
export const MESSAGE_TRAITEMENT_FUTUR =
  "Un traitement fait se date au plus tard aujourd'hui. S'il est prévu, planifiez-le dans Interventions : il entrera au registre une fois réalisé."

/** Même règle pour une récolte : le lot entre au stock et l'étape passe faite. */
export const MESSAGE_RECOLTE_FUTURE =
  "Une récolte se date au plus tard aujourd'hui : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite."

/**
 * Même règle pour un comptage : daté du 10 janvier, un relevé de 4 kg remplaçait dès le 1er les 10 kg comptés et
 * demandait un réassort (fiche du 2027-01-01).
 */
export const MESSAGE_COMPTAGE_FUTUR =
  "Un comptage se date au plus tard aujourd'hui : il remplace la quantité dès son enregistrement. Notez-le le jour où vous comptez."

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

/** Ventes, abattages et arrivées de lot, eux aussi, changent le stock ou l'effectif dès leur enregistrement. */
export const MESSAGE_VENTE_FUTURE =
  "Une vente se date de demain au plus tard : le stock et les comptes changent dès son enregistrement. Notez-la la veille ou le jour même."

export const MESSAGE_ABATTAGE_FUTUR =
  "Un abattage se date au plus tard aujourd'hui : les animaux quittent le cheptel dès son enregistrement. Notez-le le jour où il a lieu."

export const MESSAGE_ARRIVEE_LOT_FUTURE =
  "L'arrivée d'un lot se date au plus tard aujourd'hui : ses animaux entrent au cheptel dès son enregistrement. Notez-la le jour où ils arrivent."

/** Vidée, la date d'arrivée retirait l'entrée des registres et des déclarations, sans un mot (revue du 2026-12-28). */
export const MESSAGE_ARRIVEE_VIDEE = (qui: 'ce lot' | 'cet animal') =>
  `La date d'arrivée inscrit ${qui} au registre d'élevage : corrigez-la au lieu de la vider.`

/** Sortie posée à la main sur la fiche d'un animal : même règle que le geste qu'elle remplace. */
export function refusSortieAnimalFuture(statut: unknown, date: Date, maintenant: Date = new Date()): string | null {
  if (statut === 'mort') return apresDemain(date, maintenant) ? MESSAGE_DECES_FUTUR : null
  if (statut === 'abattu') return apresDemain(date, maintenant) ? MESSAGE_ABATTAGE_FUTUR : null
  if (statut === 'vendu') return venteTropEnAvance(date, maintenant) ? MESSAGE_VENTE_FUTURE : null
  return null
}
