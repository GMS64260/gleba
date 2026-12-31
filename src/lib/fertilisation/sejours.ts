/**
 * Séjour d'une fiche de culture sur sa planche, pour le bilan de fumure : les
 * campagnes où elle demande sa fumure, et les jours où elle occupe la planche.
 *
 * Une seule lecture répond à trois questions, qui se contredisaient quand
 * chacune avait sa règle : quelles cultures comptent pour une campagne, quelle
 * surface elles y occupent, et à quelle campagne revient un apport.
 *
 * - Une fiche compte pour sa campagne : son année (une culture d'hiver porte
 *   celle de sa plantation). Une fiche « non significative » ne compte nulle part.
 * - Une plante qui reste (espèce vivace, ou fiche marquée « vivace (continue) »)
 *   compte aussi les années suivantes, jusqu'à ce qu'une fiche plus récente de
 *   la même espèce et de la même variété prenne le relais (une vivace a souvent
 *   une fiche par campagne), ou jusqu'à sa clôture.
 * - Close sans aucune étape faite ni récolte pesée, elle n'a pas occupé la
 *   planche au-delà de sa propre campagne : même lecture que le plan
 *   (`src/lib/cultures/cultures-du-plan.ts`).
 * - L'année de sa clôture ne compte que si elle y est restée trois mois : un
 *   fraisier arraché en février n'a pas demandé la fumure de l'année.
 */
import { surfaceCultureM2 } from "@/lib/culture-surface"
import { debutOccupation, finDeCycle, type CycleCulture } from "@/lib/cultures/fenetre-recolte"
import { anneeCivile, jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"

export interface FicheDePlanche extends CycleCulture {
  id: number
  /** Année de campagne portée par la fiche ; `null` sur d'anciennes lignes. */
  annee: number | null
  especeId: string
  varieteId: string | null
  /** Longueur propre à la culture, en mètres ; `null` : elle partage la planche. */
  longueur: number | null
  /** Une étape faite (semis, plantation, récolte) ou une récolte pesée : la plante a bien occupé la planche. */
  etapeFaite: boolean
  /** Instant de la clôture d'une fiche close ; `null` tant qu'elle est ouverte. */
  closeLe: Date | null
}

export type PlancheMesuree = { surface?: number | null; largeur?: number | null; longueur?: number | null }

const MS_JOUR = 86_400_000
/** Une annuelle sans date de fin ne reste pas en place indéfiniment : six mois, et jamais au-delà de la culture de la campagne suivante. */
const DUREE_SANS_FIN = 180
/** En deçà, la plante n'a pas demandé la fumure de l'année où elle a quitté la planche. */
const PRESENCE_MIN_A_LA_CLOTURE = 90
/** En deçà de deux semaines, ou de la moitié du cycle le plus court, deux cultures se relaient : elles ne partagent pas la planche. */
const CHEVAUCHEMENT_MIN = 14
/** Rang de jour d'une plante toujours en place, pour comparer des durées. */
const SANS_FIN = 10_000_000

/** Rang du jour CIVIL d'une date stockée : un apport du 1er mars reste au 1er mars, quelle que soit l'heure enregistrée. */
export const jourDe = (d: Date) => {
  const civil = jourCivilStocke(d)
  return Math.floor((civil ? Date.parse(`${civil}T00:00:00.000Z`) : d.getTime()) / MS_JOUR)
}
export const anneeDe = (d: Date) => anneeCivile(d) ?? d.getUTCFullYear()
const premierJour = (annee: number) => Math.floor(Date.UTC(annee, 0, 1) / MS_JOUR)
const dernierJour = (annee: number) => premierJour(annee + 1) - 1
/** Jour d'un instant (une clôture), à l'heure du serveur comme le plan. */
const jourDeLInstant = (d: Date) => Math.floor(Date.parse(`${jourLocalISO(d)}T00:00:00.000Z`) / MS_JOUR)

/** Écartée de tout : la ligne existe pour la mémoire, pas pour la planche. */
export const horsBilan = (c: Pick<CycleCulture, "terminee">) => c.terminee === "NS"
/** La plante reste d'une année sur l'autre : espèce vivace, ou fiche marquée « vivace (continue) » quelle que soit l'espèce. */
export const persiste = (c: Pick<CycleCulture, "espece" | "terminee">) => c.espece?.vivace === true || c.terminee === "v"

/** Campagne d'une fiche : son année, sinon l'année civile de sa mise en place. */
export function campagneDeLaFiche(c: Pick<FicheDePlanche, "annee" | "dateSemis" | "datePlantation">): number | null {
  if (c.annee !== null && c.annee !== undefined) return c.annee
  const debut = debutOccupation(c)
  return debut ? anneeDe(debut) : null
}

export interface Sejour {
  /** Première campagne où la fiche compte : la sienne. `null` : ni année ni date, elle ne se situe pas. */
  premiere: number | null
  /** Dernière campagne où elle compte ; `Infinity` tant que la plante reste. */
  derniere: number
  /** Premier et dernier jours sur la planche (rangs de jours) ; `fin` `null` : toujours là. */
  debut: number | null
  fin: number | null
  /** Faux pour une annuelle sans date : on sait sa campagne, pas ses jours. */
  datee: boolean
}

/** Séjours des fiches d'UNE planche, toutes années confondues, par identifiant. Une fiche « non significative » n'en a pas. */
export function sejoursDeLaPlanche(fiches: readonly FicheDePlanche[]): Map<number, Sejour> {
  const lues = fiches.filter((c) => !horsBilan(c)).map((c) => {
    const debut = debutOccupation(c)
    return { c, premiere: campagneDeLaFiche(c), debut: debut ? jourDe(debut) : null }
  })
  const sejours = new Map<number, Sejour>()
  for (const { c, premiere, debut } of lues) {
    if (premiere === null) {
      sejours.set(c.id, { premiere: null, derniere: -Infinity, debut: null, fin: null, datee: false })
      continue
    }
    if (!persiste(c)) {
      sejours.set(c.id, { premiere, derniere: premiere, ...joursDUneAnnuelle(c, premiere, debut, lues) })
      continue
    }

    // Une fiche plus récente de la même plante prend le relais ; une fiche abandonnée (close, rien de fait) ne relaie rien.
    const relais = lues.filter((o) =>
      o.c.id !== c.id && c.especeId !== "" && o.c.especeId === c.especeId && (o.c.varieteId ?? null) === (c.varieteId ?? null)
      && o.premiere !== null && o.premiere > premiere && !(o.c.terminee === "x" && !o.c.etapeFaite))
    const campagneRelais = relais.length > 0 ? Math.min(...relais.map((o) => o.premiere as number)) : null
    const depart = debut ?? premierJour(premiere)
    let derniere = campagneRelais === null ? Infinity : campagneRelais - 1
    let dernierJourLa = Infinity
    if (campagneRelais !== null) {
      const debuts = relais.flatMap((o) => (o.premiere === campagneRelais && o.debut !== null ? [o.debut] : []))
      // Date de plantation recopiée d'une fiche à l'autre : seul le changement de campagne fait le relais.
      if (debuts.length > 0 && Math.min(...debuts) > depart) dernierJourLa = Math.min(...debuts) - 1
    }
    if (c.terminee === "x") {
      if (!c.etapeFaite || !c.closeLe) derniere = Math.min(derniere, premiere)
      else {
        const jour = jourDeLInstant(c.closeLe)
        const annee = Number(jourLocalISO(c.closeLe).slice(0, 4))
        derniere = Math.min(derniere, jour - premierJour(annee) + 1 >= PRESENCE_MIN_A_LA_CLOTURE ? annee : annee - 1)
        dernierJourLa = Math.min(dernierJourLa, jour)
      }
    }
    // Jamais avant sa propre campagne : une fiche compte au moins pour l'année qu'elle porte.
    derniere = Math.max(derniere, premiere)
    const fin = Math.min(dernierJourLa, Number.isFinite(derniere) ? dernierJour(derniere) : Infinity)
    sejours.set(c.id, { premiere, derniere, debut: depart, fin: Number.isFinite(fin) ? Math.max(fin, depart) : null, datee: true })
  }
  return sejours
}

function joursDUneAnnuelle(
  c: FicheDePlanche,
  premiere: number,
  debut: number | null,
  lues: readonly { c: FicheDePlanche; premiere: number | null; debut: number | null }[],
): Pick<Sejour, "debut" | "fin" | "datee"> {
  // Sans date, on sait seulement qu'elle est de cette campagne.
  if (debut === null) return { debut: premierJour(premiere), fin: dernierJour(premiere), datee: false }
  const cycle = finDeCycle(c)
  if (cycle) return { debut, fin: Math.max(jourDe(cycle), debut), datee: true }
  // Sans date de fin : seule une culture d'une campagne postérieure la borne. Une culture associée, plantée
  // après elle la même année, ne la chasse pas de la planche.
  const suivantes = lues.flatMap((o) => (o.c.id !== c.id && o.debut !== null && o.debut > debut && (o.premiere ?? -Infinity) > premiere ? [o.debut] : []))
  return { debut, fin: Math.min(debut + DUREE_SANS_FIN, ...suivantes.map((jour) => jour - 1)), datee: true }
}

/** La fiche compte-t-elle pour la campagne `annee` ? */
export const compteEn = (sejour: Sejour | undefined, annee: number): boolean =>
  !!sejour && sejour.premiere !== null && sejour.premiere <= annee && annee <= sejour.derniere

const aSaLongueur = (c: { longueur: number | null }, planche: PlancheMesuree) => (c.longueur ?? 0) > 0 && (planche.largeur ?? 0) > 0

/** Deux séjours partagent-ils vraiment la planche ? Quelques jours de recouvrement sont un relais, pas un partage. */
function partagent(a: readonly [number, number], b: readonly [number, number]): boolean {
  const commun = Math.min(a[1], b[1]) - Math.max(a[0], b[0]) + 1
  const court = Math.min(a[1] - a[0], b[1] - b[0]) + 1
  return commun > 0 && commun >= Math.min(CHEVAUCHEMENT_MIN, court / 2)
}

/**
 * Surface qu'une culture occupe pendant la campagne `annee`, en m² : `null`
 * quand la planche n'a pas de dimensions.
 *
 * Avec une longueur propre : largeur × longueur. Sans : la surface de la
 * planche, moins celle des cultures à longueur propre présentes au même
 * moment, partagée entre les cultures sans longueur présentes au même moment ;
 * en moyenne sur son cycle (une plante qui reste : sur la part de l'année où
 * elle est là). Une tomate de cinq mois ne perd pas la moitié de sa surface
 * pour trois semaines de radis intercalés.
 *
 * Les voisines sont lues sur les mêmes séjours que le reste du bilan : une
 * vivace close garde sa place jusqu'à sa clôture, et les fiches successives
 * d'une même plante ne se disputent pas la planche.
 */
export function surfaceEnCampagne(
  c: FicheDePlanche,
  fiches: readonly FicheDePlanche[],
  sejours: ReadonlyMap<number, Sejour>,
  planche: PlancheMesuree,
  annee: number,
): number | null {
  const entiere = surfaceCultureM2({ longueur: c.longueur, planche })
  if (!(entiere > 0)) return null
  if (aSaLongueur(c, planche)) return entiere
  const mien = sejours.get(c.id)
  if (!mien || mien.debut === null) return entiere

  let debut = mien.debut
  let fin = mien.fin ?? SANS_FIN
  if (persiste(c)) {
    const dansLAnnee = [Math.max(debut, premierJour(annee)), Math.min(fin, dernierJour(annee))] as const
    // Dates hors de sa campagne (fiche 2025 plantée en 2026) : sa première année en place.
    if (dansLAnnee[0] <= dansLAnnee[1]) [debut, fin] = dansLAnnee
    else fin = Math.min(fin, debut + 364)
  }

  const voisines = fiches.flatMap((o) => {
    const sien = o.id === c.id ? undefined : sejours.get(o.id)
    if (!sien || sien.debut === null) return []
    // La même plante, fiche d'une autre campagne : elle ne se prend pas sa propre place.
    if (persiste(c) && persiste(o) && c.especeId !== "" && o.especeId === c.especeId && (o.varieteId ?? null) === (c.varieteId ?? null) && sien.premiere !== mien.premiere) return []
    const sejour = [sien.debut, sien.fin ?? SANS_FIN] as const
    return partagent([debut, fin], sejour) ? [{ o, debut: sejour[0], fin: sejour[1] }] : []
  })
  if (voisines.length === 0) return entiere

  const apres = fin + 1
  const coupes = [...new Set([debut, apres, ...voisines.flatMap((v) => [v.debut, v.fin + 1]).filter((jour) => jour > debut && jour < apres)])].sort((a, b) => a - b)
  let cumul = 0
  for (let n = 0; n + 1 < coupes.length; n++) {
    const presentes = voisines.filter((v) => v.debut <= coupes[n] && coupes[n] <= v.fin)
    const propres = presentes.filter((v) => aSaLongueur(v.o, planche)).reduce((m, v) => m + surfaceCultureM2({ longueur: v.o.longueur, planche }), 0)
    const sansLongueur = 1 + presentes.filter((v) => !aSaLongueur(v.o, planche)).length
    cumul += (Math.max(0, entiere - propres) / sansLongueur) * (coupes[n + 1] - coupes[n])
  }
  return cumul / (apres - debut)
}
