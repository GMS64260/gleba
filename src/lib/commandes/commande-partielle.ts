import { ErreurCommerciale } from '@/lib/commercial/regles'
import { CODE_COMMANDE_PARTIELLE } from '@/lib/elevage/lait-indisponible'
import { formatQuantite } from '@/lib/recolte/quantites'
import type { UniteQuantite } from '@/lib/recolte/projection'

/** Bon qui livre moins que la commande qu'il va clore : refus confirmable (422). */
export class ErreurCommandePartielle extends ErreurCommerciale {
  readonly code = CODE_COMMANDE_PARTIELLE
  constructor(clientNom: string, reste: readonly { unite: UniteQuantite; quantite: number }[]) {
    super(`Ce bon livre moins que la commande de ${clientNom} : il manque ${reste.map((r) => formatQuantite(r.quantite, r.unite)).join(' et ')}. La commande sera close. Pour livrer le reste plus tard, notez-le dans une nouvelle commande.`, 422)
  }
}
