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
 * - Une fiche close n'a occupé la planche que si elle a été mise en place : une
 *   étape faite, une récolte pesée, ou une date de semis ou de plantation
 *   atteinte avant sa clôture (une date passée non cochée vaut faite, comme
 *   dans `src/lib/cultures/en-place.ts`). Close avant sa date, elle n'a jamais
 *   existé. Close sans aucune date, elle garde la campagne qu'elle déclare,
 *   sans plus. Pour écarter une culture prévue qui n'a jamais existé :
 *   « non significative ».
 * - Une plante qui reste (espèce vivace, ou fiche marquée « vivace (continue) »)
 *   compte aussi les années suivantes, jusqu'à sa clôture ; l'année où elle est
 *   arrachée, au prorata des jours où elle est restée.
 * - Une vivace a souvent une fiche par campagne. Année par année, les fiches
 *   d'une même espèce présentes cette année-là prennent place de la plus
 *   récente à la plus ancienne : celle qui ne tient plus à côté des plus
 *   récentes leur cède la place (c'est la même plante), celles qui tiennent
 *   côte à côte comptent toutes (50 m plantés une année, 50 m la suivante). Une
 *   fiche ouverte reprend sa place quand celle qui l'avait remplacée est close.
 *   Une fiche « vivace (continue) », marque faite pour clore l'ancienne quand la
 *   plante reste, passe la main à la suivante, pour de bon et quelle que soit la
 *   place. Deux plantations côte à côte : laisser l'ancienne ouverte.
 *   La variété ne décide rien : elle manque souvent sur une fiche et pas sur
 *   l'autre. Deux fiches portant la même date de mise en place sont la même
 *   plante, quelle que soit la place.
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
  /**
   * Une étape faite SUR LA PLANCHE (plantation, semis direct, récolte) ou une récolte pesée. Un semis en pépinière
   * n'en est pas une tant que la plantation n'est pas faite, comme dans `src/lib/cultures/en-place.ts`.
   */
  etapeFaite: boolean
  /** Instant de la clôture d'une fiche close ; `null` tant qu'elle est ouverte. */
  closeLe: Date | null
}

/**
 * Une étape faite SUR LA PLANCHE, d'après les cases de la fiche et ses pesées. Un plant semé en pépinière et
 * abandonné avant son repiquage n'y a jamais été.
 */
export const etapeFaiteSurPlanche = (c: { plantationFaite: boolean | null; recolteFaite: boolean | null; semisFait: boolean | null; datePlantation?: Date | null; _count: { recoltes: number } }): boolean =>
  !!c.plantationFaite || !!c.recolteFaite || c._count.recoltes > 0 || (!!c.semisFait && !c.datePlantation)

export type PlancheMesuree = { surface?: number | null; largeur?: number | null; longueur?: number | null }

const MS_JOUR = 86_400_000
/** Une annuelle sans date de fin est supposée en place six mois, et jamais au-delà de la culture de la campagne suivante. */
const DUREE_SANS_FIN = 180
/** Close dans les deux premières semaines de l'année, une vivace n'en a rien demandé (et une clôture de la nuit du 31 décembre ne crée pas une campagne). */
const PRESENCE_NEGLIGEABLE = 14
/** En deçà de deux semaines, ou de la moitié du cycle le plus court, deux cultures se relaient : elles ne partagent pas la planche. */
const CHEVAUCHEMENT_MIN = 14
/** Deux plantations tiennent côte à côte si leurs surfaces ne dépassent pas la planche, à 1 % près : les surfaces enregistrées sont arrondies. */
const TOLERANCE_DE_PLACE = 1.01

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
  /** Dernière année où elle peut compter : celle de sa clôture, ou d'avant la fiche à qui elle passe la main ; `Infinity` tant que la plante reste. */
  derniere: number
  /** Premier et dernier jours d'une annuelle sur la planche (rangs de jours). Pour une plante qui reste, voir `periode`. */
  debut: number | null
  fin: number | null
  /** Faux pour une annuelle sans date : on sait sa campagne, pas ses jours. */
  datee: boolean
  /** La fin est supposée (annuelle sans date de récolte, que rien ne borne avant six mois), pas connue. */
  finSupposee: boolean
  /** Part de l'année `annee` où la fiche demande sa fumure : 0, elle ne compte pas ; 1, l'année entière. */
  part(annee: number): number
  /** Jours de l'année `annee` où la fiche tient sa place, bornes comprises ; `null` : elle n'y est pas. */
  periode(annee: number): readonly [number, number] | null
}

const JAMAIS_LA: Sejour = { premiere: null, derniere: -Infinity, debut: null, fin: null, datee: false, finSupposee: false, part: () => 0, periode: () => null }

interface Lue {
  c: FicheDePlanche
  premiere: number
  debut: number | null
  /** Jour de la clôture d'une fiche close ('x') ; `null` : ouverte, « vivace (continue) », ou close sans date. */
  cloture: number | null
  /** Close sans étape ni date : elle garde la campagne qu'elle déclare, rien de plus. */
  declareeSeulement: boolean
  persiste: boolean
}

/** Ce qu'une fiche tient d'une année : sa part, et les jours où elle y est. */
interface Tenue { part: number; debut: number; fin: number }

/**
 * Séjours des fiches d'UNE planche, toutes années confondues, par identifiant.
 * Sans les dimensions de la planche, on ne sait pas ce qui tient côte à côte :
 * deux fiches à longueur propre comptent alors toutes deux, et une fiche sans
 * longueur cède toujours à la plus récente.
 */
export function sejoursDeLaPlanche(fiches: readonly FicheDePlanche[], planche: PlancheMesuree = {}): Map<number, Sejour> {
  const sejours = new Map<number, Sejour>()
  const lues: Lue[] = []
  for (const c of fiches) {
    if (horsBilan(c)) continue
    const depart = debutOccupation(c)
    const debut = depart ? jourDe(depart) : null
    const premiere = campagneDeLaFiche(c)
    const cloture = c.terminee === "x" && c.closeLe ? jourDeLInstant(c.closeLe) : null
    const sansEtape = c.terminee === "x" && !c.etapeFaite
    // Close avant la date prévue, sans rien de fait : elle n'a jamais existé.
    if (premiere === null || (sansEtape && debut !== null && cloture !== null && debut > cloture)) { sejours.set(c.id, JAMAIS_LA); continue }
    lues.push({ c, premiere, debut, cloture, declareeSeulement: sansEtape && debut === null, persiste: persiste(c) })
  }

  const parEspece = new Map<string, Lue[]>()
  for (const lue of lues) parEspece.set(lue.c.especeId, [...(parEspece.get(lue.c.especeId) ?? []), lue])
  const entiere = surfaceCultureM2({ longueur: null, planche })
  const aSaPlace = (lue: Lue) => aSaLongueur(lue.c, planche)
  const placeDe = (lue: Lue) => (aSaPlace(lue) ? surfaceCultureM2({ longueur: lue.c.longueur, planche }) : Infinity)
  const siennesDe = (lue: Lue): readonly Lue[] => parEspece.get(lue.c.especeId) ?? []
  /** Ces fiches tiennent-elles ensemble dans `place` m² ? Sans dimensions de planche, des longueurs propres ne se gênent pas. */
  const tiennent = (groupe: readonly Lue[], place: number | null): boolean =>
    place === null ? groupe.every(aSaPlace) : groupe.reduce((somme, o) => somme + placeDe(o), 0) <= place * TOLERANCE_DE_PLACE
  const placeEntiere = entiere > 0 ? entiere : null

  /**
   * Campagne où une fiche « vivace (continue) » passe la main : celle de la fiche suivante de la même espèce,
   * quelle que soit la place. C'est la marque faite pour clore l'ancienne fiche quand la plante reste, et le plan la
   * lit ainsi (`relaisDeLaVivace`, `cultures-du-plan.ts`), à variété égale ; ici la variété ne décide rien, elle manque
   * trop souvent. Pour de bon : si la plante est ensuite arrachée, sur sa dernière fiche, l'ancienne ne revient pas
   * (une fiche restée ouverte, si). `Infinity` : aucune suite, la plante reste.
   */
  const passeLaMainEn = (lue: Lue): number =>
    Math.min(Infinity, ...siennesDe(lue)
      // Une autre fiche « vivace (continue) » est toujours là l'année qu'elle porte : inutile de l'interroger à son tour.
      .filter((o) => o.premiere > lue.premiere && (o.c.terminee === "v" || finDansLAnnee(o, o.premiere) !== null))
      .map((o) => o.premiere))

  /** Dernier jour de l'année `annee` où la fiche est sur la planche ; `null` : elle n'y est pas cette année-là. */
  const finDansLAnnee = (lue: Lue, annee: number): number | null => {
    if (annee < lue.premiere) return null
    const saCampagne = annee === lue.premiere ? dernierJour(annee) : null
    // Une annuelle tient sa campagne ; une fiche seulement déclarée, ou close sans date, la sienne aussi, sans plus.
    if (!lue.persiste || lue.declareeSeulement) return saCampagne
    if (lue.c.terminee === "v") return annee < passeLaMainEn(lue) ? dernierJour(annee) : null
    if (lue.c.terminee !== "x") return dernierJour(annee)
    const { cloture } = lue
    if (cloture === null) return saCampagne
    const anneeCloture = anneeDuJour(cloture)
    // Close avant sa campagne : elle garde l'année qu'elle porte.
    if (anneeCloture < lue.premiere) return saCampagne
    if (annee !== anneeCloture) return annee < anneeCloture ? dernierJour(annee) : null
    // L'année de la clôture. Une fiche de l'année, close en fin de saison quand celle de l'année suivante existe,
    // n'est pas un arrachage : la plante va au bout de l'année. Seulement pour une fiche close dans SA campagne
    // (close en 2026, celle de 2023 est un arrachage ; celle de 2025 terminée en février aussi), et si rien n'a été
    // replanté après elle la même année. Une fiche datée d'après sa propre clôture n'est pas une replantation :
    // c'est une plante déjà là, datée d'août par l'itinéraire et terminée en juillet.
    const replantee = siennesDe(lue).some((o) => o.premiere === anneeCloture && o.debut !== null && o.debut > cloture && !(o.cloture !== null && o.cloture < o.debut))
    if (anneeCloture === lue.premiere && siennesDe(lue).some((o) => o.premiere === anneeCloture + 1) && !replantee) return dernierJour(annee)
    return cloture - premierJour(annee) + 1 > PRESENCE_NEGLIGEABLE ? cloture : null
  }

  /**
   * Autres plantes qui restent et leur place, avec leurs jours dans l'année, espèce par espèce : 50 m de rhubarbe
   * ne laissent que 50 m aux fraisiers, tant qu'elle est là. Les annuelles ne comptent pas ici : elles passent, se
   * succèdent, et leur longueur est souvent celle que le formulaire a remplie seul, toute la planche.
   */
  interface Presence { place: number; debut: number; fin: number }
  const autresPresences = (especeId: string, annee: number): Presence[][] =>
    [...parEspece].filter(([autre]) => autre !== especeId).map(([, siennes]) => siennes.flatMap((o) => {
      const fin = o.persiste && aSaPlace(o) ? finDansLAnnee(o, annee) : null
      if (fin === null) return []
      const debut = o.debut !== null && o.debut <= fin ? Math.max(o.debut, premierJour(annee)) : premierJour(annee)
      return [{ place: placeDe(o), debut, fin }]
    }))
  /** Place laissée à une espèce du jour `de` au jour `a` : la planche, moins la plus grande longueur de chaque autre. */
  const placeLaissee = (autres: readonly Presence[][], de: number, a: number): number | null =>
    placeEntiere === null ? null : Math.max(0, placeEntiere - autres.reduce((prise, siennes) =>
      prise + Math.max(0, ...siennes.filter((p) => p.debut <= de && a <= p.fin).map((p) => p.place)), 0))

  /**
   * Qui prend place d'abord : la campagne la plus récente ; à campagne égale, les longueurs propres, de la plus
   * grande à la plus petite (une fiche sans longueur prend ce qu'elles laissent), puis la plus récemment plantée.
   * L'ordre de saisie ne décide de rien.
   */
  const parPriorite = (a: { lue: Lue; fin: number }, b: { lue: Lue; fin: number }): number => {
    const longueur = (x: { lue: Lue }) => (aSaPlace(x.lue) ? placeDe(x.lue) : 0)
    return b.lue.premiere - a.lue.premiere || longueur(b) - longueur(a) || (b.lue.debut ?? 0) - (a.lue.debut ?? 0) || b.fin - a.fin || b.lue.c.id - a.lue.c.id
  }

  // Année par année, les fiches d'une espèce prennent place de la plus récente à la plus ancienne. Toutes
  // commencent l'année au 1er janvier ; elles la quittent à des jours différents, et les autres espèces arrivent ou
  // partent, ce qui découpe l'année en tranches : une fiche chassée reprend sa place quand il y en a de nouveau.
  const tenues = new Map<string, Map<number, Tenue>>()
  const tenuesDe = (especeId: string, annee: number): Map<number, Tenue> => {
    const cle = `${annee}|${especeId}`
    const connues = tenues.get(cle)
    if (connues) return connues
    const presentes = (parEspece.get(especeId) ?? [])
      .flatMap((lue) => { const fin = finDansLAnnee(lue, annee); return fin === null ? [] : [{ lue, fin }] })
      .sort(parPriorite)
    const autres = autresPresences(especeId, annee)
    const bornes = [...presentes.map((p) => p.fin), ...autres.flat().flatMap((p) => [p.debut - 1, p.fin])].filter((jour) => jour >= premierJour(annee))
    const jours = new Map<number, { duree: number; depuis: number; fin: number }>()
    let depuis = premierJour(annee)
    for (const borne of [...new Set(bornes)].sort((a, b) => a - b)) {
      const gardees: Lue[] = []
      const place = placeLaissee(autres, depuis, borne)
      for (const { lue, fin } of presentes) {
        if (fin < borne) continue
        // Même date de mise en place qu'une fiche plus récente d'une autre campagne : la même plante, recopiée.
        const recopiee = gardees.some((g) => g.debut !== null && g.debut === lue.debut && g.premiere !== lue.premiere)
        const tient = gardees.length === 0 || !lue.persiste || (!recopiee && (
          // Sans longueur : elle partage la planche avec celles de sa campagne, et cède à toute fiche plus récente.
          !aSaPlace(lue) ? gardees.every((g) => g.premiere === lue.premiere) : tiennent([...gardees, lue], place)))
        if (!tient) continue
        gardees.push(lue)
        const deja = jours.get(lue.c.id)
        jours.set(lue.c.id, { duree: (deja?.duree ?? 0) + borne - depuis + 1, depuis: deja?.depuis ?? depuis, fin: borne })
      }
      depuis = borne + 1
    }
    const dureeDeLAnnee = premierJour(annee + 1) - premierJour(annee)
    const resultat = new Map<number, Tenue>()
    for (const { lue } of presentes) {
      const tenu = jours.get(lue.c.id)
      if (!tenu) continue
      // Jours sur la planche : pas avant la mise en place quand elle tombe dans l'année (une laitue de mars ne
      // partage rien avec un fraisier planté en septembre).
      const arrivee = lue.debut !== null && lue.debut <= tenu.fin ? Math.max(tenu.depuis, lue.debut) : tenu.depuis
      resultat.set(lue.c.id, { part: Math.min(1, tenu.duree / dureeDeLAnnee), debut: arrivee, fin: tenu.fin })
    }
    tenues.set(cle, resultat)
    return resultat
  }

  for (const lue of lues) {
    if (!lue.persiste) { sejours.set(lue.c.id, sejourDUneAnnuelle(lue, lues)); continue }
    const tenue = (annee: number) => (annee < lue.premiere ? undefined : tenuesDe(lue.c.especeId, annee).get(lue.c.id))
    const derniere = lue.c.terminee === "v" ? passeLaMainEn(lue) - 1
      : lue.c.terminee !== "x" ? Infinity
      : lue.cloture === null ? lue.premiere : Math.max(lue.premiere, anneeDuJour(lue.cloture))
    sejours.set(lue.c.id, {
      premiere: lue.premiere,
      derniere,
      debut: Math.max(lue.debut ?? premierJour(lue.premiere), premierJour(lue.premiere)),
      fin: null,
      datee: true,
      finSupposee: false,
      part: (annee) => tenue(annee)?.part ?? 0,
      periode: (annee) => { const t = tenue(annee); return t ? [t.debut, t.fin] : null },
    })
  }
  return sejours
}

function sejourDUneAnnuelle({ c, premiere, debut }: Lue, lues: readonly Lue[]): Sejour {
  const part = (annee: number) => (annee === premiere ? 1 : 0)
  const jours = (d: number, f: number) => (annee: number): readonly [number, number] | null => {
    const bornes = [Math.max(d, premierJour(annee)), Math.min(f, dernierJour(annee))] as const
    return bornes[0] <= bornes[1] ? bornes : null
  }
  // Sans date, on sait seulement qu'elle est de cette campagne.
  if (debut === null) {
    const [d, f] = [premierJour(premiere), dernierJour(premiere)]
    return { premiere, derniere: premiere, debut: d, fin: f, datee: false, finSupposee: false, part, periode: jours(d, f) }
  }
  const cycle = finDeCycle(c)
  if (cycle) {
    const fin = Math.max(jourDe(cycle), debut)
    return { premiere, derniere: premiere, debut, fin, datee: true, finSupposee: false, part, periode: jours(debut, fin) }
  }
  // Sans date de fin : six mois, sauf si la culture d'une campagne postérieure arrive avant (elle la remplace, et
  // cette fin-là est connue). Une culture associée, plantée après elle la même année, ne la chasse pas.
  const suivantes = lues.flatMap((o) => (o.c.id !== c.id && o.debut !== null && o.debut > debut && o.premiere > premiere ? [o.debut - 1] : []))
  const fin = Math.min(debut + DUREE_SANS_FIN, ...suivantes)
  return { premiere, derniere: premiere, debut, fin, datee: true, finSupposee: fin === debut + DUREE_SANS_FIN, part, periode: jours(debut, fin) }
}

const aSaLongueur = (c: { longueur: number | null }, planche: PlancheMesuree) => (c.longueur ?? 0) > 0 && (planche.largeur ?? 0) > 0

/** La fiche compte-t-elle pour la campagne `annee` ? */
export const compteEn = (sejour: Sejour | undefined, annee: number): boolean => !!sejour && sejour.part(annee) > 0

/**
 * Surface qu'une culture occupe pendant la campagne `annee`, en m² : `null`
 * quand la planche n'a pas de dimensions.
 *
 * Avec une longueur propre : largeur × longueur. Sans : la surface de la
 * planche, moins celle des cultures à longueur propre présentes au même
 * moment, partagée entre les cultures sans longueur présentes au même moment ;
 * en moyenne sur son cycle (une plante qui reste : sur les jours de l'année où
 * elle tient sa place). Une tomate de cinq mois ne perd pas la moitié de sa
 * surface pour trois semaines de radis intercalés. Zéro : ses voisines ne lui
 * laissent aucune place.
 *
 * Les voisines sont lues sur les mêmes séjours que le reste du bilan : une
 * vivace close garde sa place jusqu'à sa clôture, et une fiche remplacée par
 * une plus récente de la même plante n'occupe rien tant qu'elle l'est.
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
  const fenetre = !mien ? null : persiste(c) ? mien.periode(annee) : mien.debut === null || mien.fin === null ? null : ([mien.debut, mien.fin] as const)
  if (!fenetre) return entiere
  const [debut, fin] = fenetre
  const longueur = fin - debut + 1
  const annees = Array.from({ length: anneeDuJour(fin) - anneeDuJour(debut) + 1 }, (_, rang) => anneeDuJour(debut) + rang)

  const voisines = fiches.flatMap((o) => {
    const sien = o.id === c.id ? undefined : sejours.get(o.id)
    if (!sien) return []
    // Jours où la voisine est là pendant la fenêtre : année par année pour une plante qui reste.
    const presences = (persiste(o) ? annees.map((a) => sien.periode(a)) : [sien.debut === null || sien.fin === null ? null : ([sien.debut, sien.fin] as const)])
      .flatMap((p) => (p && p[0] <= fin && p[1] >= debut ? [[Math.max(p[0], debut), Math.min(p[1], fin)] as const] : []))
    const commun = presences.reduce((somme, [d, f]) => somme + f - d + 1, 0)
    const sienne = persiste(o) ? Infinity : (sien.fin as number) - (sien.debut as number) + 1
    // Quelques jours de recouvrement sont un relais, pas un partage.
    return commun > 0 && commun >= Math.min(CHEVAUCHEMENT_MIN, Math.min(longueur, sienne) / 2) ? [{ o, presences }] : []
  })
  if (voisines.length === 0) return entiere

  const apres = fin + 1
  const coupes = [...new Set([debut, apres, ...voisines.flatMap((v) => v.presences.flatMap(([d, f]) => [d, f + 1])).filter((jour) => jour > debut && jour < apres)])].sort((a, b) => a - b)
  let cumul = 0
  for (let n = 0; n + 1 < coupes.length; n++) {
    const presentes = voisines.filter((v) => v.presences.some(([d, f]) => d <= coupes[n] && coupes[n] <= f))
    const propres = presentes.filter((v) => aSaLongueur(v.o, planche)).reduce((m, v) => m + surfaceCultureM2({ longueur: v.o.longueur, planche }), 0)
    const sansLongueur = 1 + presentes.filter((v) => !aSaLongueur(v.o, planche)).length
    cumul += (Math.max(0, entiere - propres) / sansLongueur) * (coupes[n + 1] - coupes[n])
  }
  return cumul / longueur
}
