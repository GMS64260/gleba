import prisma from "@/lib/prisma"
import { DEMO_EMAIL, estEmailDemo } from "@/lib/demo"
import { serviceAutorise } from "@/lib/abonnement/serveur"
import { chargerVerdictsDarProduitsBoutique } from "@/lib/recolte/dar"

/**
 * Vitrines proposées aux moteurs de recherche.
 *
 * Le sitemap listait toute boutique active : celle du compte de démonstration,
 * celles des comptes administrateurs (essais), celles qui répondent 404 faute
 * de droit à la vente en ligne, et des produits retirés de la vitrine par un
 * délai avant récolte. Une seule règle, lue par le sitemap et par les
 * métadonnées de la vitrine, pour que les deux ne se contredisent pas.
 */

type Proprietaire = { role: string; email: string | null }

/** Faux pour la ferme de démonstration et pour la boutique d'un administrateur. */
export function proprietaireIndexable(proprietaire: Proprietaire): boolean {
  return proprietaire.role !== "ADMIN" && !estEmailDemo(proprietaire.email)
}

/** Une vitrine servie peut-elle être indexée ? Lecture par l'identifiant du compte. */
export async function vitrineIndexable(userId: string): Promise<boolean> {
  const proprietaire = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } })
  return proprietaire !== null && proprietaireIndexable(proprietaire)
}

export type BoutiqueIndexable = {
  slug: string
  updatedAt: Date
  produits: { id: number; updatedAt: Date }[]
}

/** Boutiques et produits réellement servis en 200 et destinés à l'index. */
export async function boutiquesIndexables(): Promise<BoutiqueIndexable[]> {
  const boutiques = await prisma.boutique.findMany({
    where: { active: true, user: { role: { not: "ADMIN" }, email: { not: DEMO_EMAIL } } },
    select: {
      slug: true,
      updatedAt: true,
      userId: true,
      user: { select: { role: true, email: true } },
      produits: { where: { actif: true }, select: { id: true, updatedAt: true }, orderBy: [{ ordre: "asc" }, { id: "asc" }] },
    },
    orderBy: { slug: "asc" },
  })
  const resultat: BoutiqueIndexable[] = []
  for (const boutique of boutiques) {
    if (!proprietaireIndexable(boutique.user)) continue
    // Une lecture en échec n'écarte que sa boutique : les autres vitrines
    // restent proposées, au lieu de toutes disparaître du sitemap.
    try {
      if (!(await serviceAutorise(boutique.userId, "boutique"))) continue
      const verdicts = await chargerVerdictsDarProduitsBoutique(prisma, boutique.userId, boutique.produits.map((p) => p.id))
      resultat.push({
        slug: boutique.slug,
        updatedAt: boutique.updatedAt,
        produits: boutique.produits.filter((p) => verdicts.get(p.id)?.niveau !== "bloquant"),
      })
    } catch (erreur) {
      console.error(`[sitemap] vitrine ${boutique.slug} écartée :`, erreur instanceof Error ? erreur.message : erreur)
    }
  }
  return resultat
}
