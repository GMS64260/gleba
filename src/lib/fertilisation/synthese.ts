/**
 * Ce que chaque planche a reçu sur une année : le tableau de la page
 * Fertilisation.
 */
import type { Prisma, PrismaClient } from "@prisma/client"
import { surfaceRetenue } from "@/lib/planches/surface"
import { totaliser, type Apport, type TotalElements } from "./apports"
import { chargerApports } from "./charger-apports"
import { ELEMENTS } from "./quantites"

type Db = Prisma.TransactionClient | PrismaClient

export interface PlancheMesuree {
  id: string
  nom: string
  /** Surface en m² ; `null` si elle n'est pas connue. */
  surfaceM2: number | null
}

export interface ApportsPlanche {
  /** `null` : apports notés sans planche (un arbre, une fertilisation sans lieu). */
  plancheId: string | null
  plancheNom: string | null
  surfaceM2: number | null
  total: TotalElements
  /** Apports qui n'ont pas pu être convertis en kilos d'éléments. */
  nonComptes: number
  /** Apports convertis dont le produit n'a pas toutes ses teneurs : un élément au moins leur manque. */
  teneursInconnues: number
}

export interface SyntheseApports {
  annee: number
  /** Planches ayant reçu un apport dans l'année, par nom ; les apports sans planche en dernier. */
  planches: ApportsPlanche[]
  total: TotalElements
  nonComptes: number
  teneursInconnues: number
}

const nonComptes = (apports: readonly Apport[]) => apports.filter((a) => a.nonCalcule !== null).length
const teneursInconnues = (apports: readonly Apport[]) =>
  apports.filter((a) => a.nonCalcule === null && ELEMENTS.some((e) => a[e] === null)).length

/** Regroupe des apports par planche. Une planche sans apport n'a pas de ligne. */
export function syntheseParPlanche(
  apports: readonly Apport[],
  planches: readonly PlancheMesuree[],
): Omit<SyntheseApports, "annee"> {
  const connues = new Map(planches.map((p) => [p.id, p]))
  const groupes = new Map<string | null, Apport[]>()
  for (const apport of apports) {
    const cle = apport.plancheId !== null && connues.has(apport.plancheId) ? apport.plancheId : null
    const groupe = groupes.get(cle)
    if (groupe) groupe.push(apport)
    else groupes.set(cle, [apport])
  }
  const lignes = [...groupes.entries()].map(([plancheId, groupe]): ApportsPlanche => {
    const planche = plancheId === null ? null : connues.get(plancheId) ?? null
    return {
      plancheId,
      plancheNom: planche?.nom ?? null,
      surfaceM2: planche?.surfaceM2 ?? null,
      total: totaliser(groupe),
      nonComptes: nonComptes(groupe),
      teneursInconnues: teneursInconnues(groupe),
    }
  })
  lignes.sort((a, b) =>
    a.plancheNom === null ? 1 : b.plancheNom === null ? -1 : a.plancheNom.localeCompare(b.plancheNom, "fr", { numeric: true, sensitivity: "base" }))
  return { planches: lignes, total: totaliser(apports), nonComptes: nonComptes(apports), teneursInconnues: teneursInconnues(apports) }
}

/** Apports de l'année civile `annee`, planche par planche. */
export async function chargerSyntheseApports(db: Db, userId: string, annee: number): Promise<SyntheseApports> {
  const [apports, planches] = await Promise.all([
    chargerApports(db, userId, { annee }),
    db.planche.findMany({ where: { userId }, select: { id: true, nom: true, largeur: true, longueur: true, surface: true } }),
  ])
  return {
    annee,
    ...syntheseParPlanche(apports, planches.map((p) => ({ id: p.id, nom: p.nom, surfaceM2: surfaceRetenue(p.largeur, p.longueur, p.surface) ?? null }))),
  }
}
