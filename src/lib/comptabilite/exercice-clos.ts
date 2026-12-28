/**
 * Refus d'une écriture dans un exercice clos (évolution E63). La base le prononce en fin
 * de transaction (déclencheurs `gleba_exercice_clos`) ; les routes le disent ici.
 */
import { NextResponse } from 'next/server'

const MARQUE = /(EXERCICE_CLOS|CLOTURE_EN_COURS):(\d{4})/

export interface ExerciceClos { annee: number; /** La clôture se calcule encore. */ enCours: boolean }
/** Année close qu'un enregistrement a voulu changer, ou `null` pour toute autre erreur. */
export function exerciceClosDans(erreur: unknown): ExerciceClos | null {
  if (!(erreur instanceof Error)) return null
  const lu = MARQUE.exec(`${erreur.message} ${JSON.stringify((erreur as { meta?: unknown }).meta ?? '')}`)
  return lu ? { annee: Number(lu[2]), enCours: lu[1] === 'CLOTURE_EN_COURS' } : exerciceClosDans(erreur.cause)
}

export const messageExerciceClos = ({ annee, enCours }: ExerciceClos) => enCours
  ? `L’exercice ${annee} est en train d’être clos : rien n’a été enregistré. Réessayez dans une minute.`
  : `L’exercice ${annee} est clos : rien n’a été enregistré. Un paiement reçu ou fait depuis se note avec sa date, dans les règlements de la pièce. Pour corriger ${annee}, ou facturer une de ses ventes, le propriétaire du compte rouvre l’exercice dans Comptabilité, Clôtures.`

/** À appeler en tête du `catch` de toute route qui écrit : la réponse 409, ou `null`. */
export function refusExerciceClos(erreur: unknown): NextResponse | null {
  const clos = exerciceClosDans(erreur)
  return clos && NextResponse.json({ error: messageExerciceClos(clos), code: 'EXERCICE_CLOS', exercice: clos.annee }, { status: 409 })
}
