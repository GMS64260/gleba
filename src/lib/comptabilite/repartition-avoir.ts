import { repartirAuProrata } from './categorie-fec'

/**
 * Part d'un avoir saisi par taux revenant à chaque ligne de sa facture
 * d'origine (revue du 2026-12-19). Un avoir ne porte jamais de lien de stock
 * (la route le refuse) : il suit sa facture d'origine. Pour chaque taux de
 * l'avoir, son TTC se répartit au prorata du TTC des lignes d'origine à ce
 * taux, lignes libres comprises, au centime, la plus grosse part prenant le
 * reste. Même pondération que le FEC (`lignesFacturePourFec`) : un avoir
 * total retrouve chaque ligne, un taux porté par une seule ligne lui revient.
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

/** Part de l'avoir (euros, positive) de chaque ligne de `origine`, dans son ordre. */
export function repartirAvoirSurOrigine(
  avoir: { totalTTC: number; lignes: ReadonlyArray<MontantAuTaux> },
  origine: ReadonlyArray<MontantAuTaux>,
): number[] {
  const parts = origine.map(() => 0)
  const positives = origine.map((_, i) => i).filter((i) => Number(origine[i].montantTTC) > 0)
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
    const plafond = memeTaux.reduce((s, i) => s + Number(origine[i].montantTTC), 0)
    const indices = memeTaux.length > 0 && montant <= plafond + 0.005 ? memeTaux : positives
    repartirAuProrata(montant, indices.map((i) => Number(origine[i].montantTTC)))
      .forEach((part, k) => { parts[indices[k]] = Math.round((parts[indices[k]] + part) * 100) / 100 })
  }
  return parts
}
