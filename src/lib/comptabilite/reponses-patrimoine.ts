/** Réponses communes aux routes des biens durables, des emprunts et de la trésorerie. */
import { NextResponse } from 'next/server'
import { FicheModifieeAilleurs, type LectureVersion } from '@/lib/api/version-fiche'
import { refusExerciceClos } from './exercice-clos'
import { ErreurReglement } from './monnaie'

export type ContexteId = { params: Promise<{ id: string }> }
export const lireId = async ({ params }: ContexteId) => { const id = Number((await params).id); return Number.isInteger(id) && id > 0 ? id : null }
export const INTROUVABLE = (quoi: string) => NextResponse.json({ error: `${quoi} introuvable. Rechargez la page.` }, { status: 404 })
export const invalide = (e: { issues: readonly { message: string; path: PropertyKey[] }[] }) =>
  NextResponse.json({ error: e.issues[0]?.message ?? 'Vérifiez la saisie.', champ: e.issues[0]?.path.map(String).join('.') ?? null }, { status: 400 })

/** Version que l'écran a lue, ou le refus d'une version illisible. */
export const versionDemandee = (l: LectureVersion): number | undefined | NextResponse =>
  l.ok ? (typeof l.version === 'number' ? l.version : undefined) : NextResponse.json({ error: l.erreur }, { status: 400 })

export function refus(e: unknown, geste: string) {
  if (e instanceof FicheModifieeAilleurs) return e.reponse()
  const clos = refusExerciceClos(e)
  if (clos) return clos
  // Un refus qui porte un code le rend : l'écran distingue « traitée ailleurs » d'un autre refus.
  if (e instanceof ErreurReglement) {
    const { code, actuel } = e as { code?: unknown; actuel?: unknown }
    return NextResponse.json({ error: e.message, ...(typeof code === 'string' ? { code } : {}), ...(actuel === undefined ? {} : { actuel }) }, { status: e.status })
  }
  console.error(`${geste} error:`, e)
  return NextResponse.json({ error: geste.startsWith('GET ') ? 'La lecture n’a pas abouti. Réessayez.' : 'L’enregistrement n’a pas abouti. Réessayez.' }, { status: 500 })
}
