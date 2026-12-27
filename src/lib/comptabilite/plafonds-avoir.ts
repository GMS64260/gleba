/**
 * Plafonds d'un avoir par taux de TVA.
 *
 * COM-04 (revue Codex du 2026-11-12) : l'écran d'avoir prenait le premier
 * taux de la facture d'origine et le serveur ne vérifiait que deux choses :
 * le TTC cumulé des avoirs et l'appartenance du taux à la facture. Origine
 * 100 € HT à 20 % + 100 € HT à 5,5 % = 225,50 € TTC dont 25,50 € de TVA ;
 * un avoir total de 225,50 € à 20 % retirait 37,58 € de TVA collectée, soit
 * un solde de −12,08 € au lieu de 0, et faussait le chiffre d'affaires HT par
 * taux de la CA3.
 *
 * Règle : pour chaque taux que porte le nouvel avoir, le cumul TTC des avoirs
 * non annulés à ce taux ne dépasse pas le TTC de la facture d'origine à ce
 * taux. Le contrôle porte sur le TTC et non sur le HT et la TVA : ceux-ci
 * sont arrondis ligne par ligne sur la facture et au centime sur un avoir
 * partiel, et un plafond sur leur cumul refuserait un avoir total légitime
 * dès qu'un taux regroupe plusieurs lignes. Leur répartition n'est donc pas
 * refusée mais tenue dans ce qui reste à créditer (`htAvoir`), si bien que le
 * dernier avoir solde le HT et la TVA de la facture (FB-X59O1W).
 *
 * Ne sont pas contrôlés : les taux que le nouvel avoir ne touche pas (un
 * ancien avoir saisi au mauvais taux ne doit pas interdire d'en créer un
 * juste), ni une facture d'origine sans ligne (factures historiques).
 */
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { tvaAuTaux } from '@/lib/validations/facture'
import { versCentimes } from './fec'
import { ventilerTTC } from './ventilation-ttc'
import { formatNombre } from '@/lib/format-utils'

export interface LigneMontants {
  description?: string
  tauxTVA: number
  montantHT: number
  montantTVA: number
  montantTTC: number
}

/** Clé de taux stable (5.5 et 5.50000001 sont le même taux). */
const cleTaux = (taux: number) => (Math.round(taux * 1000) / 1000).toString()

type CumulTaux = { taux: number; ht: number; tva: number; ttc: number }

/** Cumul HT, TVA et TTC par taux, en centimes. */
export function ventilationParTaux(lignes: readonly LigneMontants[]): Map<string, CumulTaux> {
  const parTaux = new Map<string, CumulTaux>()
  for (const l of lignes) {
    const cle = cleTaux(l.tauxTVA)
    const cumul = parTaux.get(cle) ?? { taux: l.tauxTVA, ht: 0, tva: 0, ttc: 0 }
    cumul.ht += versCentimes(l.montantHT)
    cumul.tva += versCentimes(l.montantTVA)
    cumul.ttc += versCentimes(l.montantTTC)
    parTaux.set(cle, cumul)
  }
  return parTaux
}

const montant = (centimes: number) => (centimes / 100).toFixed(2).replace('.', ',')

/** Motif de refus de l'avoir, ou `null` s'il respecte la ventilation de l'origine. */
export function refusPlafondsAvoir(
  origine: readonly LigneMontants[],
  avoirsExistants: readonly LigneMontants[],
  nouvelAvoir: readonly LigneMontants[],
): string | null {
  if (origine.length === 0) return null
  const plafonds = ventilationParTaux(origine)
  const dejaEmis = ventilationParTaux(avoirsExistants)
  for (const [cle, n] of ventilationParTaux(nouvelAvoir)) {
    const p = plafonds.get(cle)
    if (!p) return `Le taux de ${formatNombre(n.taux, 2)} % ne figure pas sur la facture d'origine.`
    const cumul = (dejaEmis.get(cle)?.ttc ?? 0) + n.ttc
    // Au centime près, sans tolérance : un centime de trop par taux passait (D105).
    if (cumul > p.ttc) {
      const reste = Math.max(0, p.ttc - (dejaEmis.get(cle)?.ttc ?? 0))
      return `À ${formatNombre(n.taux, 2)} %, la facture d'origine porte ${montant(p.ttc)} TTC et il reste ${montant(reste)} TTC à créditer à ce taux. Répartissez l'avoir entre les taux de la facture.`
    }
  }
  return null
}

/** Ce qu'il reste à créditer à un taux : la facture moins ses avoirs, en centimes. */
export interface ResteTaux { ht: number; ttc: number }

/** Le HT proposé, sans prendre plus de HT ni plus de TVA qu'il n'en reste. */
function htDansLeReste(ht: number, ttc: number, reste: ResteTaux): number {
  const minimum = reste.ht - (reste.ttc - ttc)
  const tenu = Math.min(Math.max(ht, minimum), reste.ht)
  // D'anciens avoirs mal répartis peuvent laisser un reste impossible à solder.
  return Math.min(Math.max(tenu, 0), ttc)
}

/**
 * HT d'un avoir de `ttc` à un taux, en centimes (TVA = TTC − HT) : la
 * répartition usuelle, tenue dans le reste à créditer. Un avoir qui solde le
 * taux n'a qu'un HT possible, celui de la facture moins ses avoirs. Seul
 * calcul de l'écran et du serveur. Au-delà du reste, l'avoir sera refusé.
 */
export function htAvoir(ttc: number, taux: number, reste: ResteTaux): number {
  const usuel = versCentimes(ventilerTTC(ttc / 100, taux).montantHT)
  return ttc <= reste.ttc ? htDansLeReste(usuel, ttc, reste) : usuel
}

const nommer = (l: LigneMontants) => `Ligne « ${l.description ?? ''} »`

/**
 * Lignes d'un avoir telles qu'elles s'enregistrent, face à sa facture et à ses
 * autres avoirs. Une ligne fausse est refusée en la nommant (FB-P2ZHOB) ; une
 * répartition qui déborde de ce qui reste est corrigée, à TTC égal.
 */
export function controlerLignesAvoir<L extends LigneMontants & { quantite: number; prixUnitaire: number }>(
  origine: readonly LigneMontants[],
  avoirsExistants: readonly LigneMontants[],
  lignes: readonly L[],
): L[] {
  for (const l of lignes) {
    const [ht, tva, ttc] = [l.montantHT, l.montantTVA, l.montantTTC].map(versCentimes)
    if (ht + tva !== ttc) throw new ErreurCommerciale(`${nommer(l)} : ${montant(ht)} HT et ${montant(tva)} de TVA font ${montant(ht + tva)} TTC, pas ${montant(ttc)}.`, 400)
  }
  const refus = refusPlafondsAvoir(origine, avoirsExistants, lignes)
  if (refus) throw new ErreurCommerciale(refus)

  const facture = ventilationParTaux(origine)
  const dejaEmis = ventilationParTaux(avoirsExistants)
  const retenues = lignes.map((l) => ({ ...l }))
  for (const [cle, n] of ventilationParTaux(lignes)) {
    const duTaux = retenues.filter((l) => cleTaux(l.tauxTVA) === cle)
    const deja = dejaEmis.get(cle)
    const f = facture.get(cle)
    // Facture ancienne sans ligne : aucun reste à quoi se tenir.
    const reste = f && { ht: f.ht - (deja?.ht ?? 0), ttc: f.ttc - (deja?.ttc ?? 0) }
    const fausse = duTaux.find((l) => !tvaAuTaux(l))
    if (fausse && !(reste && n.ht === htAvoir(n.ttc, n.taux, reste)))
      throw new ErreurCommerciale(`${nommer(fausse)} : ${montant(versCentimes(fausse.montantTVA))} de TVA pour ${montant(versCentimes(fausse.montantHT))} HT ne correspond pas au taux de ${String(fausse.tauxTVA).replace('.', ',')} %.`, 400)
    let ecart = reste ? htDansLeReste(n.ht, n.ttc, reste) - n.ht : 0
    for (const l of duTaux.sort((a, b) => b.montantTTC - a.montantTTC)) {
      const [ht, ttc] = [versCentimes(l.montantHT), versCentimes(l.montantTTC)]
      const retenu = Math.min(Math.max(ht + ecart, 0), ttc)
      ecart -= retenu - ht
      if (retenu !== ht) l.prixUnitaire = retenu / 100 / l.quantite
      l.montantHT = retenu / 100
      l.montantTVA = (ttc - retenu) / 100
      l.montantTTC = ttc / 100
    }
  }
  return retenues
}
