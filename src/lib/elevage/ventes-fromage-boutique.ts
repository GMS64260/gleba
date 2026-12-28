import type { VenteDirecteFromage } from './economie-lait-ventes'

/** `recette` : date de la recette de la commande, `null` si elle n'en a pas. `annulee` : date de l'écriture qui la reprend. */
export type MouvementBoutiqueFromage = { lotFromageId: string; date: Date; quantite: number; unite: string; poidsKg: number | null; commandeId: number; ligneId: number; totalLigne: number; recette: Date | null; annulee?: Date | null }

/**
 * Quantités à la date de chaque mouvement de cave (sortie positive, retour
 * d'annulation négatif). Montant de la ligne à la date de la recette de la
 * commande, réparti entre les lots servis au prorata des pièces sorties, au
 * centime, le dernier lot prenant le reste. Une commande annulée garde sa
 * recette à sa date et la reprend à celle de l'annulation, comme Transactions :
 * +30 € en décembre, −30 € en janvier (revue du 2026-12-27).
 */
export function projeterVentesBoutiqueFromage(mouvements: MouvementBoutiqueFromage[]): VenteDirecteFromage[] {
  const resultat: VenteDirecteFromage[] = []
  const parLigne = new Map<number, MouvementBoutiqueFromage[]>()
  for (const m of mouvements) {
    resultat.push({ source: `boutique:${m.commandeId}`, lotFromageId: m.lotFromageId, date: m.date, unite: m.unite, quantite: m.quantite, poidsKg: m.poidsKg, montant: 0 })
    parLigne.set(m.ligneId, [...(parLigne.get(m.ligneId) ?? []), m])
  }
  for (const liste of parLigne.values()) {
    const { recette, annulee, totalLigne, commandeId } = liste[0]
    if (!recette) continue
    const sorties = new Map<string, { quantite: number; unite: string }>()
    for (const m of liste) {
      if (!(m.quantite > 0)) continue
      const s = sorties.get(m.lotFromageId) ?? { quantite: 0, unite: m.unite }
      s.quantite += m.quantite
      sorties.set(m.lotFromageId, s)
    }
    const totalSorti = [...sorties.values()].reduce((n, s) => n + s.quantite, 0)
    if (!(totalSorti > 0)) continue
    let resteCentimes = Math.round(totalLigne * 100)
    const lots = [...sorties.entries()]
    lots.forEach(([lotFromageId, s], i) => {
      const centimes = i === lots.length - 1 ? resteCentimes : Math.round(Math.round(totalLigne * 100) * s.quantite / totalSorti)
      resteCentimes -= centimes
      const part = { source: `boutique:${commandeId}`, lotFromageId, unite: s.unite, quantite: 0, poidsKg: null }
      resultat.push({ ...part, date: recette, montant: centimes / 100 })
      if (annulee) resultat.push({ ...part, date: annulee, montant: -centimes / 100 })
    })
  }
  return resultat
}
