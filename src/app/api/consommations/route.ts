/**
 * API Routes pour les Consommations
 * GET /api/consommations - Liste des sorties de stock
 * POST /api/consommations - Créer une sortie
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { z } from 'zod'
import { calculerStocksNet } from '@/lib/stocks-helpers'
import { uniteConsommation } from '@/lib/stocks/consommation-unite'
import { enregistrerSortieConsommation } from '@/lib/stocks/sortie-consommation'
import { compterLotsDuJournal } from '@/lib/stocks/sortie-lots'
import { UNITES_QUANTITE, type UniteQuantite } from '@/lib/recolte/projection'
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { periodeConsommations } from '@/lib/stocks/periode-consommations'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { MESSAGE_JOUR_INEXISTANT, jourCivilInexistant } from '@/lib/validations/jour-reel'

const JOUR_ISO = /^\d{4}-\d{2}-\d{2}$/

const consommationSchema = z.object({
  // Jour seul (« 2026-11-24 ») ou instant ISO. Un jour qui n'existe pas est refusé avant tout choix de
  // lot : « 2026-02-29 », lu comme le 1er mars, prélevait un lot récolté en mars (fiche du 2026-12-31).
  date: z.string()
    .refine((v) => JOUR_ISO.test(v) || !Number.isNaN(Date.parse(v)), 'date invalide')
    .refine((v) => !jourCivilInexistant(v), MESSAGE_JOUR_INEXISTANT)
    .optional(),
  especeId: z.string().min(1),
  quantite: z.number().positive(),
  // Unité validée contre le stock courant, puis figée sur la sortie.
  unite: z.enum(UNITES_QUANTITE as [UniteQuantite, ...UniteQuantite[]]).optional(),
  prix: z.number().min(0).optional(),
  destinationId: z.string().optional(),
  notes: z.string().max(1000).optional(),
  // Perte d'un lot désigné : ce qu'il reste d'un lot déjà livré en partie.
  recolteId: z.number().int().positive().optional(),
  // Don ou consommation d'un lot pesé pendant un délai avant récolte : décision confirmée à l'écran.
  confirmerDar: z.boolean().optional(),
  confirmerMisDeCote: z.boolean().optional(),
  // Empreinte des délais montrés avec le refus : la confirmation ne vaut que pour eux.
  darVu: z.string().max(40).optional(),
  // Don ou consommation qui prend un lot hors date, faute de lots encore à date : confirmé à l'écran.
  confirmerPeremption: z.boolean().optional(),
  peremptionVue: z.string().max(40).optional(),
})

// GET /api/consommations
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const periode = periodeConsommations(searchParams.get('start'), searchParams.get('end'))
    if (!periode.ok) {
      return NextResponse.json({ error: periode.error, champ: periode.champ }, { status: 400 })
    }
    const especeId = searchParams.get('espece')

    const consommations = await prisma.consommation.findMany({
      where: {
        userId: session!.user.id,
        ...(periode.date && { date: periode.date }),
        ...(especeId && { especeId })
      },
      include: {
        espece: {
          select: { id: true, nom: true, couleur: true }
        },
        destination: {
          select: { id: true, description: true }
        },
        // Lots de récolte que la sortie a pris (rendus au stock si elle est annulée).
        _count: { select: { lots: true } },
      },
      orderBy: { date: 'desc' },
    })
    // Un lot lié à un bon ou une facture sort par le journal, sans ce lien.
    const lotsJournal = await compterLotsDuJournal(prisma, session!.user.id, consommations.map((c) => c.id))

    // Calculer stocks nets
    const stocksNet = await calculerStocksNet(session!.user.id, especeId || undefined)

    // Les anciennes lignes sans unité sont des kg, même si le stock a changé.
    return NextResponse.json({
      // Portée opaque (personne, ferme) sous laquelle l'écran garde la clé d'une sortie envoyée, le
      // temps d'en recevoir la réponse : ni identifiant ni quantité ne restent dans le navigateur.
      porteeSortie: porteeDeCreation('sortie', session!),
      consommations: consommations.map((c) => ({
        ...c,
        unite: uniteConsommation(c),
        _count: { lots: (c._count?.lots ?? 0) + (lotsJournal.get(c.id) ?? 0) },
      })),
      stocksNet,
    })
  } catch (error) {
    console.error('GET /api/consommations error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des consommations' },
      { status: 500 }
    )
  }
}

// POST /api/consommations
// Une sortie prend les lots libres de l'espèce, du plus ancien au plus récent ;
// un don ou une consommation commence par ceux encore à date
// (`enregistrerSortieConsommation`, même règle que l'assistant et le MCP).
// La sortie gardée sous sa clé peut avoir été annulée depuis (ici ou sur un autre poste, pendant que sa
// réponse se perdait) : ressaisie, elle était annoncée « déjà enregistrée » alors que rien n'existait
// plus, et le stock restait surévalué (contre-revue du 2026-12-31). Le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.id : null
    return typeof id !== 'number' || (await prisma.consommation.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation
    const validated = consommationSchema.safeParse(body)
    if (!validated.success) {
      // Un refus de validation nomme son champ.
      const premiere = validated.error.issues[0]
      return NextResponse.json(
        {
          error: `Données invalides — ${premiere?.path.join('.') || 'corps'} : ${premiere?.message ?? 'valeur invalide'}`,
          details: validated.error.flatten(),
        },
        { status: 400 }
      )
    }

    const { date, ...data } = validated.data
    const sortie = await enregistrerSortieConsommation(session!.user.id, {
      ...data,
      date: date ? new Date(JOUR_ISO.test(date) ? `${date}T00:00:00.000Z` : date) : null,
    })
    if (!sortie.ok) {
      return NextResponse.json({
        error: sortie.error, ...(sortie.champ ? { champ: sortie.champ } : {}),
        ...(sortie.code ? { code: sortie.code } : {}), ...(sortie.darVu !== undefined ? { traitements: sortie.traitements ?? [], darVu: sortie.darVu } : {}),
        ...(sortie.peremptionVue !== undefined ? { peremptionVue: sortie.peremptionVue } : {}),
      }, { status: sortie.status })
    }

    const consommation = await prisma.consommation.findUniqueOrThrow({
      where: { id: sortie.consommationId },
      include: {
        espece: { select: { id: true, nom: true, couleur: true } },
        destination: { select: { id: true, description: true } },
      },
    })
    return NextResponse.json(
      { ...consommation, couvert: sortie.couvert, lots: sortie.lots, ...(sortie.avertissementComptage ? { avertissementComptage: sortie.avertissementComptage } : {}), ...(sortie.avertissementPeremption ? { avertissementPeremption: sortie.avertissementPeremption } : {}) },
      { status: 201 },
    )
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/consommations error:', error)
    const conflit = messageConflitStockCaisse(error)
    if (conflit) return NextResponse.json({ error: conflit }, { status: 409 })
    return NextResponse.json(
      { error: 'Erreur lors de la création de la consommation' },
      { status: 500 }
    )
  }
}
