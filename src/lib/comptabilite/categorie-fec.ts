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
  if (sourceType === 'reservation_elevage') return 'animaux_vivants'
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
 * `null` : facture sans source unique, à classer par son libellé.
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
 * `null` quand ce taux couvre plusieurs comptes sur la facture d'origine (la
 * répartition serait une règle comptable à arrêter) ou n'y figure pas :
 * l'appelant garde alors le classement par libellé.
 */
export function categorieFecLigneAvoir(
  tauxTVA: number,
  lignesOrigine: ReadonlyArray<{ tauxTVA: number; categorie: string }>,
): string | null {
  const categories = new Set(
    lignesOrigine.filter((l) => Math.abs(l.tauxTVA - tauxTVA) < 0.005).map((l) => l.categorie),
  )
  return categories.size === 1 ? [...categories][0] : null
}
