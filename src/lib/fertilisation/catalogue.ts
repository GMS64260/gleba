/**
 * Le fertilisant qu'une saisie a le droit de désigner, et la liste proposée.
 *
 * Une fertilisation peut nommer un fertilisant : ses teneurs donnent alors les
 * kilos de N, P2O5 et K2O apportés. Le lien est facultatif (une saisie libre
 * reste possible) et ne vaut que pour une fertilisation : un arrosage ou un
 * désherbage n'épand rien. La ferme choisit parmi ses fiches et celles du
 * catalogue Gleba (`fertilisant-accessible.ts`).
 */
import type { Prisma, PrismaClient } from "@prisma/client"
import { estFertilisation, SELECT_FERTILISANT_LU, type FertilisantCatalogue } from "./apports"
import { ficheFertilisant, whereFertilisantAccessible } from "./fertilisant-accessible"

type Db = Prisma.TransactionClient | PrismaClient

/**
 * Clés des doublons historiques du catalogue, retirés des listes le 2026-12-31
 * (migration `fertilisants_par_ferme`). Un fichier d'avant cette date ne les
 * ranime pas sur une instance qui ne les a pas.
 */
export const DOUBLONS_DU_CATALOGUE: ReadonlySet<string> = new Set(["Cendre de bois", "Farine de sang", "Purin d’ortie"])

export const MESSAGE_FERTILISANT_INTROUVABLE = "Fertilisant introuvable au catalogue : choisissez-en un autre, ou notez le produit à la main."
export const MESSAGE_FERTILISANT_RETIRE = "Ce fertilisant a été retiré des listes : choisissez-en un autre, ou notez le produit à la main."

export interface FertilisantChoisi {
  id: string
  /** Nom à recopier sur l'intervention quand aucun nom d'intrant n'est saisi. */
  libelle: string
}

/**
 * Lien à écrire sur une intervention de type `type` à qui la saisie donne
 * `fertilisantId`. Hors fertilisation, le lien est retiré sans rien contrôler.
 * Un lien NOUVEAU ne vise qu'une fiche visible de la ferme et encore proposée ;
 * une ligne déjà reliée à une fiche retirée depuis garde son lien (l'appelant
 * ne redemande rien pour un lien inchangé).
 */
export async function lienFertilisant(
  db: Db,
  userId: string,
  type: string | null | undefined,
  fertilisantId: string | null | undefined,
): Promise<{ fertilisant: FertilisantChoisi | null } | { refus: string }> {
  if (!fertilisantId || !estFertilisation(type)) return { fertilisant: null }
  const fiche = await ficheFertilisant(db, userId, fertilisantId)
  if (!fiche) return { refus: MESSAGE_FERTILISANT_INTROUVABLE }
  if (!fiche.actif) return { refus: MESSAGE_FERTILISANT_RETIRE }
  return { fertilisant: { id: fiche.id, libelle: fiche.nom } }
}

/**
 * Nom de la fiche qu'une ligne cite déjà, pour nommer son produit ; `null` si
 * elle n'existe plus. Sans contrôle d'accès : le lien a été contrôlé à l'écriture.
 */
export async function libelleFertilisant(db: Db, id: string): Promise<string | null> {
  const fiche = await db.fertilisant.findUnique({ where: { id }, select: { nom: true } })
  return fiche?.nom ?? null
}

/**
 * Fiches proposées à la ferme `userId` : les siennes d'abord, puis le catalogue
 * Gleba, chaque groupe par ordre alphabétique français. Une fiche retirée des
 * listes n'y figure pas, sauf `inactifs` : la ferme retrouve alors les siennes,
 * l'administration celles du catalogue aussi.
 */
export async function listerFertilisants(
  db: Db,
  userId: string,
  { inactifs = false, admin = false }: { inactifs?: boolean; admin?: boolean } = {},
): Promise<FertilisantCatalogue[]> {
  const visibles: Prisma.FertilisantWhereInput = !inactifs
    ? { AND: [whereFertilisantAccessible(userId), { actif: true }] }
    : admin ? whereFertilisantAccessible(userId) : { OR: [{ userId: null, actif: true }, { userId }] }
  const fiches = await db.fertilisant.findMany({
    where: visibles,
    select: { ...SELECT_FERTILISANT_LU, nom: true, userId: true, nDisponiblePct: true, description: true, actif: true },
  })
  return fiches
    .map(({ userId: proprietaire, ...fiche }) => ({ ...fiche, personnel: proprietaire === userId }))
    .sort((a, b) => Number(b.personnel) - Number(a.personnel) || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }))
}
