import { NextResponse, type NextRequest } from 'next/server'
import { formatNombre } from '@/lib/format-utils'

/**
 * Next coupe sans le dire le corps de toute requête au-delà de 10 Mo : la route reçoit un
 * envoi tronqué et répondait « Corps multipart invalide » ou une erreur 500, au lieu de
 * nommer la taille (QA cmy7qsol4, 2026-12-28). À appeler avant `request.formData()`.
 */
export const CORPS_MAX = 10 * 1024 * 1024

/** Refus d'un envoi qui arriverait coupé ; `null` s'il passe en entier. */
export function refusCorpsCoupe(request: NextRequest, limite: string, quoi = 'Fichier trop volumineux'): NextResponse | null {
  const taille = Number(request.headers.get('content-length') ?? 0)
  if (!(taille > CORPS_MAX)) return null
  return NextResponse.json({ error: `${quoi} : ${formatNombre(taille / 1024 / 1024, 1)} Mo (max ${limite}).` }, { status: 413 })
}
