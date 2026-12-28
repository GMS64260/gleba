/**
 * TVA du réel simplifié agricole : due à l'encaissement du prix ou des
 * acomptes, pas à la date de la facture (art. 298 bis, I-2° du CGI ;
 * BOI-TVA-SECT-80-30-30, § 1), sauf option pour le paiement sur les débits
 * (§ 10). Une vente de 105,50 € facturée en décembre et payée aux quatre
 * cinquièmes en janvier se déclarait entièrement en décembre (revue du
 * 2026-12-27).
 *
 * Seule la TVA collectée change de période : le produit reste compté à la date
 * de la vente, et la TVA des achats à celle de l'achat.
 *
 * Calcul en cumul : la part due à une date est la TVA de la pièce, avoirs et
 * annulations de cette date compris, au prorata de ce qui a été reçu. La
 * période vaut l'écart entre deux cumuls : une fois la pièce soldée, sa TVA est
 * déclarée au centime, quel que soit le nombre de versements. Une vente
 * annulée ou créditée ne doit plus rien, même avant son remboursement.
 */
import type { Prisma } from '@prisma/client'
import { entierCentimes } from './monnaie'
import { jourParisIso } from './regime-tva-historique'

export const REGIME_A_L_ENCAISSEMENT = 'reel-simplifie'

/** Avant ce jour, l'aide comptait la TVA à la date de la vente : une vente antérieure a pu être déclarée ainsi. */
export const AIDE_A_L_ENCAISSEMENT_LE = '2026-12-28'

/** La TVA de cette vente se déclare-t-elle quand le client paie ? */
export const tvaALEncaissement = (regimeTva: string | null | undefined, optionDebits?: boolean | null) =>
  regimeTva === REGIME_A_L_ENCAISSEMENT && !optionDebits

/** Montants signés, en centimes entiers. */
export type LigneTaxe = { taux: string; ht: number; tva: number }

export interface PieceATaxer {
  /** Clé de son dossier de règlement ; un avoir ou une annulation porte celle de la pièce corrigée. */
  cle: string
  date: Date
  lignes: LigneTaxe[]
  /** Avoir, annulation ou indemnité : corrige la pièce à sa date, sans paiement propre. */
  corrige?: boolean
  /** Jour du paiement déclaré sans versement détaillé ; `null` : rien n'a été reçu. */
  payeLe: Date | null
  /** Ce que l'écran montre de la vente quand il faut la retrouver. */
  libelle?: string
}

/** `rejete` : reçu puis repris (chèque sans provision). Une saisie corrigée, elle, n'a compté à aucune date. */
type Versement = { centimes: number; date: Date; annuleLe: Date | null; rejete?: boolean }
type DbVersements = Pick<Prisma.TransactionClient, 'cibleReglement'>

const total = (lignes: readonly LigneTaxe[]) => lignes.reduce((n, l) => n + l.ht + l.tva, 0)

/** TVA et base dues à une date (comprise) pour les pièces d'une même clé. */
export function cumulExigible(pieces: readonly PieceATaxer[], versements: readonly Versement[] | undefined, date: Date): LigneTaxe[] {
  const net = new Map<string, LigneTaxe>()
  const retenues = pieces.filter((p) => !p.corrige || p.date <= date)
  for (const { lignes } of retenues) for (const l of lignes) {
    const n = net.get(l.taux) ?? { taux: l.taux, ht: 0, tva: 0 }
    net.set(l.taux, { taux: l.taux, ht: n.ht + l.ht, tva: n.tva + l.tva })
  }
  const du = total([...net.values()])
  const recu = versements
    ? versements.filter((v) => v.date <= date && (!v.annuleLe || (v.rejete && v.annuleLe > date))).reduce((n, v) => n + v.centimes, 0)
    : pieces.filter((p) => !p.corrige && p.payeLe && p.payeLe <= date).reduce((n, p) => n + total(p.lignes), 0)
  // Même signe des deux côtés : un remboursement de caisse est une pièce négative, soldée par une somme rendue.
  const part = du === 0 ? 0 : Math.min(1, Math.max(0, recu / du))
  return [...net.values()].map((l) => {
    const tva = Math.round(l.tva * part)
    return { taux: l.taux, tva, ht: Math.round((l.ht + l.tva) * part) - tva }
  })
}

export interface TvaExigible {
  /** Par taux, ce que les paiements de la période rendent exigible (centimes). */
  lignes: LigneTaxe[]
  /** Facturé ou vendu à la fin de la période, pas encore payé par le client (centimes). */
  enAttente: { ht: number; tva: number; nombre: number }
  /** Ventes d'avant la période, payées pendant, que l'ancienne aide comptait à leur date (centimes). */
  dejaDeclarables: Array<{ libelle: string; date: Date; tva: number }>
}

export async function tvaExigible(db: DbVersements, userId: string, pieces: readonly PieceATaxer[], debut: Date, fin: Date): Promise<TvaExigible> {
  const parCle = new Map<string, PieceATaxer[]>()
  for (const p of pieces) parCle.set(p.cle, [...(parCle.get(p.cle) ?? []), p])
  const cibles = parCle.size === 0 ? [] : await db.cibleReglement.findMany({
    where: { userId, cle: { in: [...parCle.keys()] } },
    select: { cle: true, dossier: { select: { reglements: { where: { userId, date: { lte: fin } }, select: { montantCentimes: true, date: true, annuleLe: true, natureAnnulation: true } } } } },
  })
  const versements = new Map(cibles.map((c) => [c.cle, c.dossier.reglements.map((r) => ({ centimes: entierCentimes(r.montantCentimes), date: r.date, annuleLe: r.annuleLe, rejete: r.natureAnnulation === 'rejet' }))]))
  const veille = new Date(debut.getTime() - 1)
  const lignes = new Map<string, LigneTaxe>()
  const enAttente = { ht: 0, tva: 0, nombre: 0 }
  const dejaDeclarables: TvaExigible['dejaDeclarables'] = []
  for (const [cle, groupe] of parCle) {
    const avant = new Map(cumulExigible(groupe, versements.get(cle), veille).map((l) => [l.taux, l]))
    const apres = cumulExigible(groupe, versements.get(cle), fin)
    for (const l of apres) {
      const n = lignes.get(l.taux) ?? { taux: l.taux, ht: 0, tva: 0 }, a = avant.get(l.taux)
      lignes.set(l.taux, { taux: l.taux, ht: n.ht + l.ht - (a?.ht ?? 0), tva: n.tva + l.tva - (a?.tva ?? 0) })
    }
    const vente = groupe.find((p) => !p.corrige)
    if (vente && vente.date < debut && jourParisIso(vente.date) < AIDE_A_L_ENCAISSEMENT_LE) {
      const tva = apres.reduce((n, l) => n + l.tva - (avant.get(l.taux)?.tva ?? 0), 0)
      if (tva > 0) dejaDeclarables.push({ libelle: vente.libelle ?? 'Vente', date: vente.date, tva })
    }
    // Un acompte reçu avant la pièce est déjà déclaré : il ne diminue pas ce que doivent les autres.
    const vendu = groupe.filter((p) => p.date <= fin).flatMap((p) => p.lignes)
    const reste = { ht: 0, tva: 0 }
    for (const l of vendu) { reste.ht += l.ht; reste.tva += l.tva }
    for (const l of apres) { reste.ht -= l.ht; reste.tva -= l.tva }
    if (reste.ht + reste.tva > 0) { enAttente.ht += reste.ht; enAttente.tva += reste.tva; enAttente.nombre++ }
  }
  return { lignes: [...lignes.values()], enAttente, dejaDeclarables: dejaDeclarables.sort((a, b) => a.date.getTime() - b.date.getTime()) }
}
