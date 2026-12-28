import { NextResponse } from 'next/server'
import { finJourCivil, jourCivilStocke } from '@/lib/jour-civil'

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

/**
 * Bornes d'une période demandée, jours compris : du début du premier jour à la
 * fin du dernier, dans le fuseau du serveur. `new Date('2025-12-20')` est minuit
 * UTC : une pièce du 20 à 14 h sortait de la période finissant le 20 (revue du
 * 2026-12-27). Une valeur qui porte déjà une heure est prise telle quelle.
 */
export function bornesPeriode(debut?: string | null, fin?: string | null): { gte?: Date; lte?: Date } {
  const lire = (valeur: string) => {
    const jour = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur)
    return jour ? { jour: new Date(Number(jour[1]), Number(jour[2]) - 1, Number(jour[3])) } : { instant: new Date(valeur) }
  }
  const d = debut ? lire(debut) : null, f = fin ? lire(fin) : null
  return {
    ...(d ? { gte: d.jour ?? d.instant } : {}),
    ...(f ? { lte: f.jour ? finJourCivil(f.jour) : f.instant } : {}),
  }
}
