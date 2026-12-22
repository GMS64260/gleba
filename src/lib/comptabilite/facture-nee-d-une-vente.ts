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
