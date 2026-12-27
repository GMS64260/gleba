import type { Arbre, Prisma } from "@prisma/client"
import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import { cleSourceReglement } from "@/lib/comptabilite/cle-reglement"
import { suiviReglementActif } from "@/lib/comptabilite/suivi-reglement-source"

/**
 * Dépense d'achat des arbres importés : comme à la création d'un arbre, son prix
 * s'écrit en comptabilité. « Supprimer mes données de culture » garde pourtant
 * cette dépense, sans son arbre : l'arbre qui revient la reprend, au lieu d'en
 * ajouter une seconde. Réglée par des versements, elle reste comme elle est.
 *
 * Rend la fonction à appeler par arbre créé ; vrai si une dépense s'ajoute.
 */
export async function achatsArbresImportes(tx: Prisma.TransactionClient, userId: string, arbresDuCompte: ReadonlySet<number>) {
  const sansArbre = (await tx.depenseManuelle.findMany({
    where: { userId, sourceType: "achat_arbre", auto: true },
    select: { id: true, sourceId: true, montant: true, description: true },
  })).flatMap((d) => (d.sourceId != null && !arbresDuCompte.has(d.sourceId) ? [{ ...d, sourceId: d.sourceId }] : []))

  return async (arbre: Arbre): Promise<boolean> => {
    const montant = arrondiEuros(arbre.prixAchat ?? 0)
    if (montant <= 0) return false
    const rang = sansArbre.findIndex((d) => d.montant === montant && d.description === `Achat ${arbre.nom}`)
    if (rang < 0) {
      const { createDepenseFromAchatArbre } = await import("@/lib/auto-compta")
      await createDepenseFromAchatArbre(userId, arbre, tx)
      return true
    }
    const [restee] = sansArbre.splice(rang, 1)
    if (!(await suiviReglementActif(tx, userId, cleSourceReglement("depense", "achat_arbre", restee.sourceId)))) {
      await tx.depenseManuelle.update({ where: { id: restee.id }, data: { sourceId: arbre.id } })
    }
    return false
  }
}
