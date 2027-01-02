import { avoirsParVenteElevage, netDAvoirs, type ClientAvoirs, type VenteFacturable } from "@/lib/elevage/avoirs-ventes"
import { libelleTypeVente } from "@/lib/elevage/types-vente"
import { formatNombre } from "@/lib/format-utils"

export interface DashboardProduction {
  type: "oeufs" | "lait" | "fromage" | "viande"
  label: string
  quantite: number
  unite: "œufs" | "L" | "pièces" | "kg"
  detail?: string
}

export interface DashboardVentes {
  categories: { categorie: string; label: string }[]
  mois: Array<{ mois: number; label: string; [categorie: string]: number | string }>
}

interface VenteDashboard {
  type: string
  date: Date
  prixTotal: number
}

interface VenteDashboardClient extends ClientAvoirs {
  venteProduit: {
    findMany: (args: {
      where: { userId: string; annule: false; date: { gte: Date; lte: Date } }
      select: { id: true; factureId: true; type: true; date: true; prixTotal: true }
      orderBy: { date: "asc" }
    }) => Promise<Array<VenteDashboard & VenteFacturable>>
  }
}

interface DashboardProductionTotals {
  oeufs: number
  laitLitres: number
  fromagePieces: number
  fromageKg: number
  viandeKg: number
}

export function aUneActiviteOeufsDashboard({
  animauxPondeursActifs,
  lotsPondeursActifs,
  oeufsProduitsAnnee,
}: {
  animauxPondeursActifs: number
  lotsPondeursActifs: number
  oeufsProduitsAnnee: number
}) {
  return animauxPondeursActifs > 0 || lotsPondeursActifs > 0 || oeufsProduitsAnnee > 0
}

interface DashboardProductionAggregateClient {
  collecteLait: {
    aggregate: (args: {
      where: { userId: string; date: { gte: Date; lte: Date } }
      _sum: { quantiteLitres: true }
      _count: true
    }) => Promise<{ _sum: { quantiteLitres: unknown }; _count: number }>
  }
  lotFromage: {
    aggregate: (args: {
      where: { userId: string; dateFabrication: { gte: Date; lte: Date } }
      _sum: { nbPieces: true; poidsTotalKg: true }
    }) => Promise<{ _sum?: { nbPieces?: number | null; poidsTotalKg?: unknown } | null }>
  }
}

export async function agregerProductionsLaitieresDashboard(
  client: DashboardProductionAggregateClient,
  userId: string,
  startOfYear: Date,
  endOfYear: Date
) {
  const periode = { gte: startOfYear, lte: endOfYear }
  const [lait, fromage] = await Promise.all([
    client.collecteLait.aggregate({
      where: { userId, date: periode },
      _sum: { quantiteLitres: true },
      _count: true,
    }),
    client.lotFromage.aggregate({
      where: { userId, dateFabrication: periode },
      _sum: { nbPieces: true, poidsTotalKg: true },
    }),
  ])

  return {
    laitLitres: Number(lait._sum.quantiteLitres ?? 0),
    nbCollectes: lait._count,
    fromagePieces: fromage._sum?.nbPieces ?? 0,
    fromageKg: Number(fromage._sum?.poidsTotalKg ?? 0),
  }
}

const arrondir = (valeur: number, decimales = 2) =>
  Math.round(valeur * 10 ** decimales) / 10 ** decimales

// Libellés partagés avec l'onglet Ventes et la page Économie (QA cmv5jxvcy).
const labelVente = (type: string) => libelleTypeVente(type)

const LIBELLES_MOIS = ["Jan.", "Fév.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."]

/** Agrège les ventes par mois et catégorie sans figer les catégories disponibles. */
export function construireVentesDashboard(ventes: VenteDashboard[]): DashboardVentes {
  const categories = new Set<string>()
  const mois: DashboardVentes["mois"] = LIBELLES_MOIS.map((label, index) => ({ mois: index + 1, label }))

  for (const vente of ventes) {
    const categorie = vente.type.toLocaleLowerCase("fr-FR")
    const indexMois = vente.date.getMonth()
    if (indexMois < 0 || indexMois > 11) continue
    categories.add(categorie)
    const courant = Number(mois[indexMois][categorie] ?? 0)
    mois[indexMois][categorie] = arrondir(courant + Number(vente.prixTotal ?? 0))
  }

  return {
    categories: Array.from(categories).map((categorie) => ({ categorie, label: labelVente(categorie) })),
    mois,
  }
}

export async function agregerVentesDashboard(
  client: VenteDashboardClient,
  userId: string,
  startOfYear: Date,
  endOfYear: Date
) {
  const ventes = await client.venteProduit.findMany({
    where: { userId, annule: false, date: { gte: startOfYear, lte: endOfYear } },
    select: { id: true, factureId: true, type: true, date: true, prixTotal: true },
    orderBy: { date: "asc" },
  })
  // Chiffre d'affaires net : une vente créditée par un avoir ne compte que pour ce qui en reste.
  const avoirs = await avoirsParVenteElevage(client, userId, ventes)
  return { ...construireVentesDashboard(ventes.map((v) => ({ ...v, prixTotal: netDAvoirs(v, avoirs) }))), avoirsTTC: Math.round([...avoirs.values()].reduce((s, a) => s + a, 0) * 100) / 100 }
}

/** Total des avoirs à déduire des ventes d'une période (année précédente du tableau de bord). */
export async function totalAvoirsVentes(client: VenteDashboardClient, userId: string, debut: Date, fin: Date): Promise<number> {
  const ventes = await client.venteProduit.findMany({
    where: { userId, annule: false, date: { gte: debut, lte: fin } },
    select: { id: true, factureId: true, type: true, date: true, prixTotal: true },
    orderBy: { date: "asc" },
  })
  const avoirs = await avoirsParVenteElevage(client, userId, ventes)
  return Math.round([...avoirs.values()].reduce((s, a) => s + a, 0) * 100) / 100
}

/**
 * Construit la synthèse multi-production générique du dashboard.
 * Les œufs ont déjà leurs trois surfaces physiques dédiées (KPI production,
 * stock et collecte mensuelle) : les répéter ici recréerait la redondance
 * traitée par TIN-33.
 */
export function construireProductionsDashboard(
  totaux: DashboardProductionTotals
): DashboardProduction[] {
  const productions: DashboardProduction[] = []

  if (totaux.laitLitres > 0) {
    productions.push({ type: "lait", label: "Lait collecté", quantite: arrondir(totaux.laitLitres), unite: "L" })
  }
  if (totaux.fromagePieces > 0 || totaux.fromageKg > 0) {
    const fromageKg = arrondir(totaux.fromageKg)
    const fromagePieces = totaux.fromagePieces
    productions.push({
      type: "fromage",
      label: "Fromages fabriqués",
      quantite: fromagePieces > 0 ? fromagePieces : fromageKg,
      unite: fromagePieces > 0 ? "pièces" : "kg",
      detail: fromagePieces > 0 && fromageKg > 0 ? `${formatNombre(fromageKg, 3)} kg au total` : undefined,
    })
  }
  if (totaux.viandeKg > 0) {
    productions.push({ type: "viande", label: "Viande (carcasse)", quantite: arrondir(totaux.viandeKg), unite: "kg" })
  }

  return productions
}
