/**
 * POST - Rétablir l'étape de plantation d'une campagne qui n'en a plus (FB-BA8KU8)
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ETAPES_TYPES, type TypeFormation } from "@/data/essences-forestieres"
import { ErreurVerger } from "@/lib/verger/erreur"

interface Params {
  params: Promise<{ id: string }>
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { id } = await params
  const campagneId = parseInt(id, 10)
  if (isNaN(campagneId)) {
    return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  }
  const body = await request.json().catch(() => null)
  if (body?.type !== "plantation") {
    return NextResponse.json({ error: "Seule l'étape de plantation peut être rétablie." }, { status: 400 })
  }

  const userId = session!.user.id
  try {
    const etape = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM campagnes_plantation WHERE id = ${campagneId} AND user_id = ${userId} FOR UPDATE`
      const campagne = await tx.campagnePlantation.findFirst({
        where: { id: campagneId, userId },
        select: { typeFormation: true, datePlantationPrevue: true, datePlantationReelle: true },
      })
      if (!campagne) throw new ErreurVerger("Campagne non trouvée", 404)
      const presente = await tx.etapeCampagne.count({ where: { campagneId, userId, type: "plantation" } })
      if (presente > 0) throw new ErreurVerger("Cette campagne a déjà son étape de plantation.", 409)

      // Libellé et rang d'origine du calendrier type.
      const types = ETAPES_TYPES[campagne.typeFormation as TypeFormation] ?? []
      const rang = types.findIndex((e) => e.type === "plantation")
      return tx.etapeCampagne.create({
        data: {
          userId,
          campagneId,
          type: "plantation",
          ordre: Math.max(rang, 0),
          description: types[rang]?.libelle ?? null,
          datePrevue: campagne.datePlantationPrevue,
          // Supprimée après coup : la date réelle est restée sur la campagne.
          fait: campagne.datePlantationReelle !== null,
          dateRealisation: campagne.datePlantationReelle,
        },
      })
    })
    return NextResponse.json(etape, { status: 201 })
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}
