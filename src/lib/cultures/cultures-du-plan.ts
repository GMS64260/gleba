import type { Prisma } from '@prisma/client'
import { veille } from '@/lib/dates/jours-civils'
import { jourCivilStocke, jourLocalISO } from '@/lib/jour-civil'
import { croissanceCulture, finCulture, type CultureCroissanceInput } from '@/lib/plan-croissance'

/**
 * Cultures montrées par le plan de jardin et l'accueil pour une année.
 *
 * Une culture d'hiver porte l'année de sa plantation : l'ail, les poireaux et
 * la mâche de l'automne disparaissaient du plan au 1er janvier, et leurs
 * planches passaient pour libres. On lit donc aussi l'année d'avant, puis
 * `estCultureDuPlan` écarte celles qui ont fini avant le 1er janvier.
 *
 * `avecCloses` : les cultures closes aussi, pour le passé du plan 3D ; les
 * passer ensuite à `culturesAvecCloses`. « v », vivace (continue), se choisit
 * pour toute espèce : la plante reste, quelle que soit l'année de sa fiche.
 */
export function whereCulturesDuPlan(userId: string, annee: number, avecCloses = false) {
  return {
    userId,
    ...(avecCloses ? {} : { terminee: null }),
    OR: [{ annee }, { annee: annee - 1 }, { espece: { vivace: true } }, ...(avecCloses ? [{ terminee: 'v' }] : [])],
  } satisfies Prisma.CultureWhereInput
}

/** Champs lus par `estCultureDuPlan` et par `croissanceCulture`. */
export const SELECT_CULTURE_DU_PLAN = {
  annee: true,
  dateSemis: true,
  datePlantation: true,
  dateRecolte: true,
  finRecolte: true,
  itp: { select: { dureeCulture: true, dureeRecolte: true } },
  espece: { select: { vivace: true } },
} satisfies Prisma.CultureSelect

/** Culture de l'année, vivace, ou culture de l'année d'avant encore en terre. */
export function estCultureDuPlan(c: CultureCroissanceInput & { annee: number | null }, annee: number): boolean {
  if (c.annee !== annee - 1 || c.espece?.vivace) return true
  const debut = c.datePlantation ?? c.dateSemis
  // Sans date, rien ne dit qu'elle est encore en terre.
  if (!debut) return false
  const premierJanvier = new Date(annee, 0, 1)
  return new Date(debut) >= premierJanvier || croissanceCulture(c, premierJanvier) !== null
}

/** Champs lus en plus par `culturesAvecCloses`. */
export const SELECT_CULTURE_CLOSE = {
  terminee: true,
  semisFait: true,
  plantationFaite: true,
  recolteFaite: true,
  updatedAt: true,
} satisfies Prisma.CultureSelect

interface CultureAvecCloture extends CultureCroissanceInput {
  id: number
  annee: number | null
  terminee: string | null
  semisFait: boolean
  plantationFaite: boolean
  recolteFaite: boolean
  updatedAt: Date
  variete: { id: string } | null
  espece: { id: string; vivace: boolean | null }
}

const premier = (...jours: string[]) => jours.sort()[0]
const dernier = (...jours: (string | null)[]) => jours.filter(j => j !== null).sort().pop() ?? null
const miseEnPlace = (c: CultureCroissanceInput) => jourCivilStocke(c.datePlantation) ?? jourCivilStocke(c.dateSemis)

/**
 * Une vivace a souvent une fiche par campagne : la suivante prend le relais,
 * sinon la même plante serait dessinée deux fois. Rend son premier jour, vide
 * si elle est en cours sans date (toujours en place), `null` sans relais.
 */
function relaisDeLaVivace(c: CultureAvecCloture, cultures: readonly CultureAvecCloture[], hier: string): string | null {
  return cultures
    .filter(s => s.espece.id === c.espece.id && s.variete?.id === c.variete?.id && (s.annee ?? 0) > (c.annee ?? 0))
    .map(s => miseEnPlace(s) ?? (s.terminee === null ? '' : null))
    .filter(jour => jour !== null && jour <= hier)
    .sort()[0] ?? null
}

/**
 * Séjour d'une culture close sur sa planche, ou `null` si elle ne l'a jamais
 * occupée.
 *
 * Clore n'écrit aucune date. Le dernier jour en place vient, du plus sûr au
 * moins sûr : de la fin de récolte enregistrée (ou d'une pesée plus tardive),
 * de la dernière récolte pesée, puis de la fin que dessine le plan. Jamais
 * après hier, ni après la dernière écriture de la fiche : abandonnée en
 * juillet, une culture garde une fin prévue en octobre.
 */
function sejourClos(c: CultureAvecCloture, cultures: readonly CultureAvecCloture[], pesee: string | null, hier: string) {
  const recoltee = c.recolteFaite || pesee !== null
  if (!c.semisFait && !c.plantationFaite && !recoltee) return null
  // « v », vivace (continue) : la fiche est close, la plante reste.
  const reste = c.terminee === 'v'
  const vivace = reste || c.espece.vivace === true
  const relais = vivace ? relaisDeLaVivace(c, cultures, hier) : null
  if (relais === '') return null
  const limite = relais ? veille(relais) : hier
  const cloture = reste ? limite : premier(limite, jourLocalISO(c.updatedAt))

  const debut = miseEnPlace(c)
  const fin = jourCivilStocke(c.finRecolte)
  const enregistree = dernier(
    fin && fin > (debut ?? '') ? premier(fin, cloture) : null,
    pesee && pesee >= (debut ?? '') ? premier(pesee, limite) : null,
  )
  let calculee: string | null = null
  // Une vivace reste en place après sa récolte : rien ne la retire avant sa clôture.
  if (debut && vivace) calculee = cloture
  else if (debut && !enregistree) calculee = premier(jourCivilStocke(finCulture(c)?.date) ?? cloture, cloture)

  const sortie = dernier(enregistree, calculee)
  if (debut && sortie !== null && sortie < debut) return null
  const estimee = vivace || calculee !== null || !recoltee
  // Sans aucune date, seule son année la situe.
  const possible = debut || sortie || vivace ? cloture : premier(cloture, `${c.annee}-12-31`)
  return {
    debut,
    // Semée en pépinière, sans rien qui dise qu'elle a été plantée.
    sortie: c.datePlantation && !c.plantationFaite && !recoltee ? null : sortie,
    estimee,
    // Dernier jour où elle a pu être là, `null` tant que la plante reste.
    jusque: reste && !relais ? null : sortie !== null && !estimee ? sortie : dernier(sortie, possible),
  }
}

/** Jamais close : passé sa fin calculée, rien ne dit qu'elle soit partie. */
function sejourOuvert(c: CultureAvecCloture, hier: string): ReturnType<typeof sejourClos> {
  const fin = finCulture(c)
  return fin?.estimee ? { debut: miseEnPlace(c), sortie: jourCivilStocke(fin.date), estimee: true, jusque: hier } : null
}

/** Culture lue pour le plan 3D ; les champs du séjour manquent à une culture en cours. */
type CultureDuPlan3D<C> = Omit<C, 'terminee' | 'updatedAt'> & {
  terminee?: true
  sortie?: string | null
  sortieEstimee?: boolean
  jusque?: string | null
  vivaceContinue?: true
}

/**
 * Cultures d'une planche pour une année du plan 3D : celles du plan, et les
 * closes avec leur dernier jour en place (`sortie`) et le dernier où elles ont
 * pu y être (`jusque`). Mêmes règles de campagne que `estCultureDuPlan`, sur
 * les jours réels d'une culture close.
 */
export function culturesAvecCloses<C extends CultureAvecCloture>(
  cultures: readonly C[], annee: number, pesees: ReadonlyMap<number, Date>, aujourdhui: Date,
): CultureDuPlan3D<C>[] {
  const hier = veille(jourLocalISO(aujourdhui))
  return cultures.flatMap(c => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- la date d'écriture ne sort pas de l'API
    const { terminee, updatedAt, ...culture } = c
    if (terminee === null && estCultureDuPlan(c, annee)) return [culture]
    const sejour = terminee === null ? sejourOuvert(c, hier) : sejourClos(c, cultures, jourCivilStocke(pesees.get(c.id)), hier)
    if (!sejour) return []
    const { debut, sortie, estimee, jusque } = sejour
    if (c.annee !== annee && ((jusque ?? '9999') < `${annee}-01-01` || (debut ?? String(c.annee ?? '')) > `${annee}-12-31`)) return []
    return [{
      ...culture, terminee: true, sortie, sortieEstimee: estimee, jusque, ...(terminee === 'v' && { vivaceContinue: true }),
    }]
  })
}
