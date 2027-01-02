import { blocagesFromages } from '@/lib/blocage/blocage.server'
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { controlerPromessesBoutique, corpsRefusStockPromis, lirePromessesBoutique } from '@/lib/boutique/stock-promis'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
/**
 * API Ventes de produits
 * GET /api/elevage/ventes - Liste des ventes
 * POST /api/elevage/ventes - Enregistrer une vente
 * PATCH /api/elevage/ventes - Modifier une vente (ex: marquer payé)
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import { avoirsParVenteElevage } from '@/lib/elevage/avoirs-ventes'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { enrichirVentesElevageReglements } from '@/lib/comptabilite/projection-reglements'
import { Prisma, type VenteProduit } from '@prisma/client'
import { lireAnnee } from '@/lib/api/annee'
import { PLAFOND_LISTE } from '@/lib/api/plafond-liste'
import {
  StockFromageError,
  refusStockFromageALaDate,
  refusVenteFromage,
  INFO_FROMAGE_REVENU_EN_AFFINAGE,
  recalerEtatLotFromage,
  refusStockFromage,
  stockDuLotFromage,
  verrouillerEtVerifierStockFromage,
  verrouillerLotFromage,
  laitEcarteDuLot,
  FromageLaitEcarteError,
} from '@/lib/elevage/stock-fromage'
import { sortieCaveDepuisVente } from '@/lib/elevage/cave-fromage'
import { createVenteFromVenteProduit, deleteAutoEntry } from '@/lib/auto-compta'
import { creerFacture, annulerFactureLiee } from '@/lib/facture-utils'
import { venteProduitSchema, venteProduitTypeSchema } from '@/lib/validations/elevage-vente'
import { modeReglementSchema, modePaiementDepuisReglement } from '@/lib/validations/reglement'
import { chargerSuiviDesSources, cleSource } from '@/lib/comptabilite/suivi-ecriture'
import { ReglementVenteError } from '@/lib/comptabilite/reglement-vente'
import { cleSourceReglement } from '@/lib/comptabilite/cle-reglement'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { montantExigible } from '@/lib/comptabilite/montant-exigible'
import { ventilerTTC } from '@/lib/comptabilite/ventilation-ttc'
import { suiviReglementActif, verifierPointageDetaille } from '@/lib/comptabilite/suivi-reglement-source'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { invalidateKpi } from '@/lib/kpi'
import { CODE_RETOUR_A_CONFIRMER, ErreurElevage } from '@/lib/elevage/erreurs'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueVersion } from '@/lib/api/etat-vu'
import { jourChange, refuserSortieAvantEntree } from '@/lib/elevage/chronologie'
import { MESSAGE_VENTE_FUTURE, venteTropEnAvance } from '@/lib/interventions/date-realisee'
import { corpsLaitIndisponible, estVenteEnLitres, jourParis, LaitIndisponibleError, verifierDisponibiliteLait } from '@/lib/elevage/bilan-lait'
import { CODE_FROMAGE_LAIT_ECARTE } from '@/lib/elevage/lait-indisponible'
import {
  StockOeufsVenteError,
  supprimerStockOeufsVente,
  synchroniserStockOeufsVente,
} from '@/lib/elevage/stock-oeufs-vente'
import {
  StockRucheError,
  supprimerStockRucheVente,
  synchroniserStockRucheVente,
} from '@/lib/elevage/stock-ruche'
import {
  estVenteProduitRuche,
  tauxTvaVenteProduitParDefaut,
} from '@/lib/elevage/produits-ruche'
import { libelleTypeVente } from '@/lib/elevage/types-vente'
import { formatMontantDevise, formatNombre } from '@/lib/format-utils'
import { chargerMonnaiesVentesBrutes, monnaieVenteBrute } from '@/lib/comptabilite/devise-ecritures'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import type { Devise } from '@/lib/territoires'
import { avertissementAttenteLaitVente } from '@/lib/elevage/avertissement-lait-vente'
import { STATUT_ACTIF, effacementSortieSiActif } from '@/lib/elevage/sortie-animal'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { categorieFecVenteElevage } from '@/lib/comptabilite/categorie-fec'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

// Plafond d'une vente unitaire, à la saisie comme à la correction.
const PLAFOND_VENTE: Record<Devise, number> = { EUR: 100_000, XPF: 12_000_000 }

/**
 * Refus d'un total trop élevé pour être juste, dans la monnaie de la ferme. Le plafond valait
 * 100 000 quelle que soit la monnaie : en francs Pacifique (840 €), une vache ne se vendait pas.
 */
async function refusTotalAberrant(userId: string, total: number, calcul: (montant: (n: number) => string) => string) {
  if (!(total > PLAFOND_VENTE.EUR)) return null
  const devise = deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true } }))
  if (total <= PLAFOND_VENTE[devise]) return null
  const montant = (n: number) => formatMontantDevise(n, devise)
  return NextResponse.json({ error: `Montant à vérifier : ${calcul(montant)}, au-dessus de ${montant(PLAFOND_VENTE[devise])}. Corrigez la quantité ou le prix, ou enregistrez la vente en plusieurs fois.` }, { status: 400 })
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type')
    const dateDebut = searchParams.get('dateDebut')
    const dateFin = searchParams.get('dateFin')
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100') || 100, 1), PLAFOND_LISTE)
    // Revue 2026-09-28 : `annee=all` pour la liste de gestion d'un historique.
    const { annee, bornes } = lireAnnee(searchParams)

    const where: Prisma.VenteProduitWhereInput = { userId: session.user.id, annule: { not: true } }
    if (bornes) where.date = { ...bornes }
    if (type) where.type = type
    if (dateDebut || dateFin) where.date = { ...bornes, ...bornesPeriode(dateDebut, dateFin) }
    // Filtre par statut de paiement
    const payeParam = searchParams.get('paye')
    if (payeParam !== null) {
      where.paye = payeParam === 'true'
    }

    const ventes = await prisma.venteProduit.findMany({
      where,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: limit,
      include: {
        destination: true,
      },
    })

    // Stats agrégées
    const stats = await prisma.venteProduit.aggregate({
      where,
      _sum: { prixTotal: true },
      _count: true,
    })

    // Stats par type
    const statsParType = await prisma.venteProduit.groupBy({
      by: ['type', 'unite'],
      where,
      _sum: { prixTotal: true, quantite: true },
      _count: true,
    })

    const suivi = await chargerSuiviDesSources(session.user.id, {
      sources: ventes.filter((v) => !v.factureId).map((v) => ({ sourceType: 'vente_produit', sourceId: v.id })),
    })
    // La monnaie réelle de chaque vente : celle de sa facture, sinon celle de son écriture. Sans elle, l'écran
    // ne pouvait ni afficher ni additionner une vente facturée, et le chiffre d'affaires de l'atelier devenait
    // « — » dès la première facture, même dans une seule devise (fiche du 2026-12-31 ; même règle que Récoltes).
    const deviseCourante = ventes.length
      ? deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId: session.user.id }, select: { devise: true, territoire: true } }))
      : null
    const monnaies = await chargerMonnaiesVentesBrutes(session.user.id, ventes.map((v) => ({ sourceType: 'vente_produit' as const, id: v.id, factureId: v.factureId })), deviseCourante)
    const parType = new Map<string, { type: string; total: number; count: number; quantiteParUnite: Record<string, number> }>()
    for (const s of statsParType) {
      const ligne = parType.get(s.type) ?? { type: s.type, total: 0, count: 0, quantiteParUnite: {} }
      ligne.total += s._sum.prixTotal ?? 0
      ligne.count += s._count
      ligne.quantiteParUnite[s.unite] = (ligne.quantiteParUnite[s.unite] ?? 0) + (s._sum.quantite ?? 0)
      parType.set(s.type, ligne)
    }
    // Chiffre d'affaires net des avoirs, comme le tableau de bord et les revenus de la comptabilité : une vente
    // créditée en entier comptait encore ici pour son prix (contre-relecture du 2027-01-01). Les avoirs se
    // cherchent sur tout le filtre, pas sur la seule page chargée, puisque le total porte sur tout le filtre.
    const facturees = await prisma.venteProduit.findMany({ where: { AND: [where, { factureId: { not: null } }] }, select: { id: true, factureId: true, prixTotal: true, type: true } })
    const avoirs = await avoirsParVenteElevage(prisma, session.user.id, facturees)
    const arrondir2 = (n: number) => Math.round(n * 100) / 100
    let avoirsTTC = 0
    // Ventes créditées en entier : elles restent dans la liste, pas dans le panier moyen.
    let nbVentesCreditees = 0
    for (const v of facturees) {
      const part = avoirs.get(v.id) ?? 0
      if (!part) continue
      avoirsTTC += part
      if ((v.prixTotal ?? 0) > 0 && part >= (v.prixTotal ?? 0) - 0.005) nbVentesCreditees++
      const ligne = parType.get(v.type)
      if (ligne) ligne.total = arrondir2(ligne.total - part)
    }
    avoirsTTC = arrondir2(avoirsTTC)
    return NextResponse.json({
      // Sous cette portée, l'écran garde la clé d'une vente envoyée jusqu'à sa réponse : réponse perdue, page
      // rechargée, la même vente ressaisie sortait deux fois le stock et comptait deux recettes (fiche du 2026-12-31).
      porteeVente: porteeDeCreation('vente-elevage', session),
      data: (await enrichirVentesElevageReglements(session.user.id, ventes)).map((v) => ({
        ...v,
        modeReglement: suivi.parSource.get(cleSource('vente_produit', v.id))?.suivi.modeReglement ?? null,
        monnaie: monnaieVenteBrute(monnaies, { sourceType: 'vente_produit', id: v.id }, deviseCourante),
        // Ce que les avoirs ont repris de cette vente : l'écran le dit sous son total.
        avoirsTTC: avoirs.get(v.id) ?? 0,
      })),
      stats: {
        totalVentes: arrondir2((stats._sum.prixTotal || 0) - avoirsTTC),
        avoirsTTC,
        nbVentesCreditees,
        nbVentes: stats._count,
        parType: [...parType.values()].map((s) => {
          const unites = Object.keys(s.quantiteParUnite)
          return { ...s, quantite: unites.length === 1 ? s.quantiteParUnite[unites[0]] : null, unite: unites.length === 1 ? unites[0] : null }
        }),
      },
      meta: { year: annee, total: stats._count, affiches: ventes.length },
    })
  } catch (error) {
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/ventes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// La vente gardée sous sa clé peut avoir été annulée depuis : le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? (corps.data as { id?: unknown } | null)?.id : null
    return typeof id !== 'number' || (await prisma.venteProduit.count({ where: { id, userId, annule: { not: true } } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = venteProduitSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { date, type, description, quantite, unite, prixUnitaire, client, destinationId, paye, tauxTVA, cessionGratuite } = parsed.data
    if (date && venteTropEnAvance(date)) return NextResponse.json({ error: MESSAGE_VENTE_FUTURE, champ: 'date' }, { status: 422 })
    const tauxTVAFinal = tauxTVA ?? tauxTvaVenteProduitParDefaut(type)
    let notes = parsed.data.notes ?? null
    // Au centime : 0,347 kg × 24,90 € donnait 8,6403 €, repris tel quel par le
    // miroir, le KPI et la facture alors que le FEC arrondit ligne à ligne.
    // Au franc en francs Pacifique.
    const prixTotal = await montantExigible(session.user.id, quantite * prixUnitaire)

    // Ticket cms1vqsqu — vente d'animal vivant à 0 € sans garde-fou.
    // La validation stricte n'est appliquée QUE si le body porte le marqueur
    // `validationVente: true` (posé par le formulaire Ventes) : le flux
    // « Vendre » de la fiche animal (AnimauxTab) poste sans ce marqueur et ne
    // doit pas casser ; ses lignes à 0 € sont couvertes par le badge
    // « À qualifier » côté UI.
    if (type === 'animal_vivant' && parsed.data.validationVente === true) {
      if (!cessionGratuite && prixUnitaire <= 0) {
        return NextResponse.json(
          { error: 'Prix manquant pour une vente d\'animal vivant : saisissez un prix, ou cochez « Cession à titre gratuit » s\'il s\'agit d\'un don.' },
          { status: 400 }
        )
      }
      if (!client || !client.trim()) {
        return NextResponse.json(
          { error: 'Le nom de l\'acquéreur est requis pour la cession d\'un animal vivant (traçabilité).' },
          { status: 400 }
        )
      }
    }
    if (cessionGratuite && prixUnitaire > 0) {
      return NextResponse.json(
        { error: 'Une cession à titre gratuit n’a pas de prix : décochez « Cession à titre gratuit » ou mettez le prix à 0.' },
        { status: 400 }
      )
    }
    // Convention (pas de colonne cessionGratuite sur VenteProduit) : une
    // cession gratuite est matérialisée par prixTotal 0 + notes préfixées.
    const PREFIXE_CESSION = '[Cession gratuite]'
    if (cessionGratuite && !(notes ?? '').startsWith(PREFIXE_CESSION)) {
      notes = notes ? `${PREFIXE_CESSION} ${notes}` : PREFIXE_CESSION
    }

    // Ticket cmsoge7t9 — un lotFromageId posé sur un autre type contournerait le
    // décrément du stock de cave (la sortie n'est créée que pour type 'fromage').
    if (parsed.data.lotFromageId && type !== 'fromage') {
      return NextResponse.json(
        { error: 'Une vente liée à un lot de fromage doit être de type fromage' },
        { status: 400 }
      )
    }

    // Review caprin 2026-07-21 — vente de fromage : une action unique doit
    // décrémenter le stock de cave ET enregistrer la recette ET tracer le lot.
    // On valide l'appartenance du lot + le stock disponible AVANT la transaction.
    // La sortie de cave est dérivée de l'unité de vente (`sortieCaveDepuisVente`,
    // règle partagée avec la valorisation de la cave) : kg ou g → poids, pièce
    // ou unité → pièces ; toute autre unité est refusée en nommant le champ.
    let fromageSortie: { lotFromageId: string; nbPieces: number; poidsKg: number } | null = null
    if (type === 'fromage') {
      const lotFromageId = parsed.data.lotFromageId
      if (!lotFromageId) {
        return NextResponse.json(
          { error: 'Pour une vente de fromage, sélectionnez le lot de fabrication (traçabilité + stock de cave).' },
          { status: 400 }
        )
      }
      const sortie = sortieCaveDepuisVente(quantite, unite)
      if (!sortie.ok) {
        return NextResponse.json(
          { error: sortie.message, details: { fieldErrors: { [sortie.champ]: [sortie.message] } } },
          { status: 400 }
        )
      }
      const lot = await prisma.lotFromage.findFirst({
        where: { id: lotFromageId, userId: session.user.id },
        include: { mouvements: { select: { nbPieces: true, poidsKg: true } } },
      })
      if (!lot) {
        return NextResponse.json({ error: 'Lot de fromage introuvable dans votre cave.' }, { status: 400 })
      }
      const refus = refusVenteFromage(lot, date || new Date()) ?? refusStockFromage(stockDuLotFromage(lot), sortie.nbPieces, sortie.poidsKg)
      if (refus) {
        return NextResponse.json({ error: refus }, { status: 409 })
      }
      fromageSortie = { lotFromageId, nbPieces: sortie.nbPieces, poidsKg: sortie.poidsKg }
    }

    // Bug cmp8rzcjc (Marc 2026-05-16) — pour une vente d'animal vivant,
    // on exige que `animalId` référence un animal du cheptel de l'utilisateur
    // (statut actif), sinon on crée des ventes fantômes (ex: "Clochette"
    // alors qu'aucun animal ne s'appelle Clochette). On laisse les autres
    // types (oeufs/viande/lait/autre) passer sans contrainte animal.
    if (type === 'animal_vivant') {
      if (quantite !== 1) {
        return NextResponse.json({ error: 'Une vente individuelle porte sur un seul animal.' }, { status: 400 })
      }
      if (!parsed.data.animalId) {
        return NextResponse.json(
          { error: 'Pour une vente d\'animal vivant, sélectionnez un animal du cheptel.' },
          { status: 400 }
        )
      }
      const animal = await prisma.animal.findFirst({
        where: { id: parsed.data.animalId, userId: session.user.id },
        select: { id: true, statut: true },
      })
      if (!animal) {
        return NextResponse.json(
          { error: 'Animal introuvable dans votre cheptel.' },
          { status: 400 }
        )
      }
      if (animal.statut !== 'actif') {
        return NextResponse.json(
          { error: `Cet animal n'est plus actif (statut: ${animal.statut}). Impossible de l'enregistrer en vente.` },
          { status: 400 }
        )
      }
    }

    // QA 2026-05-15 — garde-fou anti-saisie aberrante : un test a fait
    // remonter en compta une ligne "999 999 douzaines d'œufs à 4€ = 4M€".
    const tropEleve = await refusTotalAberrant(session.user.id, prixTotal, (montant) => `${formatNombre(quantite, 3)} ${unite ?? 'unités'} × ${montant(prixUnitaire)} = ${montant(prixTotal)}`)
    if (tropEleve) return tropEleve

    // Bilan matière du lait (2026-11-03) : une vente de lait cru qui dépasse
    // le lait collecté sur 7 jours demande confirmation (422 confirmable).
    // Revue du 2026-12-19 : le contrôle se faisait avant la transaction ; deux
    // ventes simultanées de 8 L sur 10 L collectés passaient toutes les deux.
    // Il se fait sous le verrou du compte, comme pour une fabrication : la
    // seconde vente lit la première. Il ne réserve toujours aucun litre.
    const result = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      if (type === 'lait' && estVenteEnLitres(unite) && parsed.data.confirmerLaitIndisponible !== true) {
        const alerte = await verifierDisponibiliteLait(tx, session.user.id, {
          ajout: [{ jour: jourParis(date || new Date()), poste: 'venduCru', litres: quantite }],
        })
        if (alerte) throw new LaitIndisponibleError(alerte)
      }
      if (type === 'animal_vivant' && parsed.data.animalId) {
        await tx.$queryRaw`SELECT id FROM animaux WHERE id = ${parsed.data.animalId} AND user_id = ${session.user.id} FOR UPDATE`
        const animal = await tx.animal.findFirst({ where: { id: parsed.data.animalId, userId: session.user.id } })
        if (!animal || animal.statut !== 'actif') {
          throw new ErreurElevage("Cet animal n'est plus disponible à la vente. Rechargez le cheptel.")
        }
        // Née et arrivée le 2, une chevrette se vendait le 1er (fiche du 2027-01-01) : même garde que l'abattage.
        refuserSortieAvantEntree(date || new Date(), animal, { evenement: 'Vente', sujet: "de l'animal" })
      }
      // Œufs, miel ou fromage promis à une commande de la boutique : jugé après
      // la sortie, comme pour un bon de livraison (FB-YZENNB).
      const promesses = parsed.data.confirmerStockPromis === true ? null
        : await lirePromessesBoutique(tx, session.user.id, [fromageSortie ? 'fromage' : estVenteProduitRuche(type) ? 'ruche' : type])
      // Contrôle autoritatif sous verrou : le pré-contrôle ci-dessus améliore le
      // message, celui-ci empêche deux requêtes concurrentes de sur-vendre.
      if (fromageSortie) {
        const { lot: lotVerrouille, poidsKg } = await verrouillerEtVerifierStockFromage(
          tx,
          session.user.id,
          fromageSortie.lotFromageId,
          fromageSortie.nbPieces,
          fromageSortie.poidsKg,
          undefined,
          false,
          date || new Date(),
        )
        // Pièces d'un lot déjà sorti en partie au poids : même poids que par un
        // bon ou une commande, sinon le lot se viderait avant sa dernière pièce.
        fromageSortie.poidsKg = poidsKg
        // Même garde de date que le pré-contrôle, sur le lot relu sous verrou.
        const refusDate = refusVenteFromage(lotVerrouille, date || new Date())
        if (refusDate) throw new StockFromageError(refusDate)
        const retrait = (await blocagesFromages(tx, session.user.id, [fromageSortie.lotFromageId], date || new Date())).get(fromageSortie.lotFromageId)
        if (retrait) throw new StockFromageError(`Vente refusée. ${retrait}`)
        // Lait écarté dans ce lot : confirmation demandée, jamais de blocage.
        if (parsed.data.confirmerLaitEcarte !== true) {
          const ecarte = await laitEcarteDuLot(tx, session.user.id, fromageSortie.lotFromageId)
          if (ecarte) throw new FromageLaitEcarteError(ecarte)
        }
      }
      const vente = await tx.venteProduit.create({
        data: {
          userId: session.user.id,
          date: date || new Date(),
          type,
          description,
          quantite,
          unite,
          prixUnitaire,
          prixTotal,
          client,
          destinationId,
          paye,
          tauxTVA: tauxTVAFinal,
          notes,
          // Audit élevage 2026-06-11 — garder le lien vente→animal pour que
          // l'annulation puisse restaurer le statut de l'animal.
          animalId: type === 'animal_vivant' ? parsed.data.animalId ?? null : null,
          // Review caprin 2026-07-21 — traçabilité fromage vente→lot.
          lotFromageId: fromageSortie ? fromageSortie.lotFromageId : null,
        },
        include: {
          destination: true,
        },
      })

      if (type === 'oeufs') {
        await synchroniserStockOeufsVente(tx, {
          userId: session.user.id,
          venteId: vente.id,
          date: vente.date,
          quantite: vente.quantite,
          unite: vente.unite,
        })
      }
      if (estVenteProduitRuche(type)) {
        await synchroniserStockRucheVente(tx, {
          userId: session.user.id,
          venteId: vente.id,
          type: vente.type,
          date: vente.date,
          quantite: vente.quantite,
          unite: vente.unite,
        })
      }

      // Si vente d'animal vivant, mettre à jour le statut de l'animal
      if (type === 'animal_vivant' && parsed.data.animalId) {
        const animal = await tx.animal.findFirst({
          where: { id: parsed.data.animalId, userId: session.user.id },
        })
        if (animal) {
          await tx.animal.update({
            where: { id: animal.id },
            data: {
              statut: 'vendu',
              dateSortie: date || new Date(),
              causeSortie: 'Vente',
              ...(parsed.data.nExploitationDestination?.trim()
                ? { nExploitationDestination: parsed.data.nExploitationDestination.trim() }
                : {}),
            },
          })
        }
      }

      // Vente de fromage : sortie de cave liée (décrément de stock) + passage
      // du lot à 'ecoule' dès qu'il n'a plus de pièce en cave — même règle que
      // POST /mouvements-fromage (`recalerEtatLotFromage`).
      if (fromageSortie) {
        await tx.mouvementFromage.create({
          data: {
            userId: session.user.id,
            lotFromageId: fromageSortie.lotFromageId,
            date: date || new Date(),
            type: 'sortie_vente',
            nbPieces: fromageSortie.nbPieces,
            poidsKg: fromageSortie.poidsKg,
            venteProduitId: vente.id,
            notes: client ? `Vente ${client}` : null,
          },
        })
        await recalerEtatLotFromage(tx, session.user.id, fromageSortie.lotFromageId, 'sortie')
      }

      await createVenteFromVenteProduit(session.user.id, {
        id: vente.id,
        type: vente.type,
        description: vente.description,
        prixTotal: vente.prixTotal,
        quantite: vente.quantite,
        unite: vente.unite,
        prixUnitaire: vente.prixUnitaire,
        client: vente.client,
        date: vente.date,
        tauxTVA: vente.tauxTVA,
        paye: vente.paye,
        modeReglement: parsed.data.modeReglement,
      }, tx)
      await controlerPromessesBoutique(tx, session.user.id, promesses)

      return vente
    })
    invalidateKpi(session.user.id)

    // Review caprin 2026-07-22 — alerte (non bloquante) à la vente de LAIT CRU
    // s'il existe un délai d'attente lait actif.
    const warning = type === 'lait' ? await avertissementAttenteLaitVente(prisma, session.user.id, new Date(date || new Date())) : null

    return NextResponse.json({ data: result, warning }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    const refusPromis = corpsRefusStockPromis(error)
    if (refusPromis) return NextResponse.json(refusPromis.corps, { status: refusPromis.status })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof StockOeufsVenteError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof StockFromageError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof StockRucheError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof LaitIndisponibleError) return NextResponse.json(corpsLaitIndisponible(error.alerte), { status: 422 })
    if (error instanceof FromageLaitEcarteError) {
      return NextResponse.json({ error: error.message, code: CODE_FROMAGE_LAIT_ECARTE, details: error.alerte }, { status: 422 })
    }
    console.error('POST /api/elevage/ventes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

const VENTE_REGLEE = 'Cette vente a des paiements enregistrés. Dans Règlements, notez le remboursement du client, ou annulez le paiement saisi par erreur. La vente pourra ensuite être annulée.'

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.venteProduit.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Vente non trouvée' }, { status: 404 })
    }

    if (existing.annule) {
      return NextResponse.json({ error: 'Vente déjà annulée' }, { status: 409 })
    }

    // Audit élevage 2026-06-11 — annuler une vente d'animal vivant doit
    // rendre l'animal au cheptel (il restait 'vendu' définitivement).
    // On ne restaure que si l'animal est toujours en statut 'vendu'.
    const annulation = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      await tx.$queryRaw`SELECT id FROM ventes_produits WHERE id = ${existing.id} AND user_id = ${session.user.id} FOR UPDATE`
      const courante = await tx.venteProduit.findFirst({ where: { id: existing.id, userId: session.user.id } })
      if (!courante || courante.annule) throw new ErreurElevage('Vente déjà annulée ou introuvable. Rechargez la liste.')
      // La suppression vaut pour la vente affichée : demandée pour 12 œufs, elle annulait la vente
      // corrigée depuis à 18 et retirait ses 6,30 € du journal (fiche du 2026-12-31). Sans empreinte
      // (ancien écran), comme avant.
      if (etatVuPerime(request, vueVersion(courante))) throw new ErreurElevage(messageFicheChangee('Cette vente'), 409, CODE_FICHE_CHANGEE)
      // Symétrie annulation ↔ facture + miroir dans la même transaction.
      if (courante.factureId) {
        const liee = await annulerFactureLiee(tx, session.user.id, courante.factureId, searchParams.get('prudent') === '1')
        if (!liee.ok) return liee
      }
      // Vente réglée puis entièrement remboursée : elle s'annule si le retour est
      // confirmé, et ses paiements restent au journal (FB-0GSK8S).
      const remboursementConfirme = searchParams.get('retour') === '1'
      const suivi = courante.factureId ? null : await suiviReglementActif(tx, session.user.id, cleSourceReglement('vente', 'vente_produit', existing.id))
      if (suivi && suivi.regle > 0) throw new ErreurElevage(VENTE_REGLEE)
      if (suivi && !remboursementConfirme) throw new ErreurElevage(
        courante.type === 'animal_vivant'
          ? 'Le client a été remboursé en entier. Confirmez le retour de l’animal pour annuler la vente.'
          : 'Le client a été remboursé en entier. Confirmez le retour de la marchandise pour annuler la vente.',
        409, CODE_RETOUR_A_CONFIRMER,
      )
      await deleteAutoEntry('vente_produit', existing.id, 'vente', session.user.id, tx, { remboursementConfirme })

      // Soft-delete : marquer comme annule au lieu de supprimer
      await tx.venteProduit.update({
        where: { id: existing.id },
        data: { annule: true, dateAnnulation: new Date() },
      })
      if (courante.type === 'oeufs') {
        await supprimerStockOeufsVente(tx, session.user.id, existing.id)
      }
      if (estVenteProduitRuche(courante.type)) {
        await supprimerStockRucheVente(tx, session.user.id, existing.id)
      }

      if (courante.type === 'animal_vivant' && courante.animalId) {
        // La fiche ne redevient active que si plus aucune vente active ne la
        // vise : annuler l'une de deux ventes du même animal le réactivait
        // alors que l'autre courait toujours.
        const autreVente = await tx.venteProduit.findFirst({
          where: {
            userId: session.user.id, animalId: courante.animalId, type: 'animal_vivant',
            annule: { not: true }, id: { not: existing.id },
          },
          select: { id: true },
        })
        if (!autreVente) {
          await tx.animal.updateMany({
            where: { id: courante.animalId, userId: session.user.id, statut: 'vendu' },
            data: { statut: STATUT_ACTIF, ...effacementSortieSiActif(STATUT_ACTIF) },
          })
        }
      }

      // Vente de fromage annulée : supprimer la (les) sortie(s) de cave liée(s)
      // pour restaurer le stock, puis recalculer l'état du lot : épuisé par
      // cette vente, il retrouve l'état qu'il avait avant elle.
      let etatFromage: string | null = null
      if (courante.type === 'fromage' && courante.lotFromageId) {
        await verrouillerLotFromage(tx, session.user.id, courante.lotFromageId)
        await tx.mouvementFromage.deleteMany({
          where: { venteProduitId: existing.id, userId: session.user.id },
        })
        etatFromage = await recalerEtatLotFromage(tx, session.user.id, courante.lotFromageId, 'retour', 'affinage')
      }
      return { ok: true as const, etatFromage }
    })
    if (!annulation.ok) {
      return NextResponse.json({ error: annulation.raison }, { status: 409 })
    }
    invalidateKpi(session.user.id)

    return NextResponse.json({
      success: true,
      ...(annulation.etatFromage === 'affinage' ? { info: INFO_FROMAGE_REVENU_EN_AFFINAGE } : {}),
    })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, { status: error.status })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof StockOeufsVenteError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof StockRucheError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('DELETE /api/elevage/ventes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const { id, paye, client, notes } = body

    const mode = modeReglementSchema.safeParse(body.modeReglement)
    if (!mode.success || (paye !== undefined && typeof paye !== 'boolean')) {
      return NextResponse.json({ error: 'Règlement invalide' }, { status: 400 })
    }

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.venteProduit.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Vente non trouvée' }, { status: 404 })
    }

    // Une vente annulée ne se modifie plus : un PATCH recréait l'écriture
    // auto-compta (revenu fantôme) voire émettait une facture.
    if (existing.annule) {
      return NextResponse.json(
        { error: 'Vente annulée — modification impossible' },
        { status: 409 }
      )
    }

    // Review caprin 2026-07-21 — une vente de fromage est liée à une sortie de
    // cave (MouvementFromage) créée au POST ; le PATCH ne resynchronise pas le
    // stock. On interdit donc de changer la quantité/unité/type d'une vente
    // fromage (annuler + resaisir pour rester cohérent). Prix/paye/client/notes
    // restent modifiables (sans impact stock).
    if (existing.lotFromageId) {
      const changeStock =
        (body.quantite !== undefined && Number(body.quantite) !== existing.quantite) ||
        (body.unite !== undefined && body.unite !== existing.unite) ||
        (body.type !== undefined && body.type !== existing.type)
      if (changeStock) {
        return NextResponse.json(
          { error: 'Vente de fromage : la quantité/unité impacte le stock de cave. Annulez cette vente et resaisissez-la.' },
          { status: 409 }
        )
      }
    }

    // Les champs sont relus (recalcul du total, facture sur les valeurs
    // finales) : valeurs scalaires du modèle, pas des opérations Prisma.
    const updateData: Partial<VenteProduit> = {}
    if (paye !== undefined) updateData.paye = paye
    if (client !== undefined) updateData.client = client
    if (notes !== undefined) updateData.notes = notes

    // Audit 2026-07 (#15) : le PATCH ignorait date, type, quantité, prix,
    // unité et description — l'édition affichait un succès mais ne changeait
    // rien (CA/TVA/écriture auto calculés sur l'ancien prix). On les persiste.
    if (body.date !== undefined) {
      const date = new Date(body.date)
      if (!Number.isFinite(date.getTime())) return NextResponse.json({ error: 'Date invalide' }, { status: 400 })
      // Seulement si le jour change : une vente déjà datée d'avance reste modifiable.
      if (venteTropEnAvance(date) && jourChange(date, existing.date)) return NextResponse.json({ error: MESSAGE_VENTE_FUTURE, champ: 'date' }, { status: 422 })
      updateData.date = date
    }
    if (body.type !== undefined) {
      const typeParse = venteProduitTypeSchema.safeParse(body.type)
      if (!typeParse.success) {
        return NextResponse.json({ error: 'Type de vente invalide' }, { status: 400 })
      }
      updateData.type = typeParse.data
      if (typeParse.data !== existing.type) {
        return NextResponse.json({ error: 'Pour changer le type de produit, annulez cette vente puis saisissez une nouvelle vente.' }, { status: 409 })
      }
      if (body.tauxTVA === undefined && typeParse.data !== existing.type) {
        updateData.tauxTVA = tauxTvaVenteProduitParDefaut(typeParse.data)
      }
    }
    if (body.description !== undefined) updateData.description = body.description || null
    if (body.unite !== undefined) updateData.unite = body.unite
    if (body.quantite !== undefined) {
      const q = parseFloat(String(body.quantite))
      if (!Number.isFinite(q) || q <= 0) {
        return NextResponse.json({ error: 'Quantité invalide' }, { status: 400 })
      }
      updateData.quantite = q
    }
    if (body.prixUnitaire !== undefined) {
      const pu = parseFloat(String(body.prixUnitaire))
      if (!Number.isFinite(pu) || pu < 0) {
        return NextResponse.json({ error: 'Prix unitaire invalide' }, { status: 400 })
      }
      updateData.prixUnitaire = pu
    }
    if (body.tauxTVA !== undefined) {
      const t = parseFloat(String(body.tauxTVA))
      if (!Number.isFinite(t) || t < 0 || t > 100) return NextResponse.json({ error: 'TVA invalide' }, { status: 400 })
      updateData.tauxTVA = t
    }
    // Recalcul du total si quantité ou prix unitaire changent.
    if (updateData.quantite !== undefined || updateData.prixUnitaire !== undefined) {
      const q = updateData.quantite ?? existing.quantite
      const pu = updateData.prixUnitaire ?? existing.prixUnitaire
      // Quantité et prix renvoyés inchangés par le formulaire : le total déjà
      // enregistré (et facturé, encaissé) reste le sien (FB-5WCAQ8).
      updateData.prixTotal = q === existing.quantite && pu === existing.prixUnitaire ? arrondiEuros(existing.prixTotal)
        : await montantExigible(session.user.id, q * pu, { sourceType: 'vente_produit', id: existing.id, factureId: existing.factureId })
    }
    // Mêmes gardes que le POST, sur les valeurs finales : le PATCH acceptait
    // une quantité de 3 pour UN animal vivant (recette triplée, une seule tête
    // sortie), un total hors plafond et « payée » avec le mode « À crédit ».
    if (existing.type === 'animal_vivant' && updateData.quantite !== undefined && updateData.quantite !== 1) {
      return NextResponse.json({ error: 'Une vente individuelle porte sur un seul animal.', champ: 'quantite' }, { status: 400 })
    }
    const total = updateData.prixTotal
    const tropEleve = total === undefined ? null : await refusTotalAberrant(session.user.id, total, (montant) => `la vente fait ${montant(total)}`)
    if (tropEleve) return tropEleve
    if (updateData.unite !== undefined && (typeof updateData.unite !== 'string' || !updateData.unite.trim() || updateData.unite.length > 30)) {
      return NextResponse.json({ error: 'Unité invalide', champ: 'unite' }, { status: 400 })
    }
    if ((updateData.paye ?? existing.paye) === true && mode.data === 'À crédit') {
      return NextResponse.json(
        { error: 'Une vente à crédit reste à encaisser : décochez « Vente payée » ou choisissez le mode du règlement reçu.', champ: 'modeReglement' },
        { status: 400 },
      )
    }
    // Cohérence compta : une vente "Payé" ne peut pas être à 0 € (cf POST).
    // Ticket cms1vqsqu — exception : cession gratuite (convention notes
    // préfixées « [Cession gratuite] », il n'y a rien à encaisser).
    const payeFinal = updateData.paye ?? existing.paye
    if (existing.factureId) {
      const modifies = Object.entries(updateData).some(([champ, valeur]) => {
        if (champ === 'notes') return false
        const avant = existing[champ as keyof VenteProduit]
        return valeur instanceof Date && avant instanceof Date ? valeur.getTime() !== avant.getTime() : valeur !== avant
      })
      if (modifies || body.modeReglement !== undefined) {
        return NextResponse.json({ error: 'Cette vente est facturée. Suivez son règlement dans Factures ; une correction des montants passe par un avoir.', factureId: existing.factureId }, { status: 409 })
      }
    }
    const prixTotalFinal = updateData.prixTotal ?? existing.prixTotal
    const notesFinales = String((updateData.notes ?? existing.notes) ?? '')
    if (payeFinal === true && prixTotalFinal === 0 && !notesFinales.startsWith('[Cession gratuite]')) {
      return NextResponse.json(
        { error: 'Une vente payée ne peut pas être à zéro : décochez « Vente payée » ou saisissez un prix.' },
        { status: 400 }
      )
    }

    const userId = session.user.id

    // Bilan matière du lait (2026-11-03) : une correction qui change le volume,
    // l'unité ou le jour d'une vente de lait cru est recontrôlée, la vente
    // corrigée étant retirée de l'état d'arrivée. Réduire n'alerte jamais.
    // Revue du 2026-12-19 : contrôlé sous le verrou du compte, dans la
    // transaction (une vente concurrente échappait au contrôle fait avant).
    let controleLait: Parameters<typeof verifierDisponibiliteLait>[2] | null = null
    if (existing.type === 'lait' && body.confirmerLaitIndisponible !== true) {
      const dateFinale = updateData.date ?? existing.date
      const quantiteFinale = updateData.quantite ?? existing.quantite
      const uniteFinale = updateData.unite ?? existing.unite
      const change = dateFinale.getTime() !== existing.date.getTime()
        || quantiteFinale !== existing.quantite
        || uniteFinale !== existing.unite
      if (change && estVenteEnLitres(uniteFinale)) {
        const source = `vente:${existing.id}`
        controleLait = {
          ajout: [{ jour: jourParis(dateFinale), poste: 'venduCru', litres: quantiteFinale, source }],
          retirerSource: source,
          jours: [jourParis(existing.date)],
        }
      }
    }

    // Anti-double-facture : une vente déjà facturée ne peut pas générer
    // une seconde facture (l'ancienne resterait comptée dans KPI/TVA/FEC).
    if (body.creerFacture && existing.factureId) {
      return NextResponse.json(
        { error: 'Cette vente est déjà facturée', factureId: existing.factureId },
        { status: 409 }
      )
    }

    // Revue 2026-10-19, refus muet corrigé le 2026-10-23 — `creerFacture`
    // ignorait en silence la fiche d'un autre compte (ou disparue) : la facture
    // partait sans client, SIRET ni exonération, et la réponse disait « OK ».
    // Même contrôle que les PATCH de récolte et de bois, avant la transaction.
    if (body.creerFacture && (updateData.prixTotal ?? existing.prixTotal) && body.clientId != null && body.clientId !== '') {
      const clientIdFacture = Number(body.clientId)
      const clientOk = Number.isInteger(clientIdFacture)
        ? await prisma.client.findFirst({ where: { id: clientIdFacture, userId }, select: { id: true } })
        : null
      if (!clientOk) {
        return NextResponse.json({ error: 'Client introuvable', champ: 'clientId' }, { status: 400 })
      }
      body.clientId = clientIdFacture
    }

    // Transaction atomique : facture + update vente
    const vente = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      await tx.$queryRaw`SELECT id FROM ventes_produits WHERE id = ${existing.id} AND user_id = ${userId} FOR UPDATE`
      const courante = await tx.venteProduit.findFirst({ where: { id: existing.id, userId } })
      if (courante && versionFichePerimee(lecture.version, courante)) throw new FicheModifieeAilleurs('Vente', courante.version)
      const aChange = !courante || Object.entries(existing).some(([champ, avant]) => {
        const apres = courante[champ as keyof VenteProduit]
        return avant instanceof Date && apres instanceof Date ? avant.getTime() !== apres.getTime() : avant !== apres
      })
      if (aChange) {
        throw new ReglementVenteError('Cette vente a changé. Rechargez la liste avant de la modifier.')
      }
      if (controleLait) {
        const alerte = await verifierDisponibiliteLait(tx, userId, controleLait)
        if (alerte) throw new LaitIndisponibleError(alerte)
      }
      // Seulement si le jour change : une vente ancienne déjà incohérente reste modifiable.
      if (courante.type === 'animal_vivant' && courante.animalId && updateData.date && jourChange(updateData.date, courante.date)) {
        const animal = await tx.animal.findFirst({ where: { id: courante.animalId, userId }, select: { dateArrivee: true, dateNaissance: true } })
        if (animal) refuserSortieAvantEntree(updateData.date, animal, { evenement: 'Vente', sujet: "de l'animal" })
      }
      // FOOD-01 (revue du 2026-11-11) : corriger le jour d'une vente de fromage
      // repasse la garde de date de la vente directe, sous le verrou du lot.
      // Sans elle, une vente saisie dans les règles pouvait être redatée après
      // la DLC ou avant la fabrication du lot.
      if (courante.lotFromageId && updateData.date && updateData.date.getTime() !== courante.date.getTime()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:fromage:${courante.lotFromageId}`}))`
        const lot = await tx.lotFromage.findFirst({
          where: { id: courante.lotFromageId, userId },
          select: { dateFabrication: true, dlc: true, nbPieces: true, poidsTotalKg: true, mouvements: { select: { nbPieces: true, poidsKg: true, type: true, date: true, venteProduitId: true } } },
        })
        // Avancée avant un retour, la vente prendrait des pièces qui n'étaient pas en cave : jugée sans sa propre sortie.
        const sienne = (m: { venteProduitId: number | null }) => m.venteProduitId === courante.id
        const sortie = lot?.mouvements.filter(sienne) ?? []
        const refusDate = lot && (refusVenteFromage(lot, updateData.date) ?? (updateData.date < courante.date
          ? refusStockFromageALaDate({ ...lot, mouvements: lot.mouvements.filter((m) => !sienne(m)) }, sortie.reduce((s, m) => s + m.nbPieces, 0), sortie.reduce((s, m) => s + Number(m.poidsKg ?? 0), 0), updateData.date)
          : null))
        if (refusDate) throw new StockFromageError(refusDate)
      }
      if (!courante.factureId) {
        const recette = mode.data ? await tx.venteManuelle.findFirst({ where: { userId, auto: true, sourceType: 'vente_produit', sourceId: courante.id }, select: { modeReglement: true } }) : null
        const projection = await verifierPointageDetaille(tx, userId, cleSourceReglement('vente', 'vente_produit', courante.id), updateData.prixTotal ?? courante.prixTotal, typeof updateData.paye === 'boolean' ? updateData.paye : undefined, { voulu: mode.data, actuel: recette?.modeReglement })
        Object.assign(updateData, projection)
      }
      // Revue élevage 2026-07-21 — la facture était construite sur les ANCIENNES
      // valeurs (existing.*) même quand le même PATCH modifiait prix/quantité →
      // document légal ≠ vente ≠ compta. On facture sur les valeurs FINALES.
      const totalFinal = arrondiEuros(updateData.prixTotal ?? existing.prixTotal)
      if (body.creerFacture && totalFinal) {
        const typeF = updateData.type ?? existing.type
        const descF = updateData.description ?? existing.description
        const qteF = updateData.quantite ?? existing.quantite
        const uniteF = updateData.unite ?? existing.unite
        const puF = updateData.prixUnitaire ?? existing.prixUnitaire
        const dateF = updateData.date ?? existing.date
        // Audit #25 : `|| 5.5` transformait un taux 0 % explicite (exonéré) en
        // 5,5 %. On ne retombe sur 5,5 que si le taux est réellement absent.
        const tva = updateData.tauxTVA ?? existing.tauxTVA ?? 5.5
        // Même ventilation que la vente directe, l'aide CA3 et le FEC (FB-E1G6DS).
        const { montantHT: totalHT, montantTVA: totalTVA } = ventilerTTC(totalFinal, tva)

        const facture = await creerFacture(tx, {
          userId,
          // POSTREVIEW — Toujours 'facture' (la sémantique métier est dans objet/sourceType)
          type: 'facture', neeDUneVente: true,
          clientId: body.clientId || null,
          clientNom: (updateData.client !== undefined ? updateData.client : existing.client) || undefined,
          date: dateF, jourVente: dateF,
          // Libellé du produit, pas sa clé technique : la facture imprimait
          // « Vente de animal_vivant - … » ou « gelee_royale - … ».
          objet: descF ? `Vente — ${libelleTypeVente(typeF)} — ${descF}` : `Vente — ${libelleTypeVente(typeF)}`,
          totalHT,
          totalTVA,
          totalTTC: totalFinal,
          statut: payeFinal ? 'payee' : 'emise',
          // Déjà payée : l'argent est entré le jour de la vente, comme au FEC
          // avant la facture. Pointée payée dans la même demande : aujourd'hui.
          datePaiement: payeFinal ? (existing.paye ? dateF : new Date()) : null,
          modePaiement: body.modePaiement || modePaiementDepuisReglement(mode.data !== undefined ? mode.data : (await tx.venteManuelle.findFirst({ where: { userId, auto: true, sourceType: 'vente_produit', sourceId: existing.id }, select: { modeReglement: true } }))?.modeReglement),
          lignes: [{
            description: descF ? `${libelleTypeVente(typeF)} — ${descF}` : libelleTypeVente(typeF),
            quantite: qteF,
            unite: uniteF,
            prixUnitaire: puF / (1 + tva / 100),
            tauxTVA: tva,
            montantHT: totalHT,
            montantTVA: totalTVA,
            montantTTC: totalFinal,
            categorieComptable: categorieFecVenteElevage(typeF), atelier: 'elevage',
          }],
        })

        updateData.factureId = facture.id
      }

      // Œufs ou miel promis à la boutique : la correction d'une vente peut en
      // sortir davantage, elle se juge comme une nouvelle vente (FB-YZENNB).
      const typeFinal = updateData.type ?? existing.type
      const sortieCorrigee = typeFinal !== existing.type
        || (updateData.quantite ?? existing.quantite) !== existing.quantite
        || (updateData.unite ?? existing.unite) !== existing.unite
        || (updateData.date ?? existing.date).getTime() !== existing.date.getTime()
      const promesses = !sortieCorrigee || body.confirmerStockPromis === true ? null
        : await lirePromessesBoutique(tx, userId, [estVenteProduitRuche(typeFinal) ? 'ruche' : typeFinal])
      const updated = await tx.venteProduit.update({
        where: { id: parseInt(id) },
        data: { ...updateData, ...INCREMENT_VERSION },
        include: {
          destination: true,
        },
      })
      // Revue du 2026-11-04 — la vente d'un animal vivant pose sa date de
      // sortie (POST) ; corriger la date de la vente la laissait à l'ancienne,
      // et le registre d'élevage, la déclaration de sortie et l'inventaire
      // gardaient une sortie fausse. La sortie suit la vente, tant que
      // l'animal est bien sorti par elle ; la cause, texte libre de la fiche, n'en décide pas.
      if (updated.type === 'animal_vivant' && updated.animalId && updateData.date
        && updateData.date.getTime() !== existing.date.getTime()) {
        await tx.animal.updateMany({
          where: { id: updated.animalId, userId, statut: 'vendu' },
          data: { dateSortie: updateData.date },
        })
      }
      // Les sorties de stock d'une vente ne se refont que si la vente a changé
      // ce qu'elle sort : quantité, unité ou jour. Refaites à chaque PATCH, une
      // simple correction du client ou du règlement réattribuait les pontes avec
      // les blocages vétérinaires du jour : refus 409 « stock insuffisant » sur
      // une vente déjà livrée, ou traçabilité réécrite vers d'autres pontes.
      const sortieStockChange = updated.quantite !== existing.quantite
        || updated.unite !== existing.unite
        || updated.date.getTime() !== existing.date.getTime()
      if (existing.lotFromageId && updated.date.getTime() !== existing.date.getTime()) {
        // La sortie de cave suit la date corrigée de sa vente (quantité et unité
        // sont figées plus haut pour le fromage).
        await tx.mouvementFromage.updateMany({
          where: { userId, venteProduitId: existing.id },
          data: { date: updated.date },
        })
      }
      if (updated.type === 'oeufs' && !sortieStockChange) {
        // rien à refaire : les sorties existantes restent celles de la vente
      } else if (updated.type === 'oeufs') {
        await synchroniserStockOeufsVente(tx, {
          userId,
          venteId: updated.id,
          date: updated.date,
          quantite: updated.quantite,
          unite: updated.unite,
        })
      } else if (existing.type === 'oeufs') {
        await supprimerStockOeufsVente(tx, userId, existing.id)
      }
      if (estVenteProduitRuche(updated.type) && !sortieStockChange) {
        // idem : les sorties de la ruche ne bougent pas
      } else if (estVenteProduitRuche(updated.type)) {
        await synchroniserStockRucheVente(tx, {
          userId,
          venteId: updated.id,
          type: updated.type,
          date: updated.date,
          quantite: updated.quantite,
          unite: updated.unite,
        })
      } else if (estVenteProduitRuche(existing.type)) {
        await supprimerStockRucheVente(tx, userId, existing.id)
      }
      await createVenteFromVenteProduit(userId, {
        id: updated.id,
        type: updated.type,
        description: updated.description,
        prixTotal: updated.prixTotal,
        quantite: updated.quantite,
        unite: updated.unite,
        prixUnitaire: updated.prixUnitaire,
        client: updated.client,
        date: updated.date,
        tauxTVA: updated.tauxTVA,
        factureId: updated.factureId,
        paye: updated.paye,
        modeReglement: mode.data,
      }, tx)
      await controlerPromessesBoutique(tx, userId, promesses)
      return updated
    })
    invalidateKpi(userId)

    // Même avertissement qu'à l'enregistrement, quand le jour ou le volume a
    // changé. Il sort aussi après `confirmerLaitIndisponible` : cette
    // confirmation porte sur la quantité traite, pas sur un traitement.
    const laitRevu = vente.type === 'lait'
      && (jourParis(vente.date) !== jourParis(existing.date) || vente.quantite !== existing.quantite || vente.unite !== existing.unite)
    const warning = laitRevu ? await avertissementAttenteLaitVente(prisma, userId, vente.date) : null

    return NextResponse.json({ data: vente, warning })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    const refusPromis = corpsRefusStockPromis(error)
    if (refusPromis) return NextResponse.json(refusPromis.corps, { status: refusPromis.status })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ReglementVenteError) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof StockOeufsVenteError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof StockFromageError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof StockRucheError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof LaitIndisponibleError) return NextResponse.json(corpsLaitIndisponible(error.alerte), { status: 422 })
    console.error('PATCH /api/elevage/ventes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la modification', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
