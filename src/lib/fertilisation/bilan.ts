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
 *   (la fumure d'automne sert la culture du printemps), sinon à son année
 *   civile. Les cultures en place, les campagnes où une vivace compte et les
 *   surfaces se lisent sur les mêmes séjours (`sejours.ts`) ;
 * - **l'azote se compte en azote disponible** l'année de l'apport et se
 *   raisonne à la culture ; le phosphore et la potasse en entier, et se lisent
 *   aussi sur trois campagnes.
 *
 * Les repères d'une espèce sont des ordres de grandeur pour un sol
 * normalement pourvu : le bilan ne lit ni analyse de sol, ni reliquat, ni
 * engrais vert, et ne remplace pas un plan de fumure.
 */
import type { Apport } from "./apports"
import type { Element } from "./quantites"
import { anneeDe, campagneDeLaFiche, compteEn, horsBilan, jourDe, persiste, sejoursDeLaPlanche, type FicheDePlanche, type Sejour } from "./sejours"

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

export interface CultureDuBilan extends FicheDePlanche {
  plancheId: string
  especeNom: string
  /** m² que la culture occupe pendant la campagne lue ; `null` quand la planche n'a pas de dimensions. */
  surfaceM2: number | null
  reperes: ReperesEspece | null
  /** Légumineuse : aucun besoin d'azote n'est compté pour elle. */
  fixeAzote: boolean
  /** Engrais vert, couvert : rien à fertiliser, et ce qu'on épand sur lui prépare la culture d'après. */
  couvert: boolean
}

/** Au-delà d'un an, la « culture suivante » n'est plus celle que l'apport prépare. */
const DELAI_CULTURE_SUIVANTE = 365
/** Dans son dernier mois, une culture d'hiver ne reçoit plus rien pour elle : on fume déjà pour la suivante. */
const FIN_PROCHE = 30

/** Un couvert, un engrais vert (par son type, ou par des repères tous à zéro) : rien à fertiliser. */
const sansBesoin = (c: Pick<CultureDuBilan, "reperes" | "couvert">) =>
  c.couvert || (c.reperes !== null && c.reperes.n === 0 && c.reperes.p2o5 === 0 && c.reperes.k2o === 0)

/** Campagne d'une culture : son année, sinon l'année civile de sa mise en place. */
export const campagneDeLaCulture = campagneDeLaFiche

/**
 * Cultures dont les besoins comptent pour la campagne `annee`, parmi TOUTES
 * les fiches de la planche : c'est en les lisant ensemble qu'on sait qu'une
 * vivace a été relayée par sa fiche suivante (`sejours.ts`).
 */
export function culturesDeLaCampagne<C extends FicheDePlanche>(cultures: readonly C[], annee: number, sejours: ReadonlyMap<number, Sejour> = sejoursDeLaPlanche(cultures)): C[] {
  return cultures.filter((c) => compteEn(sejours.get(c.id), annee))
}

/**
 * Campagne à laquelle revient un apport fait sur une planche, d'après les
 * cultures de CETTE planche (toutes années confondues).
 *
 * - L'apport nommé par la saisie suit sa culture.
 * - Sinon il va aux cultures en place ce jour-là. Un couvert ne compte pas : ce
 *   qu'on épand sur lui prépare la culture d'après. Une culture d'hiver porte
 *   l'année de sa plantation : l'azote de mars est pour l'ail planté en
 *   octobre, et rangé avec lui. Dans son dernier mois seulement (le poireau qui
 *   finit en mars), l'apport est déjà pour la culture de l'année.
 * - Sinon à la culture suivante, dans l'année qui vient.
 * - Sinon à son année civile.
 */
export function campagneDeLApport(
  apport: Pick<Apport, "date" | "cultureId">,
  culturesDeLaPlanche: readonly CultureDuBilan[],
  sejours: ReadonlyMap<number, Sejour> = sejoursDeLaPlanche(culturesDeLaPlanche),
): number {
  const civile = anneeDe(apport.date)
  const jour = jourDe(apport.date)
  if (apport.cultureId !== null) {
    const nommee = culturesDeLaPlanche.find((c) => c.id === apport.cultureId)
    if (nommee) {
      const sienne = campagneDeLaFiche(nommee) ?? civile
      if (!persiste(nommee)) return sienne
      // Vivace écartée du bilan (« non significative ») : ses apports gardent chacun leur année.
      if (horsBilan(nommee)) return Math.max(sienne, civile)
      // Une plante qui reste reçoit sa fumure de l'année. Notée sur une ancienne fiche que la suivante a remplacée,
      // elle suit la plante : l'année de l'apport, ou la dernière où une fiche de l'espèce compte encore.
      const laPlanteCompte = (annee: number) => culturesDeLaPlanche.some((c) => c.especeId === nommee.especeId && compteEn(sejours.get(c.id), annee))
      for (let annee = civile; annee > sienne; annee--) if (laPlanteCompte(annee)) return annee
      return sienne
    }
  }

  interface Cycle { campagne: number; debut: number; fin: number; finSupposee: boolean }
  const enPlace: Cycle[] = []
  const suivantes: Cycle[] = []
  for (const c of culturesDeLaPlanche) {
    const sejour = horsBilan(c) || sansBesoin(c) ? undefined : sejours.get(c.id)
    if (!sejour || sejour.premiere === null) continue
    if (persiste(c)) {
      // Année par année : une fiche remplacée par une plus récente ne tient pas la planche.
      for (const annee of [civile, civile + 1]) {
        const periode = sejour.periode(annee)
        if (!periode) continue
        const cycle = { campagne: Math.max(sejour.premiere, annee), debut: periode[0], fin: periode[1], finSupposee: false }
        if (periode[0] <= jour && jour <= periode[1]) enPlace.push(cycle)
        else if (periode[0] > jour) { suivantes.push(cycle); break }
      }
      continue
    }
    // Une annuelle sans date : on sait sa campagne, pas si elle est en terre ce jour-là.
    if (!sejour.datee || sejour.debut === null || sejour.fin === null) continue
    const cycle = { campagne: sejour.premiere, debut: sejour.debut, fin: sejour.fin, finSupposee: sejour.finSupposee }
    if (sejour.debut <= jour && jour <= sejour.fin) enPlace.push(cycle)
    else if (sejour.debut > jour) suivantes.push(cycle)
  }
  const proches = suivantes.filter((c) => c.debut - jour <= DELAI_CULTURE_SUIVANTE)
  const prochaine = proches.length > 0 ? proches.reduce((a, b) => (b.debut < a.debut ? b : a)).campagne : null

  if (enPlace.length === 0) return prochaine ?? civile
  const campagnes = enPlace.map((c) => c.campagne)
  // Une culture de l'année en place l'emporte.
  if (campagnes.includes(civile)) return civile
  // Culture d'hiver rangée dans l'année de sa récolte (l'ail d'octobre daté de l'année suivante).
  const aVenir = campagnes.filter((a) => a > civile)
  if (aVenir.length > 0) return Math.min(...aVenir)
  // Rien que des cultures d'une campagne passée : elles gardent l'apport tant qu'elles poussent ; près de
  // leur fin, on fume déjà pour la culture d'après. Une fin supposée (l'ail sans date de récolte, que rien
  // ne borne) n'est pas une fin proche : on ne sait pas quand il part.
  const derniereFin = enPlace.some((c) => c.finSupposee) ? null : Math.max(...enPlace.map((c) => c.fin))
  if (prochaine !== null && prochaine >= civile && derniereFin !== null && derniereFin - jour <= FIN_PROCHE) return prochaine
  return Math.max(...campagnes)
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
  /** Le besoin manque parce que les autres cultures ne laissent aucune place à celle-ci, alors que l'espèce a son repère. */
  sansPlace: boolean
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
  /** Part de l'année comptée : 1, sauf l'année où une vivace quitte la planche. */
  partDeLAnnee: number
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

/**
 * Besoin d'une culture pour un élément, en kg ; `null` s'il ne peut pas être
 * calculé. `partDeLAnnee` : part de l'année où la plante est restée (une vivace
 * arrachée en avril n'a pas demandé la fumure de l'année entière).
 */
export function besoinKg(culture: CultureDuBilan, element: Element, partDeLAnnee = 1): number | null {
  // Un engrais vert ne demande rien, même sans repère saisi ; une légumineuse fixe son azote.
  if (culture.couvert || (element === "n" && culture.fixeAzote)) return 0
  const repere = culture.reperes?.[element] ?? null
  if (repere === null) return null
  // Un besoin nul ne dépend pas de la surface : un engrais vert ne demande rien, même sur une planche sans dimensions.
  if (repere === 0) return 0
  if (culture.surfaceM2 === null || !(culture.surfaceM2 > 0)) return null
  return ((repere * culture.surfaceM2) / 10_000) * partDeLAnnee
}

/**
 * Bilan d'une planche pour une campagne. `cultures` : des fiches de la planche,
 * avec la surface qu'elles occupent cette campagne-là ; `apports` ceux de la
 * planche. `sejours` : ceux de TOUTES les fiches de la planche, lus avec ses
 * dimensions ; à défaut ils sont relus sur `cultures` seules.
 */
export function bilanDePlanche(
  plancheId: string,
  annee: number,
  cultures: readonly CultureDuBilan[],
  apports: readonly ApportDeCampagne[],
  sejours: ReadonlyMap<number, Sejour> = sejoursDeLaPlanche(cultures),
): BilanPlanche {
  const deLaCampagne = culturesDeLaCampagne(cultures, annee, sejours)
  const part = (c: CultureDuBilan) => sejours.get(c.id)?.part(annee) ?? 1
  const recus = apports.filter((a) => a.plancheId === plancheId && a.annee === annee)
  const besoins: BesoinCulture[] = deLaCampagne.map((c) => ({
    id: c.id,
    especeNom: c.especeNom,
    surfaceM2: c.surfaceM2,
    rendementRef: c.reperes?.rendementRef ?? null,
    fixeAzote: c.fixeAzote,
    partDeLAnnee: part(c),
    besoin: { n: besoinKg(c, "n", part(c)), p2o5: besoinKg(c, "p2o5", part(c)), k2o: besoinKg(c, "k2o", part(c)) },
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
      // Planche sans dimensions seulement : une culture à qui ses voisines ne laissent aucune place a une surface, nulle.
      surfaceInconnue: deLaCampagne.some((c) => c.surfaceM2 === null && besoinKg(c, e) === null && (c.reperes?.[e] ?? null) !== null),
      sansPlace: deLaCampagne.some((c) => c.surfaceM2 === 0 && besoinKg(c, e) === null && (c.reperes?.[e] ?? null) !== null),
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
      sansPlace: lignes.some((l) => l.sansPlace),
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
 * plancher en grammes tant qu'il y a un besoin : sur 3 m², 9 g de phosphore
 * sont tout le besoin, et un besoin sans aucun apport n'est jamais « couvert ».
 * Sans besoin (légumineuse, engrais vert), une trace de moins de 10 g n'est
 * pas un excédent.
 */
const seuil = (besoin: number) => (besoin > 0 ? besoin * 0.1 : 0.01)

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
 * `campagnesSansNote` : campagnes cultivées du cumul où la ferme n'a noté
 * aucune fertilisation. Ce qui y manque a pu être épandu sans être noté : on
 * peut encore dire « enrichi » (les apports notés dépassent déjà une fois et
 * demie les besoins), jamais « appauvri » ni « normal ».
 *
 * À ne pas appliquer à l'azote : il se raisonne à la culture et ne s'accumule
 * pas comme P et K ; son cumul « disponible la première année » ignore
 * l'arrière-effet d'un compost et la fixation d'une légumineuse.
 */
export function etatDuSol(cumul: BilanElement, campagnesSansNote: number): EtatSolBilan | null {
  if (cumul.sansCulture || cumul.besoinInconnu || cumul.besoinPartiel || cumul.apportPartiel) return null
  if (!(cumul.besoin > 0) || cumul.apportsComptes === 0) return null
  const couverture = cumul.apport / cumul.besoin
  if (couverture > 1.5) return "enriched"
  if (campagnesSansNote > 0) return null
  return couverture < 0.5 ? "depleted" : "normal"
}
