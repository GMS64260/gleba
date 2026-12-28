/**
 * Détail d'une vente qui regroupe plusieurs produits (`LigneVenteManuelle`) :
 * commande en ligne ou vente au marché. Ce qui est vendu garde l'atelier, le
 * compte et la culture du jour de la vente ; un changement du catalogue ne les
 * déplace plus (FB-D562BL, FB-UT1F3P, FB-XURSVP).
 *
 * La vente reste la seule recette. Ses lignes en portent les montants au
 * centime, de même signe qu'elle, et tous les lecteurs s'en servent : revenus
 * par atelier, Transactions, FEC, cultures et coûts de production. Une vente
 * sans détail se lit comme avant.
 */
import { arrondiCentimes, arrondiEuros } from './arrondi'
import { repartirAuProrata } from './categorie-fec'
import { compteVente } from './plan-comptable-agricole'
import { taxeComprise } from './ventilation-ttc'

/** Détail à joindre à une vente dont on lit l'atelier ou le compte, dans l'ordre de la pièce. */
export const LIGNES_DETAIL = {
  orderBy: { ordre: 'asc' },
  select: {
    ordre: true, libelle: true, atelier: true, categorie: true, recolteId: true, quantite: true, unite: true,
    tauxTVA: true, montantHT: true, montantTVA: true, montantTTC: true,
  },
} as const

export interface LigneDetail {
  ordre: number
  libelle: string
  /** Atelier d'où vient le produit (`ModuleCompta`). */
  atelier: string
  /** Clé de `COMPTES_VENTES`, comme la catégorie d'une vente. */
  categorie: string
  recolteId: number | null
  quantite: number
  unite: string
  tauxTVA: number
  montantHT: number
  montantTVA: number
  montantTTC: number
}

/** Montants d'une ligne en TTC, à la taxe déjà calculée pour la commande ou le ticket ; sans elle, `taxeComprise`. */
export function montantsDepuisTtc(ttcCentimes: number, tauxTVA: number, tvaCentimes?: number) {
  const tva = tvaCentimes ?? taxeComprise(ttcCentimes, Math.round(tauxTVA * 100))
  return { tauxTVA, montantHT: (ttcCentimes - tva) / 100, montantTVA: tva / 100, montantTTC: ttcCentimes / 100 }
}

/** HT et TVA d'une vente, refaits au centime par ses lignes. */
export function totauxDetail(lignes: readonly LigneDetail[]) {
  const somme = (champ: 'montantHT' | 'montantTVA') => lignes.reduce((s, l) => s + arrondiCentimes(l[champ]), 0) / 100
  return { montantHT: somme('montantHT'), montantTVA: somme('montantTVA') }
}

/** Montant en sens inverse, sans jamais écrire « -0 ». */
export const oppose = (n: number) => (n === 0 ? 0 : -n)

/** Les mêmes lignes en sens inverse : une annulation rend à chaque atelier, compte et culture ce que la vente leur avait donné. */
export function detailInverse(lignes: readonly LigneDetail[]): LigneDetail[] {
  return lignes.map((l) => ({
    ...l, quantite: oppose(l.quantite), montantHT: oppose(l.montantHT), montantTVA: oppose(l.montantTVA), montantTTC: oppose(l.montantTTC),
  }))
}

/**
 * Comptes de vente crédités par une écriture, de somme `ht`. Un détail qui ne
 * refait pas ce HT (franchise de TVA, ancienne vente arrondie sur son total) le
 * partage au prorata de son TTC.
 */
export function creditsParCompte(
  vente: { categorie: string; lignes?: ReadonlyArray<Pick<LigneDetail, 'categorie' | 'montantHT' | 'montantTTC'>> },
  ht: number,
): Array<{ num: string; lib: string; ht: number }> {
  if (ht === 0) return []
  const comptes = new Map<string, { num: string; lib: string; ht: number; ttc: number }>()
  for (const l of vente.lignes ?? []) {
    const { num, lib } = compteVente(l.categorie)
    const compte = comptes.get(num) ?? { num, lib, ht: 0, ttc: 0 }
    compte.ht += arrondiCentimes(l.montantHT)
    compte.ttc += Math.abs(arrondiCentimes(l.montantTTC))
    comptes.set(num, compte)
  }
  const detail = [...comptes.values()].filter((c) => c.ttc > 0)
  if (detail.length < 2) {
    const { num, lib } = detail[0] ?? compteVente(vente.categorie)
    return [{ num, lib, ht }]
  }
  // Réparti sans son signe : une annulation retrouve au centime les parts de sa vente.
  const signe = ht < 0 ? -1 : 1
  const parts = detail.reduce((s, c) => s + c.ht, 0) === arrondiCentimes(ht)
    ? detail.map((c) => c.ht / 100)
    : repartirAuProrata(Math.abs(arrondiEuros(ht)), detail.map((c) => c.ttc)).map((part) => signe * part)
  return detail.flatMap(({ num, lib }, i) => (parts[i] === 0 ? [] : [{ num, lib, ht: parts[i] }]))
}
