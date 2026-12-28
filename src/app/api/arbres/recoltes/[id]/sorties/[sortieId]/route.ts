/**
 * DELETE /api/arbres/recoltes/:id/sorties/:sortieId
 *
 * Annule une perte ou une consommation de fruits enregistrée depuis
 * Productions. Revue du 2026-10-29 : une sortie physique n'était plus
 * réversible, et le lot restait figé. Verrous, contrôle et reprise réseau :
 * `annulerSortieVerger`.
 */

import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { annulerSortieVerger } from "@/lib/verger/sortie-stock"
import { ErreurVerger } from "@/lib/verger/erreur"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string; sortieId: string }>
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const { id, sortieId } = await params
    return NextResponse.json(await annulerSortieVerger('fruit', session!.user.id, Number(id), sortieId))
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger || err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('DELETE /api/arbres/recoltes/[id]/sorties/[sortieId] error:', err)
    return NextResponse.json({ error: 'Erreur lors de l’annulation de la sortie' }, { status: 500 })
  }
}
