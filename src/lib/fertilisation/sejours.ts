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
 * - Une fiche close n'a compté que si elle a été mise en place : une étape
 *   faite, une récolte pesée, ou une date de semis ou de plantation atteinte
 *   avant sa clôture (une date passée non cochée vaut faite, comme dans
 *   `src/lib/cultures/en-place.ts`). Pour dire qu'une culture prévue n'a jamais
 *   existé : « non significative ».
 * - Une plante qui reste (espèce vivace, ou fiche marquée « vivace (continue) »)
 *   compte aussi les années suivantes, en entier, jusqu'à sa clôture ; l'année
 *   de sa clôture, au prorata des jours où elle est restée.
 * - Une vivace a souvent une fiche par campagne. Une fiche plus récente de la
 *   même espèce prend le relais de la précédente, sauf si les deux tiennent
 *   côte à côte sur la planche (50 m plantés une année, 50 m la suivante) :
 *   ce sont alors deux plantations, et les deux comptent. La variété ne décide
 *   rien : elle manque souvent sur une fiche et pas sur l'autre.
 */
import { surfaceCultureM2 } from "@/lib/culture-surface"
import { debutOccupation, finDeCycle, type CycleCulture } from "@/lib/cultures/fenetre-recolte"
import { anneeCivile, jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"

export interface FicheDePlanche extends CycleCulture {
  id: number
  /** Année de campagne portée par la fiche ; `null` sur d'anciennes lignes. */
  annee: number | null
  especeId: string
  /** Longueur propre à la culture, en mètres ; `null` : elle partage la planche. */
  longueur: number | null
  /** Une étape faite (semis, plantation, récolte) ou une récolte pesée. */
  etapeFaite: boolean
  /** Instant de la clôture d'une fiche close ; `null` tant qu'elle est ouverte. */
  closeLe: Date | null
}

export type PlancheMesuree = { surface?: number | null; largeur?: number | null; longueur?: number | null }

const MS_JOUR = 86_400_000
/** Une annuelle sans date de fin est supposée en place six mois, et jamais au-delà de la culture de la campagne suivante. */
const DUREE_SANS_FIN = 180
/** Close dans les deux premières semaines de l'année, une vivace n'en a rien demandé (et une clôture de la nuit du 31 décembre ne crée pas une campagne). */
const PRESENCE_NEGLIGEABLE = 14
/** En deçà de deux semaines, ou de la moitié du cycle le plus court, deux cultures se relaient : elles ne partagent pas la planche. */
const CHEVAUCHEMENT_MIN = 14
/** Rang de jour d'une plante toujours en place, pour comparer des durées. */
const SANS_FIN = 10_000_000
/** Deux plantations tiennent côte à côte si leurs surfaces ne dépassent pas la planche, à l'arrondi près. */
const TOLERANCE_DE_PLACE = 1.0001

/** Rang du jour CIVIL d'une date stockée : un apport du 1er mars reste au 1er mars, quelle que soit l'heure enregistrée. */
export const jourDe = (d: Date) => {
  const civil = jourCivilStocke(d)
  return Math.floor((civil ? Date.parse(`${civil}T00:00:00.000Z`) : d.getTime()) / MS_JOUR)
}
export const anneeDe = (d: Date) => anneeCivile(d) ?? d.getUTCFullYear()
const premierJour = (annee: number) => Math.floor(Date.UTC(annee, 0, 1) / MS_JOUR)
const dernierJour = (annee: number) => premierJour(annee + 1) - 1
const anneeDuJour = (jour: number) => new Date(jour * MS_JOUR).getUTCFullYear()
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
  /** Première campagne où la fiche compte : la sienne. `null` : elle ne compte nulle part. */
  premiere: number | null
  /** Dernière campagne où elle compte ; `Infinity` tant que la plante reste. */
  derniere: number
  /** Premier et dernier jours sur la planche (rangs de jours) ; `fin` `null` : toujours là. */
  debut: number | null
  fin: number | null
  /** Faux pour une annuelle sans date : on sait sa campagne, pas ses jours. */
  datee: boolean
  /** La fin est supposée (annuelle sans date de récolte), pas enregistrée. */
  finSupposee: boolean
  /** Part de l'année `annee` où la fiche demande sa fumure : 0, elle ne compte pas ; 1, l'année entière. */
  part(annee: number): number
}

const JAMAIS_LA: Sejour = { premiere: null, derniere: -Infinity, debut: null, fin: null, datee: false, finSupposee: false, part: () => 0 }

interface Lue {
  c: FicheDePlanche
  premiere: number | null
  debut: number | null
  /** Jour de la clôture d'une fiche close ('x') ; `null` : ouverte, « vivace (continue) », ou close sans date. */
  cloture: number | null
  /** Mise en place : elle a occupé la planche, ou elle est encore prévue. */
  reelle: boolean
  persiste: boolean
}

/**
 * Séjours des fiches d'UNE planche, toutes années confondues, par identifiant.
 * Sans les dimensions de la planche, on ne sait pas si deux plantations
 * tiennent côte à côte : la plus récente relaie alors toujours l'autre.
 */
export function sejoursDeLaPlanche(fiches: readonly FicheDePlanche[], planche: PlancheMesuree = {}): Map<number, Sejour> {
  const lues: Lue[] = fiches.filter((c) => !horsBilan(c)).map((c) => {
    const depart = debutOccupation(c)
    const debut = depart ? jourDe(depart) : null
    const cloture = c.terminee === "x" && c.closeLe ? jourDeLInstant(c.closeLe) : null
    const reelle = c.terminee !== "x" || c.etapeFaite || (debut !== null && (cloture === null || debut <= cloture))
    return { c, premiere: campagneDeLaFiche(c), debut, cloture, reelle, persiste: persiste(c) }
  })
  const sejours = new Map<number, Sejour>()
  for (const lue of lues) {
    if (lue.premiere === null || !lue.reelle) sejours.set(lue.c.id, JAMAIS_LA)
    else if (lue.persiste) sejours.set(lue.c.id, sejourDUnePlanteQuiReste(lue, lue.premiere, lues, planche))
    else sejours.set(lue.c.id, sejourDUneAnnuelle(lue, lue.premiere, lues))
  }
  return sejours
}

function sejourDUneAnnuelle({ c, debut }: Lue, premiere: number, lues: readonly Lue[]): Sejour {
  const part = (annee: number) => (annee === premiere ? 1 : 0)
  // Sans date, on sait seulement qu'elle est de cette campagne.
  if (debut === null) return { premiere, derniere: premiere, debut: premierJour(premiere), fin: dernierJour(premiere), datee: false, finSupposee: false, part }
  const cycle = finDeCycle(c)
  if (cycle) return { premiere, derniere: premiere, debut, fin: Math.max(jourDe(cycle), debut), datee: true, finSupposee: false, part }
  // Sans date de fin : seule une culture d'une campagne postérieure la borne. Une culture associée, plantée
  // après elle la même année, ne la chasse pas de la planche.
  const suivantes = lues.flatMap((o) => (o.c.id !== c.id && o.reelle && o.debut !== null && o.debut > debut && (o.premiere ?? -Infinity) > premiere ? [o.debut - 1] : []))
  return { premiere, derniere: premiere, debut, fin: Math.min(debut + DUREE_SANS_FIN, ...suivantes), datee: true, finSupposee: true, part }
}

const aSaLongueur = (c: { longueur: number | null }, planche: PlancheMesuree) => (c.longueur ?? 0) > 0 && (planche.largeur ?? 0) > 0

function sejourDUnePlanteQuiReste(lue: Lue, premiere: number, lues: readonly Lue[], planche: PlancheMesuree): Sejour {
  const { c, debut, cloture } = lue
  // Relais : les fiches plus récentes de la même espèce s'ajoutent, campagne après campagne ; la première
  // qui ne tient plus à côté de celle-ci la remplace, pour de bon.
  const entiere = surfaceCultureM2({ longueur: null, planche })
  const place = (o: Lue) => (aSaLongueur(o.c, planche) ? surfaceCultureM2({ longueur: o.c.longueur, planche }) : entiere)
  const plusRecentes = lues
    .filter((o) => o !== lue && o.persiste && o.reelle && c.especeId !== "" && o.c.especeId === c.especeId && o.premiere !== null && o.premiere > premiere)
    .sort((a, b) => (a.premiere as number) - (b.premiere as number) || a.c.id - b.c.id)
  let relais: number | null = null
  let occupee = place(lue)
  for (const o of plusRecentes) {
    occupee += place(o)
    if (!(entiere > 0) || occupee > entiere * TOLERANCE_DE_PLACE) { relais = o.premiere; break }
  }

  // Clôture : l'année où la plante part compte au prorata des jours où elle est restée.
  const close = c.terminee === "x"
  const anneeCloture = !close ? null : cloture === null ? premiere : anneeDuJour(cloture)
  const joursLAnneeDeCloture = cloture === null || anneeCloture === null ? 0 : cloture - premierJour(anneeCloture) + 1
  const partALaCloture = joursLAnneeDeCloture > PRESENCE_NEGLIGEABLE && anneeCloture !== null
    ? Math.min(1, joursLAnneeDeCloture / (premierJour(anneeCloture + 1) - premierJour(anneeCloture)))
    : 0
  const part = (annee: number): number => {
    if (annee < premiere || (relais !== null && annee >= relais)) return 0
    // Sa propre campagne compte en entier : c'est l'année qu'elle porte, plantation comprise.
    if (annee === premiere) return 1
    if (anneeCloture === null || annee < anneeCloture) return 1
    return annee === anneeCloture ? partALaCloture : 0
  }
  let derniere = anneeCloture === null ? Infinity : partALaCloture > 0 ? anneeCloture : anneeCloture - 1
  if (relais !== null) derniere = Math.min(derniere, relais - 1)
  derniere = Math.max(derniere, premiere)

  // Jours sur la planche : jamais avant sa campagne (une date de plantation recopiée d'une fiche à l'autre
  // ferait occuper deux fois la même place), jusqu'à la clôture ou à la fin de sa dernière campagne.
  const depart = Math.max(debut ?? premierJour(premiere), premierJour(premiere))
  let fin = Math.min(cloture ?? Infinity, Number.isFinite(derniere) ? dernierJour(derniere) : Infinity)
  // Close avant d'avoir commencé : elle garde l'année qu'elle porte.
  if (fin < depart) fin = dernierJour(Math.max(premiere, anneeDuJour(depart)))
  return { premiere, derniere, debut: depart, fin: Number.isFinite(fin) ? fin : null, datee: true, finSupposee: false, part }
}

/** La fiche compte-t-elle pour la campagne `annee` ? */
export const compteEn = (sejour: Sejour | undefined, annee: number): boolean => !!sejour && sejour.part(annee) > 0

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
 * pour trois semaines de radis intercalés. Zéro : ses voisines ne lui laissent
 * aucune place.
 *
 * Les voisines sont lues sur les mêmes séjours que le reste du bilan : une
 * vivace close garde sa place jusqu'à sa clôture, et une fiche relayée a
 * quitté la planche quand celle qui la remplace y arrive.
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
    // Dates hors de l'année lue (fiche 2025 plantée en 2026) : sa première année en place.
    if (dansLAnnee[0] <= dansLAnnee[1]) [debut, fin] = dansLAnnee
    else fin = Math.min(fin, debut + 364)
  }

  const voisines = fiches.flatMap((o) => {
    const sien = o.id === c.id ? undefined : sejours.get(o.id)
    if (!sien || sien.debut === null) return []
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
