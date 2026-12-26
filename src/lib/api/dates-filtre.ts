import { NextResponse } from 'next/server'
import { jourCivilStocke } from '@/lib/jour-civil'

/**
 * Refus (400) d'un filtre de dates qui n'est pas un jour « AAAA-MM-JJ »
 * existant. Sans lui, une année à cinq chiffres donnait une date invalide que
 * la base refusait : « Erreur serveur » (500), vu le 2026-12-26.
 */
export function refusDatesFiltre(searchParams: URLSearchParams, ...parametres: string[]): NextResponse | null {
  const lisible = (valeur: string) => /^\d{4}-\d{2}-\d{2}$/.test(valeur) && jourCivilStocke(valeur) !== null
  return parametres.some((p) => { const v = searchParams.get(p); return !!v && !lisible(v) })
    ? NextResponse.json({ error: 'Date de la période illisible : indiquez le jour, le mois et une année à quatre chiffres.' }, { status: 400 })
    : null
}
