import { NextResponse } from 'next/server'
import type { SessionExploitation } from '@/lib/auth-utils'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { MESSAGE_MODULE_REFUSE, moduleOuvert } from '@/lib/exploitation/modules-chemins'
import { MODULE_LOT, TYPES_LOT, type TypeLot } from './blocage'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** Ateliers ouverts à ce membre : le suivi d'un lot est transversal, son lot ne l'est pas. */
export const typesOuverts = (session: SessionExploitation): TypeLot[] =>
  TYPES_LOT.filter((t) => moduleOuvert(session.user.modulesExploitation, MODULE_LOT[t]))

export const refusType = (session: SessionExploitation, type: TypeLot): NextResponse | null =>
  typesOuverts(session).includes(type) ? null : NextResponse.json({ error: MESSAGE_MODULE_REFUSE }, { status: 403 })

/** Noms et contacts des clients : même droit que le carnet de clients. */
export const clientsVisibles = (session: SessionExploitation): boolean => moduleOuvert(session.user.modulesExploitation, 'comptabilite')

export function reponseErreur(e: unknown, ou: string): NextResponse {
  const clos = refusExerciceClos(e)
  if (clos) return clos
  if (e instanceof ErreurCommerciale) return NextResponse.json({ error: e.message }, { status: e.status })
  console.error(`${ou} :`, e)
  return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
}
