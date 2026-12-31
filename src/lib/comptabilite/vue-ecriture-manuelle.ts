import { createHash } from 'node:crypto'

/**
 * Empreinte de ce qu'une écriture saisie à la main (dépense ou vente manuelle)
 * porte au moment où la liste est servie.
 *
 * « Supprimer cette écriture » restait ouverte sur un poste pendant qu'un autre
 * la corrigeait de 12 € à 18 € ; répondre « Supprimer définitivement » effaçait
 * l'écriture corrigée et ses lignes du FEC (fiche du 2026-12-31). Ces tables
 * n'ont ni version ni date de modification : la liste sert cette empreinte
 * (`vu`), l'écran la rend telle quelle avec la suppression, et le serveur la
 * recalcule sous verrou. Calculée d'un seul côté, elle ne dépend d'aucun
 * arrondi ni format de l'écran.
 */
const CHAMPS = [
  'date', 'categorie', 'description', 'quantite', 'unite', 'prixUnitaire', 'tauxTVA', 'montantHT', 'montantTVA', 'montant',
  'journal', 'modeReglement', 'numeroPiece', 'pjUrl', 'module', 'paye', 'comptable', 'dateEcheance', 'notes',
  'fournisseurId', 'fournisseurNom', 'refFacture', 'clientId', 'clientNom', 'clientExonere',
] as const

const stable = (valeur: unknown): unknown => (valeur instanceof Date ? valeur.toISOString() : valeur ?? null)

/**
 * `repartitionId` : la clé de partage entre ateliers en vigueur sur une dépense, écrite à part
 * (`RepartitionCharge`). Partagée au bureau pendant que la question de suppression restait ouverte,
 * la dépense gardait la même empreinte et partait avec sa clé (contre-revue du 2026-12-31).
 */
export function vueEcritureManuelle(ecriture: Partial<Record<(typeof CHAMPS)[number], unknown>>, repartitionId: string | null = null): string {
  return createHash('sha256').update(JSON.stringify([...CHAMPS.map((champ) => stable(ecriture[champ])), ...(repartitionId ? [repartitionId] : [])])).digest('hex').slice(0, 32)
}
