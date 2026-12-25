/**
 * Manque d'eau des planches, tel que le montrent le plan 2D et la vue 3D.
 *
 * Aucun calcul d'arrosage ici : l'urgence, la dose et la tournée viennent de
 * `GET /api/cultures/irriguer` (`computeConseilIrrigation`, `tourneeDuJour`),
 * la source des pages Irriguer et Tâches et de l'Accueil. Ce module choisit la
 * culture qui parle pour sa planche, avec la règle de la tournée, et garde à
 * part ce qui n'est pas connu : une planche sans calcul n'est ni « assez
 * d'eau » ni « à sec ». Pur, importable côté client.
 */
import { debutSurPlanche } from "@/lib/cultures/en-place"
import { surfaceCultureM2 } from "@/lib/culture-surface"
import { typeSousAbri } from "@/lib/irrigation/abri"
import type { TourneeDuJour } from "@/lib/irrigation/a-arroser"
import type { CultureHorsTournee } from "@/lib/irrigation/hors-tournee"
import type { CauseSansMeteo } from "@/lib/irrigation/meteo-indisponible"
import { contexteQuantiteVersee, litresConseilles } from "@/lib/irrigation/quantite-versee"
import { aspectEau, type AspectEau, type ReserveSol } from "./aspect-eau"

export type NiveauEau = "bien" | "surveiller" | "arroser" | "critique"
/** Du plus pressé au moins pressé. */
export const NIVEAUX_EAU: readonly NiveauEau[] = ["critique", "arroser", "surveiller", "bien"]

/** Pourquoi le besoin d'une planche n'est pas connu. */
export type CauseInconnue = CauseSansMeteo | "sans-dimensions" | "non-calcule" | "exclue" | "sans-culture"

const NIVEAU_DE_L_URGENCE: Record<string, NiveauEau> = {
  critique: "critique",
  haute: "arroser",
  moyenne: "surveiller",
  faible: "bien",
  aucune: "bien",
}
const RANG_URGENCE: Record<string, number> = { critique: 0, haute: 1, moyenne: 2, faible: 3, aucune: 4 }

/** Culture du conseil d'irrigation, réduite à ce que le plan lit. */
export interface CultureConseilPlan {
  id: number
  /** `null` : jamais cochée « à irriguer » ; `false` : décochée exprès. */
  aIrriguer: boolean | null
  urgence: string
  raisonUrgence: string
  /** Jours depuis le dernier arrosage noté ; `null` si aucun. */
  joursSansEau: number | null
  sansMeteo?: CauseSansMeteo | null
  sousAbri: boolean
  dateSemis: string | null
  datePlantation: string | null
  semisFait: boolean | null
  plantationFaite: boolean | null
  espece: { nom: string | null } | null
  planche: {
    id: string
    nom: string | null
    type: string | null
    surface: number | null
    largeur: number | null
    longueur: number | null
    parcelleGeo: { centroidLat: number | null; centroidLng: number | null } | null
  } | null
  meteo: {
    pluie48h: number
    pluie7j: number
    pluiePrevue48h: number
    pluiePrevue5j: number
    /** 0 : annoncée aujourd'hui. */
    joursAvantPluie: number | null
  } | null
  reserve: (ReserveSol & {
    /** Jours avant l'arrosage d'après les prévisions ; 0 s'il est dû, `null` au-delà. */
    joursAvantSeuil: number | null
    doseMm: number
    litresParM2: number
    passages: number
  }) | null
}

/** Réponse de `GET /api/cultures/irriguer`, réduite à ce que le plan lit. */
export interface ConseilPlan {
  data: CultureConseilPlan[]
  tournee: TourneeDuJour
}

/** Planche du plan avec les cultures qu'il y montre à la date affichée. */
export interface PlancheDuPlan {
  id: string
  nom: string | null
  largeur?: number | null
  longueur?: number | null
  cultures: readonly { id: number; espece: { nom: string | null } }[]
}

export interface PluiePlanche {
  recue7j: number
  annoncee48h: number
  annoncee5j: number
  prochaineDansJours: number | null
}

export interface EauPlanche {
  plancheId: string
  nom: string
  /** `null` : besoin inconnu, `inconnu` dit pourquoi. */
  niveau: NiveauEau | null
  inconnu: CauseInconnue | null
  /** Cultures qu'un arrosage noté ici concerne ; vide sans culture. */
  cultureIds: number[]
  /** « Tomate + Basilic » : cultures qui portent l'état affiché. */
  especes: string
  /** Motif du conseil, le même que sur la page Irriguer. */
  raison: string | null
  /** Autres cultures de la planche, sans calcul ou sorties de l'arrosage. */
  nonCalculees: string[]
  exclues: string[]
  /** Dans les tâches du jour, comme sur la page Irriguer. */
  dansLaTournee: boolean
  /** Manque d'eau, mais jamais cochée « à irriguer » : hors des tâches. */
  nonCochee: boolean
  litresParM2: number | null
  /** Surface de la planche ; 0 si inconnue. */
  surfaceM2: number
  /** Volume à verser, même arrondi que Tâches et Irriguer ; `null` s'il est inconnu ou nul. */
  litres: number | null
  passages: number
  deficitMm: number | null
  joursSansEau: number | null
  joursAvantArrosage: number | null
  /** `null` sans météo, ou sous abri où la pluie n'entre pas. */
  pluie: PluiePlanche | null
  sousAbri: boolean
  /** Type de planche absent : on ne sait pas si la pluie y tombe. */
  typeInconnu: boolean
  /** Arrosage dû, mais la pluie annoncée d'ici 48 h l'évite. */
  pluieAttendue: boolean
  /** Planche hors de toute parcelle située : météo de la première parcelle du compte. */
  meteoDeRepli: boolean
  /** Ce que montre la terre en vue 3D ; `null` tant que le besoin n'est pas connu. */
  aspect: AspectEau | null
  /**
   * Flétrissement de chaque culture calculée (0 à 1), par identifiant : sur une
   * planche partagée, la salade souffre avant la tomate. Une culture exclue de
   * l'arrosage n'y est pas.
   */
  fletris: Readonly<Record<number, number>>
}

export interface BilanArrosage {
  planches: Map<string, EauPlanche>
  /** Planches de la tournée du jour, dans l'ordre de la page Tâches. */
  aArroser: EauPlanche[]
  totalLitres: number
  /** Dans la tournée aussi, mais sans dimensions : ni volume ni couleur, à dire à part. */
  sansVolume: EauPlanche[]
  comptes: Record<NiveauEau, number>
  inconnues: Record<CauseInconnue, EauPlanche[]>
  /** Cultures de ces planches en manque d'eau mais hors de la tournée. */
  horsTournee: CultureHorsTournee[]
  /** Lignes de la tournée absentes de ce plan : autre parcelle, ou culture sans planche. */
  ailleurs: number
  /** Pluie des planches de plein champ, si elle est la même pour toutes. */
  pluie: PluiePlanche | null
}

function enDate(valeur: string | null): Date | null {
  return valeur ? new Date(valeur) : null
}

/** Faux pour un plant encore en pépinière : le conseil le liste, mais il ne boit pas l'eau de la planche. */
function surLaPlanche(c: CultureConseilPlan, aujourdhui: string): boolean {
  const debut = debutSurPlanche({
    dateSemis: enDate(c.dateSemis),
    datePlantation: enDate(c.datePlantation),
    semisFait: c.semisFait,
    plantationFaite: c.plantationFaite,
  }, aujourdhui)
  return debut === null || debut <= aujourdhui
}

function noms(cultures: readonly { espece: { nom: string | null } | null }[]): string[] {
  return [...new Set(cultures.map(c => c.espece?.nom).filter((nom): nom is string => !!nom))]
}

/** Même pilote que la tournée (`arrosagesDuJour`) : la plus forte urgence, puis la plus forte dose. */
function pilote(cultures: CultureConseilPlan[]): CultureConseilPlan {
  return [...cultures].sort((a, b) =>
    (RANG_URGENCE[a.urgence] ?? 4) - (RANG_URGENCE[b.urgence] ?? 4)
    || (b.reserve?.litresParM2 ?? 0) - (a.reserve?.litresParM2 ?? 0))[0]
}

function lirePluie(c: CultureConseilPlan): PluiePlanche | null {
  if (!c.meteo || c.sousAbri) return null
  return {
    recue7j: c.meteo.pluie7j,
    annoncee48h: c.meteo.pluiePrevue48h,
    annoncee5j: c.meteo.pluiePrevue5j,
    prochaineDansJours: c.meteo.joursAvantPluie,
  }
}

function eauPlanche(planche: PlancheDuPlan, conseil: ConseilPlan, duConseil: CultureConseilPlan[]): EauPlanche {
  const connues = new Set(conseil.data.map(c => c.id))
  const nonCalculees = noms(planche.cultures.filter(c => !connues.has(c.id)))
  const vide: EauPlanche = {
    plancheId: planche.id,
    nom: planche.nom || planche.id,
    niveau: null, inconnu: "sans-culture",
    cultureIds: [], especes: "", raison: null, nonCalculees, exclues: [],
    dansLaTournee: false, nonCochee: false,
    litresParM2: null, surfaceM2: surfaceCultureM2({ planche }), litres: null, passages: 0,
    deficitMm: null, joursSansEau: null, joursAvantArrosage: null, pluie: null,
    sousAbri: false, typeInconnu: false, pluieAttendue: false, meteoDeRepli: false, aspect: null,
    fletris: {},
  }
  const suivies = duConseil.filter(c => c.aIrriguer !== false)
  const exclues = noms(duConseil.filter(c => c.aIrriguer === false))
  if (!suivies.length) {
    if (duConseil.length) {
      const [{ joursSansEau, sousAbri }] = duConseil
      return {
        ...vide, inconnu: "exclue", exclues, especes: exclues.join(" + "), cultureIds: duConseil.map(c => c.id),
        joursSansEau, sousAbri, pluie: lirePluie(duConseil[0]),
        surfaceM2: contexteQuantiteVersee(duConseil[0]).surfaceM2,
      }
    }
    return planche.cultures.length
      ? { ...vide, inconnu: "non-calcule", especes: nonCalculees.join(" + "), cultureIds: planche.cultures.map(c => c.id) }
      : vide
  }

  const ligne = conseil.tournee.lignes.find(l => l.plancheRefId === planche.id) ?? null
  // La tournée ne retient que les cultures cochées : une culture jamais cochée
  // et plus pressée ne change ni le volume ni l'urgence que Tâches annonce.
  const tete = pilote(ligne ? suivies.filter(c => ligne.cultureIds.includes(c.id)) : suivies) ?? pilote(suivies)
  const { litresParM2, surfaceM2 } = ligne ?? contexteQuantiteVersee(tete)
  const { reserve } = tete
  // Sans dimensions, le manque en mm est connu mais pas l'eau à apporter : la
  // planche n'est montrée ni à sec ni pourvue.
  const calcul = surfaceM2 > 0 ? reserve : null
  const niveau = calcul ? NIVEAU_DE_L_URGENCE[tete.urgence] ?? "bien" : null
  const typeInconnu = typeSousAbri(tete.planche?.type) === null
  const memeEtat = suivies.filter(c => ligne ? ligne.cultureIds.includes(c.id) : c.urgence === tete.urgence)
  return {
    ...vide,
    niveau,
    inconnu: calcul ? null : reserve ? "sans-dimensions" : tete.sansMeteo ?? "meteo-indisponible",
    cultureIds: ligne ? ligne.cultureIds : suivies.map(c => c.id),
    especes: ligne ? ligne.especes : noms(memeEtat).join(" + "),
    raison: calcul ? tete.raisonUrgence : null,
    exclues,
    dansLaTournee: !!ligne,
    nonCochee: (niveau === "critique" || niveau === "arroser") && !ligne && tete.aIrriguer === null,
    litresParM2,
    surfaceM2,
    litres: litresConseilles(litresParM2, surfaceM2),
    passages: reserve?.passages ?? 0,
    deficitMm: reserve?.depletionMm ?? null,
    joursSansEau: tete.joursSansEau,
    joursAvantArrosage: calcul?.joursAvantSeuil ?? null,
    pluie: lirePluie(tete),
    sousAbri: tete.sousAbri,
    typeInconnu,
    pluieAttendue: !!calcul && !typeInconnu && niveau === "surveiller" && calcul.doseMm === 0 && calcul.depletionMm >= calcul.reserveFacileMm,
    meteoDeRepli: !!reserve && (tete.planche?.parcelleGeo?.centroidLat == null || tete.planche.parcelleGeo.centroidLng == null),
    aspect: calcul && aspectEau(calcul, tete.joursSansEau, tete.sousAbri ? 0 : tete.meteo?.pluie48h ?? 0),
    fletris: calcul ? Object.fromEntries(suivies.flatMap(c => c.reserve ? [[c.id, aspectEau(c.reserve, null, 0).fletrissement]] : [])) : {},
  }
}

function pluieCommune(planches: EauPlanche[]): PluiePlanche | null {
  const pluies = planches.flatMap(p => p.pluie && !p.typeInconnu ? [p.pluie] : [])
  const [premiere] = pluies
  if (!premiere) return null
  const cles = Object.keys(premiere) as (keyof PluiePlanche)[]
  return pluies.every(p => cles.every(cle => p[cle] === premiere[cle])) ? premiere : null
}

/**
 * État d'eau des planches affichées. `aujourdhui` : AAAA-MM-JJ, seul jour pour
 * lequel le conseil vaut ; ne pas appeler pour une autre date du plan.
 */
export function bilanArrosage(conseil: ConseilPlan, planches: readonly PlancheDuPlan[], aujourdhui: string): BilanArrosage {
  const parPlanche = new Map<string, CultureConseilPlan[]>()
  for (const c of conseil.data) {
    if (!c.planche || !surLaPlanche(c, aujourdhui)) continue
    const liste = parPlanche.get(c.planche.id) ?? []
    liste.push(c)
    parPlanche.set(c.planche.id, liste)
  }
  const eaux = new Map(planches.map(p => [p.id, eauPlanche(p, conseil, parPlanche.get(p.id) ?? [])]))
  const affichees = [...eaux.values()]

  const comptes: BilanArrosage["comptes"] = { bien: 0, surveiller: 0, arroser: 0, critique: 0 }
  const inconnues: BilanArrosage["inconnues"] = {
    "meteo-indisponible": [], "sans-coordonnees": [], "sans-dimensions": [], "non-calcule": [], exclue: [], "sans-culture": [],
  }
  for (const eau of affichees) {
    if (eau.niveau) comptes[eau.niveau]++
    else if (eau.inconnu) inconnues[eau.inconnu].push(eau)
  }

  const tournee = conseil.tournee.lignes.flatMap(l => {
    const eau = l.plancheRefId ? eaux.get(l.plancheRefId) : undefined
    return eau ? [eau] : []
  })
  const aArroser = tournee.filter(eau => eau.niveau !== null)
  const surLePlan = new Set(affichees.flatMap(eau => (parPlanche.get(eau.plancheId) ?? []).map(c => c.id)))
  return {
    planches: eaux,
    aArroser,
    totalLitres: aArroser.reduce((total, eau) => total + (eau.litres ?? 0), 0),
    sansVolume: tournee.filter(eau => eau.niveau === null),
    comptes,
    inconnues,
    horsTournee: conseil.tournee.horsTournee.filter(c => surLePlan.has(c.cultureId)),
    ailleurs: conseil.tournee.lignes.length - tournee.length,
    pluie: pluieCommune(affichees),
  }
}
