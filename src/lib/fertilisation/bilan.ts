/**
 * Bilan de fumure d'une planche sur une campagne : ce que ses cultures
 * demandent, ce que la planche a reçu, et l'écart, pour l'azote (N), le
 * phosphore (P2O5) et la potasse (K2O).
 *
 * Trois règles tiennent tout le reste :
 * - **inconnu ne vaut pas zéro**. Une culture sans repère ou sans surface rend
 *   le besoin « partiel » (un minimum) ; un apport non converti rend l'apport
 *   « partiel ». Sans aucun repère, il n'y a pas d'écart du tout ;
 * - **un apport revient à une campagne**, pas à l'année de sa date : il va aux
 *   cultures en place ce jour-là, sinon à la culture suivante de la planche
 *   (la fumure d'automne sert la culture du printemps), sinon à son année civile ;
 * - **l'azote se compte en azote disponible** l'année de l'apport ; le
 *   phosphore et la potasse en entier, et se lisent aussi sur trois campagnes.
 *
 * Les repères d'une espèce sont des ordres de grandeur pour un sol
 * normalement pourvu : le bilan ne lit ni analyse de sol, ni reliquat, ni
 * engrais vert, et ne remplace pas un plan de fumure.
 */
import { debutOccupation, estVivaceEnPlace, finDeCycle, type CycleCulture } from "@/lib/cultures/fenetre-recolte"
import { anneeCivile, jourCivilStocke } from "@/lib/jour-civil"
import type { Apport } from "./apports"
import type { Element } from "./quantites"

/** Famille botanique des légumineuses : elles fixent l'azote de l'air. */
export const FAMILLE_LEGUMINEUSES = "Fabaceae"

/** Repères de fumure d'une espèce, en kg/ha ; `null` pour un élément non renseigné. */
export interface ReperesEspece {
  n: number | null
  p2o5: number | null
  k2o: number | null
  /** Rendement (kg/m²) pour lequel ces repères valent ; `null` s'il n'est pas précisé. */
  rendementRef: number | null
}

export interface CultureDuBilan extends CycleCulture {
  id: number
  plancheId: string
  /** Année de campagne portée par la culture ; `null` sur d'anciennes lignes. */
  annee: number | null
  especeNom: string
  /** m² que la culture occupe ; `null` quand la planche n'a pas de dimensions. */
  surfaceM2: number | null
  reperes: ReperesEspece | null
  /** Légumineuse : aucun besoin d'azote n'est compté pour elle. */
  fixeAzote: boolean
}

/** Rang du jour CIVIL d'une date stockée : un apport du 1er mars reste au 1er mars, quelle que soit l'heure enregistrée. */
const jourDe = (d: Date) => {
  const civil = jourCivilStocke(d)
  return Math.floor((civil ? Date.parse(`${civil}T00:00:00.000Z`) : d.getTime()) / 86_400_000)
}
const anneeDe = (d: Date) => anneeCivile(d) ?? d.getUTCFullYear()
/** Une annuelle sans date de fin ne reste pas en place indéfiniment : un an au plus. */
const DUREE_SANS_FIN = 365
/** Au-delà d'un an, la « culture suivante » n'est plus celle que l'apport prépare. */
const DELAI_CULTURE_SUIVANTE = 365

/** Campagne d'une culture : son année, sinon l'année civile de sa mise en place. */
export function campagneDeLaCulture(culture: Pick<CultureDuBilan, "annee" | "dateSemis" | "datePlantation">): number | null {
  if (culture.annee !== null && culture.annee !== undefined) return culture.annee
  const debut = debutOccupation(culture)
  return debut ? anneeDe(debut) : null
}

/** Une vivace encore en place demande sa fumure chaque année, pas seulement celle de sa plantation. */
function vivaceEnPlaceEn(culture: CultureDuBilan, annee: number): boolean {
  if (!estVivaceEnPlace(culture)) return false
  const campagne = campagneDeLaCulture(culture)
  return campagne !== null && campagne <= annee
}

/** Cultures dont les besoins comptent pour la campagne `annee`. */
export function culturesDeLaCampagne(cultures: readonly CultureDuBilan[], annee: number): CultureDuBilan[] {
  return cultures.filter((c) => c.terminee !== "NS" && (campagneDeLaCulture(c) === annee || vivaceEnPlaceEn(c, annee)))
}

/**
 * Campagne à laquelle revient un apport fait sur une planche, d'après les
 * cultures de CETTE planche (toutes années confondues).
 */
export function campagneDeLApport(
  apport: Pick<Apport, "date" | "cultureId">,
  culturesDeLaPlanche: readonly CultureDuBilan[],
): number {
  const civile = anneeDe(apport.date)
  // Une vivace en place reçoit sa fumure chaque année : celle de l'apport, jamais avant sa plantation.
  const campagne = (c: CultureDuBilan) => {
    const sienne = campagneDeLaCulture(c) ?? civile
    return estVivaceEnPlace(c) ? Math.max(sienne, civile) : sienne
  }
  if (apport.cultureId !== null) {
    const nommee = culturesDeLaPlanche.find((c) => c.id === apport.cultureId)
    if (nommee) return campagne(nommee)
  }
  const jour = jourDe(apport.date)
  const cycles = culturesDeLaPlanche.flatMap((c) => {
    const debut = debutOccupation(c)
    if (!debut || c.terminee === "NS") return []
    const fin = finDeCycle(c)
    const dernier = estVivaceEnPlace(c) ? null : fin ? Math.max(jourDe(fin), jourDe(debut)) : jourDe(debut) + DUREE_SANS_FIN
    return [{ culture: c, debut: jourDe(debut), fin: dernier }]
  })
  const enPlace = cycles.filter((c) => c.debut <= jour && (c.fin === null || jour <= c.fin))
  if (enPlace.length > 0) {
    const campagnes = enPlace.map((c) => campagne(c.culture))
    // Une culture de l'année en place l'emporte ; sinon la plus récente (culture d'hiver déjà en terre).
    return campagnes.includes(civile) ? civile : Math.max(...campagnes)
  }
  const suivantes = cycles.filter((c) => c.debut > jour && c.debut - jour <= DELAI_CULTURE_SUIVANTE)
  if (suivantes.length > 0) {
    const premiere = Math.min(...suivantes.map((c) => c.debut))
    return campagne(suivantes.find((c) => c.debut === premiere)!.culture)
  }
  return civile
}

/** Un apport rangé dans sa campagne, azote compté en azote disponible. */
export interface ApportDeCampagne {
  plancheId: string
  annee: number
  /** kg de N disponible l'année de l'apport, de P2O5 et de K2O ; `null` = non compté. */
  n: number | null
  p2o5: number | null
  k2o: number | null
}

export interface BilanElement {
  /** kg demandés par les cultures dont le repère et la surface sont connus. */
  besoin: number
  /** Une culture au moins n'a ni repère ni surface pour cet élément : le besoin est un minimum. */
  besoinPartiel: boolean
  /** Des cultures, mais aucune ne donne de besoin : il n'y a rien à comparer. */
  besoinInconnu: boolean
  /** Aucune culture cette campagne : la planche ne demande rien, ce qui n'est pas « inconnu ». */
  sansCulture: boolean
  /** kg reçus, apports comptés seulement. */
  apport: number
  /** Un apport au moins n'a pas pu être compté : l'apport est un minimum. */
  apportPartiel: boolean
  /** apport − besoin, en kg ; `null` quand le besoin est inconnu ou qu'il n'y a aucune culture. */
  ecart: number | null
}

export interface BesoinCulture {
  id: number
  especeNom: string
  surfaceM2: number | null
  rendementRef: number | null
  fixeAzote: boolean
  /** kg demandés par la culture ; `null` quand le repère ou la surface manque. */
  besoin: Record<Element, number | null>
}

export interface BilanPlanche {
  plancheId: string
  annee: number
  cultures: BesoinCulture[]
  /** Nombre d'apports rangés dans cette campagne. */
  apports: number
  elements: Record<Element, BilanElement>
}

/** Besoin d'une culture pour un élément, en kg ; `null` s'il ne peut pas être calculé. */
export function besoinKg(culture: CultureDuBilan, element: Element): number | null {
  if (element === "n" && culture.fixeAzote) return 0
  const repere = culture.reperes?.[element] ?? null
  if (repere === null || culture.surfaceM2 === null || !(culture.surfaceM2 > 0)) return null
  return (repere * culture.surfaceM2) / 10_000
}

/** Bilan d'une planche pour une campagne. `cultures` et `apports` sont ceux de la planche. */
export function bilanDePlanche(
  plancheId: string,
  annee: number,
  cultures: readonly CultureDuBilan[],
  apports: readonly ApportDeCampagne[],
): BilanPlanche {
  const deLaCampagne = culturesDeLaCampagne(cultures, annee)
  const recus = apports.filter((a) => a.plancheId === plancheId && a.annee === annee)
  const besoins: BesoinCulture[] = deLaCampagne.map((c) => ({
    id: c.id,
    especeNom: c.especeNom,
    surfaceM2: c.surfaceM2,
    rendementRef: c.reperes?.rendementRef ?? null,
    fixeAzote: c.fixeAzote,
    besoin: { n: besoinKg(c, "n"), p2o5: besoinKg(c, "p2o5"), k2o: besoinKg(c, "k2o") },
  }))
  const element = (e: Element): BilanElement => {
    const connus = besoins.flatMap((b) => (b.besoin[e] === null ? [] : [b.besoin[e] as number]))
    const besoin = connus.reduce((s, v) => s + v, 0)
    const sansCulture = besoins.length === 0
    const besoinInconnu = !sansCulture && connus.length === 0
    const comptes = recus.flatMap((a) => (a[e] === null ? [] : [a[e] as number]))
    const apport = comptes.reduce((s, v) => s + v, 0)
    return {
      besoin,
      besoinPartiel: connus.length > 0 && connus.length < besoins.length,
      besoinInconnu,
      sansCulture,
      apport,
      apportPartiel: comptes.length < recus.length,
      ecart: besoinInconnu || sansCulture ? null : apport - besoin,
    }
  }
  return { plancheId, annee, cultures: besoins, apports: recus.length, elements: { n: element("n"), p2o5: element("p2o5"), k2o: element("k2o") } }
}

/** Somme de plusieurs campagnes d'une même planche (phosphore et potasse se raisonnent sur la rotation). */
export function cumulerBilans(bilans: readonly BilanPlanche[]): Record<Element, BilanElement> {
  const cumul = (e: Element): BilanElement => {
    const lignes = bilans.map((b) => b.elements[e])
    // Une campagne sans culture ne demande rien : elle compte pour zéro, pas pour « inconnu ».
    const cultivees = lignes.filter((l) => !l.sansCulture)
    const connues = cultivees.filter((l) => !l.besoinInconnu)
    const besoin = connues.reduce((s, l) => s + l.besoin, 0)
    const apport = lignes.reduce((s, l) => s + l.apport, 0)
    const sansCulture = cultivees.length === 0
    const besoinInconnu = !sansCulture && connues.length === 0
    return {
      besoin,
      // Une campagne sans repère, parmi d'autres qui en ont, rend le cumul partiel.
      besoinPartiel: connues.length > 0 && (connues.length < cultivees.length || connues.some((l) => l.besoinPartiel)),
      besoinInconnu,
      sansCulture,
      apport,
      apportPartiel: lignes.some((l) => l.apportPartiel),
      ecart: besoinInconnu || sansCulture ? null : apport - besoin,
    }
  }
  return { n: cumul("n"), p2o5: cumul("p2o5"), k2o: cumul("k2o") }
}

export type EtatBilan = "inconnu" | "manque" | "couvert" | "excedent"

/** Tolérance de lecture : à moins de 10 % du besoin (ou de 10 g), le besoin est dit couvert. */
const seuil = (besoin: number) => Math.max(besoin * 0.1, 0.01)

/** Lecture d'une ligne du bilan. `incertain` : un des deux termes est un minimum, l'écart n'est qu'une borne. */
export function lireBilan(b: BilanElement): { etat: EtatBilan; incertain: boolean } {
  if (b.ecart === null) return { etat: "inconnu", incertain: false }
  if (b.ecart < -seuil(b.besoin)) return { etat: "manque", incertain: b.besoinPartiel || b.apportPartiel }
  if (b.ecart > seuil(b.besoin)) return { etat: "excedent", incertain: b.besoinPartiel || b.apportPartiel }
  return { etat: "couvert", incertain: b.besoinPartiel || b.apportPartiel }
}

export type EtatSolBilan = "depleted" | "normal" | "enriched"

/**
 * État du sol lu sur le cumul de plusieurs campagnes : apports sous la moitié
 * des besoins, le sol s'appauvrit ; au-delà d'une fois et demie, il s'enrichit.
 * `null` quand le cumul n'est pas sûr (repère ou apport manquant, besoin nul) :
 * l'appelant garde alors son estimation d'après les cultures précédentes.
 */
export function etatDuSol(cumul: BilanElement): EtatSolBilan | null {
  if (cumul.sansCulture || cumul.besoinInconnu || cumul.besoinPartiel || cumul.apportPartiel || !(cumul.besoin > 0)) return null
  const couverture = cumul.apport / cumul.besoin
  return couverture < 0.5 ? "depleted" : couverture > 1.5 ? "enriched" : "normal"
}
