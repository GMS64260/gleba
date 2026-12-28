import { ErreurCommerciale } from '@/lib/commercial/regles'
import { CODE_COMMANDE_PARTIELLE } from '@/lib/elevage/lait-indisponible'
import { formatNombre } from '@/lib/format-utils'
import { formatQuantite } from '@/lib/recolte/quantites'
import type { ResteAServir } from './regles'

/** Bon qui livre moins que la commande qu'il va clore, ou que Gleba ne sait pas comparer en entier : refus confirmable (422). */
export class ErreurCommandePartielle extends ErreurCommerciale {
  readonly code = CODE_COMMANDE_PARTIELLE
  constructor(clientNom: string, reste: readonly ResteAServir[], nonComparees: readonly { produit: string; unite: string; quantite: number }[] = []) {
    const manque = `il manque ${reste.map((r) => `${formatQuantite(r.quantite, r.unite)} de « ${r.produit} »`).join(' et ')}`
    super(nonComparees.length
      ? `Sans compter ${nonComparees.map((l) => `« ${l.produit} » (${formatNombre(l.quantite, 3)} ${l.unite})`).join(' et ')}, que Gleba ne sait pas comparer à la commande de ${clientNom}, ${manque}. Si tout y est, livrez. Sinon, la commande sera close : notez le reste dans une nouvelle commande.`
      : `Ce bon livre moins que la commande de ${clientNom} : ${manque}. La commande sera close. Pour livrer le reste plus tard, notez-le dans une nouvelle commande.`, 422)
  }
}
