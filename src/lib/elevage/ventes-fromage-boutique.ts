import type { VenteDirecteFromage } from './economie-lait-ventes'

/** `recette` : date de la recette de la commande, `null` si elle n'en a pas (non payée, annulée). */
export type MouvementBoutiqueFromage = { lotFromageId: string; date: Date; quantite: number; unite: string; poidsKg: number | null; commandeId: number; ligneId: number; totalLigne: number; recette: Date | null }

/**
 * Quantités à la date de chaque mouvement de cave (sortie positive, retour
 * d'annulation négatif). Montant de la ligne à la date de la recette de la
 * commande, réparti entre les lots servis au prorata des pièces sorties, au
 * centime, le dernier lot prenant le reste. Une commande annulée n'a plus de
 * recette : ses sorties et ses retours s'annulent, le montant est nul.
 */
export function projeterVentesBoutiqueFromage(mouvements: MouvementBoutiqueFromage[]): VenteDirecteFromage[] {
  const resultat: VenteDirecteFromage[] = []
  const parLigne = new Map<number, MouvementBoutiqueFromage[]>()
  for (const m of mouvements) {
    resultat.push({ source: `boutique:${m.commandeId}`, lotFromageId: m.lotFromageId, date: m.date, unite: m.unite, quantite: m.quantite, poidsKg: m.poidsKg, montant: 0 })
    parLigne.set(m.ligneId, [...(parLigne.get(m.ligneId) ?? []), m])
  }
  for (const liste of parLigne.values()) {
    const { recette, totalLigne, commandeId } = liste[0]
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
      resultat.push({ source: `boutique:${commandeId}`, lotFromageId, date: recette, unite: s.unite, quantite: 0, poidsKg: null, montant: centimes / 100 })
    })
  }
  return resultat
}
