import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { getActeurId } from '@/lib/exploitation/garde-session'
import { nommerCibles } from '@/lib/elevage/cible.server'
import prisma from '@/lib/prisma'
import { prochaineOccurrence } from '@/lib/elevage/recurrence-tache'
import { fuseauDuTerritoire } from '@/lib/capteurs/connecteurs'
import { Prisma } from '@prisma/client'
import { dateReelle } from '@/lib/validations/jour-reel'
import { vueConsigne } from '@/lib/elevage/consigne-tournee'

const completeSchema = z.object({
  tacheId: z.string().min(1),
  dateEcheance: dateReelle(),
  dateRealisation: dateReelle().optional(),
  notes: z.string().max(2000).nullable().optional(),
  clientOperationId: z.string().uuid(),
  /** Ce que la consigne disait quand « Fait » a été coché ; absent d'un ancien écran, rien n'est comparé. */
  vu: z.string().max(400).optional(),
})

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const jours = Math.min(14, Math.max(0, Number(new URL(request.url).searchParams.get('jours') || 1)))
  const horizon = new Date(Date.now() + jours * 86_400_000)
  const data = await nommerCibles(session.user.id, await prisma.tacheTerrainElevage.findMany({
    where: { userId: session.user.id, actif: true, prochaineEcheance: { lte: horizon } },
    orderBy: [{ prochaineEcheance: 'asc' }, { priorite: 'desc' }],
  }))
  // Portée du cache hors connexion (revue Codex SEC-02) : la personne connectée
  // et l'exploitation lue. Le navigateur ne rattache ses tâches et sa file qu'à
  // cette portée, jamais à un autre compte.
  const portee = { acteurId: getActeurId(session), proprietaireId: session.user.id }
  return NextResponse.json({ data, portee, generatedAt: new Date().toISOString() })
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const parsed = completeSchema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
  const d = parsed.data
  const existingOperation = await prisma.realisationTacheElevage.findFirst({
    where: { userId: session.user.id, clientOperationId: d.clientOperationId },
  })
  if (existingOperation) return NextResponse.json({ data: existingOperation, duplicate: true })

  const userId = session.user.id
  // Lire aussi les tâches inactives. Une échéance déjà acquittée peut
  // disparaître de la file sans erreur. Un report doit être signalé.
  const relire = () => prisma.tacheTerrainElevage.findFirst({ where: { id: d.tacheId, userId } })
  const dejaTraitee = () =>
    NextResponse.json({ error: 'Cette occurrence a déjà été traitée', code: 'STALE_OCCURRENCE' }, { status: 409 })
  const conflit = async (actuelle: { actif: boolean } | null) => {
    if (!actuelle) return NextResponse.json({ error: 'Tâche introuvable' }, { status: 404 })
    const realisee = await prisma.realisationTacheElevage.findFirst({
      where: { userId, tacheId: d.tacheId, dateEcheance: d.dateEcheance },
      select: { id: true },
    })
    if (realisee) return dejaTraitee()
    if (!actuelle.actif) return NextResponse.json({ error: 'Cette tâche a été supprimée', code: 'TACHE_RETIREE' }, { status: 410 })
    return NextResponse.json({
      error: 'Cette échéance a été déplacée ou modifiée. Vérifiez la tournée avant de la cocher à nouveau.',
      code: 'ECHEANCE_DEPLACEE',
    }, { status: 409 })
  }
  const tache = await relire()
  if (!tache?.actif || tache.prochaineEcheance.getTime() !== d.dateEcheance.getTime()) return conflit(tache)
  // La case cochée vaut pour la consigne lue. « Cuve nord » cochée hors connexion validait « cuve sud », qui
  // l'avait remplacée au bureau à la même échéance (fiche du 2026-12-31) : la consigne du moment reste à
  // faire, et le refus la nomme à la personne qui synchronise. Code d'un refus que la file sait clore.
  if (d.vu !== undefined && d.vu !== vueConsigne(tache)) {
    return NextResponse.json({
      error: `Cette consigne a été modifiée depuis que vous l’avez cochée : elle demande maintenant « ${tache.titre} ». Rien n’est validé, elle reste à faire. Vérifiez la tournée avant de la cocher à nouveau.`,
      code: 'ECHEANCE_DEPLACEE',
    }, { status: 409 })
  }

  try {
    const data = await prisma.$transaction(async (tx) => {
      // Si la tâche change après sa lecture, annuler toute la transaction.
      // L'ancien acquittement ne doit ni écraser ni désactiver la nouvelle échéance.
      // `updatedAt` : la consigne comparée plus haut est encore celle-là au moment d'écrire.
      const where = {
        id: tache.id, userId, actif: true, prochaineEcheance: d.dateEcheance, recurrenceJours: tache.recurrenceJours, updatedAt: tache.updatedAt,
      }
      if (tache.recurrenceJours) {
        const ferme = await tx.exploitation.findUnique({ where: { userId }, select: { territoire: true } })
        const prochaineEcheance = prochaineOccurrence(tache.prochaineEcheance, tache.recurrenceJours, fuseauDuTerritoire(ferme?.territoire))
        await tx.tacheTerrainElevage.update({ where, data: { prochaineEcheance } })
      } else {
        await tx.tacheTerrainElevage.update({ where, data: { actif: false } })
      }
      return tx.realisationTacheElevage.create({
        data: { userId, tacheId: tache.id, dateEcheance: d.dateEcheance, dateRealisation: d.dateRealisation ?? new Date(), notes: d.notes ?? null, clientOperationId: d.clientOperationId },
      })
    })
    return NextResponse.json({ data })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2025') return conflit(await relire())
      // Deux envois simultanés de la même occurrence ou de la même opération.
      if (e.code === 'P2002') return dejaTraitee()
    }
    throw e
  }
}
