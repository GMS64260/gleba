import type { Prisma, PrismaClient } from '@prisma/client'
import { dateIsoFacture } from '@/lib/facture-regles'
import { arrondiEuros } from './arrondi'
import type { AvoirEmis } from './avoirs-precedents.server'
import { repartirAuProrata } from './categorie-fec'
import { repartirSurRestes } from './repartition-avoir'

/** Ligne de la facture d'origine d'un avoir. */
export interface LigneVendue { articleStockType: string | null; articleStockId: string | null; tauxTVA: number; quantite: number; montantTTC: number }

/** Marchandise d'un bon facturé (ou de toute la facture) revenue au stock. `montant` : TTC de la ligne du bon. */
export interface RetourMarchandise { jour: string; articles: { cle: string; quantite: number; ligne: { quantite: number; montantTTC: number } | null }[] }

const cleArticle = (type: string | null, id: string | null) => `${type}:${id}`
const somme = (montants: readonly number[]) => montants.reduce((s, m) => s + m, 0)

/** Retours physiques enregistrés sur ces factures, du plus ancien au plus récent : un bon se reprend en une fois. */
export async function chargerRetoursFactures(
  db: Pick<Prisma.TransactionClient | PrismaClient, 'mouvementStockCommercial'>,
  userId: string,
  factureIds: readonly number[],
): Promise<Map<number, RetourMarchandise[]>> {
  const parFacture = new Map<number, RetourMarchandise[]>()
  if (!factureIds.length) return parFacture
  const mouvements = await db.mouvementStockCommercial.findMany({
    where: { userId, factureId: { in: [...new Set(factureIds)] }, origineRetourId: { not: null }, quantite: { lt: 0 } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      factureId: true, documentId: true, date: true, quantite: true, articleStockType: true, articleStockId: true,
      ligneDocument: { select: { quantite: true, montantTTC: true } }, ligneFacture: { select: { quantite: true, montantTTC: true } },
    },
  })
  const parBon = new Map<string, RetourMarchandise>()
  for (const m of mouvements) {
    const bon = `${m.factureId}:${m.documentId}`
    let retour = parBon.get(bon)
    if (!retour) {
      retour = { jour: dateIsoFacture(m.date), articles: [] }
      parBon.set(bon, retour)
      parFacture.set(m.factureId!, [...(parFacture.get(m.factureId!) ?? []), retour])
    }
    retour.articles.push({ cle: cleArticle(m.articleStockType, m.articleStockId), quantite: -m.quantite, ligne: m.ligneDocument ?? m.ligneFacture })
  }
  return parFacture
}

/**
 * Ce que chaque avoir d'une facture retire à ses lignes : montant, et quantité
 * si la marchandise est revenue. Deux bons sur une facture, le premier rendu et
 * crédité de ses 2,14 € : ses 0,875 kg comptaient encore vendus, et le kilo
 * tombait à 1,96 € au lieu de 3,48 € (fiche du 2027-01-01). Sans retour
 * enregistré, un avoir partiel reste une remise : les quantités ne bougent pas.
 * L'avoir qui achève de rendre la facture annule la vente, retour noté ou non.
 *
 * Sans retour, les montants suivent `repartirAvoirSurOrigine`, comme les comptes.
 * Avec un retour, la part de chaque taux va d'abord à la marchandise rendue : au
 * prorata, la culture du bon repris gardait un revenu sans quantité, aux dépens de
 * celle du bon gardé. Les comptes, eux, restent au prorata : l'avoir n'y nomme rien.
 */
export function partagerAvoirs(
  avoirs: readonly AvoirEmis[],
  origine: readonly LigneVendue[],
  retours: readonly RetourMarchandise[],
): Map<number, { montants: number[]; quantites: number[] }> {
  const resultat = new Map<number, { montants: number[]; quantites: number[] }>()
  const credites = attribuerRetours(avoirs, situerRetours(origine, retours))
  const restes = origine.map((l) => Math.max(0, Number(l.montantTTC) || 0))
  const vendues = origine.map((l) => l.quantite)
  const total = somme(origine.map((l) => l.montantTTC))
  let cumul = 0
  avoirs.forEach((avoir, rang) => {
    cumul += Number(avoir.totalTTC) || 0
    const valeurs = origine.map(() => 0)
    const rendues = origine.map(() => 0)
    for (const l of credites[rang].flatMap((r) => r.lignes)) { valeurs[l.index] += l.valeur; rendues[l.index] += l.quantite }
    const montants = viserRetours(repartirSurRestes(avoir, origine, restes), origine, restes, valeurs)
    montants.forEach((part, i) => { restes[i] = Math.max(0, arrondiEuros(restes[i] - part)) })
    const annulee = cumul >= total - 0.005
    const quantites = vendues.map((q, i) => (annulee ? q : Math.min(q, rendues[i])))
    quantites.forEach((q, i) => { vendues[i] -= q })
    resultat.set(avoir.id, { montants, quantites })
  })
  return resultat
}

interface RetourSitue { jour: string; valeur: number; lignes: { index: number; quantite: number; valeur: number }[] }

/**
 * Retours que crédite chaque avoir. Un avoir ne nomme pas le bon repris : c'est
 * celui de même montant ; à défaut, ceux, déjà revenus, que son montant couvre,
 * puis celui dont il rend au moins la moitié du prix (reprise avec décote). En
 * dessous, c'est une remise. Revenue après son avoir, la marchandise lui revient
 * s'il en a la valeur. Une remise faite plus tard ne change donc pas ce qu'un
 * avoir de l'année d'avant avait rendu.
 */
function attribuerRetours(avoirs: readonly AvoirEmis[], retours: readonly RetourSitue[]): RetourSitue[][] {
  const pris = avoirs.map((): RetourSitue[] => [])
  const libres = avoirs.map((a) => Number(a.totalTTC) || 0)
  const egal = (rang: number, r: RetourSitue) => Math.abs(r.valeur - libres[rang]) < 0.005
  const couvre = (rang: number, r: RetourSitue) => r.valeur <= libres[rang] + 0.005
  let attente: RetourSitue[] = []
  const prendre = (rang: number, r: RetourSitue) => {
    pris[rang].push(r)
    libres[rang] = Math.max(0, arrondiEuros(libres[rang] - r.valeur))
    attente = attente.filter((x) => x !== r)
  }
  const emis = (fin: number, r: RetourSitue, convient: typeof couvre) => avoirs.findIndex((_, rang) => rang < fin && convient(rang, r))
  let recus = 0
  avoirs.forEach((avoir, rang) => {
    for (; recus < retours.length && retours[recus].jour <= dateIsoFacture(avoir.date); recus++) {
      attente.push(retours[recus])
      const precedent = emis(rang, retours[recus], egal)
      if (precedent >= 0) prendre(precedent, retours[recus])
    }
    const exact = attente.find((r) => egal(rang, r))
    if (exact) return prendre(rang, exact)
    for (const r of attente) if (couvre(rang, r)) prendre(rang, r)
    for (const r of attente) if (libres[rang] > 0 && libres[rang] >= r.valeur / 2 && emis(rang, r, couvre) < 0) prendre(rang, r)
  })
  for (const r of [...attente, ...retours.slice(recus)]) {
    const exact = emis(avoirs.length, r, egal)
    const rang = exact >= 0 ? exact : emis(avoirs.length, r, couvre)
    if (rang >= 0) prendre(rang, r)
  }
  return pris
}

/** Ligne de facture de chaque article rendu, et son prix : deux bons du même lot ont chacun la leur. */
function situerRetours(origine: readonly LigneVendue[], retours: readonly RetourMarchandise[]): RetourSitue[] {
  const libres = origine.map((l) => l.quantite)
  const egales = (a: number, b: number) => Math.abs(a - b) < 1e-6
  return retours.map(({ jour, articles }) => {
    const lignes = articles.flatMap(({ cle, quantite, ligne }) => {
      const possibles = origine.flatMap((l, i) => (cleArticle(l.articleStockType, l.articleStockId) === cle && quantite > 0 && libres[i] >= quantite - 1e-6 ? [i] : []))
      const memeQuantite = possibles.filter((i) => egales(origine[i].quantite, ligne?.quantite ?? quantite))
      const index = memeQuantite.find((i) => ligne && Math.abs(origine[i].montantTTC - ligne.montantTTC) < 0.005) ?? memeQuantite[0] ?? possibles[0]
      if (index === undefined) return []
      libres[index] -= quantite
      return [{ index, quantite, valeur: (origine[index].montantTTC * quantite) / origine[index].quantite }]
    })
    // Arrondi au bon : douze œufs pris sur trois pontes font trois retours, et 5,00 €, pas 5,01 €.
    return { jour, lignes, valeur: arrondiEuros(somme(lignes.map((l) => l.valeur))) }
  }).filter((r) => r.lignes.length > 0)
}

/** Parts d'un avoir, ramenées d'abord vers les lignes rendues. La part de chaque taux ne change pas. */
function viserRetours(parts: number[], origine: readonly LigneVendue[], restes: readonly number[], valeurs: readonly number[]): number[] {
  const taux = (i: number) => Math.round(Number(origine[i].tauxTVA) * 1000)
  const indices = origine.map((_, i) => i)
  for (const t of new Set(indices.map(taux))) {
    const groupe = indices.filter((i) => taux(i) === t)
    const aPartager = arrondiEuros(somme(groupe.map((i) => parts[i])))
    const cibles = groupe.map((i) => Math.min(arrondiEuros(valeurs[i]), restes[i]))
    const autres = groupe.map((i, k) => Math.max(0, arrondiEuros(restes[i] - cibles[k])))
    const surplus = arrondiEuros(aPartager - somme(cibles))
    // Rien de rendu à ce taux, ou un avoir ancien qui dépasse ce qui restait : le prorata tel quel.
    if (!(aPartager > 0) || !(somme(cibles) > 0) || (surplus > 0 && !(somme(autres) > 0))) continue
    const nouvelles = surplus > 0 ? repartirAuProrata(surplus, autres).map((p, k) => arrondiEuros(p + cibles[k])) : repartirAuProrata(aPartager, cibles)
    groupe.forEach((i, k) => { parts[i] = nouvelles[k] })
  }
  return parts
}
