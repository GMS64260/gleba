/**
 * Ventilation de la TVA d'une facture par taux, pour les formats structurés
 * (UBL, Factur-X/CII), PURE.
 *
 * La norme veut que le total de TVA (BT-110) soit la somme des montants par
 * taux (BT-117). Deux arrondis légitimes existent pour une facture :
 *  - par taux : la base de chaque taux est sommée, puis la TVA arrondie ;
 *  - par ligne : la TVA de chaque ligne est arrondie, puis sommée.
 * Ils diffèrent d'un centime dès que plusieurs lignes portent des fractions de
 * centime. L'export recalculait un troisième chiffre (somme globale, un seul
 * arrondi) : une facture juste, arrondie par ligne ou à deux taux, était
 * refusée (« le total TVA ne correspond pas aux lignes »), ou sortait avec des
 * montants par taux dont la somme n'était pas le total.
 *
 * La ventilation retenue est celle dont la somme égale le total enregistré de
 * la facture ; `null` si aucune des deux ne le retrouve.
 *
 * La TVA enregistrée des lignes (`vatAmount`) passe avant quand elle est
 * donnée : une vente saisie TTC porte la sienne par différence (FB-E1G6DS), un
 * avoir qui solde un taux le reste exact de sa facture, à quelques centimes du
 * taux (FB-X59O1W).
 */
import { arrondiCentimes } from "@/lib/comptabilite/arrondi"

export type LigneTva = { netAmount: number; vatRate: number; vatAmount?: number }
export type VentilationTva = { taux: number; base: number; tva: number }[]

// Arrondi décimal, pas binaire : 23 × 5,5 % vaut 1,265 et s'arrondit à 1,27
// comme à la création de la pièce. `Math.round(x * 100)` rendait 1,26 et la
// ventilation ne retrouvait plus le total enregistré (D341).
const centimes = arrondiCentimes
// Les pièces enregistrées avant D341 ont été arrondies en binaire : leur total
// reste retrouvé, sinon leur export serait refusé après coup.
const centimesBinaires = (valeur: number): number => Math.round(valeur * 100)

export function ventilerTvaParTaux(lignes: LigneTva[], totalTva: number): VentilationTva | null {
  type Cumul = { base: number; brut: number; parLigne: number; parLigneBinaire: number; enregistre: number }
  const parTaux = new Map<number, Cumul>()
  for (const ligne of lignes) {
    const cumul = parTaux.get(ligne.vatRate) ?? { base: 0, brut: 0, parLigne: 0, parLigneBinaire: 0, enregistre: 0 }
    const tva = (ligne.netAmount * ligne.vatRate) / 100
    cumul.base += ligne.netAmount
    cumul.brut += tva
    cumul.parLigne += centimes(tva)
    cumul.parLigneBinaire += centimesBinaires(tva)
    // Sans TVA donnée : NaN, égal à aucun total.
    cumul.enregistre += centimes(ligne.vatAmount ?? NaN)
    parTaux.set(ligne.vatRate, cumul)
  }
  const taux = [...parTaux.entries()].sort((a, b) => a[0] - b[0])
  const attendu = centimes(totalTva)
  const methodes: ((c: Cumul) => number)[] = [
    (c) => c.enregistre,
    (c) => centimes(c.brut),
    (c) => c.parLigne,
    (c) => centimesBinaires(c.brut),
    (c) => c.parLigneBinaire,
  ]
  for (const methode of methodes) {
    if (taux.reduce((somme, [, c]) => somme + methode(c), 0) !== attendu) continue
    return taux.map(([t, c]) => ({ taux: t, base: centimes(c.base) / 100, tva: methode(c) / 100 }))
  }
  return null
}
