/**
 * Bilan de fumure d'une planche sur une campagne : ce que ses cultures
 * demandent, ce que la planche a reçu, et l'écart, pour l'azote (N), le
 * phosphore (P2O5) et la potasse (K2O).
 *
 * Trois règles tiennent tout le reste :
 * - **inconnu ne vaut pas zéro**. Une culture sans repère ou sans surface rend
 *   le besoin « partiel » (un minimum) ; un apport non converti rend l'apport
 *   « partiel ». Sans aucun repère, il n'y a pas d'écart du tout ; et une ferme
 *   qui ne note pas ses fertilisations n'est pas une ferme qui n'épand rien ;
 * - **un apport revient à une campagne**, pas à l'année de sa date : il va aux
 *   cultures en place ce jour-là, sinon à la culture suivante de la planche
 *   (la fumure d'automne sert la culture du printemps), sinon à son année civile ;
 * - **l'azote se compte en azote disponible** l'année de l'apport et se
 *   raisonne à la culture ; le phosphore et la potasse en entier, et se lisent
 *   aussi sur trois campagnes.
 *
 * Les repères d'une espèce sont des ordres de grandeur pour un sol
 * normalement pourvu : le bilan ne lit ni analyse de sol, ni reliquat, ni
 * engrais vert, et ne remplace pas un plan de fumure.
 */
import { debutOccupation, finDeCycle, type CycleCulture } from "@/lib/cultures/fenetre-recolte"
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
  /**
   * Dernière écriture de la fiche : pour une vivace close, le jour où elle a
   * quitté la planche (clore n'écrit aucune date). Absente tant qu'elle reste.
   */
  closeLe?: Date | null
}

/** Rang du jour CIVIL d'une date stockée : un apport du 1er mars reste au 1er mars, quelle que soit l'heure enregistrée. */
const jourDe = (d: Date) => {
  const civil = jourCivilStocke(d)
  return Math.floor((civil ? Date.parse(`${civil}T00:00:00.000Z`) : d.getTime()) / 86_400_000)
}
const anneeDe = (d: Date) => anneeCivile(d) ?? d.getUTCFullYear()
/** Une annuelle sans date de fin ne reste pas en place indéfiniment : six mois, et jamais au-delà de la culture suivante. */
const DUREE_SANS_FIN = 180
/** Au-delà d'un an, la « culture suivante » n'est plus celle que l'apport prépare. */
const DELAI_CULTURE_SUIVANTE = 365

const estVivace = (c: Pick<CultureDuBilan, "espece">) => c.espece?.vivace === true
/** « v », vivace (continue) : la fiche est close, la plante reste. Sans marque, elle est en place aussi. */
const resteEnPlace = (c: Pick<CultureDuBilan, "espece" | "terminee">) => estVivace(c) && (!c.terminee || c.terminee === "v")
/** Écartée de tout : la ligne existe pour la mémoire, pas pour la planche. */
const horsBilan = (c: Pick<CultureDuBilan, "terminee">) => c.terminee === "NS"
/** Un couvert, un engrais vert : rien à fertiliser. Un apport fait sur lui prépare la culture d'après. */
const sansBesoin = (c: Pick<CultureDuBilan, "reperes">) => c.reperes !== null && c.reperes.n === 0 && c.reperes.p2o5 === 0 && c.reperes.k2o === 0

/** Campagne d'une culture : son année, sinon l'année civile de sa mise en place. */
export function campagneDeLaCulture(culture: Pick<CultureDuBilan, "annee" | "dateSemis" | "datePlantation">): number | null {
  if (culture.annee !== null && culture.annee !== undefined) return culture.annee
  const debut = debutOccupation(culture)
  return debut ? anneeDe(debut) : null
}

/**
 * Dernière campagne où une vivace demande sa fumure : `null` tant qu'elle
 * reste en place. Close, elle a compté jusqu'à sa clôture : clore une fiche ne
 * réécrit pas les bilans des années où la plante était là.
 */
function derniereCampagneDeLaVivace(c: CultureDuBilan): number | null {
  if (resteEnPlace(c)) return null
  const fin = finDeCycle(c)
  const sortie = c.closeLe ?? fin
  return sortie ? anneeDe(sortie) : campagneDeLaCulture(c)
}

/** Une vivace demande sa fumure chaque année où elle est en place, pas seulement celle de sa plantation. */
function vivaceComptee(c: CultureDuBilan, annee: number): boolean {
  if (!estVivace(c)) return false
  const premiere = campagneDeLaCulture(c)
  if (premiere === null || premiere > annee) return false
  const derniere = derniereCampagneDeLaVivace(c)
  return derniere === null || annee <= derniere
}

/** Cultures dont les besoins comptent pour la campagne `annee`. */
export function culturesDeLaCampagne(cultures: readonly CultureDuBilan[], annee: number): CultureDuBilan[] {
  return cultures.filter((c) => !horsBilan(c) && (campagneDeLaCulture(c) === annee || vivaceComptee(c, annee)))
}

/**
 * Campagne à laquelle revient un apport fait sur une planche, d'après les
 * cultures de CETTE planche (toutes années confondues).
 *
 * - L'apport nommé par la saisie suit sa culture.
 * - Sinon il va aux cultures en place ce jour-là. Un couvert ne compte pas : ce
 *   qu'on épand sur lui prépare la culture d'après. Une culture d'une campagne
 *   passée, encore en terre (poireau d'hiver), laisse l'apport à la culture de
 *   l'année qui la suit.
 * - Sinon à la culture suivante, dans l'année qui vient.
 * - Sinon à son année civile.
 */
export function campagneDeLApport(
  apport: Pick<Apport, "date" | "cultureId">,
  culturesDeLaPlanche: readonly CultureDuBilan[],
): number {
  const civile = anneeDe(apport.date)
  // Une vivace en place reçoit sa fumure chaque année : celle de l'apport, jamais avant sa plantation.
  const campagne = (c: CultureDuBilan) => {
    const sienne = campagneDeLaCulture(c) ?? civile
    return estVivace(c) ? Math.max(sienne, civile) : sienne
  }
  if (apport.cultureId !== null) {
    const nommee = culturesDeLaPlanche.find((c) => c.id === apport.cultureId)
    if (nommee) return campagne(nommee)
  }
  const jour = jourDe(apport.date)
  const debuts = culturesDeLaPlanche.flatMap((c) => {
    const debut = debutOccupation(c)
    return !debut || horsBilan(c) || sansBesoin(c) ? [] : [{ culture: c, debut: jourDe(debut) }]
  })
  const cycles = debuts.map(({ culture, debut }) => {
    if (resteEnPlace(culture)) return { culture, debut, fin: null as number | null }
    const sortie = estVivace(culture) ? culture.closeLe ?? finDeCycle(culture) : finDeCycle(culture)
    if (sortie) return { culture, debut, fin: Math.max(jourDe(sortie), debut) }
    const suivante = Math.min(...debuts.filter((d) => d.debut > debut).map((d) => d.debut))
    return { culture, debut, fin: Math.min(debut + DUREE_SANS_FIN, suivante - 1) }
  })
  const suivantes = cycles.filter((c) => c.debut > jour && c.debut - jour <= DELAI_CULTURE_SUIVANTE)
  const premiere = suivantes.length > 0 ? Math.min(...suivantes.map((c) => c.debut)) : null
  const prochaine = premiere === null ? null : campagne(suivantes.find((c) => c.debut === premiere)!.culture)

  const enPlace = cycles.filter((c) => c.debut <= jour && (c.fin === null || jour <= c.fin))
  if (enPlace.length > 0) {
    const campagnes = enPlace.map((c) => campagne(c.culture))
    // Une culture de l'année en place l'emporte.
    if (campagnes.includes(civile)) return civile
    const plusRecente = Math.max(...campagnes)
    // Rien que des cultures d'une campagne passée, et une culture de l'année qui suit : l'apport est pour elle.
    if (plusRecente < civile && prochaine !== null && prochaine >= civile) return prochaine
    // Sinon la plus récente : la culture d'hiver déjà en terre, ou celle qui finit.
    return plusRecente
  }
  return prochaine ?? civile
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
  /** Le besoin manque parce qu'une planche n'a pas de dimensions, alors que l'espèce a son repère. */
  surfaceInconnue: boolean
  /** Aucune culture cette campagne : la planche ne demande rien, ce qui n'est pas « inconnu ». */
  sansCulture: boolean
  /** kg reçus, apports comptés seulement. */
  apport: number
  /** Nombre d'apports comptés pour cet élément : zéro, rien n'a été noté (ou rien de comptable). */
  apportsComptes: number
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
  if (repere === null) return null
  // Un besoin nul ne dépend pas de la surface : un engrais vert ne demande rien, même sur une planche sans dimensions.
  if (repere === 0) return 0
  if (culture.surfaceM2 === null || !(culture.surfaceM2 > 0)) return null
  return (repere * culture.surfaceM2) / 10_000
}

/**
 * Bilan d'une planche pour une campagne. `cultures` sont celles de la campagne
 * (`culturesDeLaCampagne`), avec la surface qu'elles y occupent ; `apports`
 * ceux de la planche.
 */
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
      surfaceInconnue: deLaCampagne.some((c) => besoinKg(c, e) === null && (c.reperes?.[e] ?? null) !== null),
      sansCulture,
      apport,
      apportsComptes: comptes.length,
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
      surfaceInconnue: lignes.some((l) => l.surfaceInconnue),
      sansCulture,
      apport,
      apportsComptes: lignes.reduce((s, l) => s + l.apportsComptes, 0),
      apportPartiel: lignes.some((l) => l.apportPartiel),
      ecart: besoinInconnu || sansCulture ? null : apport - besoin,
    }
  }
  return { n: cumul("n"), p2o5: cumul("p2o5"), k2o: cumul("k2o") }
}

export type EtatBilan = "inconnu" | "manque" | "couvert" | "excedent"

/**
 * Tolérance de lecture : à moins de 10 % du besoin, il est dit couvert. Pas de
 * plancher en grammes : sur 3 m², 9 g de phosphore sont tout le besoin, et un
 * besoin sans aucun apport n'est jamais « couvert ».
 */
const seuil = (besoin: number) => besoin * 0.1

/** Lecture d'une ligne du bilan. `incertain` : un des deux termes est un minimum, l'écart n'est qu'une borne. */
export function lireBilan(b: BilanElement): { etat: EtatBilan; incertain: boolean } {
  if (b.ecart === null) return { etat: "inconnu", incertain: false }
  if (b.ecart < -seuil(b.besoin)) return { etat: "manque", incertain: b.besoinPartiel || b.apportPartiel }
  if (b.ecart > seuil(b.besoin)) return { etat: "excedent", incertain: b.besoinPartiel || b.apportPartiel }
  return { etat: "couvert", incertain: b.besoinPartiel || b.apportPartiel }
}

export type EtatSolBilan = "depleted" | "normal" | "enriched"

/**
 * État du sol en phosphore ou en potasse, lu sur le cumul de plusieurs
 * campagnes : apports sous la moitié des besoins, le sol s'appauvrit ; au-delà
 * d'une fois et demie, il s'enrichit.
 *
 * `null` quand le cumul ne prouve rien : repère ou apport manquant, besoin nul,
 * ou aucune fertilisation notée (ne pas noter n'est pas ne rien épandre).
 * L'appelant garde alors son estimation d'après les cultures précédentes.
 *
 * À ne pas appliquer à l'azote : il se raisonne à la culture et ne s'accumule
 * pas comme P et K ; son cumul « disponible la première année » ignore
 * l'arrière-effet d'un compost et la fixation d'une légumineuse.
 */
export function etatDuSol(cumul: BilanElement): EtatSolBilan | null {
  if (cumul.sansCulture || cumul.besoinInconnu || cumul.besoinPartiel || cumul.apportPartiel) return null
  if (!(cumul.besoin > 0) || cumul.apportsComptes === 0) return null
  const couverture = cumul.apport / cumul.besoin
  return couverture < 0.5 ? "depleted" : couverture > 1.5 ? "enriched" : "normal"
}
