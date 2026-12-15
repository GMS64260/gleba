import { FOURNISSEUR_TYPES } from '@/lib/iban'

/**
 * Type d'un fournisseur, dans la seule nomenclature `FOURNISSEUR_TYPES`.
 *
 * La migration du typage a réécrit les fiches en « Semencier », « Aliment »,
 * « Materiel »… mais l'écran lisait et écrivait encore les anciens codes
 * (« semences », « aliments ») : tuiles à zéro et colonne Type vide. Toute
 * lecture et toute écriture passent désormais par ici.
 */
export type TypeFournisseur = (typeof FOURNISSEUR_TYPES)[number]

const CORRESPONDANCES: Record<string, TypeFournisseur> = {
  semencier: 'Semencier', semences: 'Semencier', semence: 'Semencier',
  aliment: 'Aliment', aliments: 'Aliment',
  animal: 'Animal', animaux: 'Animal',
  materiel: 'Materiel', 'matériel': 'Materiel',
  phyto: 'Phyto',
  engrais: 'Engrais',
  service: 'Service', services: 'Service',
  mixte: 'Mixte',
}

/** Type canonique d'une valeur enregistrée ou saisie ; « Mixte » à défaut. */
export function typeFournisseurCanonique(type: string | null | undefined): TypeFournisseur {
  return CORRESPONDANCES[(type ?? '').trim().toLowerCase()] ?? 'Mixte'
}

export const LIBELLES_TYPE_FOURNISSEUR: Record<TypeFournisseur, string> = {
  Semencier: 'Semences',
  Aliment: 'Aliments animaux',
  Animal: 'Animaux',
  Materiel: 'Matériel',
  Phyto: 'Produits phytosanitaires',
  Engrais: 'Engrais et amendements',
  Service: 'Services',
  Mixte: 'Mixte',
}
