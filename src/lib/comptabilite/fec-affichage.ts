/**
 * Montants du contrôle d'équilibre FEC (Comptabilité > Export, bouton
 * « Vérifier l'équilibre »), ticket cmvge803p du 2026-10-20.
 *
 * L'écran affichait `toFixed(2)` : « 47224.12 € », « 0.00 € ». Il passe par le
 * formateur partagé (`formatMontantDevise`, « 47 224,12 € »). Le FEC n'existe
 * qu'en euros (`fecApplicable`, `src/lib/territoires.ts`).
 *
 * Un écart arrondi au centime peut valoir -0 (`Math.round(-0,001 × 100) / 100`
 * dans `validerEquilibre`) : `Intl` l'écrirait « -0,00 € ». Le montant est donc
 * ramené au centime et le zéro négatif neutralisé.
 */

import { formatMontantDevise } from '@/lib/format-utils'

export function formatMontantFec(montant: number): string {
  const centimes = Math.round((Number.isFinite(montant) ? montant : 0) * 100) / 100
  return formatMontantDevise(centimes === 0 ? 0 : centimes, 'EUR')
}

/**
 * Le FEC de Gleba porte les écritures de l'exercice, sans journal
 * d'à-nouveaux : Gleba ne tient pas de balance de clôture. L'écran le dit
 * avant tout téléchargement.
 */
export const AVERTISSEMENT_FEC_SANS_A_NOUVEAUX =
  "Ce fichier contient les écritures de l'exercice, sans les à-nouveaux (créances, dettes et trésorerie reportées de l'exercice précédent). Votre comptable doit les ajouter avant tout dépôt."

/** Au réel simplifié agricole, le FEC garde la TVA au compte 445700 dès la vente (revue du 2026-12-28). */
export const AVERTISSEMENT_FEC_TVA_ENCAISSEMENT =
  "Au réel simplifié agricole, ce fichier porte la TVA de vos ventes au compte 445700 à la date de la vente. L'aide à la TVA et le bilan ne la comptent qu'au paiement de vos clients. Pour les ventes encore impayées, votre comptable passe cette TVA au compte 445800."

/** Seconde limite du fichier : Gleba n'a pas de validation des écritures (revue du 2026-12-27). */
export const AVERTISSEMENT_FEC_A_VALIDER =
  "Fichier préparatoire : Gleba n'enregistre pas la date de validation des écritures. La colonne ValidDate reprend la date de l'écriture. Votre comptable valide les écritures avant tout dépôt."
