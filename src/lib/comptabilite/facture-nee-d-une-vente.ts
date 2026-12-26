import type { Prisma } from '@prisma/client'

type Ligne = Record<string, unknown>

/** Ventes enregistrées qui portent le numéro de leur facture (`factureId`). */
// eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
const VENTES_FACTURABLES = ['Recolte', 'VenteProduit', 'Abattage', 'RecolteArbre', 'ProductionBois']

/**
 * Factures d'une ancienne sauvegarde dont il faut reprendre l'origine
 * (`Facture.neeDUneVente`, revue du 2026-12-19) : le champ n'y figure pas. Comme
 * la migration, on la relit des ventes qui portent la facture. Numéros du
 * fichier, à traduire par l'import.
 */
export function facturesNeesDUneVente(data: Record<string, Ligne[] | undefined>): unknown[] {
  const facturees = new Set(VENTES_FACTURABLES.flatMap((modele) => (data[modele] ?? []).map((vente) => vente.factureId)))
  return (data.Facture ?? []).filter((f) => f.neeDUneVente === undefined && facturees.has(f.id)).map((f) => f.id)
}

/**
 * Parmi ces factures, celles nées d'une vente : l'origine écrite sur la facture
 * (une vente effacée ou remise en stock ne la retire pas), sinon une vente qui
 * porte encore son numéro. Même règle pour le FEC et pour le bilan.
 */
export async function lireFacturesNeesDUneVente(db: Pick<Prisma.TransactionClient, 'facture' | 'recolte'>, userId: string, ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set()
  const [factures, recoltes] = await Promise.all([
    db.facture.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, neeDUneVente: true, _count: { select: { ventesProduits: true, abattages: true, recoltesArbres: true, productionsBois: true } } },
    }),
    // `Recolte.factureId` n'a pas de relation Prisma vers la facture.
    db.recolte.findMany({ where: { userId, factureId: { in: ids } }, select: { factureId: true } }),
  ])
  const deRecolte = new Set(recoltes.map((r) => r.factureId))
  return new Set(factures.filter((f) => f.neeDUneVente || deRecolte.has(f.id) || Object.values(f._count).some((n) => n > 0)).map((f) => f.id))
}
