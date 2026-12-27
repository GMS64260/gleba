/**
 * Depuis quand une pâture est occupée, ou au repos.
 *
 * FB-YBBBIC : l'occupation se comptait depuis la dernière ENTRÉE. Un troupeau
 * sorti puis ramené dans un pré où un autre était resté remettait le compteur à
 * zéro, alors que l'herbe n'avait pas eu un jour de repos. Et une bête sortie de
 * la ferme (vente, mort, fin de lot) sans déplacement ne libérait jamais le pré.
 *
 * On additionne donc les présences : chaque animal ou lot occupe la parcelle de
 * son entrée à sa sortie, et l'occupation en cours remonte tant que ces présences
 * se suivent. Module pur.
 */

/** En dessous d'un jour sans bête, l'herbe n'a pas eu de repos (échange de lots, déplacement annulé). */
const REPOS_MINIMAL_MS = 86_400_000

export interface MouvementUnite {
  parcelleAvantId: string | null
  parcelleApresId: string | null
  date: Date
}

/** Un animal suivi en fiche ou un lot, avec ses déplacements du plus ancien au plus récent. */
export interface UniteAuPre {
  /** Parcelle actuelle ; `null` si l'unité est ailleurs ou n'est plus à la ferme. */
  parcelleId: string | null
  /** Entrée dans Gleba : début de présence quand aucun déplacement ne le dit. */
  connueDepuis: Date
  /** Vente, abattage, mort ou fin de lot ; `null` si présente ou date inconnue. */
  sortieLe: Date | null
  mouvements: readonly MouvementUnite[]
}

interface Presence { debut: number; fin: number; finConnue: boolean }

function presences(parcelleId: string, unite: UniteAuPre, maintenant: number): Presence[] {
  const suite: Presence[] = []
  let debut: number | null = null
  for (const m of unite.mouvements) {
    const t = m.date.getTime()
    if (m.parcelleAvantId === parcelleId && m.parcelleApresId !== parcelleId) {
      suite.push({ debut: debut ?? Math.min(unite.connueDepuis.getTime(), t), fin: t, finConnue: true })
      debut = null
    } else if (m.parcelleApresId === parcelleId) debut ??= t
  }
  if (unite.parcelleId === parcelleId) {
    suite.push({ debut: debut ?? unite.connueDepuis.getTime(), fin: maintenant, finConnue: true })
  } else if (debut != null) {
    // Partie de la ferme depuis cette parcelle, sans déplacement enregistré.
    const sortie = unite.sortieLe?.getTime()
    suite.push({ debut, fin: Math.max(debut, sortie ?? debut), finConnue: sortie != null })
  }
  return suite
}

export function occupationParcelle(
  parcelleId: string,
  unites: readonly UniteAuPre[],
  maintenant: Date = new Date(),
): { occupeeDepuis: Date | null; auReposDepuis: Date | null } {
  const now = maintenant.getTime()
  const toutes = unites.flatMap((u) => presences(parcelleId, u, now)).sort((a, b) => a.debut - b.debut)
  let bloc: Presence | null = null
  for (const p of toutes) {
    if (bloc && p.debut - bloc.fin < REPOS_MINIMAL_MS) {
      if (p.fin >= bloc.fin) { bloc.fin = p.fin; bloc.finConnue = p.finConnue }
    } else bloc = { ...p }
  }
  if (unites.some((u) => u.parcelleId === parcelleId)) return { occupeeDepuis: bloc ? new Date(bloc.debut) : null, auReposDepuis: null }
  return { occupeeDepuis: null, auReposDepuis: bloc?.finConnue ? new Date(bloc.fin) : null }
}
