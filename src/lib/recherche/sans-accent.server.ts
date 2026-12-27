import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { normalizeReferentielKey } from '@/lib/normalize'

/** Textes libres du compte où l'on cherche. Noms écrits ici, jamais reçus. */
const TEXTES = {
  planche: { table: 'planches', champs: 'nom', ordre: 'nom' },
  lotArbres: { table: 'lots_arbres', champs: 'nom, espece, variete', ordre: 'nom' },
  arbre: { table: 'arbres', champs: 'nom, espece, variete', ordre: 'nom' },
  animal: { table: 'animaux', champs: 'nom, identifiant, race', ordre: 'nom' },
  lot: { table: 'lots_animaux', champs: 'nom', ordre: 'nom' },
  client: { table: 'clients', champs: 'nom', ordre: 'nom' },
  parcelle: { table: 'parcelles_geo', champs: 'nom', ordre: 'nom' },
  facture: { table: 'factures', champs: 'client_nom, objet', ordre: 'date DESC' },
  document: { table: 'documents_commerciaux', champs: 'client_nom, objet', ordre: 'date DESC' },
  soin: { table: 'soins_animaux', champs: 'type, produit, description', ordre: 'date DESC' },
  produit: { table: 'produits_boutique', champs: 'nom', ordre: 'nom' },
  vente: { table: 'ventes_manuelles', champs: 'description, client_nom', ordre: 'date DESC' },
  venteElevage: { table: 'ventes_produits', champs: 'description, client', ordre: 'date DESC' },
  depense: { table: 'depenses_manuelles', champs: 'description, fournisseur_nom', ordre: 'date DESC' },
  reglement: { table: 'reglements', champs: 'reference, notes', ordre: 'date DESC' },
  dossier: { table: 'dossiers_reglement', champs: 'libelle, tiers', ordre: 'date_piece DESC' },
  operation: { table: 'operations_bancaires', champs: 'libelle', ordre: 'date DESC' },
} as const

export type TypeTexte = keyof typeof TEXTES

/** Motif LIKE d'une saisie repliée ; `null` si elle est vide (« — ») : `%%` rendrait toutes les lignes. */
export function motifSansAccent(saisie: string): string | null {
  const cle = normalizeReferentielKey(saisie)
  return cle ? `%${cle.replace(/[\\%_]/g, '\\$&')}%` : null
}

/**
 * Itinéraires dont une note, la source ou le contexte climatique contient la
 * saisie, sans accents ni casse : leur nom a sa colonne `nomNormalise`, pas ces
 * textes (« eleve » ne trouvait pas une note « élevé », vu le 2026-12-26). Rend
 * des identifiants de tout le catalogue : l'appelant les combine avec sa règle
 * de visibilité, jamais seuls.
 */
export async function idsItpTexteSansAccent(saisie: string): Promise<string[]> {
  const motif = motifSansAccent(saisie)
  if (!motif) return []
  const lignes = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT it_plante AS id FROM itps
    WHERE gleba_cle_referentiel(concat_ws(' ', notes, source_reference, contexte_climatique)) LIKE ${motif}`
  return lignes.map(({ id }) => id)
}

/**
 * Lignes du compte dont le texte contient la saisie, sans accents ni casse ni
 * différence entre tiret et espace. Prisma ne compare pas ainsi : « pecher »,
 * tapé au téléphone, ne trouvait aucun « Pêcher » du verger (même cause que
 * FB-8V5XOQ). Les référentiels ont leur colonne `nomNormalise` ; ces textes
 * libres passent par la même formule, `gleba_cle_referentiel`, à la lecture.
 *
 * `parType` borne chaque famille, dans l'ordre où l'appelant les affiche. Sans
 * lui, toutes les lignes : une liste paginée compte et affiche la même sélection.
 */
export async function idsSansAccent<T extends TypeTexte>(
  userId: string,
  saisie: string,
  types: readonly T[],
  parType?: number,
): Promise<Record<T, string[]>> {
  const trouves = Object.fromEntries(types.map((type) => [type, [] as string[]])) as Record<T, string[]>
  const motif = motifSansAccent(saisie)
  if (!motif) return trouves
  const familles = types.map((type) => {
    const { table, champs, ordre } = TEXTES[type]
    return Prisma.sql`(SELECT ${type}::text AS type, id::text AS id FROM ${Prisma.raw(table)}
      WHERE user_id = ${userId} AND gleba_cle_referentiel(concat_ws(' ', ${Prisma.raw(champs)})) LIKE ${motif}
      ${parType ? Prisma.sql`ORDER BY ${Prisma.raw(ordre)} LIMIT ${parType}` : Prisma.empty})`
  })
  const lignes = await prisma.$queryRaw<Array<{ type: T; id: string }>>(Prisma.join(familles, ' UNION ALL '))
  for (const { type, id } of lignes) trouves[type].push(id)
  return trouves
}
