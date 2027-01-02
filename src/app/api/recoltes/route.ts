/**
 * API Routes pour les Récoltes
 * GET /api/recoltes - Liste des recoltes
 * POST /api/recoltes - Créer une recolte
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { facturesCouvertes } from '@/lib/facture-utils'
import { creerRecoltes } from '@/lib/recolte/creation'
import { createRecolteSchema } from '@/lib/validations/recolte'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { lireUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'
import { ajouterQuantite, arrondirQuantitesPesees, formatQuantite, partKg, type QuantiteParUnite } from '@/lib/recolte/quantites'
import { posteDuLot } from '@/lib/recolte/sorties-a-part'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { chargerPrixVentesMoyens, valoriserLot } from '@/lib/recolte/valorisation'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'
import { stockBoutiqueDuLot } from '@/lib/comptabilite/conciliation-recoltes'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { chargerMonnaiesVentesBrutes, monnaieVenteBrute } from '@/lib/comptabilite/devise-ecritures'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { repartirAvoirsParLot } from '@/lib/comptabilite/avoirs-bois'
import { STATUTS_FACTURE_HORS_VENTES } from '@/lib/kpi/compta'

// GET /api/recoltes
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)

    // Pagination
    const page = parseInt(searchParams.get('page') || '1')
    // Plafond : un appelant qui veut « tout » le dit, mais une page reste bornée.
    const pageSize = Math.min(5000, Math.max(1, parseInt(searchParams.get('pageSize') || '50') || 50))
    const skip = (page - 1) * pageSize

    // Tri
    const sortBy = searchParams.get('sortBy') || 'date'
    const sortOrder = searchParams.get('sortOrder') || 'desc'

    // Filtres
    const search = searchParams.get('search') || ''
    const especeId = searchParams.get('especeId')
    const cultureId = searchParams.get('cultureId')
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const annee = searchParams.get('annee')
    // Revue du 2026-11-04 — l'écran Récoltes charge à part les lots EN STOCK
    // (sans plafond) et l'historique des sorties : sur une ferme de plusieurs
    // saisons, les 500 dernières récoltes ne contenaient plus les vieux lots
    // encore en stock.
    const statuts = (searchParams.get('statut') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => ['en_stock', 'vendu', 'consomme', 'perte', 'don', 'ecart', 'a_completer'].includes(s))

    // Construction du where - FILTRE PAR USER
    const where: Prisma.RecolteWhereInput = {
      userId: session!.user.id,
    }

    if (search) {
      where.OR = [
        { espece: { id: { contains: search, mode: 'insensitive' } } },
        { notes: { contains: search, mode: 'insensitive' } },
      ]
    }

    if (especeId) {
      where.especeId = especeId
    }

    if (cultureId) {
      where.cultureId = parseInt(cultureId)
    }

    if (statuts.length > 0) {
      where.AND = [{ statut: { in: statuts } }]
    }

    if (annee) {
      const year = parseInt(annee)
      const bornes = { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) }
      if (searchParams.get('anneeSur') === 'sortie') {
        // Une récolte d'août vendue en janvier appartient aux ventes de
        // janvier : rangée à l'année de sa récolte, elle manquait à leur
        // chiffre d'affaires (fiche du 2026-12-27).
        const sortie = (champ: 'dateVente' | 'dateSortie', statut: Prisma.RecolteWhereInput) => [
          { ...statut, [champ]: bornes },
          { ...statut, [champ]: null, date: bornes },
        ]
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : []),
          { OR: [...sortie('dateVente', { statut: 'vendu' }), ...sortie('dateSortie', { statut: { not: 'vendu' } })] },
        ]
      } else where.date = bornes
    } else if (dateFrom || dateTo) {
      where.date = bornesPeriode(dateFrom, dateTo)
    }

    // Requête avec comptage
    const [recoltes, total, stats, especesDistinctes, prixVentes] = await Promise.all([
      prisma.recolte.findMany({
        where,
        include: {
          produitsBoutique: { select: { id: true, stockDispo: true, unite: true } },
          espece: {
            include: { famille: true },
          },
          culture: {
            include: {
              variete: true,
              planche: true,
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: pageSize,
      }),
      prisma.recolte.count({ where }),
      // Statistiques globales, VENTILÉES PAR UNITÉ : un `_sum` sur `quantite`
      // additionnerait des tiges à des kilos dès qu'une espèce est comptée
      // autrement (2026-08-20).
      prisma.recolte.groupBy({
        by: ['unite'],
        where,
        _sum: { quantite: true },
        _count: { _all: true },
      }),
      // Espèces distinctes présentes dans les recoltes de l'utilisateur
      prisma.recolte.findMany({
        where: { userId: session!.user.id },
        select: { especeId: true, espece: { select: { nom: true } } },
        distinct: ['especeId'],
        orderBy: { especeId: 'asc' },
      }),
      // Ticket cmvnvaal2 — prix de vente moyens (espèce, unité) des 90 derniers
      // jours, toutes années et espèces : la valeur d'un lot ne dépend pas du
      // filtre de l'écran, elle est celle de Comptabilité > Stocks unifiés.
      chargerPrixVentesMoyens(prisma, session!.user.id),
    ])
    // Lots dont le stock vit en boutique, hors du stock de l'espèce : même
    // règle que lui. Seul un lot lié à la boutique peut l'être.
    const horsStock = new Set(
      recoltes.some((r) => (r.produitsBoutique?.length ?? 0) > 0) ? await chargerIdsRecoltesHorsStock(session!.user.id) : [],
    )

    // Valeur d'un lot EN STOCK par la règle unique (`valoriserLot`) : prix du
    // lot, fiche d'une espèce personnelle dans son unité, vente moyenne dans
    // l'unité du lot, catalogue et barème pour des kilos du catalogue. La
    // source est toujours dite (`aucune` = non valorisé) ; null = lot sorti.
    const couvertes = await facturesCouvertes(prisma, session!.user.id, recoltes.map((r) => r.factureId))
    const blocages = await chargerBlocages(prisma, session!.user.id, 'recolte', recoltes.filter((r) => r.statut === 'en_stock').map((r) => r.id))
    // Sorties du journal des lots suivis (livraison, perte, don…), par nature :
    // leur statut reste « en stock », le registre les montre à part. Seulement
    // s'il existe un tel lot.
    const lotsSuivis = recoltes.filter((r) => r.statut === 'en_stock' && r.stockDisponibleCommercial != null).map((r) => r.id)
    const sortiesParLot = new Map<number, Record<string, number>>()
    if (lotsSuivis.length) {
      const mouvements = await prisma.mouvementStockCommercial.groupBy({
        by: ['recolteId', 'nature'], where: { userId: session!.user.id, recolteId: { in: lotsSuivis } }, _sum: { quantite: true },
      })
      for (const m of mouvements) {
        if (m.recolteId == null) continue
        const sorties = sortiesParLot.get(m.recolteId) ?? {}
        sorties[m.nature] = (sorties[m.nature] ?? 0) + (m._sum.quantite ?? 0)
        sortiesParLot.set(m.recolteId, sorties)
      }
    }
    // Ventes : la devise de chacune (celle, figée, de sa facture ou de son
    // écriture) et les avoirs émis sur sa facture. Sans devise servie, l'écran
    // ne déduit rien du profil de la ferme, à raison : une vente facturée
    // s'affichait « — », prix et total, même en euros (fiche du 2026-12-31).
    // Seule la devise sort : pas l'instantané de l'émetteur.
    const vendues = recoltes.filter((r) => r.statut === 'vendu')
    const deviseCourante = vendues.length
      ? deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId: session!.user.id }, select: { devise: true, territoire: true } }))
      : null
    const monnaies = vendues.length
      ? await chargerMonnaiesVentesBrutes(session!.user.id, vendues.map((r) => ({ sourceType: 'recolte' as const, id: r.id, factureId: r.factureId })), deviseCourante)
      : new Map<string, null>()
    const facturees = vendues.filter((r) => r.factureId != null)
    const avoirs = facturees.length
      ? await prisma.facture.findMany({
          where: { userId: session!.user.id, type: 'avoir', statut: { notIn: STATUTS_FACTURE_HORS_VENTES }, factureOrigineId: { in: [...new Set(facturees.map((r) => r.factureId!))] } },
          select: { factureOrigineId: true, totalTTC: true },
        })
      : []
    const avoirsParLot = repartirAvoirsParLot(
      avoirs.map((a) => ({ factureOrigineId: a.factureOrigineId, montant: Number(a.totalTTC) || 0 })),
      facturees.map((r) => ({ id: r.id, factureId: r.factureId, montant: r.prixTotal ?? 0 })),
    )
    const vente = (r: (typeof recoltes)[number]) => r.statut !== 'vendu' ? {} : {
      monnaie: monnaieVenteBrute(monnaies, { sourceType: 'recolte', id: r.id }, deviseCourante),
      // Jamais plus que la vente : un avoir peut aussi couvrir d'autres lignes de la facture.
      avoirsTTC: Math.round(Math.min(r.prixTotal ?? 0, avoirsParLot.get(r.id) ?? 0) * 100) / 100,
    }
    const recoltesValorisees = recoltes.map((r) => ({
      ...r,
      ...vente(r),
      ...(sortiesParLot.has(r.id) ? { sorties: sortiesParLot.get(r.id) } : {}),
      blocage: blocages.get(r.id) ?? null,
      horsStock: horsStock.has(r.id),
      // Part confiée à la boutique et pas encore vendue, dans l'unité du lot ; `null` : elle n'en dit rien.
      stockBoutique: r.statut === 'en_stock' ? stockBoutiqueDuLot(r.unite, r.produitsBoutique) : null,
      // Facture annulée ou couverte par des avoirs : la vente peut s'annuler, le lot revient en stock.
      factureCouverte: couvertes.has(r.factureId!),
      valorisation:
        r.statut === 'en_stock'
          ? valoriserLot(
              {
                acteurId: session!.user.id,
                especeId: r.especeId,
                unite: r.unite,
                quantite: r.stockDisponibleCommercial ?? r.quantite,
                prixLot: r.prixKg,
                espece: r.espece,
              },
              prixVentes,
            )
          : null,
    }))

    const statsParUnite = arrondirQuantitesPesees(
      stats.reduce<QuantiteParUnite>(
        (acc, ligne) =>
          ajouterQuantite(acc, (ligne.unite ?? 'kg') as UniteQuantite, ligne._sum.quantite || 0),
        {},
      ),
    )

    // Espèce et variété embarquées : jamais l'id de l'auteur d'une entrée
    // partagée par un autre compte (revue 2026-10-20).
    return NextResponse.json({
      // Même portée que Stocks > Consommations : la perte d'un lot déjà livré part d'ici vers la même adresse,
      // et sa clé doit survivre au rechargement (fiche du 2026-12-31 : la même casse déduite deux fois).
      porteeSortie: porteeDeCreation('sortie', session!),
      data: masquerReferentielsEmbarques(recoltesValorisees, session!.user.id),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      stats: {
        // `totalQuantite` garde son nom et devient la PART EN KILOS ; la
        // ventilation complète vit dans `totalParUnite`.
        totalQuantite: partKg(statsParUnite),
        totalParUnite: statsParUnite,
        count: stats.reduce((somme, ligne) => somme + ligne._count._all, 0),
      },
      especes: especesDistinctes.map(e => ({ id: e.especeId, nom: e.espece.nom })),
    })
  } catch (error) {
    console.error('GET /api/recoltes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des récoltes' },
      { status: 500 }
    )
  }
}

// POST /api/recoltes
// La pesée gardée sous sa clé peut avoir été supprimée depuis : le réessai le dit, sans la refaire ni l'annoncer
// enregistrée. Triée ou vendue en partie, puis retirée du stock, elle laisse ses parts sorties : la repeser
// ajoutait au stock ce qui avait déjà été compté (fiche du 2027-01-02).
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const pesee = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps : null
    if (typeof pesee?.id !== 'number' || (await prisma.recolte.count({ where: { id: pesee.id, userId } })) > 0) return true
    // Ses parts ne la citent plus une fois supprimée, mais gardent son instant de saisie (`sortirDesLots`, vente partielle).
    const parts = typeof pesee.createdAt === 'string'
      ? await prisma.recolte.findMany({ where: { userId, createdAt: new Date(pesee.createdAt) }, orderBy: { id: 'asc' }, select: { quantite: true, unite: true, statut: true } }) : []
    if (!parts.length) return false
    // Nommée : sur un écran qui pèse plusieurs cultures, l'envoi resté sans réponse n'est pas toujours celui qu'on a sous les yeux.
    const espece = pesee.espece && typeof pesee.espece === 'object' && !Array.isArray(pesee.espece) ? pesee.espece : null
    const nom = typeof espece?.nom === 'string' ? espece.nom : typeof pesee.especeId === 'string' ? pesee.especeId : 'légumes'
    const poids = typeof pesee.quantite === 'number' ? `${formatQuantite(pesee.quantite, lireUniteQuantite(pesee.unite) ?? 'kg')} de ${nom}` : nom
    return { reste: `La pesée de ${poids} avait bien été enregistrée, puis elle a été retirée en partie : il en reste ${parts.map((p) => `${formatQuantite(p.quantite, (p.unite ?? 'kg') as UniteQuantite)} (${posteDuLot(p.statut)})`).join(' et ')}. Elle n’est pas refaite. Vérifiez ses lots dans Récoltes, puis corrigez le poids si besoin : un nouvel appui enregistre ce qui est saisi.` }
  },
})

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    // Le formulaire exprime déjà la quantité dans l'unité de la ferme.
    // Son schéma retire toute unité client, comme avant la mutualisation.
    const corps = await request.json()
    const validation = createRecolteSchema.safeParse(corps)
    if (!validation.success) return NextResponse.json({ error: 'Données invalides', details: validation.error.flatten() }, { status: 400 })
    // L'unité que l'écran affichait ne choisit rien : elle sert à refuser une
    // quantité saisie dans une unité qui a changé depuis (autre onglet). 3 kg
    // devenaient 3 tiges (équipe debug, D124).
    const uniteAttendue = typeof corps?.uniteAttendue === 'string' ? corps.uniteAttendue : undefined
    const resultat = await creerRecoltes(session!.user.id, [{ ...validation.data, ...(uniteAttendue ? { unite: uniteAttendue } : {}) }])
    if (!resultat.ok) {
      return NextResponse.json({ error: resultat.error, ...('champ' in resultat ? { champ: resultat.champ } : {}), ...('unite' in resultat ? { unite: resultat.unite } : {}) }, { status: 400 })
    }
    return NextResponse.json(masquerReferentielsEmbarques(resultat.recoltes[0], session!.user.id), { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/recoltes error:', error)
    return NextResponse.json({ error: 'Erreur lors de la création de la récolte' }, { status: 500 })
  }
}
