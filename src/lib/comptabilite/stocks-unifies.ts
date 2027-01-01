import { prixFertilisant } from './valorisation-fertilisation'
import { prixFermeAliment } from '@/lib/elevage/cout-consommation'
import { filtreArbresVivants } from "@/lib/verger/arbres-vivants"
/**
 * Stocks unifiés multi-modules — source unique de vérité de l'écran
 * Comptabilité > Stocks (les 11 catégories : graines, plants, fertilisants,
 * récoltes en stock, cultures en cours, aliments, animaux individuels, lots,
 * œufs, fromages en cave, produits de la ruche, arbres, fruits et bois).
 *
 * Extrait de GET /api/comptabilite/stocks (lot assistant 2026-08-11) pour être
 * partagé avec l'outil assistant `get_stocks_valorises` : le « stock actuel »
 * cité par l'assistant doit couvrir les mêmes items que l'écran (35 = 35),
 * jamais un sous-ensemble.
 */

import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { chargerCaveEnStock } from '@/lib/elevage/stock-cave'
import { arrondiEuros } from './arrondi'
import prisma from '@/lib/prisma'
import { disponibleCommercial, quantiteBois } from '@/lib/commercial/stock-types'
import { concilierRecoltes } from './conciliation-recoltes'
import { atelierProduitBoutique } from './ventes-en-ligne'
import { libelleTypeBois } from '@/lib/verger/production-bois'
import { calculerStockOeufs, chargerIdsRecoltesHorsStock, OEUFS_PAR_UNITE } from '@/lib/stocks-helpers'
import { arrondiQuantiteStock, computeStocksTotaux, moyennePrix } from '@/lib/stocks/agregation'
import {
  chargerOccupantsPlanches,
  chargerRealisesParCulture,
  dateDuReste,
  resteARecolter,
  surfacePrevisionCulture,
} from '@/lib/recolte/prevision-culture'
import { chargerSurchargesRendement, rendementEffectif } from '@/lib/recolte/rendement-effectif'
import {
  libelleUniteQuantite,
  projectionRecolte,
  type UniteQuantite,
} from '@/lib/recolte/projection'
import { partKg, formatQuantiteParUnite } from '@/lib/recolte/quantites'
import { prixReferenceKg, PRIX_REF_OEUF_UNITAIRE } from '@/lib/stocks/prix-reference'
import { valeurStockGraines } from '@/lib/semences/cout-semis'
import {
  chargerPrixVentesMoyens,
  libelleMethodesValorisation,
  uniteDuLot,
  valoriserLot,
  type ValorisationLot,
} from '@/lib/recolte/valorisation'
import {
  calculerStocksRuche,
  convertirQuantiteProduitRuche,
} from '@/lib/elevage/stock-ruche'
import {
  PRODUITS_RUCHE_LABELS,
  TYPES_VENTE_PRODUITS_RUCHE,
  type ProduitRuche,
  type UniteProduitRuche,
  typeVenteVersProduitRuche,
} from '@/lib/elevage/produits-ruche'
import { TYPES_ARBRE } from '@/lib/verger/types-arbre'
import { cibleDe, cleCible, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import { LOT_EN_PLACE } from '@/lib/verger/lot-clos'
import { chargerCheptelEnStock } from '@/lib/elevage/stock-cheptel'
import { accorderGraines, estSousSeuil } from '@/lib/stocks/affichage-stock-variete'

export interface StockUnifieItem {
  id: string
  module: string
  categorie: string
  nom: string
  stock: number
  unite: string
  stockMin: number | null
  alerteBas: boolean
  valeur: number | null
  /**
   * Méthode de la valeur, en quelques mots (« au prix de vente moyen
   * (90 jours) »), quand l'écran doit la dire. Récoltes en stock et cultures
   * en cours : `src/lib/recolte/valorisation.ts`, la même règle que Récoltes.
   */
  valeurMethode?: string | null
}

/**
 * Aliment ou engrais en stock, au prix qui valorise déjà ce qui en est
 * consommé ou épandu (`prixDuJourAliment`, `prixFertilisant`) : coût unitaire
 * de la ferme, sinon son ancien prix, sinon le catalogue. La méthode se dit ;
 * un prix de zéro est connu, un prix absent laisse la valeur vide (revue du
 * 2026-12-27). Un stock passé sous zéro (plus consommé que saisi) ne vaut rien :
 * il retirait de l'argent aux autres.
 */
function valeurIntrant(quantite: number | null, prixFerme: number | null, catalogue: number | null | undefined): { valeur: number | null; valeurMethode: string | null } {
  if ((quantite ?? 0) < 0) return { valeur: 0, valeurMethode: 'stock à initialiser : il a été consommé plus que saisi' }
  const prix = prixFerme ?? catalogue ?? null
  if (prix === null) return { valeur: null, valeurMethode: 'sans prix d’achat' }
  return { valeur: arrondiEuros((quantite ?? 0) * prix), valeurMethode: prixFerme !== null ? 'coût unitaire de la ferme' : 'prix du catalogue' }
}

export async function computeStocksUnifies(userId: string, maintenant: Date = new Date()) {

  // Récupérer tous les stocks (per-user via UserStock*)
  const [
    // Potager (per-user)
    userVarietes,
    userFertilisants,
    // Potager recoltes en stock
    recoltesEnStock,
    // BUG #8 — Potager cultures en cours (stock vivant en germination)
    culturesActives,
    // Élevage (per-user)
    userAliments,
    cheptel,
    // Élevage oeufs
    stockOeufs,
    // Produits de la ruche : récoltes moins sorties
    productionsRuche,
    // Verger
    arbresActifs,
    lotsArbres,
    fruitsEnStock,
    boisEnStock,
  ] = await Promise.all([
    // Variétés avec stock per-user
    prisma.userStockVariete.findMany({
      where: {
        userId,
        OR: [
          { stockGraines: { gt: 0 } },
          { stockNbGraines: { gt: 0 } },
          { stockNbGraines: { not: null }, stockMinNbGraines: { gt: 0 } },
          { stockPlants: { gt: 0 } },
        ],
      },
      include: {
        variete: {
          include: { espece: true },
        },
      },
      orderBy: { varieteId: 'asc' },
    }),

    // Fertilisants avec stock per-user
    prisma.userStockFertilisant.findMany({
      where: {
        userId,
        stock: { gt: 0 },
      },
      include: {
        fertilisant: true,
      },
      orderBy: { fertilisant: { nom: 'asc' } },
    }),

    // Récoltes potager en stock : les lots du stock de l'espèce (même règle
    // boutique que lui, `chargerIdsRecoltesHorsStock`), à leur reste.
    chargerIdsRecoltesHorsStock(userId).then((horsStock) => prisma.recolte.findMany({
      where: { userId, statut: 'en_stock', ...(horsStock.length > 0 && { id: { notIn: horsStock } }) },
      include: {
        // userId + uniteRendement : la règle de valorisation distingue la
        // fiche d'une espèce personnelle (dans son unité) du catalogue (€/kg).
        espece: { select: { id: true, nom: true, prixKg: true, userId: true, uniteRendement: true } },
      },
    })),

    // BUG #8 (QA Camille 2026-05-15) — Cultures Maraîchage actives non
    // encore récoltées : on les remonte comme « stock en cours » pour
    // que la card Maraîchage ne soit pas vide tant qu'aucune Recolte
    // n'a été saisie. La QA attend que 12 planches / 19 cultures soient
    // visibles côté Stocks ; sinon le compteur M = 0 alors qu'il y a
    // de l'activité.
    // Définition partagée avec Dev 2 (#2 Dashboard Maraîchage) :
    // « culture active » = terminee=null + (semisFait OR plantationFaite)
    // + recolteFaite=false. Avec ce filtre on évite les cultures
    // déjà clôturées et celles qui n'ont pas démarré.
    // Revue du 2026-12-19 : la première pesée pose `recolteFaite`. Une récolte
    // commencée reste lue tant que sa fenêtre est ouverte, pour ce qu'il RESTE
    // à récolter (`dateDuReste` juge au jour ; deux jours de marge ici). Une
    // pesée suffit à prouver la culture : elle ne coche ni semis ni plantation.
    prisma.culture.findMany({
      where: {
        userId,
        terminee: null,
        OR: [
          { recolteFaite: false, OR: [{ semisFait: true }, { plantationFaite: true }] },
          { recolteFaite: true, finRecolte: { gte: new Date(maintenant.getTime() - 48 * 3600 * 1000) } },
        ],
      },
      select: {
        id: true,
        plancheId: true,
        quantite: true,
        longueur: true,
        annee: true,
        dateSemis: true,
        datePlantation: true,
        dateRecolte: true,
        finRecolte: true,
        terminee: true,
        recolteFaite: true,
        espece: { select: { id: true, nom: true, rendement: true, uniteRendement: true, prixKg: true, userId: true, vivace: true } },
        variete: { select: { id: true } },
        planche: { select: { surface: true, largeur: true, longueur: true, nom: true } },
      },
    }),

    // Aliments avec stock per-user
    prisma.userStockAliment.findMany({
      where: {
        userId,
        // Un aliment épuisé qui porte un seuil reste listé : c'est là que son
        // alerte de stock bas est la plus utile.
        OR: [{ stock: { gt: 0 } }, { stockMin: { gt: 0 } }],
      },
      include: {
        aliment: true,
      },
      orderBy: { aliment: { nom: 'asc' } },
    }),

    // Animaux hors lot actif et lots actifs à leur effectif reconstitué, le
    // même que celui d'Élevage > Lots (QA cmvgdo90z, `stock-cheptel.ts`).
    chargerCheptelEnStock(userId),

    // Stock œufs calculé
    calculerStockOeufs(userId),

    prisma.productionRuche.findMany({
      // Une récolte datée après aujourd'hui n'est pas en stock, comme une ponte
      // future et comme le catalogue commercial (`finJourLivraison`).
      where: { userId, date: { lte: finJourLivraison(new Date()) } },
      select: {
        produit: true,
        unite: true,
        quantite: true,
        mouvementsStock: { select: { quantite: true } },
      },
    }),

    // Arbres actifs
    prisma.arbre.groupBy({
      by: ['type'],
      where: filtreArbresVivants(userId),
      _count: true,
    }),
    // Arbres identiques suivis en une ligne : un effectif, sans type.
    prisma.lotArbres.findMany({ where: { userId, ...LOT_EN_PLACE }, select: { effectif: true } }),

    // Fruits en stock (recoltes arbres)
    prisma.recolteArbre.findMany({
      // FB-EFZIYD : un lot daté après aujourd'hui n'est pas encore disponible.
      where: { userId, statut: 'en_stock', date: { lte: finJourLivraison(maintenant) } },
      include: {
        arbre: { select: { id: true, nom: true, type: true, espece: true } },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
    }),

    // Bois en stock
    prisma.productionBois.findMany({
      where: { userId, statut: 'en_stock' },
      include: {
        arbre: { select: { id: true, nom: true } },
        lotArbres: { select: { nom: true } },
      },
    }),
  ])

  // BUG #7 — Prix moyens récents (90 j) pour valoriser les stocks qui
  // n'ont pas de prix saisi (récoltes vendues, œufs, fruits). Sans ça,
  // la card « Valeur estimée » restait à 0 dès qu'un utilisateur n'avait
  // pas pris la peine de remplir le prix unitaire sur chaque saisie.
  const ilYAQuatreVingtDixJours = new Date(Date.now() - 90 * 24 * 3600 * 1000)
  const [prixVentesRecoltes, ventesFruits, ventesOeufs, ventesRuche] = await Promise.all([
    // Ticket cmvnvaal2 — prix de vente moyen par (espèce, UNITÉ), pondéré par
    // les quantités : la règle unique de `valorisation.ts`, lue aussi par
    // Récoltes > Stock. L'ancienne moyenne mêlait tiges et kilos.
    chargerPrixVentesMoyens(prisma, userId),
    prisma.recolteArbre.findMany({
      where: { userId, statut: 'vendu', dateVente: { gte: ilYAQuatreVingtDixJours }, prixKg: { not: null, gt: 0 } },
      select: { arbreId: true, lotArbresId: true, prixKg: true },
    }),
    prisma.venteProduit.findMany({
      where: { userId, type: 'oeufs', date: { gte: ilYAQuatreVingtDixJours }, annule: false },
      select: { quantite: true, unite: true, prixUnitaire: true },
    }),
    prisma.venteProduit.findMany({
      where: {
        userId,
        type: { in: [...TYPES_VENTE_PRODUITS_RUCHE] },
        date: { gte: ilYAQuatreVingtDixJours },
        annule: false,
        prixUnitaire: { gt: 0 },
      },
      select: { type: true, unite: true, prixUnitaire: true },
    }),
  ])

  // Map arbre ou lot d'arbres → prix moyen €/kg
  const prixParArbre = new Map<string, number[]>()
  for (const v of ventesFruits) {
    if (!v.prixKg) continue
    const list = prixParArbre.get(cleCible(v)) ?? []
    list.push(v.prixKg)
    prixParArbre.set(cleCible(v), list)
  }
  // QA 2026-05-15 — Bug #12 : fallback barème de référence si pas
  // de vente observée (cf lib/stocks/prix-reference.ts). Sans ça,
  // la démo affichait "2 268 œufs · 0 €".
  // QA cmsjioqg — le prix unitaire d'une vente est libellé PAR UNITÉ DE
  // VENTE (douzaine, boîte de 6, plaque de 30…), pas par œuf. Ne diviser que
  // pour la douzaine surévaluait le stock : une boîte à 3,20 € était comptée
  // 3,20 €/œuf, et une saisie aberrante (86,40 € « l'unité ») portait la
  // moyenne à 24 €/œuf → 7 659 œufs valorisés 183 816 €. On ramène chaque
  // prix au prix/œuf selon l'unité (constante partagée avec le décompte de
  // stock), et on écarte les valeurs implausibles (data-entry) avant la
  // moyenne.
  const PRIX_OEUF_MAX_PLAUSIBLE = PRIX_REF_OEUF_UNITAIRE * 10 // 4,50 €/œuf : au-delà = erreur de saisie
  const prixOeufUnit =
    moyennePrix(
      ventesOeufs
        .map((v) => {
          const parUnite = OEUFS_PAR_UNITE[(v.unite || '').trim().toLowerCase()] ?? 1
          return v.prixUnitaire / parUnite
        })
        .filter((prixParOeuf) => prixParOeuf > 0 && prixParOeuf <= PRIX_OEUF_MAX_PLAUSIBLE)
    ) ?? PRIX_REF_OEUF_UNITAIRE

  const stocksRuche = calculerStocksRuche(productionsRuche)
  const prixRucheParProduit = new Map<ProduitRuche, number[]>()
  for (const vente of ventesRuche) {
    const produit = typeVenteVersProduitRuche(vente.type)
    const stock = produit ? stocksRuche.find((item) => item.produit === produit) : null
    if (!produit || !stock || (vente.unite !== 'kg' && vente.unite !== 'g')) continue
    const quantiteDansUniteStock = convertirQuantiteProduitRuche(
      1,
      vente.unite as UniteProduitRuche,
      stock.unite,
    )
    if (quantiteDansUniteStock <= 0) continue
    const prix = vente.prixUnitaire / quantiteDansUniteStock
    const prixExistants = prixRucheParProduit.get(produit) ?? []
    prixExistants.push(prix)
    prixRucheParProduit.set(produit, prixExistants)
  }

  // Récupérer les noms des especes animales
  const especeAnimaleIds = cheptel.individuels.map(a => a.especeAnimaleId)
  const especesAnimales = await prisma.especeAnimale.findMany({
    where: { id: { in: especeAnimaleIds } },
    select: { id: true, nom: true },
  })
  const especeAnimaleMap = new Map(especesAnimales.map(e => [e.id, e.nom]))

  // Transformer en format unifié
  const stocks: StockUnifieItem[] = []

  // === POTAGER ===

  // Variétés -> stocks graines (per-user)
  userVarietes.forEach(uv => {
    // Le prix se lit dans son unité, comme dans les coûts de production (FB-X7RLIX).
    const valeurs = valeurStockGraines({ grammes: uv.stockGraines, nombre: uv.stockNbGraines }, uv.variete)
    if (uv.stockGraines && uv.stockGraines > 0) {
      stocks.push({
        id: `variete-graines-${uv.varieteId}`,
        module: 'potager',
        categorie: 'Graines',
        nom: `${uv.variete.nom ?? uv.variete.id} (${uv.variete.espece.nom ?? uv.variete.espece.id})`,
        stock: uv.stockGraines,
        unite: 'g',
        stockMin: 100,
        alerteBas: uv.stockGraines < 100,
        valeur: valeurs.poids.valeur,
        valeurMethode: valeurs.poids.methode,
      })
    }
    // Graines comptées à l'unité : le seuil est celui que la personne a choisi.
    // Épuisée, la variété reste listée tant qu'un seuil la surveille.
    const seuilGraines = uv.stockMinNbGraines || null
    if (uv.stockNbGraines !== null && (uv.stockNbGraines > 0 || seuilGraines !== null)) {
      stocks.push({
        id: `variete-nbgraines-${uv.varieteId}`,
        module: 'potager',
        categorie: 'Graines',
        nom: `${uv.variete.nom ?? uv.variete.id} (${uv.variete.espece.nom ?? uv.variete.espece.id})`,
        stock: uv.stockNbGraines,
        unite: accorderGraines(uv.stockNbGraines),
        stockMin: seuilGraines,
        alerteBas: estSousSeuil(uv.stockNbGraines, seuilGraines),
        valeur: valeurs.nombre.valeur,
        valeurMethode: valeurs.nombre.methode,
      })
    }
    if (uv.stockPlants && uv.stockPlants > 0) {
      stocks.push({
        id: `variete-plants-${uv.varieteId}`,
        module: 'potager',
        categorie: 'Plants',
        nom: `${uv.variete.nom ?? uv.variete.id} (${uv.variete.espece.nom ?? uv.variete.espece.id})`,
        stock: uv.stockPlants,
        unite: 'plants',
        stockMin: 10,
        alerteBas: uv.stockPlants < 10,
        valeur: null,
      })
    }
  })

  // Fertilisants -> stocks (per-user)
  userFertilisants.forEach(uf => {
    stocks.push({
      id: `fertilisant-${uf.fertilisantId}`,
      module: 'potager',
      categorie: 'Fertilisants',
      nom: uf.fertilisant.nom,
      stock: uf.stock || 0,
      unite: 'kg',
      stockMin: 10,
      alerteBas: (uf.stock || 0) < 10,
      ...valeurIntrant(uf.stock, prixFertilisant({ userStocks: [uf] }), uf.fertilisant?.prix),
    })
  })

  // Récoltes potager en stock (agrégées par espèce et par unité)
  // Une ligne par (espèce, UNITÉ) : la récolte fige son unité à la saisie
  // (kg, tige, pièce, botte), et 12 kg de carottes plus 360 tiges de dahlia ne
  // font pas 372 de quoi que ce soit. L'ancien cumul « totalKg » affichait les
  // tiges en kilos.
  // Ticket cmvnvaal2 (2026-10-25) — la valeur de chaque lot vient de la règle
  // UNIQUE `valoriserLot` (lot, fiche d'une espèce personnelle dans son unité,
  // vente moyenne dans la même unité, catalogue et barème en kilos seulement),
  // celle de Récoltes > Stock : 21 tiges de dahlia valaient 630 € là-bas et
  // 30,87 € ici.
  const recoltesParEspeceUnite = new Map<string, {
    nom: string
    unite: UniteQuantite
    total: number
    valeur: number
    hasPrix: boolean
    valorisations: ValorisationLot[]
  }>()
  recoltesEnStock.forEach(r => {
    const quantite = disponibleCommercial(r)
    if (quantite <= 0) return
    const unite = uniteDuLot(r.unite)
    const key = `${r.especeId}::${unite}`
    const existing = recoltesParEspeceUnite.get(key)
    const valorisation = valoriserLot(
      { acteurId: userId, especeId: r.especeId, unite, quantite, prixLot: r.prixKg, espece: r.espece },
      prixVentesRecoltes,
    )
    const val = valorisation.valeur ?? 0
    const aUnPrix = valorisation.source !== 'aucune'
    if (existing) {
      existing.total += quantite
      existing.valeur += val
      existing.hasPrix = existing.hasPrix || aUnPrix
      existing.valorisations.push(valorisation)
    } else {
      recoltesParEspeceUnite.set(key, {
        nom: r.espece?.nom ?? r.espece?.id ?? r.especeId,
        unite,
        total: quantite,
        valeur: val,
        hasPrix: aUnPrix,
        valorisations: [valorisation],
      })
    }
  })
  recoltesParEspeceUnite.forEach((data, key) => {
    stocks.push({
      id: `recolte-potager-${key}`,
      module: 'potager',
      categorie: 'Récoltes en stock',
      nom: data.nom,
      stock: data.total,
      unite: libelleUniteQuantite(data.unite, data.total),
      stockMin: null,
      alerteBas: false,
      valeur: data.hasPrix ? arrondiEuros(data.valeur) : null,
      valeurMethode: data.hasPrix
        ? libelleMethodesValorisation(data.valorisations)
        : `sans prix de vente en ${libelleUniteQuantite(data.unite, 2)}`,
    })
  })

  // BUG #8 — Cultures Maraîchage en cours, agrégées par espèce.
  // Estimation théorique du stock à venir = surface × rendement (kg/m²).
  // Le tooltip côté UI dit « X cultures actives sur Y planches » pour
  // que l'utilisateur ne confonde pas avec du stock réellement en main.
  interface CultureAcc {
    nom: string
    nbCultures: number
    planches: Set<string>
    /** Quantité attendue DANS L'UNITÉ de l'espèce (kg, tiges, pièces, bottes). */
    stockEstime: number
    unite: UniteQuantite
    valeurEstimee: number
    hasPrix: boolean
    valorisations: ValorisationLot[]
  }
  // Rendement effectif de la ferme (bloc « Chez moi », sinon catalogue) et
  // projection dans SON unité via le SSOT `projectionRecolte` : l'ancien
  // `surface × rendement` lisait un kiwi en kg/arbre ou un dahlia en tiges/m²
  // comme des kg/m², et ignorait le rendement saisi par l'utilisateur.
  const surchargesRendement = await chargerSurchargesRendement(
    userId,
    Array.from(new Set(culturesActives.map((c) => c.espece?.id).filter((id): id is string => !!id))),
  )
  // Même prévision que Récoltes prévues et le tableau de bord
  // (`recolte/prevision-culture`) : planche partagée entre cultures
  // simultanées, et reste à récolter d'une récolte commencée.
  const [realisesParCulture, occupantsPlanches] = await Promise.all([
    chargerRealisesParCulture(prisma, userId, culturesActives.filter((c) => c.recolteFaite).map((c) => c.id)),
    chargerOccupantsPlanches(prisma, userId, culturesActives.flatMap((c) => (c.plancheId ? [c.plancheId] : []))),
  ])
  const culturesParEspece = new Map<string, CultureAcc>()
  // Précision affichée : au dixième de kilo, sinon à l'unité.
  const arrondiEstime = (quantite: number, unite: UniteQuantite) =>
    unite === 'kg' ? Math.round(quantite * 10) / 10 : Math.round(quantite)
  for (const c of culturesActives) {
    if (!c.espece?.id) continue
    const key = c.espece.id
    // Récolte commencée : seulement son reste, fenêtre ouverte et au moins une
    // pesée. Marquée « récoltée » sans pesée, rien ne dit ce qui reste.
    const realises = c.recolteFaite ? realisesParCulture.get(c.id) ?? [] : null
    if (realises && (!realises.length || !dateDuReste(c, maintenant))) continue
    // QA cmswu7zfb — surface de la CULTURE (longueur cultivée prioritaire),
    // pas de la planche entière : le stock prévisionnel doublait pour une
    // culture n'occupant que la moitié de sa planche. Sans longueur propre,
    // la planche se partage entre ses cultures simultanées : radis et tomates
    // sur 10 m² valaient chacun 10 m² (revue du 2026-12-19).
    const surface = surfacePrevisionCulture(c, c.plancheId ? occupantsPlanches.get(c.plancheId) ?? [] : [])
    const effectif = rendementEffectif(c.espece, surchargesRendement.get(key))
    const projection = projectionRecolte(surface, effectif.rendement, effectif.uniteRendement)
    const estimeKg = realises ? resteARecolter(projection, realises) : projection.quantite
    // Un reste que l'écran arrondit à zéro n'est plus attendu.
    if (realises && !(arrondiEstime(estimeKg, projection.unite) > 0)) continue
    const uniteEstimee = projection.unite
    // Même règle que les lots en stock (`valoriserLot`, ticket cmvnvaal2),
    // appliquée à la quantité projetée dans SON unité : un dahlia projeté en
    // tiges n'est plus valorisé au prix de catalogue en €/kg.
    const valorisation = valoriserLot(
      { acteurId: userId, especeId: key, unite: uniteEstimee, quantite: estimeKg, espece: c.espece },
      prixVentesRecoltes,
    )
    const valeur = valorisation.valeur ?? 0
    const aUnPrix = valorisation.source !== 'aucune'
    const existing = culturesParEspece.get(key)
    if (existing) {
      existing.nbCultures += 1
      if (c.plancheId) existing.planches.add(c.plancheId)
      existing.stockEstime += estimeKg
      existing.valeurEstimee += valeur
      existing.hasPrix = existing.hasPrix || aUnPrix
      existing.valorisations.push(valorisation)
    } else {
      culturesParEspece.set(key, {
        nom: c.espece.nom ?? c.espece.id,
        nbCultures: 1,
        planches: new Set(c.plancheId ? [c.plancheId] : []),
        stockEstime: estimeKg,
        unite: uniteEstimee,
        valeurEstimee: valeur,
        hasPrix: aUnPrix,
        valorisations: [valorisation],
      })
    }
  }
  culturesParEspece.forEach((acc, especeId) => {
    const stockArrondi = arrondiEstime(acc.stockEstime, acc.unite)
    stocks.push({
      id: `culture-active-${especeId}`,
      module: 'potager',
      categorie: 'Cultures en cours',
      nom: `${acc.nom} (${acc.nbCultures} culture${acc.nbCultures > 1 ? 's' : ''} · ${acc.planches.size} planche${acc.planches.size > 1 ? 's' : ''})`,
      stock: stockArrondi > 0 ? stockArrondi : acc.nbCultures,
      unite: stockArrondi > 0
        ? `${libelleUniteQuantite(acc.unite, stockArrondi)} estimé${acc.unite === 'kg' ? 's' : stockArrondi > 1 ? 'es' : 'e'}`
        : 'cultures',
      stockMin: null,
      alerteBas: false,
      valeur: acc.hasPrix ? arrondiEuros(acc.valeurEstimee) : null,
      // Comme les récoltes : la méthode, ou l'absence de prix dans l'unité.
      valeurMethode: acc.hasPrix
        ? libelleMethodesValorisation(acc.valorisations.filter((v) => v.source !== 'aucune'))
        : `sans prix de vente en ${libelleUniteQuantite(acc.unite, 2)}`,
    })
  })

  // === ÉLEVAGE ===

  // Aliments -> stocks (per-user)
  userAliments.forEach(ua => {
    // Stock jamais saisi (null) : zéro, donc sous le seuil.
    const alerteBas = ua.stockMin !== null && (ua.stock ?? 0) <= ua.stockMin
    stocks.push({
      id: `aliment-${ua.alimentId}`,
      module: 'elevage',
      categorie: 'Aliments',
      nom: ua.aliment.nom,
      stock: ua.stock || 0,
      unite: 'kg',
      stockMin: ua.stockMin,
      alerteBas,
      ...valeurIntrant(ua.stock, prixFermeAliment(ua), ua.aliment.prix),
    })
  })

  // Animaux individuels par espece
  cheptel.individuels.forEach(a => {
    stocks.push({
      id: `animaux-${a.especeAnimaleId}`,
      module: 'elevage',
      categorie: 'Animaux individuels',
      nom: especeAnimaleMap.get(a.especeAnimaleId) || a.especeAnimaleId,
      stock: a.tetes,
      unite: 'têtes',
      stockMin: null,
      alerteBas: false,
      valeur: null,
    })
  })

  // Lots d'animaux
  cheptel.lots.forEach(l => {
    stocks.push({
      id: `lot-${l.id}`,
      module: 'elevage',
      categorie: 'Lots animaux',
      nom: l.nom,
      stock: l.tetes,
      unite: 'têtes',
      stockMin: null,
      alerteBas: false,
      valeur: null,
    })
  })

  // Stock œufs
  // BUG #7 : valoriser avec prix moyen unitaire récent (ventes 90 j).
  if (stockOeufs.stockNet > 0 || stockOeufs.detail.produits > 0) {
    // La quantité reste le stock physique ; la VALEUR ne porte que sur les œufs
    // encore vendables. Une ponte faite pendant un délai d'attente vétérinaire
    // ne se vendra jamais, un œuf passé la limite de vente non plus : 600 œufs
    // bloqués étaient valorisés au prix de vente (≈ 180 €). L'alerte de stock
    // bas suit aussi le vendable.
    const nonVendables = Math.max(0, stockOeufs.stockNet - stockOeufs.stockVendable)
    const valeurOeufs = prixOeufUnit ? arrondiEuros(stockOeufs.stockVendable * prixOeufUnit) : null
    stocks.push({
      id: 'oeufs-stock',
      module: 'elevage',
      categorie: 'Oeufs',
      nom: nonVendables > 0
        ? `Stock œufs (dont ${nonVendables} non vendables : délai vétérinaire ou limite de vente dépassée)`
        : 'Stock œufs',
      stock: stockOeufs.stockNet,
      unite: 'oeufs',
      stockMin: 24,
      alerteBas: stockOeufs.stockVendable < 24,
      valeur: valeurOeufs,
    })
  }

  // Cave de fromage : une ligne par lot encore en cave, au stock et à la
  // valorisation de l'écran Cave.
  for (const lot of await chargerCaveEnStock(userId)) {
    stocks.push({
      id: `fromage-${lot.id}`,
      module: 'elevage',
      categorie: 'Fromages en cave',
      nom: `${lot.typeFromage} — lot ${lot.numeroLot} (${lot.stockKg.toLocaleString('fr-FR')} kg)`,
      stock: lot.stockPieces,
      unite: 'pièces',
      stockMin: null,
      alerteBas: false,
      valeur: lot.valorisation,
      valeurMethode: lot.avertissementValorisation,
    })
  }

  // Produits de la ruche : stock physique issu du journal FIFO. La valeur
  // reste une estimation au prix moyen des ventes des 90 derniers jours ;
  // elle est absente sans historique plutôt que remplacée par un faux barème.
  for (const stock of stocksRuche) {
    if (stock.disponible <= 0 && stock.quantiteProduite <= 0) continue
    const prixMoyen = moyennePrix(prixRucheParProduit.get(stock.produit) ?? [])
    stocks.push({
      id: `ruche-${stock.produit}`,
      module: 'elevage',
      categorie: 'Produits de la ruche',
      nom: PRODUITS_RUCHE_LABELS[stock.produit],
      stock: Math.round(stock.disponible * 1000) / 1000,
      unite: stock.unite,
      stockMin: null,
      alerteBas: false,
      valeur: prixMoyen === null
        ? null
        : arrondiEuros(stock.disponible * prixMoyen),
    })
  }

  // === VERGER ===

  // Arbres par type : libellés de la liste unique des types d'arbre
  // (src/lib/verger/types-arbre.ts, lianes fruitières comprises).
  arbresActifs.forEach(a => {
    stocks.push({
      id: `arbres-${a.type}`,
      module: 'verger',
      categorie: 'Arbres',
      nom: TYPES_ARBRE.find((t) => t.value === a.type)?.labelPluriel ?? a.type,
      stock: a._count,
      unite: 'arbres',
      stockMin: null,
      alerteBas: false,
      valeur: null,
    })
  })

  const arbresEnLot = lotsArbres.reduce((total, lot) => total + lot.effectif, 0)
  if (arbresEnLot > 0) {
    stocks.push({
      id: 'arbres-lots',
      module: 'verger',
      categorie: 'Arbres',
      nom: 'Suivis en lot',
      stock: arbresEnLot,
      unite: 'arbres',
      stockMin: null,
      alerteBas: false,
      valeur: null,
    })
  }

  // Fruits en stock (recoltes arbres agrégées par arbre)
  // BUG #7 : fallback sur prix moyen €/kg des ventes récentes par arbre.
  const fruitsParArbre = new Map<string, { nom: string; totalKg: number; valeur: number; hasPrix: boolean }>()
  fruitsEnStock.forEach(r => {
    const quantite = disponibleCommercial(r)
    if (quantite <= 0) return
    const key = cleCible(r)
    const cible = cibleDe(r)
    const existing = fruitsParArbre.get(key)
    // QA 2026-05-15 — Bug #12 : fallback barème par espèce d'arbre
    // (Pommier, Poirier…) si pas de vente observée pour cet arbre.
    const prixFallback =
      r.prixKg
      ?? moyennePrix(prixParArbre.get(key) ?? [])
      ?? prixReferenceKg(cible.espece)
      ?? 0
    const val = quantite * prixFallback
    const hasPrix = prixFallback > 0
    if (existing) {
      existing.totalKg += quantite
      existing.valeur += val
      existing.hasPrix = existing.hasPrix || hasPrix
    } else {
      fruitsParArbre.set(key, {
        nom: cible.nom,
        totalKg: quantite,
        valeur: val,
        hasPrix,
      })
    }
  })
  fruitsParArbre.forEach((data, cle) => {
    stocks.push({
      id: `fruits-${cle.replace(/^arbre-/, '')}`,
      module: 'verger',
      categorie: 'Fruits en stock',
      nom: data.nom,
      stock: data.totalKg,
      unite: 'kg',
      stockMin: null,
      alerteBas: false,
      valeur: data.hasPrix ? arrondiEuros(data.valeur) : null,
    })
  })

  // Bois en stock
  boisEnStock.forEach(b => {
    const q = quantiteBois(b)
    const volume = b.stockDisponibleCommercial ?? q.quantite
    if (volume <= 0) return
    stocks.push({
      id: `bois-${b.id}`,
      module: 'verger',
      categorie: 'Bois en stock',
      // D415 — un lot sans arbre s'affichait « Arbre #null » : il porte son
      // type et son numéro de lot.
      nom: (b.lotArbres ?? b.arbre)?.nom || [libelleTypeBois(b.type), b.numLot].filter(Boolean).join(' · '),
      stock: volume,
      unite: q.unite,
      stockMin: null,
      alerteBas: false,
      valeur: b.prixVente && q.quantite > 0 ? arrondiEuros(b.prixVente * volume / q.quantite) : null,
    })
  })

  // Produits transformés du verger (jus, confitures…) : la transformation retire
  // les fruits de leur lot, et rien ne les remplaçait ici. 100 kg de pommes
  // pressés en jus faisaient disparaître la ligne et sa valeur (D47).
  // Lots datés jusqu'à aujourd'hui, comme le catalogue commercial. Un lot
  // périmé reste compté tant qu'il n'est pas sorti du stock, comme les fruits.
  const lotsTransformes = await prisma.lotTransforme.findMany({
    where: { userId, stockDisponibleCommercial: { gt: 0 }, date: { lte: finJourLivraison(new Date()) } },
    select: { id: true, produit: true, numLot: true, unite: true, stockDisponibleCommercial: true, prixUnitaire: true },
    orderBy: [{ produit: 'asc' }, { date: 'asc' }],
  })
  for (const t of lotsTransformes) {
    stocks.push({
      id: `transforme-${t.id}`,
      module: 'verger',
      categorie: 'Produits transformés',
      nom: `${t.produit} (lot ${t.numLot})`,
      stock: t.stockDisponibleCommercial,
      unite: t.unite,
      stockMin: null,
      alerteBas: false,
      valeur: t.prixUnitaire != null ? arrondiEuros(t.stockDisponibleCommercial * t.prixUnitaire) : null,
    })
  }

  const produitsBoutique = await prisma.produitBoutique.findMany({ where: { userId, stockDispo: { gt: 0 } } })
  for (const p of produitsBoutique) stocks.push({ id: `boutique-${p.id}`, module: atelierProduitBoutique(p), categorie: 'Stock boutique', nom: p.nom, stock: p.stockDispo!, unite: p.unite, stockMin: null, alerteBas: false, valeur: arrondiEuros(p.stockDispo! * p.prix) })

  // Stats
  // BUG #7 : on utilise le sélecteur testé `computeStocksTotaux` au lieu
  // d'un reduce inline. Il calcule simultanément `valeurTotale`,
  // `valeurParModule` (pour le tooltip de la card) et `itemsParModule`.
  // QA cmsqlr6jb — une quantité affichée ne porte jamais la bavure du flottant.
  // Normalisé ici, sur la SSOT : l'écran, GET /api/comptabilite/stocks et
  // l'outil assistant `get_stocks_valorises` en héritent d'un seul coup.
  // `valeur` n'est pas touchée (calculée sur les quantités brutes, arrondie par
  // computeStocksTotaux puis par formatEuro à l'affichage).
  for (const item of stocks) item.stock = arrondiQuantiteStock(item.stock)

  const alertes = stocks.filter(s => s.alerteBas)
  const totaux = computeStocksTotaux(stocks)
  const stats = {
    totalItems: stocks.length,
    alertes: alertes.length,
    valeurTotale: totaux.valeurTotale,
    valeurParModule: totaux.valeurParModule,
    parModule: totaux.itemsParModule,
  }

  // Bug cmp8sqkh2 (Marc 2026-05-16) — conciliation Récoltes potager
  // (dashboard KPI ≠ Stocks). On expose les agrégats par statut pour que
  // l'UI puisse afficher "X récolté = Y en stock + Z vendu/donné + perte".
  const year = new Date().getFullYear()
  const startOfYear = new Date(year, 0, 1)
  const endOfYear = new Date(year, 11, 31, 23, 59, 59, 999)
  // Ventilé par unité (règle : tout `groupBy` sur une quantité de récolte met
  // `unite` dans son `by`). Les champs numériques ne gardent que la part en
  // kilos ; les champs `*Texte` sont la vérité affichable (« 12 kg + 360 tiges »).
  // D388 — lecture lot par lot : la part livrée d'un lot encore « en stock »
  // se lit dans sa quantité disponible, pas dans son statut.
  const recoltesAnnee = await prisma.recolte.findMany({
    // Récoltes de l'année : sans les lots d'inventaire, nés d'un comptage.
    where: { userId, date: { gte: startOfYear, lte: endOfYear }, cultureId: { not: null } },
    select: { id: true, statut: true, unite: true, quantite: true, stockDisponibleCommercial: true },
  })
  // Nature des sorties des lots liés (perte, don…) : lue au journal, sinon
  // tout ce qui manque à un lot lié serait dit « livré ».
  const lotsLies = recoltesAnnee.filter((r) => r.statut === 'en_stock' && r.stockDisponibleCommercial != null).map((r) => r.id)
  const sortiesParLot = new Map<number, Record<string, number>>()
  if (lotsLies.length) {
    const mouvements = await prisma.mouvementStockCommercial.groupBy({
      by: ['recolteId', 'nature'],
      where: { userId, recolteId: { in: lotsLies } },
      _sum: { quantite: true },
    })
    for (const m of mouvements) {
      if (m.recolteId == null) continue
      const sorties = sortiesParLot.get(m.recolteId) ?? {}
      sorties[m.nature] = (sorties[m.nature] ?? 0) + (m._sum.quantite ?? 0)
      sortiesParLot.set(m.recolteId, sorties)
    }
  }
  // Part confiée à la boutique : son stock vit sur le produit lié, dans l'unité du lot. Un produit sans
  // stock suivi (illimité) ou vendu dans une autre unité ne dit rien du lot : il n'est pas compté.
  const sansAccent = (unite: string) => unite.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const enStockAnnee = recoltesAnnee.filter((r) => r.statut === 'en_stock').map((r) => r.id)
  const stockBoutique = new Map<number, number>()
  const horsStock = new Set<number>()
  if (enStockAnnee.length) {
    const unites = new Map(recoltesAnnee.map((r) => [r.id, sansAccent(r.unite ?? 'kg')]))
    const produits = await prisma.produitBoutique.findMany({ where: { userId, recolteId: { in: enStockAnnee } }, select: { recolteId: true, stockDispo: true, unite: true } })
    const inconnus = new Set<number>()
    for (const produit of produits) {
      if (produit.recolteId == null) continue
      if (produit.stockDispo == null || sansAccent(produit.unite) !== unites.get(produit.recolteId)) { inconnus.add(produit.recolteId); continue }
      stockBoutique.set(produit.recolteId, (stockBoutique.get(produit.recolteId) ?? 0) + produit.stockDispo)
    }
    for (const id of inconnus) stockBoutique.delete(id)
    if (stockBoutique.size) for (const id of await chargerIdsRecoltesHorsStock(userId)) horsStock.add(id)
  }
  const { parStatut: parStatutVentile, total: totalVentile } = concilierRecoltes(
    recoltesAnnee.map((r) => ({ ...r, sorties: sortiesParLot.get(r.id), stockBoutique: stockBoutique.get(r.id) ?? null, horsStock: horsStock.has(r.id) })),
  )
  const parStatut: Record<string, number> = {}
  const parStatutTexte: Record<string, string> = {}
  for (const [statut, ventilation] of Object.entries(parStatutVentile)) {
    parStatut[statut] = partKg(ventilation)
    parStatutTexte[statut] = formatQuantiteParUnite(ventilation)
  }
  return {
    data: stocks,
    alertes,
    stats,
    reconciliationPotager: {
      annee: year,
      aDesRecoltes: recoltesAnnee.length > 0,
      totalRecoltesAnnee: partKg(totalVentile),
      totalRecoltesAnneeTexte: formatQuantiteParUnite(totalVentile),
      parStatut,
      parStatutTexte,
    },
  }
}
