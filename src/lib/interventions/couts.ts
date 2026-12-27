/**
 * Coûts d'une intervention : la même règle pour le total enregistré, les
 * dépenses comptables, Transactions et le tableau de bord.
 */
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { bucketModuleCompta, type ModuleCompta } from '@/lib/comptabilite/modules'
import { libelleTypeIntervention } from './types'

export interface CoutsIntervention {
  intrantCout?: number | null
  coutMainOeuvre?: number | null
  coutTotal?: number | null
}

/** Coût saisi en détail ; sinon seul un montant global peut être connu. */
const estDetaillee = (c: CoutsIntervention) => Boolean(c.intrantCout || c.coutMainOeuvre)

/** Intrants et travail dès qu'un des deux est renseigné, sinon le montant global saisi (FB-9TU9GV). */
export function coutTotalIntervention(c: CoutsIntervention): number | null {
  return estDetaillee(c) ? arrondiEuros((c.intrantCout ?? 0) + (c.coutMainOeuvre ?? 0)) : c.coutTotal ?? null
}

/** Total après une correction qui n'envoie que certains coûts. Un détail effacé n'en laisse aucun. */
export function coutTotalCorrige(avant: CoutsIntervention, envoye: CoutsIntervention): number | null {
  return coutTotalIntervention({ ...avant, ...(estDetaillee(avant) ? { coutTotal: null } : {}), ...envoye })
}

/** Aide du champ « coût » d'un travail. Ce que l'exploitant se verse n'est pas une charge (BOI-BA-BASE-20-30-40-10). */
export const AIDE_COUT_TRAVAIL =
  'Salaires versés. Votre propre temps n’est pas une dépense : la durée suffit. Facture d’un prestataire : saisissez-la dans Comptabilité, avec sa TVA.'

/** Écritures qu'une intervention peut porter, au même `sourceId` : ses intrants et son travail. */
export const SOURCES_DEPENSE_INTERVENTION = ['intervention', 'intervention_travail'] as const

export interface DepenseIntervention {
  sourceType: (typeof SOURCES_DEPENSE_INTERVENTION)[number]
  categorie: string
  tauxTVA: number
  montant: number
}

/**
 * Dépenses d'une intervention, au centime : leur somme est toujours son total.
 * Le travail n'a pas de facture, donc pas de TVA (FB-XACPCX) ; le reste, montant
 * global sans détail compris, est présumé acheté à 20 %.
 */
export function depensesIntervention(i: CoutsIntervention): DepenseIntervention[] {
  const total = arrondiEuros(i.coutTotal ?? 0)
  const travail = Math.min(arrondiEuros(i.coutMainOeuvre ?? 0), total)
  const depenses: DepenseIntervention[] = [
    { sourceType: 'intervention', categorie: 'intrants', tauxTVA: 20, montant: arrondiEuros(total - travail) },
    { sourceType: 'intervention_travail', categorie: 'main_oeuvre', tauxTVA: 0, montant: travail },
  ]
  return depenses.filter((d) => d.montant > 0)
}

/** Atelier de ces dépenses : celui de l'écriture, qui ne bouge pas quand l'arbre soigné est supprimé ; sans elle, celui de l'arbre. */
export function atelierIntervention(i: { arbreId?: number | null }, ecriture?: { module: string | null } | null): ModuleCompta {
  if (ecriture) return bucketModuleCompta(ecriture.module)
  return i.arbreId ? 'verger' : 'potager'
}

/** Libellé d'une de ces dépenses : le travail se distingue des intrants. */
export function libelleDepenseIntervention(
  i: { type: string; description?: string | null; intrantNom?: string | null },
  sourceType: DepenseIntervention['sourceType'],
): string {
  if (sourceType === 'intervention_travail') return `Temps de travail : ${i.description || libelleTypeIntervention(i.type)}`
  return i.description || `${i.type}${i.intrantNom ? ` - ${i.intrantNom}` : ''}`
}
