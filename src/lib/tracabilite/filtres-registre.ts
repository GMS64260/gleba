/**
 * Filtres de l'export du registre phytosanitaire.
 *
 * Un traitement se cherche au lieu et à la culture du JOUR où il a été fait. Les
 * fiches bougent ensuite : un lot rattaché à une autre parcelle emmenait ses
 * anciens traitements dans l'export de celle-ci, et l'export du vrai lieu n'en
 * gardait aucune trace (signalement du 2026-12-27).
 */
import { normalizeReferentielKey } from "@/lib/normalize"
import { labelMethode } from "@/lib/phyto/methodes"

/** Nom de la parcelle écrite dans une localisation figée (`composerContexteRegistre`). */
export function parcelleDeLaLocalisation(localisation: string | null | undefined): string | null {
  const morceau = localisation?.split(" · ").find((texte) => texte.startsWith("Parcelle "))
  return morceau?.slice("Parcelle ".length).trim() || null
}

export interface LieuTraitement {
  /** Parcelle choisie sur le traitement lui-même. */
  parcelleId?: string | null
  /** Localisation du registre, figée ou relue. */
  localisation?: string | null
  contexteFige?: boolean
  /** Parcelle de la planche, de l'arbre ou du lot aujourd'hui. */
  parcelleActuelleId?: string | null
}

/**
 * Parcelles où le traitement a pu avoir lieu. La parcelle choisie sur le
 * traitement prime, puis celle de la localisation figée. Quand son nom ne désigne
 * plus une seule parcelle (renommée, supprimée, homonymes), la fiche actuelle
 * départage ; à défaut, la ligne vaut pour chaque homonyme.
 */
function parcellesPossibles(ligne: LieuTraitement, parcelles: ReadonlyArray<{ id: string; nom: string }>): string[] {
  if (ligne.parcelleId) return [ligne.parcelleId]
  const actuelle = ligne.parcelleActuelleId ? [ligne.parcelleActuelleId] : []
  const nom = ligne.contexteFige ? parcelleDeLaLocalisation(ligne.localisation) : null
  if (!nom) return actuelle
  const cle = normalizeReferentielKey(nom)
  const homonymes = parcelles.filter((p) => normalizeReferentielKey(p.nom) === cle).map((p) => p.id)
  return homonymes.length === 0 || homonymes.includes(actuelle[0]) ? actuelle : homonymes
}

/** Le traitement a-t-il eu lieu sur cette parcelle ? */
export const traitementSurParcelle = (ligne: LieuTraitement, demandee: string, parcelles: ReadonlyArray<{ id: string; nom: string }>): boolean =>
  parcellesPossibles(ligne, parcelles).includes(demandee)

/**
 * Parcelle du traitement, pour un cumul : une seule, sinon `null`. Le cuivre
 * apporté reste au sol qui l'a reçu, même quand l'arbre ou la planche change
 * de parcelle ensuite (contre-revue du 2026-12-28).
 */
export function parcelleDuTraitement(ligne: LieuTraitement, parcelles: ReadonlyArray<{ id: string; nom: string }>): string | null {
  const possibles = parcellesPossibles(ligne, parcelles)
  return possibles.length === 1 ? possibles[0] : null
}

/** « pommier golden — haie nord » commence par l'espèce « pommier », pas par « pomme ». */
const commencePar = (texte: string, debut: string) => debut !== "" && (texte === debut || texte.startsWith(`${debut} `))

/**
 * Le traitement porte-t-il sur cette espèce ? Casse, accents et espaces ne
 * comptent pas. La culture figée prime dès que la fiche a changé d'espèce.
 */
export function traitementSurEspece(
  ligne: { espece?: string | null; cultureFigee?: string | null },
  demandee: string,
): boolean {
  const cherchee = normalizeReferentielKey(demandee)
  if (!cherchee) return true
  const actuelle = normalizeReferentielKey(ligne.espece ?? "")
  const figee = normalizeReferentielKey(ligne.cultureFigee ?? "")
  if (!figee || commencePar(figee, actuelle)) return actuelle === cherchee
  return commencePar(figee, cherchee)
}

/** Les deux listes proposées (méthode d'une observation, classification d'un produit) nomment les mêmes choses. */
const cleMethode = (methode: string) =>
  normalizeReferentielKey(labelMethode(methode)).replace(/\s*\(.*\)$/, "").replace(/\s*\/\s*/g, "/")

export function traitementParMethode(methode: string | null | undefined, demandee: string): boolean {
  return methode === demandee || (!!methode && cleMethode(methode) === cleMethode(demandee))
}
