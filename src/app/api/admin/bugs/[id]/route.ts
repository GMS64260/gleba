import { NextResponse } from "next/server"
import { requireAdminApi } from "@/lib/auth-utils"
import { getActeurId } from "@/lib/exploitation/garde-session"
import prisma from "@/lib/prisma"
import { z } from "zod"
import { Prisma, type BugStatus, type BugPriority } from "@prisma/client"
import { feedbackResolvedEmail, sendMail } from "@/lib/mail"
import { shouldSendResolutionEmail } from "@/lib/feedback-public"

export const dynamic = "force-dynamic"

const INCLUDE_RETOUR = {
  user: { select: { id: true, email: true, name: true } },
  statusLogs: {
    include: { changedBy: { select: { email: true, name: true } } },
    orderBy: { changedAt: "desc" },
  },
} satisfies Prisma.BugReportInclude

const REFUS_MODIFIE_AILLEURS = () => NextResponse.json(
  { error: "Ce retour vient d'être modifié dans une autre fenêtre. Rechargez la page avant de recommencer." },
  { status: 409 },
)

const patchSchema = z.object({
  status: z
    .enum(["OPEN", "IN_PROGRESS", "RESOLVED", "EVOLUTION_PRODUIT", "HORS_PERIMETRE"])
    .optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  adminNote: z.string().max(2000).nullable().optional(),
  statusNote: z.string().max(500).optional(),
  // false : résoudre sans le mail automatique à l'auteur (déjà remercié à la main).
  notifier: z.boolean().optional(),
})

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, session } = await requireAdminApi(request)
  if (error) return error

  const { id } = await params

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Corps invalide" }, { status: 400 })
  }

  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join(", ") },
      { status: 400 }
    )
  }

  const { status, priority, adminNote, statusNote, notifier = true } = parsed.data

  const existing = await prisma.bugReport.findUnique({
    where: { id },
    select: {
      status: true,
      user: { select: { email: true, name: true } },
      statusLogs: { where: { toStatus: "RESOLVED" }, select: { id: true }, take: 1 },
    },
  })
  if (!existing) {
    return NextResponse.json({ error: "Bug introuvable" }, { status: 404 })
  }

  const data: Prisma.BugReportUpdateInput = {}
  if (status) {
    data.status = status as BugStatus
    if (status === "RESOLVED") data.resolvedAt = new Date()
    else data.resolvedAt = null
  }
  if (priority) data.priority = priority as BugPriority
  if (adminNote !== undefined) data.adminNote = adminNote
  // Le journal s'écrit AVEC le statut, dans la même écriture : créé après
  // coup, il manquait à la réponse, et l'historique n'affichait la transition
  // qu'après rechargement (équipe debug, D86).
  if (status && status !== existing.status) {
    data.statusLogs = {
      create: {
        fromStatus: existing.status,
        toStatus: status as BugStatus,
        changedById: getActeurId(session),
        note: statusNote ?? (!notifier && status === "RESOLVED" ? "Résolu sans mail à l'auteur." : null),
      },
    }
  }

  // L'écriture ne passe que si le statut est encore celui qui vient d'être lu :
  // deux fenêtres qui résolvent le même retour n'écrivent qu'une transition et
  // n'envoient qu'un courriel (D314).
  let updated: Prisma.BugReportGetPayload<{ include: typeof INCLUDE_RETOUR }>
  try {
    updated = await prisma.bugReport.update({
      where: { id, status: existing.status },
      data,
      include: INCLUDE_RETOUR,
    })
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return REFUS_MODIFIE_AILLEURS()
    throw err
  }

  if (shouldSendResolutionEmail(existing.status, status, existing.statusLogs.length > 0, notifier)) {
    const email = feedbackResolvedEmail(existing.user.name)
    try {
      await sendMail({ to: existing.user.email, subject: email.subject, html: email.html })
    } catch (err) {
      console.error("PATCH /api/admin/bugs resolution mail error:", err)
    }
  }

  return NextResponse.json({ bug: updated })
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireAdminApi(request)
  if (error) return error

  const { id } = await params

  try {
    await prisma.bugReport.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: "Bug introuvable" }, { status: 404 })
  }
}
