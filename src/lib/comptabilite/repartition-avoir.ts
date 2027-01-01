import { repartirAuProrata } from './categorie-fec'

/**
 * Part d'un avoir saisi par taux revenant à chaque ligne de sa facture
 * d'origine (revue du 2026-12-19). Un avoir ne porte jamais de lien de stock
 * (la route le refuse) : il suit sa facture d'origine. Pour chaque taux de
 * l'avoir, son TTC se répartit au prorata du TTC des lignes d'origine à ce
 * taux, lignes libres comprises, au centime (`repartirAuProrata`). Même
 * pondération que le FEC (`lignesFacturePourFec`) : un avoir total retrouve
 * chaque ligne, un taux porté par une seule ligne lui revient.
 *
 * Avoir ancien (avant le contrôle par taux du 2026-11-10) : taux absent de
 * l'origine, montant supérieur au TTC de ce taux ou avoir sans ligne, réparti
 * sur toute la facture d'origine. Le FEC classe alors ces lignes par leur
 * libellé : pour ces seuls avoirs anciens, comptes et cultures peuvent
 * différer.
 */

export interface MontantAuTaux { tauxTVA: number; montantTTC: number }

// Même clé que `plafonds-avoir.ts` : 5.5 et 5.500000001 sont le même taux.
const cleTaux = (taux: number) => (Math.round(Number(taux) * 1000) / 1000).toString()

export type AvoirAReparti = { totalTTC: number; lignes: ReadonlyArray<MontantAuTaux> }

/**
 * Part de l'avoir (euros, positive) de chaque ligne de `origine`, dans son
 * ordre. `precedents` : avoirs émis avant lui sur la même facture, du plus
 * ancien au plus récent. Chacun prend sa part de ce que les précédents ont
 * laissé : trois avoirs de 6,67 € qui soldent 10,01 € et 10,00 € les ramènent
 * à zéro, là où chaque part arrondie seule laissait un centime de chaque côté
 * (revue du 2026-12-27).
 */
export function repartirAvoirSurOrigine(
  avoir: AvoirAReparti,
  origine: ReadonlyArray<MontantAuTaux>,
  precedents: ReadonlyArray<AvoirAReparti> = [],
): number[] {
  const restes = origine.map((l) => Math.max(0, Number(l.montantTTC) || 0))
  for (const p of precedents) {
    repartirSurRestes(p, origine, restes).forEach((part, i) => { restes[i] = Math.max(0, Math.round((restes[i] - part) * 100) / 100) })
  }
  return repartirSurRestes(avoir, origine, restes)
}

/** Un avoir réparti sur ce que les précédents ont laissé à chaque ligne. */
export function repartirSurRestes(avoir: AvoirAReparti, origine: ReadonlyArray<MontantAuTaux>, restes: readonly number[]): number[] {
  const parts = origine.map(() => 0)
  // Facture déjà rendue en entier (avoirs anciens, sans contrôle) : ses montants d'origine servent encore de clé.
  const poids = restes.some((r) => r > 0) ? restes : origine.map((l) => Math.max(0, Number(l.montantTTC) || 0))
  const positives = origine.map((_, i) => i).filter((i) => poids[i] > 0)
  if (positives.length === 0) return parts
  const aRepartir = new Map<string | null, number>()
  if (avoir.lignes.length === 0) aRepartir.set(null, Number(avoir.totalTTC) || 0)
  for (const l of avoir.lignes) {
    const cle = cleTaux(l.tauxTVA)
    aRepartir.set(cle, (aRepartir.get(cle) ?? 0) + (Number(l.montantTTC) || 0))
  }
  for (const [cle, montant] of aRepartir) {
    if (!(montant > 0)) continue
    const memeTaux = cle === null ? positives : positives.filter((i) => cleTaux(origine[i].tauxTVA) === cle)
    const plafond = memeTaux.reduce((s, i) => s + poids[i], 0)
    const indices = memeTaux.length > 0 && montant <= plafond + 0.005 ? memeTaux : positives
    repartirAuProrata(montant, indices.map((i) => poids[i]))
      .forEach((part, k) => { parts[indices[k]] = Math.round((parts[indices[k]] + part) * 100) / 100 })
  }
  return parts
}
