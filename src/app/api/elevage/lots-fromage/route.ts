/**
 * API Lots Fromage (PROMPT 17).
 *
 * GET   ?year=2026
 * POST  crée un lot : numéro auto L-YYYY-Www-NN, affecte des collectes
 *       et décrémente le volume disponible (les collectes affectées
 *       perdent leur statut "disponible"). Date limite DLC ou DLUO, jamais
 *       avant le jour de fabrication.
 */

import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { jourCivilStocke } from '@/lib/jour-civil'
import { apresDemain, MESSAGE_FABRICATION_FUTURE } from '@/lib/interventions/date-realisee'
import { refusDatesLimitesFabrication } from '@/lib/elevage/date-limite-fromage'
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { lotFromageSchema } from '@/lib/validations/lait'
import { prochainNumeroLot } from '@/lib/lait'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { fromageVerrouille, HISTORIQUE_FROMAGE } from '@/lib/elevage/collecte-affectee'
import { corpsLaitIndisponible, jourParis, LaitIndisponibleError, verifierDisponibiliteLait, type MouvementLait } from '@/lib/elevage/bilan-lait'
import { formatNombre } from '@/lib/format-utils'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const year = parseInt(searchParams.get('year') || String(new Date().getFullYear()), 10)
  const start = new Date(year, 0, 1)
  const end = new Date(year, 11, 31, 23, 59, 59)

  const lots = await prisma.lotFromage.findMany({
    where: { userId: session.user.id, dateFabrication: { gte: start, lte: end } },
    orderBy: { dateFabrication: 'desc' },
    include: {
      collectes: { select: { id: true, date: true, quantiteLitres: true, animalId: true, lotId: true, ecarteAttente: true } },
      ventesProduit: { select: { id: true, date: true, quantite: true, prixTotal: true } },
    },
  })

  return NextResponse.json({ data: lots })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = lotFromageSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const data = parsed.data
    // Une date limite (DLC ou DLUO) ne précède pas la fabrication : l'étiquette
    // imprimait une date antérieure (D247). La DLC n'était pas saisissable
    // (revue du 2026-12-19) : elle était retirée sans erreur.
    const jourFabrication = jourCivilStocke(data.dateFabrication)
    if (apresDemain(data.dateFabrication)) return NextResponse.json({ error: MESSAGE_FABRICATION_FUTURE, champ: 'dateFabrication' }, { status: 422 })
    const refusDate = refusDatesLimitesFabrication(data.dateFabrication, { dlc: data.dlc, dluo: data.dluo })
    if (refusDate) return NextResponse.json(refusDate, { status: 422 })

    const result = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      const numero = await prochainNumeroLot(tx, session.user.id, data.dateFabrication)

      // Vérifie que les collectes existent, appartiennent au user et ne sont pas déjà affectées
      let collectesValides: typeof body.collecteIds = []
      let laitTransforme: MouvementLait[] = []
      if (data.collecteIds && data.collecteIds.length > 0) {
        const collectes = await tx.collecteLait.findMany({
          where: { id: { in: data.collecteIds }, userId: session.user.id },
        })
        if (collectes.length !== new Set(data.collecteIds).size) throw new ErreurElevage('Une ou plusieurs collectes sont introuvables dans votre élevage.', 400)
        const refusees = collectes.filter((c) => c.lotFromageId && c.lotFromageId.length > 0)
        if (refusees.length > 0) {
          throw new Error(`${refusees.length} collecte(s) déjà affectée(s) à un autre lot.`)
        }
        const ecartees = collectes.filter((c) => c.ecarteAttente)
        if (ecartees.length > 0) {
          throw new Error(`${ecartees.length} collecte(s) sont écartées (temps d'attente vétérinaire) — non transformables.`)
        }
        const bloquees = await chargerBlocages(tx, session.user.id, 'lait', collectes.map((c) => c.id), { le: data.dateFabrication })
        if (bloquees.size > 0) {
          const traite = collectes.find((c) => bloquees.has(c.id))!
          throw new ErreurElevage(`Traite du ${jourCivilStocke(traite.date)!.split('-').reverse().join('/')} bloquée : ${bloquees.get(traite.id)!.motif}. Levez le blocage ou retirez-la de la fabrication.`, 409)
        }
        // Revue du 2026-12-19 : une fabrication n'utilise pas le lait d'une
        // traite postérieure. L'écran borne déjà sa sélection ; le serveur
        // acceptait une fabrication du 3 avec le lait du 5. Jours civils
        // comparés, le jour même est accepté.
        if (jourFabrication) {
          const posterieures = collectes
            .map((c) => jourCivilStocke(c.date))
            .filter((jour): jour is string => jour != null && jour > jourFabrication)
            .sort()
          if (posterieures.length > 0) {
            const fr = (jour: string) => jour.split('-').reverse().join('/')
            throw new ErreurElevage(
              `Traite du ${fr(posterieures[0])} postérieure à la fabrication du ${fr(jourFabrication)} : un fromage ne peut pas contenir du lait trait après sa fabrication. Corrigez la date ou la sélection des collectes.`,
              422,
            )
          }
        }
        // Revue du 2026-11-01 — une collecte est affectée entière à un seul lot :
        // le volume déclaré doit être celui des collectes choisies. L'API
        // acceptait 1 L déclaré pour une collecte de 10 L, qui disparaissait
        // ensuite du lait disponible. L'écran envoie déjà cette somme.
        const volumeCollectes = collectes.reduce((total, c) => total + Number(c.quantiteLitres), 0)
        if (Math.abs(volumeCollectes - data.volumeLaitUtiliseL) > 0.01) {
          const litres = (v: number) => `${formatNombre(v, 2)} L`
          throw new ErreurElevage(
            `Le volume déclaré (${litres(data.volumeLaitUtiliseL)}) ne correspond pas aux collectes choisies (${litres(volumeCollectes)}). Une collecte est affectée en entier à une fabrication : déclarez ${litres(volumeCollectes)} ou changez la sélection.`,
            422,
          )
        }
        collectesValides = collectes.map((c) => c.id)
        laitTransforme = collectes.map((c): MouvementLait => ({ jour: jourParis(c.date), poste: 'transforme', litres: Number(c.quantiteLitres), consommeCollecte: true }))
      } else if (data.volumeLaitUtiliseL > 0) {
        laitTransforme = [{ jour: jourParis(data.dateFabrication), poste: 'transforme', litres: data.volumeLaitUtiliseL }]
      }

      // Bilan matière du lait (2026-11-03) : du lait déjà vendu ou livré sur
      // 7 jours ne peut pas aussi être transformé sans confirmation. Une
      // collecte compte à sa date ; sans collecte, le jour de fabrication.
      if (data.confirmerLaitIndisponible !== true) {
        const alerte = await verifierDisponibiliteLait(tx, session.user.id, { ajout: laitTransforme })
        if (alerte) throw new LaitIndisponibleError(alerte)
      }

      const lot = await tx.lotFromage.create({
        data: {
          userId: session.user.id,
          numeroLot: numero,
          dateFabrication: data.dateFabrication,
          typeFromage: data.typeFromage,
          volumeLaitUtiliseL: data.volumeLaitUtiliseL,
          nbPieces: data.nbPieces,
          poidsTotalKg: data.poidsTotalKg,
          dlc: data.dlc ?? null,
          dluo: data.dluo ?? null,
          statutBioSnapshot: data.statutBioSnapshot ?? null,
          traitementThermique: data.traitementThermique ?? 'cru',
          allergenes: data.allergenes ?? null,
          // Absent : mention par défaut de la base ; vide : aucun ingrédient après le lait.
          ...(data.ingredients !== undefined ? { ingredients: data.ingredients || null } : {}),
          numeroAgrement: data.numeroAgrement ?? null,
          notes: data.notes ?? null,
        },
      })

      if (collectesValides.length > 0) {
        await tx.collecteLait.updateMany({
          where: { id: { in: collectesValides } },
          data: { lotFromageId: lot.id },
        })
      }

      return lot
    })

    return NextResponse.json({ data: result }, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(err)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (err instanceof LaitIndisponibleError) return NextResponse.json(corpsLaitIndisponible(err.alerte), { status: 422 })
    if (err instanceof ErreurElevage) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('POST /api/elevage/lots-fromage error:', err)
    return NextResponse.json({ error: (err instanceof Error && err.message) || 'Erreur interne du serveur' }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })

  try {
    await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      const existing = await tx.lotFromage.findFirst({
        where: { id, userId: session.user.id },
        include: { _count: { select: { ...HISTORIQUE_FROMAGE, collectes: true } } },
      })
      if (!existing) throw new ErreurElevage('Lot non trouvé', 404)
      if (fromageVerrouille(existing._count)) {
        throw new ErreurElevage('Ce lot garde des ventes, même annulées, ou des sorties de cave : il ne se supprime plus, pour préserver la traçabilité.'
          + (existing._count.collectes ? ' Si son volume de lait est faux, utilisez « Corriger le volume » sous la traite concernée (onglet Collecte) : le fromage est corrigé avec elle.' : ''))
      }
      await tx.collecteLait.updateMany({ where: { lotFromageId: id, userId: session.user.id }, data: { lotFromageId: null } })
      // Avant le lot : effacées en cascade, un contrôle du stock chercherait un lot déjà parti.
      await tx.mouvementFromage.deleteMany({ where: { lotFromageId: id, userId: session.user.id, nbPieces: 0, poidsKg: 0 } })
      await tx.lotFromage.delete({ where: { id } })
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(err)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (err instanceof ErreurElevage) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('DELETE /api/elevage/lots-fromage error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
