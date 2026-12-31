/**
 * Le fertilisant qu'une saisie a le droit de désigner.
 *
 * Une fertilisation peut nommer un fertilisant du catalogue : ses teneurs
 * donnent alors les kilos de N, P2O5 et K2O apportés. Le lien est facultatif
 * (une saisie libre reste possible) et ne vaut que pour une fertilisation : un
 * arrosage ou un désherbage n'épand rien.
 */
import type { Prisma, PrismaClient } from "@prisma/client"
import { estFertilisation, SELECT_FERTILISANT_LU, type FertilisantCatalogue } from "./apports"

type Db = Prisma.TransactionClient | PrismaClient

export const MESSAGE_FERTILISANT_INTROUVABLE = "Fertilisant introuvable au catalogue : choisissez-en un autre, ou notez le produit à la main."

export interface FertilisantChoisi {
  id: string
  /** Nom à recopier sur l'intervention quand aucun nom d'intrant n'est saisi. */
  libelle: string
}

/** Fertilisant du catalogue, ou `null` s'il n'existe pas. */
export async function fertilisantAccessible(db: Db, id: string): Promise<FertilisantChoisi | null> {
  const fiche = await db.fertilisant.findUnique({ where: { id }, select: { id: true } })
  return fiche ? { id: fiche.id, libelle: fiche.id } : null
}

/** Nom de la fiche qu'une ligne cite déjà, pour nommer son produit ; `null` si elle n'existe plus. */
export async function libelleFertilisant(db: Db, id: string): Promise<string | null> {
  const fiche = await db.fertilisant.findUnique({ where: { id }, select: { id: true } })
  return fiche?.id ?? null
}

/**
 * Lien à écrire sur une intervention de type `type` à qui la saisie donne
 * `fertilisantId`. Hors fertilisation, le lien est retiré sans rien contrôler.
 */
export async function lienFertilisant(
  db: Db,
  type: string | null | undefined,
  fertilisantId: string | null | undefined,
): Promise<{ fertilisant: FertilisantChoisi | null } | { refus: string }> {
  if (!fertilisantId || !estFertilisation(type)) return { fertilisant: null }
  const fertilisant = await fertilisantAccessible(db, fertilisantId)
  return fertilisant ? { fertilisant } : { refus: MESSAGE_FERTILISANT_INTROUVABLE }
}

/** Le catalogue, par ordre alphabétique français, avec les teneurs qui servent à compter un apport. */
export async function listerFertilisants(db: Db): Promise<FertilisantCatalogue[]> {
  const fiches = await db.fertilisant.findMany({ select: SELECT_FERTILISANT_LU })
  return fiches
    .map((f) => ({ ...f, nom: f.id }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }))
}
