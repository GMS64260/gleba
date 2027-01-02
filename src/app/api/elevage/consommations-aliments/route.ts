import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Consommations d'aliments (elevage)
 * GET /api/elevage/consommations-aliments - Liste avec filtres
 * POST /api/elevage/consommations-aliments - Créer + décrémenter stock
 * DELETE /api/elevage/consommations-aliments - Supprimer + ré-incrémenter stock
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, lireVersionLue } from '@/lib/api/version-fiche'
import { FicheChangee, exigerFicheVue } from '@/lib/api/suppression-vue'
import { Prisma } from '@prisma/client'
import { lireAnnee } from '@/lib/api/annee'
import { createDepenseFromConsommationAliment, deleteAutoEntry } from '@/lib/auto-compta'
import { invalidateKpi } from '@/lib/kpi'
import { consommationAlimentSchema } from '@/lib/validations/consommation-aliment'
import { MESSAGE_ALIMENT_INACCESSIBLE, alimentAccessible } from '@/lib/elevage/aliment-accessible'
import { jourChange } from '@/lib/elevage/chronologie'
import { refuserAvantEntree } from '@/lib/elevage/avant-entree.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { apresDemain, MESSAGE_CONSOMMATION_ALIMENT_FUTURE } from '@/lib/interventions/date-realisee'
import { formatNombre } from '@/lib/format-utils'
import { bornesPeriode, refusDatesFiltre } from '@/lib/api/dates-filtre'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const { searchParams } = new URL(request.url)
    const alimentId = searchParams.get('alimentId')
    const lotId = searchParams.get('lotId')
    const animalId = searchParams.get('animalId')
    const dateDebut = searchParams.get('dateDebut')
    const dateFin = searchParams.get('dateFin')
    const refusDates = refusDatesFiltre(searchParams, 'dateDebut', 'dateFin')
    if (refusDates) return refusDates
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100') || 100, 1), 1000)
    // Revue 2026-09-28 : `annee=all` pour la liste de gestion d'un historique.
    const { annee, bornes } = lireAnnee(searchParams)

    const where: Prisma.ConsommationAlimentWhereInput = { userId }
    if (bornes) where.date = { ...bornes }
    if (alimentId) where.alimentId = alimentId
    if (lotId) where.lotId = parseInt(lotId)
    if (animalId) where.animalId = parseInt(animalId)
    if (dateDebut || dateFin) where.date = { ...bornes, ...bornesPeriode(dateDebut, dateFin) }

    const consommations = await prisma.consommationAliment.findMany({
      where,
      orderBy: { date: 'desc' },
      take: limit,
      include: {
        aliment: {
          select: { id: true, nom: true, type: true },
        },
        lot: {
          select: { id: true, nom: true },
        },
        animal: {
          select: { id: true, nom: true, identifiant: true },
        },
      },
    })

    // Stats agrégées
    const stats = await prisma.consommationAliment.aggregate({
      where,
      _sum: { quantite: true },
      _count: true,
    })

    // Répartition par aliment
    const parAliment = await prisma.consommationAliment.groupBy({
      by: ['alimentId'],
      where,
      _sum: { quantite: true },
      _count: true,
    })

    // Récupérer les noms d'aliments
    const alimentIds = parAliment.map(a => a.alimentId)
    const aliments = await prisma.aliment.findMany({
      where: { id: { in: alimentIds } },
      select: { id: true, nom: true },
    })
    const alimentMap = new Map(aliments.map(a => [a.id, a.nom]))

    return NextResponse.json({
      data: consommations,
      stats: {
        totalKg: stats._sum.quantite || 0,
        nbEnregistrements: stats._count,
        parAliment: parAliment.map(a => ({
          alimentId: a.alimentId,
          nom: alimentMap.get(a.alimentId) || a.alimentId,
          totalKg: a._sum.quantite || 0,
          count: a._count,
        })),
      },
      // `total` est le nombre réel d'enregistrements de la période, pas la
      // longueur de la page : l'écran sait ainsi qu'une liste est tronquée.
      meta: { year: annee, total: stats._count, affiches: consommations.length },
    })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/consommations-aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/** Refus de stock levé dans la transaction, rendu en 422 : rien n'est écrit tant qu'il n'est pas confirmé. */
class RefusStockAliment extends Error {
  constructor(readonly corps: object) { super('stock') }
}

/**
 * Une distribution ne fait pas passer le stock en négatif sans confirmation (`overrideStock`, retours du
 * 2026-05-16), et un aliment dont le stock n'a jamais été renseigné le dit sous son propre code
 * (2026-05-25). À appeler sous `verrouillerReglements` : lu avant la transaction, le même stock de 12 kg
 * laissait passer deux distributions envoyées ensemble, 7 kg et 6 kg, sans question (fiche du 2027-01-01).
 */
async function exigerStockAliment(
  tx: Prisma.TransactionClient,
  userId: string,
  alimentId: string,
  retrait: number,
  geste: 'saisie' | 'correction',
): Promise<void> {
  const existant = await tx.userStockAliment.findUnique({
    where: { userId_alimentId: { userId, alimentId } },
    select: { stock: true },
  })
  if (existant === null) {
    throw new RefusStockAliment({
      error: 'Stock non initialisé',
      code: 'STOCK_NON_INITIALISE',
      details: { message: `Le stock de cet aliment n'a jamais été renseigné. Initialisez-le d'abord depuis l'onglet « Stocks » (ou confirmez pour enregistrer la ${geste === 'saisie' ? 'consommation' : 'correction'} et laisser le stock partir en négatif).` },
    })
  }
  const stockActuel = existant.stock ?? 0
  if (stockActuel - retrait >= 0) return
  const apres = formatNombre(stockActuel - retrait, 3)
  throw new RefusStockAliment({
    error: 'Stock insuffisant',
    code: 'STOCK_INSUFFISANT',
    details: {
      stockActuel,
      quantiteDemandee: retrait,
      manque: Math.round((retrait - stockActuel) * 100) / 100,
      message: geste === 'saisie'
        ? `Stock actuel : ${formatNombre(stockActuel, 3)} — ${formatNombre(retrait, 3)} consommé(s) ferait passer le stock à ${apres}. Approvisionnez le stock ou cochez « forcer » pour confirmer.`
        : `Stock actuel : ${formatNombre(stockActuel, 3)} — cette correction en retire ${formatNombre(retrait, 3)} de plus et ferait passer le stock à ${apres}. Approvisionnez le stock ou confirmez pour forcer.`,
    },
  })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const body = await request.json()

    // Validation
    const result = consommationAlimentSchema.safeParse(body)
    if (!result.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: result.error.flatten() },
        { status: 400 }
      )
    }

    const { alimentId, lotId, animalId, date, quantite, notes } = result.data
    const overrideStock = (body as { overrideStock?: boolean })?.overrideStock === true
    if (apresDemain(date)) {
      return NextResponse.json({ error: MESSAGE_CONSOMMATION_ALIMENT_FUTURE, champ: 'date' }, { status: 422 })
    }

    // Review caprin 2026-07-21 — valider l'appartenance du lot (IDOR-lite) :
    // sans ça, une conso pouvait être affectée au lot d'un autre compte ou à un
    // lot inexistant (les animaux, eux, validaient déjà via isAssignableAnimalLot).
    if (lotId != null) {
      const lot = await prisma.lotAnimaux.findFirst({ where: { id: lotId, userId }, select: { id: true } })
      if (!lot) return NextResponse.json({ error: 'Lot introuvable dans votre cheptel.' }, { status: 400 })
    }
    if (animalId != null) {
      const animal = await prisma.animal.findFirst({ where: { id: animalId, userId }, select: { id: true } })
      if (!animal) return NextResponse.json({ error: 'Animal introuvable dans votre cheptel.' }, { status: 400 })
    }
    // Audit 2026-10-19 — l'aliment aussi : officiel ou privé du compte.
    if (!await alimentAccessible(userId, alimentId)) {
      return NextResponse.json({ error: MESSAGE_ALIMENT_INACCESSIBLE, champ: 'alimentId' }, { status: 400 })
    }

    // Transaction : créer la consommation + décrémenter le stock
    const consommation = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Avant le stock : rien ne sert de confirmer une sortie pour des animaux pas encore arrivés.
      await refuserAvantEntree(tx, userId, { lotId, animalId }, date, 'Distribution')
      if (!overrideStock) await exigerStockAliment(tx, userId, alimentId, quantite, 'saisie')
      const created = await tx.consommationAliment.create({
        data: {
          userId,
          alimentId,
          lotId: lotId ?? null,
          animalId: animalId ?? null,
          date,
          quantite,
          notes: notes ?? null,
        },
        include: {
          aliment: { select: { id: true, nom: true, type: true } },
          lot: { select: { id: true, nom: true } },
          animal: { select: { id: true, nom: true, identifiant: true } },
        },
      })
      // Décrémenter le stock per-user
      await tx.userStockAliment.upsert({
        where: { userId_alimentId: { userId, alimentId } },
        create: {
          userId,
          alimentId,
          stock: overrideStock ? -quantite : 0,
          dateStock: new Date(),
        },
        update: {
          stock: { decrement: quantite },
          dateStock: new Date(),
        },
      })
      await createDepenseFromConsommationAliment(userId, {
        id: created.id,
        alimentId: created.alimentId,
        quantite: created.quantite,
        date: created.date,
      }, tx)
      return created
    })
    invalidateKpi(userId)

    return NextResponse.json({ data: consommation }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof RefusStockAliment) return NextResponse.json(error.corps, { status: 422 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    console.error('POST /api/elevage/consommations-aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// QA 2026-05-15 — édition par bouton ✏️ depuis l'onglet Consommations.
// On recalcule l'impact stock : delta = nouvelle quantité - ancienne ;
// puis on applique le delta sur UserStockAliment.
export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const overrideStock = body?.overrideStock === true
    const id = parseInt(body.id, 10)
    if (Number.isNaN(id)) {
      return NextResponse.json({ error: 'ID invalide' }, { status: 400 })
    }
    const avant = await prisma.consommationAliment.findFirst({
      where: { id, userId },
    })
    if (!avant) {
      return NextResponse.json({ error: 'Consommation introuvable' }, { status: 404 })
    }

    const result = consommationAlimentSchema.safeParse(body)
    if (!result.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: result.error.flatten() },
        { status: 400 }
      )
    }
    const { alimentId, lotId, animalId, date, quantite, notes } = result.data
    // Une consommation déjà enregistrée plus tard se corrige sur ses autres champs.
    if (apresDemain(date) && jourChange(date, avant.date)) {
      return NextResponse.json({ error: MESSAGE_CONSOMMATION_ALIMENT_FUTURE, champ: 'date' }, { status: 422 })
    }

    // Review caprin 2026-07-21 — valider l'appartenance du lot (cf. POST).
    if (lotId != null) {
      const lot = await prisma.lotAnimaux.findFirst({ where: { id: lotId, userId }, select: { id: true } })
      if (!lot) return NextResponse.json({ error: 'Lot introuvable dans votre cheptel.' }, { status: 400 })
    }
    if (animalId != null) {
      const animal = await prisma.animal.findFirst({ where: { id: animalId, userId }, select: { id: true } })
      if (!animal) return NextResponse.json({ error: 'Animal introuvable dans votre cheptel.' }, { status: 400 })
    }
    // Même contrôle qu'à la création, quand l'aliment change (une consommation
    // déjà enregistrée reste modifiable telle quelle).
    if (alimentId !== avant.alimentId && !await alimentAccessible(userId, alimentId)) {
      return NextResponse.json({ error: MESSAGE_ALIMENT_INACCESSIBLE, champ: 'alimentId' }, { status: 400 })
    }

    // Transaction interactive : on rend l'impact stock à l'ancien aliment
    // si changement, puis on applique le delta sur le nouvel.
    const updated = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      await controlerVersionFiche(tx, 'consommations_aliments', id, lecture.version, 'Consommation')
      // L'ancienne quantité et l'ancien aliment se relisent sous le mutex : pris
      // sur la lecture d'avant transaction, deux corrections envoyées ensemble
      // appliquaient chacune l'écart avec la valeur d'origine au stock.
      const existing = await tx.consommationAliment.findFirst({
        where: { id, userId },
        select: { alimentId: true, quantite: true, prixUnitaire: true, lotId: true, animalId: true, date: true },
      }) ?? avant
      // Seulement si le jour ou les animaux changent : une distribution ancienne reste corrigeable.
      if (jourChange(date, existing.date) || (lotId ?? null) !== existing.lotId || (animalId ?? null) !== existing.animalId) {
        await refuserAvantEntree(tx, userId, { lotId, animalId }, date, 'Distribution')
      }
      // Même garde qu'à la création : corriger une distribution ne fait pas
      // passer le stock en négatif sans confirmation (équipe debug, D153).
      const deduction = existing.alimentId === alimentId ? quantite - existing.quantite : quantite
      if (!overrideStock && deduction > 0) await exigerStockAliment(tx, userId, alimentId, deduction, 'correction')
      if (existing.alimentId !== alimentId) {
        await tx.userStockAliment.upsert({
          where: { userId_alimentId: { userId, alimentId: existing.alimentId } },
          create: { userId, alimentId: existing.alimentId, stock: existing.quantite, dateStock: new Date() },
          update: { stock: { increment: existing.quantite }, dateStock: new Date() },
        })
        await tx.userStockAliment.upsert({
          where: { userId_alimentId: { userId, alimentId } },
          create: { userId, alimentId, stock: -quantite, dateStock: new Date() },
          update: { stock: { decrement: quantite }, dateStock: new Date() },
        })
      } else {
        const delta = quantite - existing.quantite
        if (delta !== 0) {
          await tx.userStockAliment.upsert({
            where: { userId_alimentId: { userId, alimentId } },
            create: { userId, alimentId, stock: -delta, dateStock: new Date() },
            update: { stock: { decrement: delta }, dateStock: new Date() },
          })
        }
      }
      const result = await tx.consommationAliment.update({
        where: { id },
        data: {
          ...INCREMENT_VERSION,
          alimentId,
          lotId: lotId ?? null,
          animalId: animalId ?? null,
          date,
          quantite,
          notes: notes ?? null,
        },
        include: {
          aliment: { select: { id: true, nom: true, type: true } },
          lot: { select: { id: true, nom: true } },
          animal: { select: { id: true, nom: true, identifiant: true } },
        },
      })
      await createDepenseFromConsommationAliment(userId, {
        id: result.id,
        alimentId: result.alimentId,
        quantite: result.quantite,
        date: result.date,
      }, tx, { alimentId: existing.alimentId, quantite: existing.quantite, prixUnitaire: existing.prixUnitaire })
      return result
    })
    invalidateKpi(userId)

    return NextResponse.json({ data: updated })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (error instanceof RefusStockAliment) return NextResponse.json(error.corps, { status: 422 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    console.error('PATCH /api/elevage/consommations-aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const consId = parseInt(id)

    if (Number.isNaN(consId)) return NextResponse.json({ error: 'ID invalide' }, { status: 400 })
    // Transaction : supprimer + ré-incrémenter le stock
    const supprimee = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Aliment et quantité à rendre : ceux de la fiche au moment de la suppression, relus sous le mutex.
      // Corrigée depuis que la question s'est affichée (2,5 kg devenus 6,5), la distribution reste.
      const existing = await tx.consommationAliment.findFirst({
        where: { id: consId, userId },
        select: { alimentId: true, quantite: true, version: true },
      })
      if (!existing) return false
      exigerFicheVue(request, existing, 'Cette consommation')
      await deleteAutoEntry('consommation_aliment', consId, 'depense', userId, tx)
      await tx.consommationAliment.delete({
        where: { id: consId },
      })
      // Ré-incrémenter le stock per-user
      await tx.userStockAliment.upsert({
        where: { userId_alimentId: { userId, alimentId: existing.alimentId } },
        create: {
          userId,
          alimentId: existing.alimentId,
          stock: existing.quantite,
          dateStock: new Date(),
        },
        update: {
          stock: { increment: existing.quantite },
          dateStock: new Date(),
        },
      })
      return true
    })
    if (!supprimee) return NextResponse.json({ error: 'Consommation non trouvée' }, { status: 404 })
    invalidateKpi(userId)

    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheChangee) return error.reponse()
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('DELETE /api/elevage/consommations-aliments error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
