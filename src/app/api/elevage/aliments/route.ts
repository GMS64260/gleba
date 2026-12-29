/**
 * API Aliments (multi-tenancy via UserStockAliment)
 * GET /api/elevage/aliments - Liste des aliments avec stock per-user
 * POST /api/elevage/aliments - Créer un aliment + stock per-user
 * PATCH /api/elevage/aliments - Mettre à jour le stock per-user
 */

import { finJourCivil } from '@/lib/jour-civil'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { MESSAGE_ALIMENT_INACCESSIBLE, alimentAccessible } from '@/lib/elevage/aliment-accessible'
import { lireNombreSaisi } from '@/lib/saisie/nombre'
import { formatNombre } from '@/lib/format-utils'
import { SELECT_FOURNISSEUR_SANS_BANQUE } from '@/lib/comptabilite/fournisseur-public'
import { MESSAGE_FOURNISSEUR_INACCESSIBLE, fournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'

const LIBELLES_MESURES = {
  stock: 'Stock', prix: 'Prix', stockMin: 'Seuil d’alerte', proteines: 'Protéines', energie: 'Énergie', ufl: 'UFL', pdin: 'PDIN', pdie: 'PDIE', uel: 'UEL',
}
type Mesure = keyof typeof LIBELLES_MESURES

/**
 * Vide ou null : non renseigné ; absent : non modifié. Illisible ou négatif :
 * refusé. « 12,5. » devenait null et effaçait le stock, « -15 » s'enregistrait
 * (revue du 2026-12-27).
 */
function lireMesures<C extends Mesure>(brutes: Record<C, unknown>): { mesures: Partial<Record<C, number | null>> } | { refus: NextResponse } {
  const mesures: Partial<Record<C, number | null>> = {}
  for (const champ of Object.keys(brutes) as C[]) {
    const brut = brutes[champ]
    if (brut === undefined) continue
    const lu = typeof brut === 'string' || typeof brut === 'number' || brut === null ? lireNombreSaisi(brut) : NaN
    if (lu !== null && !(lu >= 0)) {
      return { refus: NextResponse.json({ error: `${LIBELLES_MESURES[champ]} : valeur illisible ou négative. Indiquez un nombre, par exemple 12,5. Rien n’a été enregistré.`, champ }, { status: 400 }) }
    }
    mesures[champ] = lu
  }
  return { mesures }
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type')

    const where: Prisma.AlimentWhereInput = { OR: [{ ownerUserId: null }, { ownerUserId: userId }] }
    if (type) where.type = type

    // Fenêtre de 30 j pour estimer la consommation moyenne journalière (→ jours
    // d'autonomie). GAP P0 review caprin 2026-07-22.
    const FENETRE_J = 30
    const depuis = new Date(Date.now() - FENETRE_J * 86_400_000)

    const [aliments, consoParAliment] = await Promise.all([
      prisma.aliment.findMany({
        where,
        orderBy: { nom: 'asc' },
        include: {
          fournisseur: {
            select: { id: true, nom: true, contact: true },
          },
          _count: {
            select: { consommations: { where: { userId } } },
          },
          userStocks: {
            where: { userId },
            select: {
              stock: true,
              dateStock: true,
              stockMin: true,
              prix: true,
            },
          },
        },
      }),
      // Consommation de l'utilisateur par aliment sur la fenêtre (scopé userId).
      prisma.consommationAliment.groupBy({
        by: ['alimentId'],
        // Une distribution datée de demain n'est pas un historique : elle
        // entrait dans la consommation moyenne et faussait l'autonomie (D133).
        where: { userId, date: { gte: depuis, lte: finJourCivil(new Date()) } },
        _sum: { quantite: true },
        _min: { date: true },
      }),
    ])

    const consoMoyJourParAliment = new Map<string, number>()
    for (const c of consoParAliment) {
      const total = Number(c._sum.quantite || 0)
      const premierJour = c._min.date
      const joursObserves = premierJour
        ? Math.min(FENETRE_J, Math.max(1, Math.ceil((Date.now() - premierJour.getTime()) / 86_400_000)))
        : FENETRE_J
      if (total > 0) consoMoyJourParAliment.set(c.alimentId, total / joursObserves)
    }

    // Fusionner les données de stock per-user avec les données de reference
    const alimentsWithUserStock = aliments.map(a => {
      const stock = a.userStocks[0]?.stock ?? null
      const consoMoyJour = consoMoyJourParAliment.get(a.id) ?? null
      // Autonomie : jours restants au rythme moyen des 30 derniers jours + date
      // de rupture estimée. null si pas de conso récente ou pas de stock.
      const joursAutonomie =
        stock != null && consoMoyJour != null && consoMoyJour > 0
          ? Math.floor(stock / consoMoyJour)
          : null
      const dateRupture =
        joursAutonomie != null ? new Date(Date.now() + joursAutonomie * 86_400_000).toISOString() : null
      return {
        id: a.id,
        nom: a.nom,
        type: a.type,
        especesCibles: a.especesCibles,
        proteines: a.proteines,
        energie: a.energie,
        // PROMPT 25 — valeurs alimentaires INRA pour le calcul de ration
        ufl: a.ufl,
        pdin: a.pdin,
        pdie: a.pdie,
        uel: a.uel,
        prix: a.userStocks[0]?.prix ?? a.prix,
        stock,
        stockMin: a.userStocks[0]?.stockMin ?? a.stockMin,
        dateStock: a.userStocks[0]?.dateStock ?? null,
        consoMoyJour: consoMoyJour != null ? Math.round(consoMoyJour * 100) / 100 : null,
        joursAutonomie,
        dateRupture,
        fournisseur: a.fournisseur,
        description: a.description,
        origine: a.origine,
        _count: a._count,
      }
    })

    // Aliments avec stock bas
    const alimentsStockBas = alimentsWithUserStock.filter(
      a => a.stock !== null && a.stockMin !== null && a.stock <= a.stockMin
    )

    return NextResponse.json({
      data: alimentsWithUserStock,
      stats: {
        total: alimentsWithUserStock.length,
        stockBas: alimentsStockBas.length,
      },
    })
  } catch (error) {
    console.error('GET /api/elevage/aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const body = await request.json()
    const {
      id,
      nom,
      type,
      especesCibles,
      proteines,
      energie,
      ufl,
      pdin,
      pdie,
      uel,
      prix,
      stock,
      stockMin,
      fournisseurId,
      description,
    } = body
    if (!id || !nom) {
      return NextResponse.json(
        { error: 'ID et nom requis' },
        { status: 400 }
      )
    }

    const lues = lireMesures({ stock, prix, stockMin, proteines, energie, ufl, pdin, pdie, uel })
    if ('refus' in lues) return lues.refus
    const { stock: parsedStock = null, prix: parsedPrix = null, stockMin: parsedStockMin = null, ...valeurs } = lues.mesures

    if (fournisseurId && (typeof fournisseurId !== 'string' || !await fournisseurAccessible(userId, fournisseurId))) {
      return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 400 })
    }

    // Créer un aliment privé + stock per-user en transaction. Les aliments
    // officiels restent administrés hors de cette route utilisateur.
    const [aliment] = await prisma.$transaction([
      prisma.aliment.create({
        data: {
          id,
          nom,
          type,
          especesCibles,
          ...valeurs,
          prix: parsedPrix,
          fournisseurId,
          description,
          ownerUserId: userId,
          origine: 'prive',
        },
        include: {
          fournisseur: { select: SELECT_FOURNISSEUR_SANS_BANQUE },
        },
      }),
      // Le seuil d'alerte seul compte aussi : sans stock saisi, il était perdu.
      ...(parsedStock !== null || parsedStockMin !== null ? [
        prisma.userStockAliment.create({
          data: {
            userId,
            alimentId: id,
            stock: parsedStock,
            dateStock: parsedStock !== null ? new Date() : null,
            stockMin: parsedStockMin,
            prix: parsedPrix,
          },
        }),
      ] : []),
    ])

    return NextResponse.json({ data: aliment }, { status: 201 })
  } catch (error) {
    console.error('POST /api/elevage/aliments error:', error)
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'Un aliment avec cet ID existe déjà' },
        { status: 409 }
      )
    }
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/** Stock modifié (distribution, achat, autre onglet) depuis l'ouverture de la correction. */
class StockChange extends Error {
  constructor(readonly stockActuel: number | null) { super(`Le stock a changé pendant votre saisie : il est maintenant ${stockActuel === null ? 'non renseigné' : `de ${formatNombre(stockActuel, 3)} kg`}. Vérifiez votre quantité, puis validez de nouveau.`) }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const body = await request.json()
    const { id, stock, prix, stockMin } = body

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }
    // Audit 2026-10-19 — le stock ne se tient que sur un aliment officiel ou
    // privé du compte, jamais sur l'aliment privé d'un autre.
    if (typeof id !== 'string' || !await alimentAccessible(userId, id)) {
      return NextResponse.json({ error: MESSAGE_ALIMENT_INACCESSIBLE, champ: 'id' }, { status: 404 })
    }

    const lues = lireMesures({ stock, prix, stockMin })
    if ('refus' in lues) return lues.refus
    const { stock: stockN, prix: prixN, stockMin: stockMinN } = lues.mesures
    // `stockLu` : solde affiché quand la correction a commencé. Une distribution
    // saisie entre-temps ne doit pas être annulée par la correction.
    const stockLu = Object.prototype.hasOwnProperty.call(body, 'stockLu') ? lireNombreSaisi(body.stockLu) : undefined

    // Mettre à jour le stock per-user via upsert
    const userStock = await prisma.$transaction(async (tx) => {
    if (stockN !== undefined && stockLu !== undefined) {
      await tx.$queryRaw`SELECT stock FROM user_stock_aliments WHERE user_id = ${userId} AND aliment_id = ${id} FOR UPDATE`
      const actuel = (await tx.userStockAliment.findUnique({ where: { userId_alimentId: { userId, alimentId: id } }, select: { stock: true } }))?.stock ?? null
      if (actuel === null ? stockLu !== null : stockLu === null || Math.abs(actuel - stockLu) > 1e-6) throw new StockChange(actuel)
    }
    return tx.userStockAliment.upsert({
      where: { userId_alimentId: { userId, alimentId: id } },
      create: {
        userId,
        alimentId: id,
        stock: stockN ?? null,
        prix: prixN ?? null,
        stockMin: stockMinN ?? null,
        dateStock: stock !== undefined ? new Date() : null,
      },
      update: {
        stock: stockN,
        prix: prixN,
        stockMin: stockMinN,
        dateStock: stock !== undefined ? new Date() : undefined,
      },
    })
    })

    return NextResponse.json({ data: userStock })
  } catch (error) {
    if (error instanceof StockChange) return NextResponse.json({ error: error.message, code: 'STOCK_CHANGE', stockActuel: error.stockActuel }, { status: 409 })
    console.error('PATCH /api/elevage/aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
