/**
 * Catégorie du plan comptable (clé de `COMPTES_VENTES` / `COMPTES_ACHATS`)
 * d'une écriture d'élevage exportée au FEC.
 *
 * Les miroirs automatiques portent une catégorie d'AFFICHAGE (« achats »,
 * « lait », « animal_vivant ») absente du plan : `compteVente` / `compteAchat`
 * retombaient sur « autre », et l'achat d'un lot de poulettes sortait en
 * 658000 (charges diverses), la paie du lait et les cessions réservées en
 * 708000 (activités annexes). La source, elle, dit sans ambiguïté de quoi il
 * s'agit : on classe d'après elle, sans toucher à la catégorie stockée.
 */

import type { ReferenceArticleStock, TypeStockCommercial } from '@/lib/commercial/stock-types'
import { arrondiCentimes } from './arrondi'
import { COMPTES_VENTES } from './plan-comptable-agricole'

/** Type d'une `VenteProduit` → catégorie du plan. */
export function categorieFecVenteElevage(type: string | null | undefined): string {
  switch (type) {
    case 'oeufs': return 'oeufs'
    case 'viande': return 'viande'
    case 'animal_vivant': return 'animaux_vivants'
    case 'lait': return 'produits_transformes'
    case 'fromage': return 'produits_transformes'
    case 'miel':
    case 'cire':
    case 'propolis':
    case 'pollen':
    case 'gelee_royale':
    case 'autre_ruche':
      return 'produits_ruche'
    case 'autre':
    default: return 'autre'
  }
}

/** Miroir de vente (`VenteManuelle` automatique) : catégorie d'après sa source. */
export function categorieFecMiroirVente<C extends string | null | undefined>(
  sourceType: string | null | undefined,
  categorie: C,
): C | string {
  // Même compte que le lait vendu en direct (`categorieFecVenteElevage('lait')`).
  if (sourceType === 'paie_lait') return 'produits_transformes'
  // Une somme gardée après l'annulation n'est pas une vente d'animal.
  if (sourceType === 'reservation_elevage' && categorie !== 'indemnite') return 'animaux_vivants'
  return categorie
}

/** Miroir de dépense (`DepenseManuelle` automatique) : catégorie d'après sa source. */
export function categorieFecMiroirDepense<C extends string | null | undefined>(
  sourceType: string | null | undefined,
  categorie: C,
): C | string {
  if (sourceType === 'achat_animal' || sourceType === 'achat_animal_individuel') return 'animaux'
  return categorie
}

/** Qualité d'un lot de bois → catégorie du plan (701820 et sous-comptes). */
export function categorieFecBois(qualite: string | null | undefined): string {
  if (!qualite) return 'bois'
  if (qualite === "Bois d'œuvre") return 'bois_oeuvre'
  if (qualite === 'Bois de chauffage') return 'bois_chauffage'
  if (qualite === 'BRF' || qualite === 'Plaquette') return 'bois_brf'
  return 'bois'
}

/**
 * Ligne d'une facture née d'une vente (élevage, abattage, récolte du potager,
 * fruits ou bois du verger) : la facture ne porte alors qu'une ligne, dont le
 * libellé (« animal_vivant - Brebis 1234 », « Radis », « Élagage - Noyer 2 »)
 * ne se devine pas par mots-clés.
 *
 * Revue du 2026-12-19 : la même vente de radis sortait au compte 701100 sans
 * facture et au 708000 avec facture, « radis » n'étant pas dans la liste de
 * mots du classement par libellé. La source, quand elle est unique, donne la
 * catégorie que la vente aurait eue sans facture :
 *  - récolte du potager (`recoltesPotager` : nombre de récoltes qui portent
 *    cette facture ; elles n'ont pas de relation Prisma) → légumes ;
 *  - récolte d'arbre → fruits ;
 *  - production de bois → selon sa qualité.
 *
 * Consultée après le lien de stock de la ligne (`lignesFacturePourFec`).
 * `null` : facture sans source unique ; la ligne passe à l'origine d'un avoir,
 * puis à son libellé.
 *
 * Limite connue : annuler la vente d'une récolte facturée (avoir total puis
 * remise en stock) efface le lien de la récolte vers sa facture ; la facture
 * et son avoir, qui se compensent, retombent alors ensemble sur le classement
 * par libellé. Une trace d'origine portée par la ligne de facture lèverait
 * cette limite.
 */
export function categorieFecLigneFactureElevage(
  facture: {
    lignes: unknown[]
    ventesProduits?: Array<{ type: string | null }>
    abattages?: unknown[]
    recoltesArbres?: unknown[]
    productionsBois?: Array<{ qualiteBois: string | null }>
  },
  recoltesPotager = 0,
): string | null {
  if (facture.lignes.length !== 1) return null
  const ventes = facture.ventesProduits ?? []
  const abattages = facture.abattages ?? []
  const fruits = facture.recoltesArbres ?? []
  const bois = facture.productionsBois ?? []
  // Une seule source, tous types confondus : une facture mixte n'est jamais forcée.
  if (ventes.length + abattages.length + fruits.length + bois.length + recoltesPotager !== 1) return null
  if (ventes.length === 1) return categorieFecVenteElevage(ventes[0].type)
  if (abattages.length === 1) return 'viande'
  if (recoltesPotager === 1) return 'legumes'
  if (fruits.length === 1) return 'fruits'
  return categorieFecBois(bois[0].qualiteBois)
}

/**
 * Catégorie d'une ligne d'avoir, lue sur la facture d'origine.
 *
 * Les lignes d'un avoir ventilé par taux portent le motif de l'avoir
 * (« Retour de légumes et cagettes (TVA 20 %) ») : classées par leur libellé,
 * elles partaient toutes au compte des légumes. Une ligne d'avoir reprend la
 * catégorie des lignes d'origine au même taux quand elles s'accordent.
 * `null` quand ce taux couvre plusieurs comptes sur la facture d'origine ou
 * n'y figure pas. Le premier cas est réparti par `lignesFacturePourFec`.
 */
export function categorieFecLigneAvoir(
  tauxTVA: number,
  lignesOrigine: ReadonlyArray<{ tauxTVA: number; categorie: string }>,
): string | null {
  const categories = new Set(
    lignesOrigine.filter((l) => memeTaux(l.tauxTVA, tauxTVA)).map((l) => l.categorie),
  )
  return categories.size === 1 ? [...categories][0] : null
}

const memeTaux = (a: number, b: number) => Math.abs(a - b) < 0.005

/** Produit de la boutique désigné par une ligne `boutique`, relu à l'export. */
export interface ProduitBoutiqueFec {
  categorie: string | null
  recolteId: number | null
  stockLieType: string | null
  laitCruLitres: number | null
}

/** Ce que l'export relit, borné au compte, pour classer les lignes de ses factures. */
export interface ContexteCategorieFec {
  /** Nombre de récoltes du potager qui portent chaque facture (`Recolte.factureId`). */
  recoltesParFacture: ReadonlyMap<number, number>
  /** Qualité de chaque lot de bois lié, par `articleStockId`. */
  qualitesBois: ReadonlyMap<string, string | null>
  /** Produits de la boutique liés, par `articleStockId`. */
  produitsBoutique: ReadonlyMap<string, ProduitBoutiqueFec>
}

/**
 * Compte de chaque type de stock. La table est exhaustive : un nouveau type
 * ne compile pas sans son compte. Le bois dépend de la qualité de son lot, la
 * boutique de son produit ; les lots transformés (jus, confitures, conserves)
 * vont avec les fromages aux produits transformés.
 */
const CATEGORIE_PAR_TYPE_STOCK = {
  recolte: 'legumes',
  fruit: 'fruits',
  oeufs: 'oeufs',
  ruche: 'produits_ruche',
  fromage: 'produits_transformes',
  transforme: 'produits_transformes',
  bois: null,
  boutique: null,
} as const satisfies Record<TypeStockCommercial, string | null>

// Écarte les clés héritées (« constructor », « toString »), qui ne sont pas des comptes.
const possede = (objet: object, cle: string) => Object.prototype.hasOwnProperty.call(objet, cle)

/**
 * Compte de vente d'un produit de la boutique, le même pour la commande, le
 * ticket de caisse et la facture : lait cru déclaré, puis sa catégorie, sa
 * récolte, son stock relié. `null` : sa fiche ne dit rien. La reprise des
 * ventes passées (migration du 2026-12-25) suit la même règle en SQL.
 */
export function categorieProduitBoutique(produit: Partial<ProduitBoutiqueFec>): string | null {
  if ((produit.laitCruLitres ?? 0) > 0) return 'transformations'
  if (produit.categorie) return produit.categorie
  if (produit.recolteId != null) return 'legumes'
  return produit.stockLieType ? categorieFecLienStock({ articleStockType: produit.stockLieType }) : null
}

/**
 * Catégorie d'une ligne d'après son lien de stock (`articleStockType`,
 * `articleStockId`) ; `null` sans lien ou quand l'article lié ne dit rien
 * (produit de la boutique introuvable ou sans catégorie, sans récolte, sans
 * lait cru, sans stock relié).
 *
 * Revue du 2026-12-19 : un bon de livraison ou une facture saisie depuis les
 * stocks recopie ce lien sur chaque ligne, sans poser `Recolte.factureId`. Le
 * FEC classait ces lignes par les mots de leur libellé : des radis, un
 * pélardon ou un bleu partaient au 708000 (activité annexe).
 *
 * Produit de la boutique : `categorieProduitBoutique` ; une catégorie hors du
 * plan, « fleurs » par exemple, va au 708000 comme `compteVente`.
 *
 * La catégorie gardée à l'émission de la facture passe avant tout : la fiche
 * relue ici peut avoir changé depuis (`classementsAGarder`).
 */
export function categorieFecLienStock(
  ligne: ReferenceArticleStock & { categorieComptable?: string | null },
  articles: Partial<Pick<ContexteCategorieFec, 'qualitesBois' | 'produitsBoutique'>> = {},
): string | null {
  if (ligne.categorieComptable) return possede(COMPTES_VENTES, ligne.categorieComptable) ? ligne.categorieComptable : 'autre'
  const type = ligne.articleStockType
  if (!type || !possede(CATEGORIE_PAR_TYPE_STOCK, type)) return null
  const id = ligne.articleStockId ?? ''
  if (type === 'bois') return categorieFecBois(articles.qualitesBois?.get(id))
  if (type === 'boutique') {
    const categorie = categorieProduitBoutique(articles.produitsBoutique?.get(id) ?? {})
    return categorie === null || possede(COMPTES_VENTES, categorie) ? categorie : 'autre'
  }
  return CATEGORIE_PAR_TYPE_STOCK[type as TypeStockCommercial]
}

/**
 * Dernier recours d'une ligne libre, sans lien de stock ni vente portée : les
 * mots de son libellé. Revue du 2026-12-19 : « pomme(s) de terre » est testé
 * avant le « pomme » des fruits (il partait au 701200), « laitue » avant le
 * « lait » des produits transformés, et « bois » ou « stère » doivent être
 * des mots entiers (« boisson », « mystère » partaient au bois).
 */
export function categorieFecLibelle(description: string | null | undefined): string {
  const d = (description || '').toLowerCase()
  if (/légume|legume|pommes?[\s-]+de[\s-]+terre|carotte|tomate|courge|salade|laitue|poireau|chou|haricot|épinard/.test(d)) return 'legumes'
  if (/fruit|pomme|poire|abricot|cerise|prune|fraise|raisin|figue/.test(d)) return 'fruits'
  if (/œuf|oeuf/.test(d)) return 'oeufs'
  if (/viande|poulet|porc|agneau|veau|bœuf|boeuf|lapin/.test(d)) return 'viande'
  if (/miel|cire|propolis|pollen|gelée royale|gelee[_ ]royale|autre_ruche|produit de la ruche/.test(d)) return 'produits_ruche'
  if (/\bbois\b|\bst[eè]res?\b/.test(d)) return 'bois'
  if (/lait|fromage|tomme|crottin|brique/.test(d)) return 'produits_transformes'
  if (/service|prestation|main-d'?œuvre|main d'?oeuvre|formation|conseil/.test(d)) return 'service'
  return 'autre'
}

/** Ligne de facture telle que l'export la lit. */
export interface LigneFactureFec extends ReferenceArticleStock {
  /** Gardée à l'émission ; absente des factures antérieures. */
  categorieComptable?: string | null
  description: string
  montantHT: number
  montantTVA: number
  tauxTVA: number
}

/** Ligne prête pour `genererFec`. */
export interface LigneFecClassee {
  description: string
  categorie: string
  montantHT: number
  montantTVA: number
  tauxTVA: number
}

type FactureFec = Parameters<typeof categorieFecLigneFactureElevage>[0] & { id: number; lignes: ReadonlyArray<LigneFactureFec> }

/**
 * Lignes d'une facture classées pour le FEC, du plus sûr au moins sûr :
 *  1. le lien de stock de la ligne ;
 *  2. la vente unique portée par la facture (`categorieFecLigneFactureElevage`) ;
 *  3. pour un avoir (`origine` : lignes classées de la facture corrigée), les
 *     lignes d'origine au même taux de TVA ;
 *  4. les mots du libellé.
 *
 * Avoir dont le taux couvre plusieurs comptes sur la facture d'origine (des
 * radis et un fromage à 5,5 %) : ses lignes de ce taux sont réparties entre
 * ces comptes au prorata du TTC d'origine (même règle que les revenus par
 * culture, `repartition-avoir.ts`), au centime. Un avoir qui reprend tout le
 * HT et toute la TVA d'un taux rend à chaque compte ses montants d'origine
 * (FB-6D87VD), et une réduction ne part pas seule au 708000 quand la vente
 * sort en 701. Les montants et la TVA de la pièce ne changent pas. Plusieurs
 * avoirs : chacun prend sa part de ce que les précédents ont laissé, et celui
 * qui solde le taux rend à chaque compte exactement son reste.
 */
export function lignesFacturePourFec(
  facture: FactureFec,
  contexte: ContexteCategorieFec,
  origine?: ReadonlyArray<LigneFecClassee>,
  /** Avoirs émis avant celui-ci sur la même facture (`chargerAvoirsPrecedents`). */
  precedents: ReadonlyArray<{ lignes: ReadonlyArray<{ tauxTVA: number; montantHT: number; montantTVA: number }> }> = [],
): LigneFecClassee[] {
  const source = () => categorieFecLigneFactureElevage(facture, contexte.recoltesParFacture.get(facture.id) ?? 0)
  const classees: LigneFecClassee[] = []
  const enAttente: LigneFactureFec[] = []
  for (const l of facture.lignes) {
    const categorie = categorieFecLienStock(l, contexte) ?? source()
    if (categorie) classees.push(ligneClassee(l, categorie))
    else if (origine) enAttente.push(l)
    else classees.push(ligneClassee(l, categorieFecLibelle(l.description)))
  }
  const taux: number[] = []
  for (const l of enAttente) if (!taux.some((t) => memeTaux(t, l.tauxTVA))) taux.push(l.tauxTVA)
  for (const t of taux) {
    const groupe = enAttente.filter((l) => memeTaux(l.tauxTVA, t))
    const poids = new Map<string, number>()
    for (const o of origine ?? []) {
      const ttc = o.montantHT + (o.montantTVA || 0)
      if (memeTaux(o.tauxTVA, t) && ttc > 0) poids.set(o.categorie, (poids.get(o.categorie) ?? 0) + ttc)
    }
    const unique = categorieFecLigneAvoir(t, origine ?? [])
    if (unique || poids.size === 1) {
      const categorie = unique ?? [...poids.keys()][0]
      for (const l of groupe) classees.push(ligneClassee(l, categorie))
    } else if (poids.size === 0) {
      for (const l of groupe) classees.push(ligneClassee(l, categorieFecLibelle(l.description)))
    } else {
      const restes = new Map<string, { ht: number; tva: number }>()
      for (const o of origine ?? []) {
        if (!memeTaux(o.tauxTVA, t)) continue
        const r = restes.get(o.categorie) ?? { ht: 0, tva: 0 }
        restes.set(o.categorie, { ht: r.ht + arrondiCentimes(o.montantHT), tva: r.tva + arrondiCentimes(o.montantTVA || 0) })
      }
      for (const p of precedents) {
        const rendu = cumul(p.lignes.filter((l) => memeTaux(l.tauxTVA, t)))
        for (const [categorie, part] of partagerEntreComptes(rendu, restes, poids)) {
          const r = restes.get(categorie)!
          restes.set(categorie, { ht: r.ht - part.ht, tva: r.tva - part.tva })
        }
      }
      for (const [categorie, part] of partagerEntreComptes(cumul(groupe), restes, poids)) {
        if (part.ht || part.tva) classees.push({ description: groupe[0].description, categorie, montantHT: part.ht / 100, montantTVA: part.tva / 100, tauxTVA: groupe[0].tauxTVA })
      }
    }
  }
  return classees
}

/** Part de chaque compte dans un montant rendu, en centimes : son reste exact quand l'avoir solde le taux, sinon au prorata des restes. */
function partagerEntreComptes(rendu: { montantHT: number; montantTVA: number }, restes: ReadonlyMap<string, { ht: number; tva: number }>, origine: ReadonlyMap<string, number>) {
  const [ht, tva] = [arrondiCentimes(rendu.montantHT), arrondiCentimes(rendu.montantTVA)]
  const comptes = [...restes]
  if (comptes.reduce((s, [, r]) => s + r.ht, 0) === ht && comptes.reduce((s, [, r]) => s + r.tva, 0) === tva) return comptes
  const ouverts = [...origine.keys()].filter((c) => { const r = restes.get(c); return r && r.ht + r.tva > 0 })
  // Tout était déjà rendu (avoirs anciens, sans contrôle) : les montants d'origine servent de clé.
  const categories = ouverts.length ? ouverts : [...origine.keys()]
  const poids = categories.map((c) => { const r = restes.get(c)!; return ouverts.length ? (r.ht + r.tva) / 100 : origine.get(c)! })
  const parts = [repartirAuProrata(ht / 100, poids), repartirAuProrata(tva / 100, poids)]
  return categories.map((c, i) => [c, { ht: arrondiCentimes(parts[0][i]), tva: arrondiCentimes(parts[1][i]) }] as const)
}

/** HT et TVA cumulés, au centime exact. */
const cumul = (lignes: ReadonlyArray<{ montantHT: number; montantTVA: number }>) => ({
  montantHT: lignes.reduce((s, l) => s + arrondiCentimes(l.montantHT), 0) / 100,
  montantTVA: lignes.reduce((s, l) => s + arrondiCentimes(l.montantTVA || 0), 0) / 100,
})

function ligneClassee(l: LigneFactureFec, categorie: string): LigneFecClassee {
  return { description: l.description, categorie, montantHT: l.montantHT, montantTVA: l.montantTVA, tauxTVA: l.tauxTVA }
}

/**
 * Répartit `total` (montant au centime) selon `poids` (positifs), au plus fort
 * reste : chaque part prend ses centimes entiers, puis les centimes restants
 * vont aux plus grands restes, à égalité la plus grosse part d'abord, puis
 * l'ordre. La somme des parts reste `total` et aucune n'a le signe opposé
 * (FB-VSHR71).
 */
export function repartirAuProrata(total: number, poids: ReadonlyArray<number>): number[] {
  const somme = poids.reduce((s, p) => s + p, 0)
  if (!(somme > 0)) throw new Error('Répartition sans poids positif')
  const aRepartir = Math.abs(arrondiCentimes(total))
  const exactes = poids.map((p) => (aRepartir * p) / somme)
  // Un millionième de centime absorbe le bruit des décimaux binaires.
  const parts = exactes.map((e) => Math.floor(e + 1e-6))
  const reste = (i: number) => Math.round((exactes[i] - parts[i]) * 1e6)
  const manquants = aRepartir - parts.reduce((s, p) => s + p, 0)
  const ordre = poids.map((_, i) => i).sort((a, b) => reste(b) - reste(a) || poids[b] - poids[a] || a - b)
  for (const i of ordre.slice(0, manquants)) parts[i] += 1
  return parts.map((c) => (total < 0 ? -c : c) / 100 || 0)
}
