/**
 * PROMPT DEV 2 Bug #11 — Bulk update planches.
 *
 * POST /api/planches/bulk-update  body { updates: [{ id, ...fields }] }
 *
 * Permet de compléter en masse les champs métadonnées des planches : type,
 * typeSol, retentionEau, ilot, rotationId. Restreint aux planches du user.
 *
 * Pourquoi un endpoint dédié plutôt que N PUT en parallèle :
 *   - une seule transaction → cohérence ou rollback total
 *   - une seule auth → moins de surcoût
 *   - permet d'appliquer des "défauts intelligents" côté serveur
 *
 * `lu` : la valeur que la grille montrait pour chaque champ envoyé. Une seule
 * cellule corrigée ailleurs depuis, et rien n'est écrit : 409 `FICHE_CHANGEE`
 * avec `ecarts`, que l'écran montre avant de redemander.
 */

// Exercice clos : n'écrit que des planches ; `lib/kpi` n'est importé que pour périmer les repères.
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { irrigationCache } from "@/lib/irrigation-cache"
import { invalidateKpi } from "@/lib/kpi"
import { ecartsPlanche } from "@/lib/planches/valeurs-lues"

const updateRowSchema = z.object({
  id: z.string().min(1),
  type: z.string().nullable().optional(),
  typeSol: z.string().nullable().optional(),
  retentionEau: z.string().nullable().optional(),
  ilot: z.string().nullable().optional(),
  rotationId: z.string().nullable().optional(),
  lu: z.record(z.string(), z.unknown()).optional(),
})

const bulkUpdateSchema = z.object({
  updates: z.array(updateRowSchema).min(1).max(500),
})

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const body = await request.json().catch(() => null)
  const parsed = bulkUpdateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Données invalides", details: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const userId = session!.user.id
  const { updates } = parsed.data

  const ids = updates.map((u) => u.id)
  const issue = await prisma.$transaction(async (tx) => {
    // Relues sous verrou : la grille d'un autre poste ne s'intercale pas entre la comparaison et l'écriture.
    await tx.$queryRaw`SELECT id FROM planches WHERE user_id = ${userId} AND id = ANY(${ids}) ORDER BY id FOR UPDATE`
    const planches = new Map((await tx.planche.findMany({
      where: { id: { in: ids }, userId },
      select: { id: true, nom: true, type: true, typeSol: true, retentionEau: true, ilot: true, rotationId: true },
    })).map((p) => [p.id, p]))
    const retenues = updates.flatMap(({ id, lu, ...champs }) => {
      const planche = planches.get(id)
      return planche ? [{ planche, champs, lu: lu ?? {} }] : []
    })
    const ecarts = retenues.flatMap(({ planche, champs, lu }) =>
      ecartsPlanche(planche, champs, lu).map((e) => ({ id: planche.id, nom: planche.nom, ...e })))
    if (ecarts.length) return { ecarts }
    for (const { planche, champs } of retenues) await tx.planche.update({ where: { id: planche.id }, data: champs, select: { id: true } })
    return { refusees: ids.filter((id) => !planches.has(id)), ecrites: retenues.length }
  }, { timeout: 30_000 })

  if ("ecarts" in issue) {
    return NextResponse.json(
      { error: "Des valeurs ont changé depuis l’ouverture de cette grille : rien n’a été enregistré.", code: CODE_FICHE_CHANGEE, ecarts: issue.ecarts },
      { status: 409 },
    )
  }

  invalidateKpi(userId)
  // Abri et sol nourrissent le conseil d'irrigation, comme à la modification d'une seule planche.
  irrigationCache.invalidateUser(userId)
  return NextResponse.json({
    updated: issue.ecrites,
    refused: issue.refusees.length,
    refusedIds: issue.refusees,
  })
}
