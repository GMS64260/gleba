/**
 * Biens durables et emprunts au FEC (évolution E66). Module pur, en centimes.
 *
 * Racines de comptes du plan comptable général 2025 (ANC 2022-06), qui range les
 * cessions en 657 et 757 depuis cet exercice. Les subdivisions sont celles de
 * Gleba : le comptable peut les reclasser.
 */
import { NATURES_IMMOBILISATION, MOTIFS_SORTIE, type MotifSortie, type NatureImmobilisation } from './amortissements'

export const COMPTE_EMPRUNTS = { num: '164000', lib: 'Emprunts auprès des établissements de crédit' } as const
const DOTATIONS = { num: '681100', lib: 'Dotations aux amortissements' } as const
const VALEUR_CEDEE = { num: '657000', lib: 'Valeurs comptables des immobilisations cédées' } as const
const NON_IMMOBILISE = { num: '606300', lib: 'Petit équipement' } as const

export interface LigneBien { compteNum: string; compteLib: string; debitCentimes: number; creditCentimes: number }
export interface EcritureBien { date: Date; pieceRef: string; libelle: string; lignes: LigneBien[] }
interface Bien { id: number; libelle: string; nature: NatureImmobilisation; base: number; cedeLe: string | null; motif: MotifSortie | null }
export interface MouvementsBiens { dotations: { bien: Bien; montant: number }[]; sorties: { bien: Bien; net: number; amorti: number }[] }

const debit = (c: { num: string; lib: string }, centimes: number): LigneBien => ({ compteNum: c.num, compteLib: c.lib, debitCentimes: centimes, creditCentimes: 0 })
const credit = (c: { num: string; lib: string }, centimes: number): LigneBien => ({ compteNum: c.num, compteLib: c.lib, debitCentimes: 0, creditCentimes: centimes })
const actif = (nature: NatureImmobilisation) => ({ num: NATURES_IMMOBILISATION[nature].compte, lib: NATURES_IMMOBILISATION[nature].libelle })
const amortissement = (nature: NatureImmobilisation) => ({ num: NATURES_IMMOBILISATION[nature].amortissement ?? '281800', lib: `Amortissements, ${NATURES_IMMOBILISATION[nature].libelle.toLocaleLowerCase('fr')}` })
const versDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)
export const pieceBien = (id: number) => 'IMMO-' + id

/** Usure de l'année et sorties, à la date des comptes (`au`) : le 31 décembre, ou la sortie du bien. */
export function ecrituresBiens({ dotations, sorties }: MouvementsBiens, au: string): EcritureBien[] {
  return [
    ...dotations.filter((d) => d.montant > 0).map(({ bien, montant }) => ({
      date: versDate(bien.cedeLe && bien.cedeLe < au ? bien.cedeLe : au), pieceRef: pieceBien(bien.id), libelle: `Amortissement de l’année · ${bien.libelle}`,
      lignes: [debit(DOTATIONS, montant), credit(amortissement(bien.nature), montant)],
    })),
    ...sorties.map(({ bien, net, amorti }) => ({
      date: versDate(bien.cedeLe!), pieceRef: pieceBien(bien.id), libelle: `${bien.motif ? MOTIFS_SORTIE[bien.motif] : 'Sorti'} · ${bien.libelle}`,
      lignes: [...(amorti > 0 ? [debit(amortissement(bien.nature), amorti)] : []), ...(net > 0 ? [debit(VALEUR_CEDEE, net)] : []), credit(actif(bien.nature), bien.base)],
    })),
  ]
}

export type ComptesAchat = { num: string; lib: string; centimes: number }[]
/** Comptes de l'achat qui porte ces fiches : chacune le sien, et le reste en petit équipement. */
export const comptesDeLAchat = (biens: readonly Pick<Bien, 'nature' | 'base'>[]): ComptesAchat => biens.map((b) => ({ ...actif(b.nature), centimes: b.base }))
/** Lignes au débit d'un achat hors taxe de `ht` euros. Somme exacte : le dernier compte prend l'arrondi. */
export function debitsAchat(ht: number, comptes: ComptesAchat): { num: string; lib: string; montant: number }[] {
  const lignes = comptes.map((c) => ({ num: c.num, lib: c.lib, montant: c.centimes / 100 })), reste = ht - lignes.reduce((s, l) => s + l.montant, 0)
  if (reste > 0.005) return [...lignes, { ...NON_IMMOBILISE, montant: reste }]
  return lignes.map((l, i) => (i === lignes.length - 1 ? { ...l, montant: l.montant + reste } : l))
}
