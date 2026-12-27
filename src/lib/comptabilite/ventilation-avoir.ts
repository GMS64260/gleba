/**
 * Lignes d'un avoir ventilé selon les taux de sa facture d'origine (COM-04,
 * revue Codex du 2026-11-12).
 *
 * L'écran prenait le premier taux de la facture et mettait tout le TTC de
 * l'avoir à ce taux. Un avoir se saisit désormais par taux : le montant TTC
 * de chaque taux de l'origine. Le montant complet d'un taux reprend une à une
 * les lignes de l'origine à ce taux : la TVA d'une facture est arrondie ligne
 * par ligne, si bien que le cumul d'un taux ne vaut pas toujours HT × taux
 * (huit lignes de 3,50 € HT à 5,5 % : 1,52 € de TVA, et non 1,54 €). Une
 * seule ligne au cumul serait refusée par le contrôle des lignes, et une
 * ligne recalculée depuis le TTC laisserait un solde de TVA de deux centimes.
 * Un montant partiel est ventilé au centime (HT + TVA = TTC), dans ce que les
 * avoirs précédents ont laissé (`htAvoir`).
 */
import { formatNombre } from '@/lib/format-utils'
import { versCentimes } from './fec'
import { htAvoir } from './plafonds-avoir'

export interface TauxOrigine {
  taux: number
  ht: number
  tva: number
  ttc: number
  /** Lignes de l'origine à ce taux, reprises telles quelles par un avoir total. */
  lignes: Array<{ montantHT: number; montantTVA: number; montantTTC: number }>
  /** Ce que les avoirs précédents ont déjà crédité à ce taux ; absent sans avoir. */
  credite?: { ht: number; ttc: number }
}

export interface LigneAvoir {
  description: string
  quantite: number
  unite: string
  prixUnitaire: number
  tauxTVA: number
  montantHT: number
  montantTVA: number
  montantTTC: number
}

type LigneAuTaux = { tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }

/**
 * Ventilation de la facture d'origine par taux, du plus fort au plus faible.
 * `lignesDesAvoirs` : celles de ses avoirs non annulés, brouillons compris.
 */
export function ventilationOrigine(
  lignes: ReadonlyArray<LigneAuTaux> | undefined,
  lignesDesAvoirs: ReadonlyArray<LigneAuTaux> = [],
): TauxOrigine[] {
  const credits = new Map<number, { ht: number; ttc: number }>()
  if (lignesDesAvoirs.length) for (const a of ventilationOrigine(lignesDesAvoirs)) credits.set(a.taux, { ht: a.ht, ttc: a.ttc })
  const parTaux = new Map<number, { ht: number; tva: number; ttc: number; lignes: TauxOrigine['lignes'] }>()
  for (const l of lignes ?? []) {
    const taux = Math.round(Number(l.tauxTVA) * 1000) / 1000
    const c = parTaux.get(taux) ?? { ht: 0, tva: 0, ttc: 0, lignes: [] }
    c.ht += versCentimes(Number(l.montantHT))
    c.tva += versCentimes(Number(l.montantTVA))
    c.ttc += versCentimes(Number(l.montantTTC))
    c.lignes.push({ montantHT: Number(l.montantHT), montantTVA: Number(l.montantTVA), montantTTC: Number(l.montantTTC) })
    parTaux.set(taux, c)
  }
  return [...parTaux.entries()]
    .map(([taux, c]) => ({
      taux, ht: c.ht / 100, tva: c.tva / 100, ttc: c.ttc / 100, lignes: c.lignes,
      ...(credits.has(taux) ? { credite: credits.get(taux) } : {}),
    }))
    .sort((a, b) => b.taux - a.taux)
}

/** TTC encore à créditer à ce taux, avoirs précédents déduits. */
export const resteACrediter = (t: TauxOrigine): number =>
  Math.max(0, versCentimes(t.ttc) - versCentimes(t.credite?.ttc ?? 0)) / 100

/**
 * Lignes de l'avoir pour les montants TTC saisis par taux (taux absents ou
 * nuls ignorés). `rappelTaux` ajoute le taux au libellé de chaque ligne ;
 * inutile quand la facture n'en porte qu'un.
 */
export function lignesAvoirVentile(
  origine: readonly TauxOrigine[],
  ttcParTaux: Readonly<Record<string, number>>,
  motif: string,
  rappelTaux = true,
): LigneAvoir[] {
  const lignes: LigneAvoir[] = []
  for (const t of origine) {
    const ttc = versCentimes(ttcParTaux[String(t.taux)] ?? 0)
    if (ttc <= 0) continue
    const reste = {
      ht: versCentimes(t.ht) - versCentimes(t.credite?.ht ?? 0),
      ttc: versCentimes(t.ttc) - versCentimes(t.credite?.ttc ?? 0),
    }
    const montants = ttc === reste.ttc && !t.credite
      ? t.lignes
      : [{ montantHT: htAvoir(ttc, t.taux, reste) / 100, montantTTC: ttc / 100 }]
    for (const m of montants) {
      const [htLigne, ttcLigne] = [versCentimes(m.montantHT), versCentimes(m.montantTTC)]
      if (ttcLigne <= 0) continue
      lignes.push({
        description: rappelTaux ? `${motif} (TVA ${formatNombre(t.taux, 2)} %)` : motif,
        quantite: 1,
        unite: 'lot',
        prixUnitaire: htLigne / 100,
        tauxTVA: t.taux,
        montantHT: htLigne / 100,
        // Par différence : une ancienne ligne peut s'écarter d'un centime de son TTC.
        montantTVA: (ttcLigne - htLigne) / 100,
        montantTTC: ttcLigne / 100,
      })
    }
  }
  return lignes
}
