/**
 * Regroupement des opérations du verger par geste agricole : la même taille sur
 * trente pommiers est un seul travail (constat du 2026-08-03).
 *
 * Un lot ne réunit que des opérations de même échéance : deux contrôles de
 * reprise à J+7 et J+28 sur un pommier formaient « 2 arbres », et « Fait sur
 * les 2 » validait les deux. Module pur, partagé par le calendrier du verger et
 * la tuile de l'accueil.
 */
import { jourCivilStocke } from "@/lib/jour-civil"
import { libelleCourtOperation, libelleFenetre } from "@/lib/operation-arbre-statut"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"

export interface OperationDeLot extends LigneCiblee {
  id: number
  type: string
  description: string | null
  datePrevue: Date | string | null
  fenetreDebut: Date | string | null
  dateLimite: Date | string | null
}

export interface LotOperations<O extends OperationDeLot = OperationDeLot> {
  cle: string
  libelle: string
  type: string
  /** « juin-juillet 2025 » ; null pour une échéance ferme. */
  fenetre: string | null
  /** Fin de fenêtre, sinon date prévue. */
  echeance: Date | null
  /** Année où la fenêtre se referme, à défaut celle de la date prévue. */
  saison: number | null
  /** Arbres distincts : une opération n'est pas un arbre, un rang de vingt en compte vingt. */
  nbArbres: number
  /** Cibles distinctes, arbres ou lots : un rang est une seule ligne. */
  nbCibles: number
  parcelles: string[]
  operations: O[]
}

/** Même geste, même échéance : la clé d'un lot. */
export function cleLotOperation(op: OperationDeLot): string {
  const echeance = op.dateLimite
    ? `${jourCivilStocke(op.fenetreDebut) ?? ""}>${jourCivilStocke(op.dateLimite) ?? ""}`
    : jourCivilStocke(op.datePrevue) ?? ""
  return `${op.type}|${libelleCourtOperation(op.description)}|${echeance}`
}

/** Fenêtre et son année : « juin-juillet » se lisait de même en 2025 et en 2026. */
export function fenetreDatee(op: Pick<OperationDeLot, "fenetreDebut" | "dateLimite">): string | null {
  const fenetre = libelleFenetre(op.fenetreDebut, op.dateLimite)
  const fin = jourCivilStocke(op.dateLimite)
  return fenetre && fin ? `${fenetre} ${fin.slice(0, 4)}` : fenetre
}

export function regrouperOperations<O extends OperationDeLot>(operations: readonly O[]): LotOperations<O>[] {
  const lots = new Map<string, LotOperations<O>>()
  for (const operation of operations) {
    const cle = cleLotOperation(operation)
    const existant = lots.get(cle)
    if (existant) {
      existant.operations.push(operation)
      continue
    }
    const echeance = operation.dateLimite ?? operation.datePrevue
    const jour = jourCivilStocke(echeance)
    lots.set(cle, {
      cle,
      libelle: libelleCourtOperation(operation.description),
      type: operation.type,
      fenetre: fenetreDatee(operation),
      echeance: echeance ? new Date(echeance) : null,
      saison: jour ? Number(jour.slice(0, 4)) : null,
      nbArbres: 0,
      nbCibles: 0,
      parcelles: [],
      operations: [operation],
    })
  }
  for (const lot of lots.values()) {
    const cibles = new Map(lot.operations.map((o) => [cibleDe(o).cle, cibleDe(o)]))
    lot.nbCibles = cibles.size
    lot.nbArbres = [...cibles.values()].reduce((total, c) => total + c.effectif, 0)
    lot.parcelles = [...new Set([...cibles.values()].flatMap((c) => (c.parcelle ? [c.parcelle] : [])))].sort((a, b) => a.localeCompare(b, "fr"))
  }
  return [...lots.values()].sort((a, b) => {
    if (a.echeance && b.echeance) return a.echeance.getTime() - b.echeance.getTime() || b.operations.length - a.operations.length
    if (a.echeance) return -1
    if (b.echeance) return 1
    return b.operations.length - a.operations.length
  })
}

/** Lots refermés, saison par saison, la plus récente d'abord. */
export function lotsParSaison<O extends OperationDeLot>(lots: readonly LotOperations<O>[]): { saison: number | null; lots: LotOperations<O>[]; ids: number[] }[] {
  const saisons = new Map<number | null, LotOperations<O>[]>()
  for (const lot of lots) saisons.set(lot.saison, [...(saisons.get(lot.saison) ?? []), lot])
  return [...saisons.entries()]
    .sort(([a], [b]) => (b ?? 0) - (a ?? 0))
    .map(([saison, duLot]) => ({ saison, lots: duLot, ids: duLot.flatMap((lot) => lot.operations.map((o) => o.id)) }))
}

/** « 12 arbres », ou « 3 interventions sur 1 arbre » quand un arbre revient. */
export function effectifLot(lot: Pick<LotOperations, "nbArbres" | "nbCibles"> & { operations: readonly unknown[] }): string {
  const arbres = `${lot.nbArbres} ${lot.nbArbres > 1 ? "arbres" : "arbre"}`
  const nb = lot.operations.length
  return nb === lot.nbCibles ? arbres : `${nb} interventions sur ${arbres}`
}

/** « Vergers nord, Vergers sud et 2 autres » */
export function libelleParcelles(parcelles: readonly string[]): string {
  if (parcelles.length <= 2) return parcelles.join(", ")
  return `${parcelles.slice(0, 2).join(", ")} et ${parcelles.length - 2} autre${parcelles.length > 3 ? "s" : ""}`
}
