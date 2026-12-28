/**
 * PROMPT 16 LOT B — Câblage Boutique → Compta.
 *
 * Avant ce sprint, une commande boutique se terminait par un email envoyé
 * au producteur. Aucune transaction comptable n'était créée, le stock
 * `ProduitBoutique.stockDispo` n'était pas décrémenté, et la commande
 * n'apparaissait pas dans le dashboard compta.
 *
 * Ce helper centralise la transition `paiementStatut = 'Confirmé'` :
 *   1. Décrémente le stock de chaque produit (warning si < 0, jamais bloquant).
 *   2. Crée une VenteManuelle agrégée avec ventilation TVA par taux.
 *   3. Snapshot du statut Bio majoritaire (cf [[statut-bio]]).
 *   4. Marque la commande "confirmée" + `paiementStatut = 'Confirmé'`.
 *
 * Idempotent : si la commande a déjà une `venteManuelleId`, no-op et retourne
 * la vente existante. Permet de rejouer un webhook Stripe sans dupliquer.
 *
 * Note : l'envoi d'email client est délégué à l'appelant (rétro-compat
 * avec /api/boutique/public/[slug]/commande qui gère déjà l'email producteur).
 */

import { etatsStocksLiesDuCatalogue } from '@/lib/boutique/stock-lie-disponible'
import { formatNombre } from '@/lib/format-utils'
import type { Prisma, PrismaClient } from "@prisma/client"
import prisma from "@/lib/prisma"
import { ensureClientForUser } from "@/lib/comptabilite/ensure-client"
import { cleSourceReglement } from "@/lib/comptabilite/cle-reglement"
import { accorderCredit } from "@/lib/comptabilite/encaissement-vente"
import {
  suiviReglementActif,
  verifierSuppressionSourceReglee,
} from "@/lib/comptabilite/suivi-reglement-source"
import { annulerVenteCommande, encaisserVenteCommande, SANS_ENCAISSEMENT, type MouvementCommande } from "@/lib/comptabilite/vente-commande"
import { totauxDetail } from "@/lib/comptabilite/detail-vente"
import { detailVenteCommande } from "@/lib/comptabilite/ventes-en-ligne"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { retournerStockCommercial, sortirStockCommercial, verrouillerStocksDesLignes } from '@/lib/commercial/stock'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { ErreurPiecesEntieresAConfirmer } from '@/lib/commercial/refus-fromage'
import { cleStockLie, lireModeStockLie, lireStockLie, quantiteStockLie, stockLieRetenu, repartirFifo } from '@/lib/boutique/stock-lie'

type Tx = Prisma.TransactionClient | PrismaClient

/**
 * Refus métier d'une transition de commande (commande annulée, journal de
 * règlements à respecter…). `status` est le code HTTP que la route renvoie.
 */
export class ErreurCommandeBoutique extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message)
    this.name = "ErreurCommandeBoutique"
  }
}

/** Clé du dossier de règlements de la recette d'une commande (stable). */
const cleReglementCommande = (commandeId: number) =>
  cleSourceReglement("vente", "commande_boutique", commandeId)

/**
 * Verrouille puis relit la commande.
 *
 * Ordre des verrous = celui du journal des règlements et des sorties
 * commerciales : verrous consultatifs du compte d'abord, ligne de la commande
 * ensuite. Avant la revue du 2026-11-11, la ligne était prise en premier, à
 * l'inverse d'un règlement saisi sur la recette (interblocage possible), et le
 * stock de la boutique bougeait hors du verrou des bons de livraison.
 * (Efficace uniquement dans une transaction ; l'appelant en fournit une.)
 */
async function verrouillerCommande(commandeId: number, tx: Tx) {
  const proprietaire = await tx.commandeBoutique.findUnique({
    where: { id: commandeId },
    select: { userId: true },
  })
  if (!proprietaire) {
    throw new ErreurCommandeBoutique(`Commande #${commandeId} introuvable`, 404)
  }
  await verrouillerStockCommercial(tx as Prisma.TransactionClient, proprietaire.userId)
  await tx.$executeRawUnsafe(
    'SELECT id FROM commandes_boutique WHERE id = $1 FOR UPDATE',
    commandeId,
  )
  const commande = await tx.commandeBoutique.findUnique({
    where: { id: commandeId },
    include: {
      lignes: { include: { produit: true } },
    },
  })
  if (!commande) {
    throw new ErreurCommandeBoutique(`Commande #${commandeId} introuvable`, 404)
  }
  return commande
}

/**
 * Recette d'une commande déjà vendue. Le repli par la source couvre les données
 * historiques (seed), où la vente existe sans lien retour sur la commande.
 */
const venteDeCommande = (commande: { id: number; userId: string; venteManuelleId: number | null }, tx: Tx) =>
  tx.venteManuelle.findFirst({
    where: { userId: commande.userId, ...(commande.venteManuelleId ? { id: commande.venteManuelleId } : { sourceType: "commande_boutique", sourceId: commande.id }) },
  })

/** Ligne reliée à un stock dont la sortie n'a pas pu avoir lieu, faute de stock. */
export type SortieStockManquante = { ligneId: number; nom: string; demande: number; disponible: number; unite: string | null }

export type ConfirmationResult = {
  commandeId: number
  venteManuelleId: number
  stockNegatifs: Array<{ produitId: number; nom: string; stockApres: number }>
  sortiesStockManquantes?: SortieStockManquante[]
  alreadyConfirmed: boolean
}

/**
 * Catégorie de VenteManuelle déduite des produits de la commande.
 * Si une catégorie représente > 50% du panier, on l'utilise ; sinon "autre".
 */
function categorieMajoritaire(
  lignes: Array<{ total: number; laitCruLitres?: number | null; stockLieType?: string | null; produit: { categorie: string | null } | null }>
): string {
  if (lignes.length === 0) return "autre"
  const counts: Record<string, number> = {}
  let totalGlobal = 0
  for (const l of lignes) {
    // Lait cru déclaré sur la ligne : compte 701500, comme le lait vendu en
    // direct ; sa catégorie « autre » l'envoyait au 708000 (revue du 2026-12-19).
    // Fruits du verger sans catégorie (ou produit supprimé depuis) : le lien
    // figé dit leur compte, 701200.
    const cat = (l.laitCruLitres ?? 0) > 0 ? "transformations" : l.produit?.categorie ?? (l.stockLieType === "fruit" ? "fruits" : "autre")
    counts[cat] = (counts[cat] ?? 0) + l.total
    totalGlobal += l.total
  }
  const [topCat, topVal] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  if (topVal / totalGlobal >= 0.5) return topCat
  return "autre"
}

/**
 * Statut Bio majoritaire des produits de la commande (cf snapshotStatutBio).
 * Retourne null si aucun produit n'a de statut renseigné.
 */
function statutBioMajoritaire(
  lignes: Array<{ produit: { statutBio: string | null } | null }>
): string | null {
  const counts: Record<string, number> = {}
  for (const l of lignes) {
    const s = l.produit?.statutBio
    if (!s) continue
    counts[s] = (counts[s] ?? 0) + 1
  }
  const entries = Object.entries(counts)
  if (entries.length === 0) return null
  entries.sort((a, b) => b[1] - a[1])
  return entries[0][0]
}

/**
 * Mapping provider → mode_reglement compta.
 *
 * « Manuel » dit seulement que le producteur a pointé le paiement lui-même :
 * il ne dit pas comment il a été payé. Il valait « Espèces » jusqu'au
 * 2026-11-11, ce qui inventait un encaissement en caisse pour un chèque ou un
 * virement. Le mode réellement reçu se passe par `opts.modeReglement`.
 */
function modeReglementDepuisProvider(provider?: string): string | null {
  switch (provider) {
    case "Stripe":
    case "SumUp":
      return "CB"
    case "Virement":
      return "Virement"
    default:
      return null
  }
}

/** Mode retenu : celui que l'appelant déclare, sinon celui du provider. */
function modeReglementRetenu(opts: { provider?: string; modeReglement?: string | null }): string | null {
  return opts.modeReglement !== undefined
    ? opts.modeReglement
    : modeReglementDepuisProvider(opts.provider)
}

type CommandeMaterialisable = Prisma.CommandeBoutiqueGetPayload<{
  include: { lignes: { include: { produit: true } } }
}>

/**
 * Sort du verger ou de l'élevage le stock des lignes reliées (lien figé sur la
 * ligne), par le stock commercial : FIFO natif, mouvement tracé à la commande.
 * Rejouable : une ligne déjà sortie ne sort pas deux fois.
 *
 * - `strict` (livraison) : la marchandise part ; sans le stock, la livraison
 *   est refusée. Lot de fromage sorti en partie au poids : ses pièces entières
 *   ne sont qu'estimées, la livraison les fait confirmer au lieu de refuser.
 * - `tolerant` (paiement confirmé) : l'encaissement n'est jamais refusé pour
 *   une question de stock ; la ligne reste à sortir et retient sa quantité.
 */
async function sortirStockLieCommande(
  commande: CommandeMaterialisable,
  mode: 'strict' | 'tolerant',
  tx: Tx,
  confirmerPiecesEntieres = false,
): Promise<SortieStockManquante[]> {
  const t = tx as Prisma.TransactionClient
  const liees = commande.lignes.flatMap((l) => {
    const lie = lireStockLie(l)
    return lie ? [{ ligne: l, lie }] : []
  })
  if (!liees.length) return []
  const sorties = await t.mouvementStockCommercial.findMany({
    where: { userId: commande.userId, commandeBoutiqueId: commande.id, origineRetourId: null },
    select: { ligneCommandeBoutiqueId: true },
  })
  const dejaSorties = new Set(sorties.map((m) => m.ligneCommandeBoutiqueId))
  // Une ligne « à produire » ne sort qu'à la livraison : au paiement, la
  // production n'est pas faite, et prendre le stock présent priverait les
  // commandes qui l'ont retenu.
  // Les lignes « stock réel » passent avant les « à produire » : dans une commande
  // mixte, la ligne à produire ne prend que ce qui reste une fois servie la
  // retenue de la commande, jamais le stock qu'une autre commande a retenu.
  const rang = (l: { stockLieMode: string | null }) => (lireModeStockLie(l.stockLieMode) === 'stock' ? 0 : 1)
  const restantes = liees
    .filter(({ ligne }) => !dejaSorties.has(ligne.id) && (mode === 'strict' || lireModeStockLie(ligne.stockLieMode) === 'stock'))
    .sort((a, b) => rang(a.ligne) - rang(b.ligne) || a.ligne.id - b.ligne.id)
  if (!restantes.length) return []

  const date = new Date()
  // Verrous des stocks natifs AVANT de lire le disponible : une vente directe
  // concurrente ne peut plus le changer entre le contrôle et la sortie.
  // Le fromage se relie par type : ce sont ses lots prêts qu'il faut verrouiller.
  const typesFromage = [...new Set(restantes.filter(({ lie }) => lie.type === 'fromage').map(({ lie }) => lie.ref))]
  const lotsFromage = typesFromage.length ? await t.lotFromage.findMany({ where: { userId: commande.userId, etat: 'pret' }, select: { id: true, typeFromage: true } }) : []
  await verrouillerStocksDesLignes(t, commande.userId, restantes.flatMap(({ ligne, lie }) => lie.type === 'fromage'
    ? lotsFromage.filter((f) => f.typeFromage.trim() === lie.ref).map((f) => ({ articleStockType: 'fromage', articleStockId: f.id, description: ligne.nom, quantite: 0, unite: '' }))
    : [{ articleStockType: lie.type, articleStockId: lie.ref, description: ligne.nom, quantite: 0, unite: '' }]))
  const articles = await chargerCatalogueStock(commande.userId, t, date)
  const catalogue = await etatsStocksLiesDuCatalogue(t, commande.userId, articles)
  // Stock retenu que cette commande ne peut pas prendre :
  //  - ligne « stock réel » : la retenue des commandes passées AVANT elle. La
  //    retenue suit l'ordre des commandes ; si une vente directe ou un œuf
  //    périmé a entamé le stock, la plus ancienne sort quand même ;
  //  - ligne « à produire » : la retenue de toutes les autres commandes, elle
  //    ne retient rien elle-même et attend sa production.
  const [retenuAvant, retenuTotal] = await Promise.all([
    stockLieRetenu(t, commande.userId, { id: commande.id, createdAt: commande.createdAt }),
    stockLieRetenu(t, commande.userId),
  ])
  const propre = new Map<string, number>()
  if (!['annulee', 'livree'].includes(commande.statut)) {
    for (const { ligne, lie } of restantes) {
      if (lireModeStockLie(ligne.stockLieMode) !== 'stock') continue
      propre.set(cleStockLie(lie), (propre.get(cleStockLie(lie)) ?? 0) + quantiteStockLie(ligne.quantite, lie.conditionnement))
    }
  }
  // Répartit les lignes sur un état du stock ; rien n'est écrit ici.
  const planifier = (etats: typeof catalogue) => {
    const consomme = new Map<string, number>()
    const consommeLot = new Map<string, number>()
    const manquantes: SortieStockManquante[] = []
    const aSortir: Parameters<typeof sortirStockCommercial>[2] = []
    for (const { ligne, lie } of restantes) {
      const cle = cleStockLie(lie)
      const article = etats.get(cle)
      const demande = quantiteStockLie(ligne.quantite, lie.conditionnement)
      // Quantité trop petite pour le stock, acceptée avant que la commande la refuse :
      // rien à sortir, et le reste de la commande se prépare.
      if (!(demande > 0)) continue
      const retenuAutres = lireModeStockLie(ligne.stockLieMode) === 'stock' ? retenuAvant.get(cle) ?? 0 : Math.max(0, (retenuTotal.get(cle) ?? 0) - (propre.get(cle) ?? 0))
      const disponible = Math.max(0, Math.round(((article?.disponible ?? 0) - retenuAutres - (consomme.get(cle) ?? 0)) * 1000) / 1000)
      if (!article || demande > disponible + 1e-6) {
        manquantes.push({ ligneId: ligne.id, nom: ligne.nom, demande, disponible, unite: article?.unite ?? null })
        continue
      }
      if (article.lots) {
        // Fromage et fruits : la ligne sort de ses lots du plus ancien au plus récent,
        // entière ou pas du tout. Chaque lot servi garde sa trace sur la ligne.
        // Pièces entières estimées de chaque lot d'abord, reste du compte ensuite :
        // vider au compte un lot entamé laisserait dans le lot suivant une pièce
        // déjà partie.
        const entieres = new Map(catalogue.get(cle)?.lots?.map((lot) => [lot.id, lot.disponible]))
        const libres = article.lots.map((lot) => {
          const pris = consommeLot.get(lot.id) ?? 0
          const libre = Math.max(0, lot.disponible - pris)
          return { id: lot.id, libre, entieres: Math.min(libre, Math.max(0, (entieres.get(lot.id) ?? 0) - pris)) }
        })
        const parts = repartirFifo([
          ...libres.map((lot) => ({ id: lot.id, disponible: lot.entieres })),
          ...libres.map((lot) => ({ id: lot.id, disponible: lot.libre - lot.entieres })),
        ], demande)
        if (!parts) {
          manquantes.push({ ligneId: ligne.id, nom: ligne.nom, demande, disponible, unite: article.unite })
          continue
        }
        const parLot = new Map<string, number>()
        for (const part of parts) parLot.set(part.id, (parLot.get(part.id) ?? 0) + part.quantite)
        for (const [id, quantite] of parLot) {
          consommeLot.set(id, (consommeLot.get(id) ?? 0) + quantite)
          aSortir.push({ articleStockType: lie.type, articleStockId: id, id: ligne.id, description: ligne.nom, quantite, unite: article.unite })
        }
        consomme.set(cle, (consomme.get(cle) ?? 0) + demande)
        continue
      }
      consomme.set(cle, (consomme.get(cle) ?? 0) + demande)
      aSortir.push({ articleStockType: lie.type, articleStockId: lie.ref, id: ligne.id, description: ligne.nom, quantite: demande, unite: article.unite })
    }
    return { manquantes, aSortir }
  }
  let { manquantes, aSortir } = planifier(catalogue)
  if (mode === 'strict' && manquantes.length && articles.some((a) => a.piecesEntieres != null)) {
    const etatsAuCompte = await etatsStocksLiesDuCatalogue(t, commande.userId, articles, true)
    const auCompte = planifier(etatsAuCompte)
    // Ce qui manque même au compte se dit d'abord : l'éleveur peut y remédier.
    if (auCompte.manquantes.length) manquantes = auCompte.manquantes
    else if (!confirmerPiecesEntieres) {
      const enCause = new Set(manquantes.map((m) => m.ligneId))
      const lots = new Set(restantes.flatMap(({ ligne, lie }) => (enCause.has(ligne.id) ? etatsAuCompte.get(cleStockLie(lie))?.lots ?? [] : [])).map((l) => l.id))
      throw new ErreurPiecesEntieresAConfirmer(
        articles.filter((a) => a.type === 'fromage' && a.piecesEntieres != null && lots.has(a.id)).map((a) => ({ lotFromageId: a.id, nom: a.nom })),
        manquantes,
      )
    } else ({ manquantes, aSortir } = auCompte)
  }
  if (mode === 'strict' && manquantes.length) {
    // Le stock de fruits se reconnaît à l'arbre : renommé depuis, il paraît vide.
    const arbreModifie = restantes.some(({ ligne, lie }) => lie.type === 'fruit' && !catalogue.has(cleStockLie(lie)) && manquantes.some((m) => m.ligneId === ligne.id))
      ? ' Si l’espèce ou la variété de l’arbre a été modifiée depuis la commande, remettez l’ancienne le temps de la livrer.' : ''
    const detail = manquantes.map((m) => `${m.nom} : ${formatNombre(m.demande, 3)} ${m.unite ?? ''} à sortir, ${formatNombre(m.disponible, 3)} disponible(s) une fois servi ce que d'autres commandes ont retenu`.replace('  ', ' ')).join(' ; ')
    throw new ErreurCommandeBoutique(
      `Stock insuffisant pour livrer cette commande (${detail}). Enregistrez la production manquante ou corrigez le stock, puis livrez à nouveau.${arbreModifie}`,
    )
  }
  const origine = { commandeBoutiqueId: commande.id, numero: commande.numero, date }
  // Les refus du stock (fraîcheur des œufs jugée en fin de journée, lot de
  // ruche) sont des refus métier, jamais une erreur 500.
  const refusStock = (e: unknown): e is Error => e instanceof ErreurCommerciale || (e instanceof Error && (e.name === 'StockRucheError' || e.name === 'StockFromageError'))
  if (mode === 'strict') {
    try {
      if (aSortir.length) await sortirStockCommercial(t, commande.userId, aSortir, origine)
    } catch (e) {
      if (refusStock(e)) throw new ErreurCommandeBoutique(e.message)
      throw e
    }
    return manquantes
  }
  // Paiement : aucun refus de stock ne remonte. Chaque ligne sort sous son
  // point de reprise ; refusée en cours de FIFO, elle ne laisse aucune écriture
  // et reste à sortir. (Exige une transaction, comme les verrous de la commande.)
  // Une ligne servie sur plusieurs lots de fromage ou de fruits sort d'un seul tenant :
  // sortie à moitié, elle serait tenue pour déjà sortie au rejeu.
  const parLigne = new Map<number, typeof aSortir>()
  for (const element of aSortir) parLigne.set(Number(element.id), [...(parLigne.get(Number(element.id)) ?? []), element])
  for (const [ligneId, elements] of parLigne) {
    await t.$executeRawUnsafe('SAVEPOINT sortie_stock_lie')
    try {
      await sortirStockCommercial(t, commande.userId, elements, origine)
      await t.$executeRawUnsafe('RELEASE SAVEPOINT sortie_stock_lie')
    } catch (e) {
      if (!refusStock(e)) throw e
      await t.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sortie_stock_lie')
      await t.$executeRawUnsafe('RELEASE SAVEPOINT sortie_stock_lie')
      const origineLigne = restantes.find(({ ligne }) => ligne.id === ligneId)
      const etat = origineLigne ? catalogue.get(cleStockLie(origineLigne.lie)) : undefined
      manquantes.push({ ligneId, nom: elements[0].description, demande: Math.round(elements.reduce((n, l) => n + l.quantite, 0) * 1000) / 1000, disponible: Math.max(0, etat?.disponible ?? 0), unite: elements[0].unite })
    }
  }
  return manquantes
}

/**
 * QA cmsw9bv3s (2026-08-16) — effets « la marchandise sort de la ferme »
 * partagés par la confirmation de paiement ET la livraison : décrément du
 * stock, création de la VenteManuelle (payée ou non selon le contexte),
 * fiche client (ensureClientForUser), liaison venteManuelleId.
 * Ne touche PAS à paiementStatut : l'appelant décide.
 */
async function materialiserVenteCommande(
  commande: CommandeMaterialisable,
  opts: { paye: boolean; provider?: string; modeReglement?: string | null; tauxTVA?: number },
  tx: Tx
): Promise<{ venteManuelleId: number; stockNegatifs: ConfirmationResult["stockNegatifs"]; sortiesStockManquantes: SortieStockManquante[] }> {
  // 1) Décrément stock — non bloquant si négatif (cf rapport tech audit A4).
  const stockNegatifs: ConfirmationResult["stockNegatifs"] = []
  for (const ligne of commande.lignes) {
    if (!ligne.produit) continue
    // stockDispo = null → stock illimité, on ignore.
    if (ligne.produit.stockDispo === null) continue

    // L'incrément atomique conserve aussi les débits/retours d'un BL concurrent.
    const actualise = await tx.produitBoutique.update({
      where: { id: ligne.produit.id },
      data: { stockDispo: { decrement: ligne.quantite } },
    })
    const stockApres = actualise.stockDispo ?? 0
    if (stockApres < 0) {
      stockNegatifs.push({
        produitId: ligne.produit.id,
        nom: ligne.produit.nom,
        stockApres,
      })
      console.warn(
        `[commande-boutique] Stock négatif après commande #${commande.id} : ` +
          `${ligne.produit.nom} = ${stockApres} ${ligne.produit.unite}`
      )
    }

    // Audit 2026-07 (#51) : produit issu d'une récolte du jardin et désormais
    // épuisé → on marque la récolte source « vendue » pour cohérence (elle ne
    // doit plus apparaître comme stock loose ni pouvoir être vendue à part).
    // Mise à jour DIRECTE (pas via l'API récolte) pour NE PAS déclencher une
    // 2e écriture comptable : la commande boutique a déjà créé la VenteManuelle.
    if (ligne.produit.recolteId && stockApres <= 0) {
      await tx.recolte.updateMany({
        where: { id: ligne.produit.recolteId, statut: "en_stock" },
        data: { statut: "vendu", dateVente: commande.createdAt },
      })
    }
  }

  // 2) Création VenteManuelle.
  // On considère un seul taux TVA pour le panier (opts.tauxTVA ou 5.5 par défaut).
  // Une ventilation par ligne nécessiterait un sous-modèle dédié, hors scope.
  const tauxTVA = opts.tauxTVA ?? 5.5
  const montantTTC = commande.total
  const montantHT = montantTTC / (1 + tauxTVA / 100)
  const montantTVAEur = montantTTC - montantHT

  // Stocks du verger et de l'élevage reliés aux produits. À la livraison, le
  // contrôle strict a déjà eu lieu (cf. livrerCommandeBoutique) : rien ne reste.
  const sortiesStockManquantes = await sortirStockLieCommande(commande, 'tolerant', tx)

  const categorie = categorieMajoritaire(commande.lignes)
  const statutBio = statutBioMajoritaire(commande.lignes)
  const description = `Commande boutique ${commande.numero} — ${commande.clientNom}` +
    (statutBio ? ` (${statutBio})` : "")

  // QA 2026-05-15 — Bug #6 : auto-création du client à partir des
  // informations saisies lors de la commande (nom/email/téléphone).
  // Idempotent — pas de doublon si le client existe déjà (match par
  // email puis par nom normalisé).
  const clientId = await ensureClientForUser(
    commande.userId,
    {
      nom: commande.clientNom,
      email: commande.clientEmail,
      telephone: commande.clientTelephone,
    },
    tx
  )

  // FB-D562BL : chaque produit vendu garde son atelier, son compte et sa
  // culture. La vente prend la somme de ces lignes, au centime.
  const detail = detailVenteCommande({ montant: montantTTC, tauxTVA, categorie }, commande.lignes)

  const venteManuelle = await tx.venteManuelle.create({
    data: {
      userId: commande.userId,
      date: commande.createdAt,
      categorie,
      description,
      quantite: null,
      unite: null,
      prixUnitaire: null,
      tauxTVA,
      montantHT,
      montantTVA: montantTVAEur,
      montant: montantTTC,
      journal: "VE",
      modeReglement: opts.paye ? modeReglementRetenu(opts) : null,
      numeroPiece: commande.numero,
      module: "boutique",
      paye: opts.paye,
      sourceType: "commande_boutique",
      sourceId: commande.id,
      auto: true,
      clientId,
      clientNom: commande.clientNom,
      ...(detail.length ? { ...totauxDetail(detail), lignes: { create: detail } } : {}),
    },
  })

  return { venteManuelleId: venteManuelle.id, stockNegatifs, sortiesStockManquantes }
}

/**
 * Confirme une commande : décrémente stock + crée VenteManuelle.
 *
 * @param commandeId  id de la CommandeBoutique
 * @param opts        provider/ref pour le snapshot paiement ; `modeReglement`
 *                    = mode réellement reçu (Espèces, Chèque…), `null` si
 *                    l'appelant ne le connaît pas ; `date` = jour où l'argent
 *                    a été reçu (aujourd'hui par défaut)
 * @param tx          optionnel : transaction Prisma parente (composition)
 *
 * FB-H3EYZ2 : dès que le mode est connu, le paiement s'écrit au journal des
 * règlements, à sa date. La recette garde celle de la commande : la créance
 * reste ouverte jusqu'au jour où la banque ou la caisse bouge. Sans mode, la
 * recette est seulement pointée payée ; aucun compte ne bouge.
 *
 * Refuse (ErreurCommandeBoutique, 409) une commande annulée, et une commande
 * dont la recette porte déjà des versements au journal des règlements.
 */
export async function confirmCommandeBoutique(
  commandeId: number,
  opts: { provider?: string; modeReglement?: string | null; ref?: string; tauxTVA?: number; date?: Date; acteurId?: string } = {},
  tx: Tx = prisma
): Promise<ConfirmationResult> {
  // Verrou (audit 2026-07, #4) : sérialise les confirmations concurrentes de
  // la même commande (double-clic / rejeu webhook). Le 2e appel attend le
  // COMMIT du 1er puis relit paiementStatut='Confirmé' → no-op via
  // l'idempotence ci-dessous, au lieu de doubler stock + écriture.
  const commande = await verrouillerCommande(commandeId, tx)

  // Revue du 2026-11-11 : une commande annulée restait encaissable ; la
  // confirmation recréait une recette et un débit de stock sous un statut
  // « annulée ».
  if (commande.statut === "annulee") {
    throw new ErreurCommandeBoutique(
      "Cette commande est annulée : son paiement ne peut plus être confirmé."
    )
  }

  // Idempotence : déjà confirmée → no-op.
  if (commande.paiementStatut === "Confirmé" && commande.venteManuelleId) {
    return {
      commandeId,
      venteManuelleId: commande.venteManuelleId,
      stockNegatifs: [],
      alreadyConfirmed: true,
    }
  }

  // QA cmsw9bv3s (2026-08-16) — la commande a déjà été matérialisée à la
  // LIVRAISON (vente paye=false via livrerCommandeBoutique) : confirmer le
  // paiement se borne à solder l'écriture existante. Ni stock (déjà décrémenté
  // à la livraison), ni nouvelle VenteManuelle. Le repli findFirst couvre les
  // données historiques (seed) où la vente existe sans back-link sur la
  // commande — sans lui, on créerait une écriture en double.
  const venteLiee = await venteDeCommande(commande, tx)
  // Revue du 2026-11-11 : dès qu'un versement est journalisé sur la recette,
  // c'est le journal qui dit ce qui reste dû. Pointer « payé » d'ici déclarait
  // la commande soldée alors que le journal gardait un reste à payer. Le
  // dernier versement saisi dans Règlements confirme la commande de lui-même.
  if (await suiviReglementActif(tx as Prisma.TransactionClient, commande.userId, cleReglementCommande(commande.id))) {
    throw new ErreurCommandeBoutique(
      "Cette commande a déjà des versements enregistrés. Ajoutez le solde depuis Règlements : " +
        "le paiement sera confirmé quand le reste à payer sera à zéro."
    )
  }

  // Une commande offerte n'a rien à encaisser : elle est seulement pointée.
  const mode = modeReglementRetenu(opts)
  const paiement: MouvementCommande | null = mode && Math.round(commande.total * 100) > 0
    ? { date: opts.date ?? new Date(), modeReglement: mode, reference: opts.ref }
    : null
  const acteurId = opts.acteurId ?? commande.userId

  if (venteLiee) {
    if (paiement) await encaisserVenteCommande(tx as Prisma.TransactionClient, acteurId, commande, venteLiee, paiement)
    else await tx.venteManuelle.update({ where: { id: venteLiee.id }, data: accorderCredit({ paye: true }, venteLiee) })
    await tx.commandeBoutique.update({
      where: { id: commande.id },
      data: {
        paiementStatut: "Confirmé",
        paiementProvider: opts.provider ?? commande.paiementProvider ?? "Manuel",
        paiementRef: opts.ref ?? commande.paiementRef,
        venteManuelleId: venteLiee.id,
      },
    })
    return {
      commandeId: commande.id,
      venteManuelleId: venteLiee.id,
      stockNegatifs: [],
      alreadyConfirmed: false,
    }
  }

  // 1-2) Stock + VenteManuelle payée + fiche client.
  const { venteManuelleId, stockNegatifs, sortiesStockManquantes } = await materialiserVenteCommande(
    commande,
    // Payée par son journal, juste après : la recette naît due.
    { paye: !paiement, provider: opts.provider, modeReglement: opts.modeReglement, tauxTVA: opts.tauxTVA },
    tx
  )
  if (paiement) await encaisserVenteCommande(tx as Prisma.TransactionClient, acteurId, commande, { id: venteManuelleId, montant: commande.total }, paiement)

  // 3) Mise à jour de la commande.
  await tx.commandeBoutique.update({
    where: { id: commande.id },
    data: {
      paiementStatut: "Confirmé",
      paiementProvider: opts.provider ?? commande.paiementProvider ?? "Manuel",
      paiementRef: opts.ref ?? commande.paiementRef,
      venteManuelleId,
      statut: commande.statut === "nouveau" ? "confirmee" : commande.statut,
    },
  })

  return {
    commandeId: commande.id,
    venteManuelleId,
    stockNegatifs,
    sortiesStockManquantes,
    alreadyConfirmed: false,
  }
}

/**
 * QA cmsw9bv3s (2026-08-16) — une commande passée « livrée » sans confirmation
 * de paiement restait sans écriture comptable ni fiche client : l'écran
 * Transactions synthétisait un revenu que la SSOT, le compte de résultat, la
 * TVA et le FEC ignoraient (écart de 3,20 € constaté), et le client de la
 * commande n'existait pas au répertoire.
 *
 * À la livraison, la marchandise est sortie : on matérialise la vente
 * (paye=false tant que le paiement n'est pas confirmé — le correctif
 * « paiement boutique respecté » du 2026-08-14 reste honoré), le stock est
 * décrémenté et la fiche client créée. La confirmation de paiement ultérieure
 * se borne à solder l'écriture (cf. confirmCommandeBoutique).
 *
 * Idempotent : commande déjà matérialisée (venteManuelleId) → no-op.
 */
export async function livrerCommandeBoutique(
  commandeId: number,
  tx: Tx = prisma,
  // Livraison confirmée d'un lot sorti en partie au poids (422 FROMAGE_PIECES_ENTIERES).
  options: { confirmerPiecesEntieres?: boolean } = {},
): Promise<ConfirmationResult> {
  // Même verrou que confirmCommandeBoutique : sérialise une livraison et une
  // confirmation de paiement concurrentes sur la même commande.
  const commande = await verrouillerCommande(commandeId, tx)

  // Revue du 2026-11-11 : livrer une commande annulée re-débitait le stock et
  // recréait une recette, le paiement restant « Annulé ».
  if (commande.statut === "annulee") {
    throw new ErreurCommandeBoutique(
      "Cette commande est annulée : elle ne peut plus être livrée. Enregistrez une nouvelle commande."
    )
  }

  // La marchandise part : les lignes reliées à un stock du verger ou de
  // l'élevage sortent maintenant, y compris celles qu'un paiement confirmé
  // sans stock avait laissées en attente. Sans le stock, pas de livraison.
  await sortirStockLieCommande(commande, 'strict', tx, options.confirmerPiecesEntieres === true)

  if (commande.venteManuelleId) {
    return {
      commandeId,
      venteManuelleId: commande.venteManuelleId,
      stockNegatifs: [],
      alreadyConfirmed: true,
    }
  }

  // Données historiques (seed notamment) : une VenteManuelle de cette commande
  // peut exister SANS que commande.venteManuelleId soit renseigné. La relier
  // au lieu d'en créer une seconde (et de re-décrémenter le stock).
  const venteExistante = await venteDeCommande(commande, tx)
  if (venteExistante) {
    await tx.commandeBoutique.update({
      where: { id: commande.id },
      data: { venteManuelleId: venteExistante.id },
    })
    return {
      commandeId: commande.id,
      venteManuelleId: venteExistante.id,
      stockNegatifs: [],
      alreadyConfirmed: true,
    }
  }

  const { venteManuelleId, stockNegatifs } = await materialiserVenteCommande(
    commande,
    { paye: false, provider: commande.paiementProvider ?? undefined },
    tx
  )

  await tx.commandeBoutique.update({
    where: { id: commande.id },
    data: { venteManuelleId },
  })

  return {
    commandeId: commande.id,
    venteManuelleId,
    stockNegatifs,
    alreadyConfirmed: false,
  }
}

/**
 * Annule une commande. Remet le stock si la commande était matérialisée ; sa
 * recette reste à sa date et une écriture inverse, datée du jour, la compense
 * (FB-UBVQAS, cf. `annulerVenteCommande`).
 *
 * `remboursement` : ce que le producteur a rendu au client, à sa date et par
 * son mode. Sans lui, l'argent reçu reste dû au client.
 * Idempotent : une commande déjà annulée n'est pas annulée deux fois.
 */
export async function annulerCommandeBoutique(
  commandeId: number,
  motif: "Annulé" | "Remboursé" = "Annulé",
  tx: Tx = prisma,
  options: { remboursement?: MouvementCommande; acteurId?: string } = {},
): Promise<void> {
  const commande = await verrouillerCommande(commandeId, tx)

  // Déjà annulée : rien à rendre une seconde fois (l'idempotence ne tenait
  // jusqu'ici qu'à la suppression de la recette).
  if (commande.statut === "annulee") return

  // Revue du 2026-11-11 : un versement actif ne doit jamais rester rattaché à
  // une pièce disparue. La recette est conservée ; la garde ne sert plus que si
  // elle manque déjà alors qu'un journal existe.
  const vente = await venteDeCommande(commande, tx)
  if (!vente && options.remboursement) throw new ErreurCommandeBoutique(SANS_ENCAISSEMENT)
  if (!vente) await verifierSuppressionSourceReglee(
    tx as Prisma.TransactionClient,
    commande.userId,
    cleReglementCommande(commande.id),
  )

  // Réintégration stock si la commande avait été matérialisée (paiement
  // confirmé OU livraison — QA cmsw9bv3s : une livrée-non-payée a aussi
  // décrémenté le stock).
  if (commande.paiementStatut === "Confirmé" || commande.venteManuelleId) {
    for (const ligne of commande.lignes) {
      if (!ligne.produit || ligne.produit.stockDispo === null) continue
      await tx.produitBoutique.update({
        where: { id: ligne.produit.id },
        data: { stockDispo: { increment: ligne.quantite } },
      })
      // Récolte source remise en stock si elle avait été marquée vendue (cf #51).
      if (ligne.produit.recolteId) {
        await tx.recolte.updateMany({
          where: { id: ligne.produit.recolteId, statut: "vendu" },
          data: { statut: "en_stock", dateVente: null },
        })
      }
    }
  }

  // Stocks du verger et de l'élevage sortis par cette commande : rendus lot
  // par lot (rien à rendre si aucune ligne n'était sortie).
  await retournerStockCommercial(tx as Prisma.TransactionClient, commande.userId, { commandeBoutiqueId: commande.id })

  await tx.commandeBoutique.update({
    where: { id: commande.id },
    data: {
      paiementStatut: motif,
      statut: "annulee",
      ...(vente ? { venteManuelleId: vente.id } : {}),
    },
  })
  // Après le statut : le journal pose « Remboursé » sur une commande annulée.
  if (vente) await annulerVenteCommande(tx as Prisma.TransactionClient, options.acteurId ?? commande.userId, commande, vente, options.remboursement)
}
