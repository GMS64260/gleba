/**
 * Formulaires de sortie de lait (vente de lait cru, livraison, fabrication) :
 * une réponse 422 `LAIT_INDISPONIBLE` ouvre une confirmation ; si
 * l'utilisateur confirme, la même requête repart avec la confirmation.
 * Décision du 2026-11-03 : alerte confirmable, jamais de blocage.
 */
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_RECOLTE_PERIMEE } from "@/lib/recolte/peremption"
import { CODE_FISCALITE_CHANGEE, CODE_FROMAGE_LAIT_ECARTE, CODE_FROMAGE_PIECES_ENTIERES, CODE_LAIT_INDISPONIBLE, CODE_LOT_BLOQUE_A_REMPLACER, CODE_STOCK_MIS_DE_COTE, CODE_STOCK_PROMIS_BOUTIQUE } from "./lait-indisponible"

/** Corps JSON de la dernière réponse, `{}` s'il n'est pas lisible. */
export interface CorpsReponse {
  error?: string
  code?: string
  /** Présente sur un refus « modifiée ailleurs » (version de fiche). */
  versionActuelle?: number | null
  warning?: string | null
  /** Facture d'un bon établi sans TVA : un taux est à choisir avant de confirmer. */
  tauxRequis?: boolean
  data?: Record<string, unknown>
}

export interface ReponseConfirmee {
  res: Response
  json: CorpsReponse
}

/** Confirmations déjà données, à joindre au corps de la requête suivante. */
export interface ConfirmationsLait {
  /** Vente d'un fromage dont le lot contient du lait écarté (`confirmerLaitEcarte`). */
  laitEcarte: boolean
  /** Livraison d'une commande dont un lot est sorti en partie au poids (`confirmerPiecesEntieres`). */
  piecesEntieres: boolean
  /** Commande dont une récolte est périmée : client servi à temps ou lot remplacé (`confirmerRecoltePerimee`). */
  recoltePerimee?: boolean
  /** Bon ou facture qui prend un stock promis à la boutique (`confirmerStockPromis`). */
  stockPromis?: boolean
  /** Bon livré avant un changement de TVA, facturé aux montants recalculés (`confirmerFiscalite`). */
  fiscalite?: boolean
  /** Commande servie sur un lot bloqué depuis, à servir sur un autre (`confirmerLotRemplace`). */
  lotRemplace?: boolean
  /** Bon ou facture qui entame un lot mis de côté pour une autre commande (`confirmerMisDeCote`). */
  misDeCote?: boolean
}

/**
 * `envoyer(confirmer, confirmations)` émet la requête, avec
 * `confirmerLaitIndisponible` quand `confirmer` est vrai et
 * `confirmerLaitEcarte`, `confirmerPiecesEntieres`, `confirmerRecoltePerimee` ou
 * `confirmerStockPromis` quand la confirmation du même nom l'est. Chaque refus confirmable (422) ouvre sa question une fois ;
 * la requête repart avec les confirmations données. Rend `null` si l'utilisateur renonce.
 * `libelleConfirmerLaitEcarte` nomme le geste confirmé (« Livrer quand même »),
 * `libelleConfirmerStockPromis` aussi, pour la boutique comme pour une commande,
 * `libelleConfirmerRecoltePerimee` le fait déclaré (« Lot remplacé ») ;
 * un refus 409 (DLC dépassée) ne pose aucune question.
 */
export async function envoyerAvecConfirmationLait(
  envoyer: (confirmer: boolean, confirmations: ConfirmationsLait) => Promise<Response>,
  options: { libelleConfirmerLaitEcarte?: string; libelleConfirmerPiecesEntieres?: string; libelleConfirmerRecoltePerimee?: string; libelleConfirmerStockPromis?: string } = {},
): Promise<ReponseConfirmee | null> {
  let confirmer = false
  const confirmations: ConfirmationsLait = { laitEcarte: false, piecesEntieres: false }
  let res = await envoyer(confirmer, confirmations)
  let json: CorpsReponse = await res.json().catch(() => ({}))
  // Neuf questions au plus : une par refus confirmable.
  for (let tour = 0; tour < 9 && res.status === 422; tour++) {
    if (json?.code === CODE_LAIT_INDISPONIBLE && !confirmer) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Plus de lait sorti que collecté",
        confirmLabel: "Enregistrer quand même",
        cancelLabel: "Revenir à la saisie",
        variant: "warning",
      })
      if (!confirme) return null
      confirmer = true
    } else if (json?.code === CODE_FROMAGE_LAIT_ECARTE && !confirmations.laitEcarte) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Fromage fabriqué avec du lait écarté",
        confirmLabel: options.libelleConfirmerLaitEcarte ?? "Vendre quand même",
        cancelLabel: "Revenir à la saisie",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.laitEcarte = true
    } else if (json?.code === CODE_FROMAGE_PIECES_ENTIERES && !confirmations.piecesEntieres) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Pièces entières à vérifier",
        confirmLabel: options.libelleConfirmerPiecesEntieres ?? "J’ai les pièces, livrer",
        cancelLabel: "Revenir à la commande",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.piecesEntieres = true
    } else if (json?.code === CODE_RECOLTE_PERIMEE && !confirmations.recoltePerimee) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Récolte périmée",
        confirmLabel: options.libelleConfirmerRecoltePerimee ?? "Lot remplacé",
        cancelLabel: "Revenir à la commande",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.recoltePerimee = true
    } else if (json?.code === CODE_STOCK_PROMIS_BOUTIQUE && !confirmations.stockPromis) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Stock promis à la boutique",
        confirmLabel: options.libelleConfirmerStockPromis ?? "Sortir quand même",
        cancelLabel: "Garder pour la boutique",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.stockPromis = true
    } else if (json?.code === CODE_FISCALITE_CHANGEE && !json.tauxRequis && !confirmations.fiscalite) {
      const confirme = await confirmDialog(String(json.error), {
        title: "La TVA a changé depuis ce bon",
        confirmLabel: "Facturer au nouveau montant",
        cancelLabel: "Ne pas facturer",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.fiscalite = true
    } else if (json?.code === CODE_LOT_BLOQUE_A_REMPLACER && !confirmations.lotRemplace) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Lot bloqué depuis cette commande",
        confirmLabel: "Servir avec un autre lot",
        cancelLabel: "Revenir à la commande",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.lotRemplace = true
    } else if (json?.code === CODE_STOCK_MIS_DE_COTE && !confirmations.misDeCote) {
      const confirme = await confirmDialog(String(json.error), {
        title: "Mis de côté pour une autre commande",
        confirmLabel: options.libelleConfirmerStockPromis ?? "Sortir quand même",
        cancelLabel: "Garder pour la commande",
        variant: "warning",
      })
      if (!confirme) return null
      confirmations.misDeCote = true
    } else break
    res = await envoyer(confirmer, confirmations)
    json = await res.json().catch(() => ({}))
  }
  return { res, json }
}
