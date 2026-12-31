/**
 * Lecture en base du bilan de fumure (`bilan.ts`) : les cultures de chaque
 * planche avec les repères de leur espèce, les apports rangés dans leur
 * campagne, puis besoin, apport et écart par planche.
 */
import type { Prisma, PrismaClient } from "@prisma/client"
import { nomEspece } from "@/lib/especes/affichage"
import { surfaceRetenue } from "@/lib/planches/surface"
import { surfaceOccupeeCulture } from "@/lib/recolte/prevision-culture"
import {
  bilanDePlanche, campagneDeLApport, culturesDeLaCampagne, cumulerBilans, FAMILLE_LEGUMINEUSES,
  type ApportDeCampagne, type BilanElement, type BilanPlanche, type CultureDuBilan,
} from "./bilan"
import { chargerApports } from "./charger-apports"
import type { Element } from "./quantites"

type Db = Prisma.TransactionClient | PrismaClient

/** Campagnes additionnées pour lire le phosphore, la potasse et l'état du sol : la rotation, pas l'année. */
export const CAMPAGNES_DU_CUMUL = 3

export interface BilanPlancheNomme extends BilanPlanche {
  plancheNom: string
  /** Surface de la planche, en m² ; `null` si elle n'est pas connue. */
  surfaceM2: number | null
  /** Les `CAMPAGNES_DU_CUMUL` dernières campagnes, celle-ci comprise. */
  cumul: { campagnes: number[]; elements: Record<Element, BilanElement> }
}

export interface BilanFerme {
  annee: number
  /** Planches ayant une culture ou un apport dans la campagne, par nom. */
  planches: BilanPlancheNomme[]
}

type CultureLue = Omit<CultureDuBilan, "surfaceM2"> & { longueur: number | null }

interface PlancheLue {
  planche: { id: string; nom: string; largeur: number | null; longueur: number | null; surface: number | null }
  /** Cultures de la planche, toutes années confondues ; leur surface dépend de la campagne lue. */
  cultures: CultureLue[]
  recus: ApportDeCampagne[]
}

const campagnesDuCumul = (annee: number) => Array.from({ length: CAMPAGNES_DU_CUMUL }, (_, i) => annee - CAMPAGNES_DU_CUMUL + 1 + i)

/** Cultures et apports des planches, prêts pour un bilan à partir de la campagne `depuis`. */
async function lirePlanches(db: Db, userId: string, plancheIds: readonly string[] | undefined, depuis: number): Promise<PlancheLue[]> {
  const planches = await db.planche.findMany({
    where: { userId, ...(plancheIds ? { id: { in: [...plancheIds] } } : {}) },
    select: { id: true, nom: true, largeur: true, longueur: true, surface: true },
  })
  if (planches.length === 0) return []
  const ids = planches.map((p) => p.id)
  const [lignes, apports] = await Promise.all([
    // Toutes les années : l'occupation de la planche décide des surfaces et de la campagne d'un apport.
    db.culture.findMany({
      where: { userId, plancheId: { in: ids } },
      select: {
        id: true, plancheId: true, longueur: true, annee: true, especeId: true, updatedAt: true,
        dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true, terminee: true,
        espece: { select: { nom: true, vivace: true, familleId: true, besoinNKgHa: true, besoinP2o5KgHa: true, besoinK2oKgHa: true, besoinRendementRef: true } },
      },
    }),
    // Deux ans de plus en arrière : un apport peut précéder d'un an la culture qu'il prépare, et
    // cette culture porter l'année suivant sa plantation (l'ail d'octobre).
    chargerApports(db, userId, { depuisAnnee: depuis - 2, plancheIds: ids }),
  ])
  const parPlanche = new Map<string, typeof lignes>()
  for (const c of lignes) if (c.plancheId) parPlanche.set(c.plancheId, [...(parPlanche.get(c.plancheId) ?? []), c])
  const recusParPlanche = new Map<string, typeof apports>()
  for (const a of apports) if (a.plancheId) recusParPlanche.set(a.plancheId, [...(recusParPlanche.get(a.plancheId) ?? []), a])

  return planches.map((planche) => {
    const cultures: CultureLue[] = (parPlanche.get(planche.id) ?? []).map((c) => {
      const { besoinNKgHa: n, besoinP2o5KgHa: p2o5, besoinK2oKgHa: k2o, besoinRendementRef: rendementRef } = c.espece
      return {
        id: c.id,
        plancheId: planche.id,
        annee: c.annee,
        longueur: c.longueur,
        especeNom: nomEspece({ id: c.especeId, nom: c.espece.nom }),
        reperes: n === null && p2o5 === null && k2o === null ? null : { n, p2o5, k2o, rendementRef },
        fixeAzote: c.espece.familleId === FAMILLE_LEGUMINEUSES,
        dateSemis: c.dateSemis, datePlantation: c.datePlantation, dateRecolte: c.dateRecolte, finRecolte: c.finRecolte,
        terminee: c.terminee,
        espece: { vivace: c.espece.vivace },
        // Clore une fiche n'écrit aucune date : sa dernière écriture est le jour où la vivace a quitté la planche.
        closeLe: c.espece.vivace && c.terminee && c.terminee !== "v" ? c.updatedAt : null,
      }
    })
    const pourLaCampagne = cultures.map((c) => ({ ...c, surfaceM2: null }))
    const recus: ApportDeCampagne[] = (recusParPlanche.get(planche.id) ?? [])
      .map((a) => ({ plancheId: planche.id, annee: campagneDeLApport(a, pourLaCampagne), n: a.nDisponible, p2o5: a.p2o5, k2o: a.k2o }))
    return { planche, cultures, recus }
  })
}

/**
 * Cultures d'une campagne avec la surface qu'elles y occupent : la part de la
 * planche, en moyenne sur leur cycle (une vivace, sur l'année lue). Le « moment
 * le plus chargé » d'une prévision divisait par deux le besoin d'une tomate
 * pour trois semaines de radis intercalés, ou celui d'un fraisier pour une
 * laitue d'une autre année. Une ligne « non significative » n'occupe rien.
 */
function culturesDeLAnnee({ planche, cultures }: PlancheLue, annee: number): CultureDuBilan[] {
  const occupants = cultures.filter((c) => c.terminee !== "NS")
  const periode = { debut: new Date(Date.UTC(annee, 0, 1)), fin: new Date(Date.UTC(annee, 11, 31, 23, 59, 59)) }
  return culturesDeLaCampagne(occupants.map((c) => ({ ...c, surfaceM2: null })), annee).map((c) => {
    const lue = occupants.find((o) => o.id === c.id)!
    const surface = surfaceOccupeeCulture({ ...lue, planche }, occupants, periode)
    // Une planche sans dimensions donne 0 : surface inconnue, pas besoin nul.
    return { ...lue, surfaceM2: surface > 0 ? surface : null }
  })
}

function bilanNomme(lue: PlancheLue, annee: number): BilanPlancheNomme {
  const { planche, recus } = lue
  const campagnes = campagnesDuCumul(annee)
  const parCampagne = campagnes.map((campagne) => bilanDePlanche(planche.id, campagne, culturesDeLAnnee(lue, campagne), recus))
  return {
    ...parCampagne[parCampagne.length - 1],
    plancheNom: planche.nom,
    surfaceM2: surfaceRetenue(planche.largeur, planche.longueur, planche.surface) ?? null,
    cumul: { campagnes, elements: cumulerBilans(parCampagne) },
  }
}

/** Bilan de la campagne `annee` pour toute la ferme : les planches ayant une culture ou un apport cette campagne-là, par nom. */
export async function chargerBilan(db: Db, userId: string, annee: number): Promise<BilanFerme> {
  const lues = await lirePlanches(db, userId, undefined, campagnesDuCumul(annee)[0])
  return {
    annee,
    planches: lues
      .map((lue) => bilanNomme(lue, annee))
      .filter((b) => b.cultures.length > 0 || b.apports > 0)
      .sort((a, b) => a.plancheNom.localeCompare(b.plancheNom, "fr", { numeric: true, sensitivity: "base" })),
  }
}

/** Bilans d'une planche pour plusieurs campagnes, dans l'ordre demandé ; vide si la planche n'est pas à la ferme. */
export async function chargerBilansDePlanche(db: Db, userId: string, plancheId: string, annees: readonly number[]): Promise<BilanPlancheNomme[]> {
  if (annees.length === 0) return []
  const [lue] = await lirePlanches(db, userId, [plancheId], campagnesDuCumul(Math.min(...annees))[0])
  return lue ? annees.map((annee) => bilanNomme(lue, annee)) : []
}
