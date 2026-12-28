/**
 * KPI Comptabilité — source unique de vérité.
 *
 * Postulat d'architecture (cf PROMPT 04) : il existe UNE seule source par poste.
 *
 *   Revenus   = Σ(VenteManuelle.montant) + Σ(LigneFacture.montantTTC pour
 *               factures non annulées)
 *   Dépenses  = Σ(DepenseManuelle.montant)
 *
 * Conséquences pour le reste de l'application :
 *   1. Les autres modules (récoltes potager vendues, ventes élevage, abattages,
 *      production bois, etc.) doivent obligatoirement produire une
 *      `VenteManuelle` "auto" via `src/lib/auto-compta.ts` pour être comptés.
 *      C'est déjà le cas — la couche KPI s'appuie sur ce contrat.
 *   2. Aucun autre code ne doit additionner des transactions hors de cette
 *      couche. Tout `prisma.X.aggregate({_sum: { ... }})` portant sur des
 *      revenus/dépenses doit être remplacé par `getKpiCompta`.
 *   3. Si une vente est facturée (`LigneFacture`), elle ne doit PAS également
 *      faire l'objet d'une saisie manuelle dans VenteManuelle, sous peine de
 *      double comptage.
 */

import { finJourCivil } from '@/lib/jour-civil'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { chargerEncoursCompta } from '@/lib/comptabilite/encours'
import type { ModuleCompta } from '@/lib/comptabilite/modules'
import {
  atelierPrincipal,
  moduleDesVentesPortees,
  partsFacture,
  ventilerRevenusParDevise,
  type VentilationRevenus,
} from '@/lib/comptabilite/ventilation-revenus'
import { arrondiEuros, lignesAuCentime } from '@/lib/comptabilite/arrondi'
import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { monnaieVente, SELECT_CONTEXTE_FISCAL_VENTE } from '@/lib/comptabilite/devise-vente'
import { atelierLienStock, repartirVentesEnLigne, SELECT_VENTE_EN_LIGNE } from '@/lib/comptabilite/ventes-en-ligne'
import { monnaieImpayee } from '@/lib/comptabilite/ventilation-impayees'
import { sommerParDevise, soustraireParDevise, totalSiUneDevise, margeParDevise, verifierDeviseCalcul, ErreurDevisesIncompatibles, type TotalDevise } from '@/lib/comptabilite/totaux-devise'
import { avecDeviseVersee, chargerMonnaiesDepenses, SELECT_IDENTITE_DEPENSE } from '@/lib/comptabilite/devise-ecritures'
import type { Devise } from '@/lib/territoires'
import type { KPICompta } from './types'
import { shiftToPrevYear } from './types'
import { asOfDayKey, memoize } from './cache'
import { chargerAvoirsPrecedents } from '@/lib/comptabilite/avoirs-precedents.server'

/**
 * Périmètre des revenus : toutes les ventes (saisies, miroirs automatiques,
 * ventes boutique) datées dans la période. Partagé par le total et par sa
 * ventilation par module.
 */
export function whereVentesRevenus(userId: string, debut: Date, fin: Date): Prisma.VenteManuelleWhereInput {
  return { userId, date: { gte: debut, lte: fin } }
}

/**
 * Périmètre des dépenses : les seules charges comptables. Les coûts analytiques
 * internes (`comptable: false` : soins, consommations d'aliments…) en sont
 * exclus. Partagé par le total et par sa ventilation mensuelle.
 */
export function whereDepensesComptables(userId: string, debut: Date, fin: Date): Prisma.DepenseManuelleWhereInput {
  return { userId, date: { gte: debut, lte: fin }, comptable: true }
}

/**
 * Bornes de l'exercice lu par les KPI. Ticket DEV2 #1 — pour l'année en cours,
 * on s'arrête au soir du jour de `asOf` ; pour une année passée, on lit l'année
 * entière. Le jour entier, pas l'instant : les pièces sont datées d'un jour
 * (voir `finJourCivil`), comme la borne de l'année précédente (`shiftToPrevYear`).
 */
export function bornesExerciceKpi(year: number, asOf: Date): { debut: Date; fin: Date } {
  const debut = new Date(year, 0, 1, 0, 0, 0, 0)
  const finAnnee = new Date(year, 11, 31, 23, 59, 59, 999)
  return { debut, fin: asOf.getFullYear() === year ? finJourCivil(asOf) : finAnnee }
}

/**
 * Statuts d'une facture qui n'est pas (ou plus) une vente : ni comptée dans les
 * revenus, ni au compteur de ventes d'un client (`compterVentesParClient`).
 */
export const STATUTS_FACTURE_HORS_VENTES = ['annulee', 'brouillon']

/** Factures comptées dans les revenus : ni brouillon ni annulée ; un avoir se déduit. */
export function whereFacturesRevenus(userId: string, debut: Date, fin: Date): Prisma.FactureWhereInput {
  return { userId, date: { gte: debut, lte: fin }, statut: { notIn: STATUTS_FACTURE_HORS_VENTES } }
}

/**
 * Lecteurs historiques : contrat numérique, refus explicite si les devises sont
 * incompatibles. Seul le taux de marge peut manquer : sans recette, il ne se
 * calcule pas (FB-9IVY7V), et ce n'est pas une affaire de devise.
 */
type KPIComptaMonoDevise = { [K in keyof KPICompta]: K extends 'margePercentYtd' ? KPICompta[K] : NonNullable<KPICompta[K]> }
export function getKpiCompta(userId: string, year: number, asOf: Date, options: { parDevise: true }): Promise<KPICompta>
export function getKpiCompta(userId: string, year: number, asOf?: Date): Promise<KPIComptaMonoDevise>
export async function getKpiCompta(
  userId: string,
  year: number,
  asOf: Date = new Date(),
  options?: { parDevise: true },
): Promise<KPICompta> {
  const exploitation = await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
  const deviseCourante = deviseCouranteExploitation(exploitation)
  // La devise courante est une entrée du calcul des écritures non figées.
  const key = `compta:${userId}:${year}:${asOfDayKey(asOf)}:${deviseCourante}`
  const kpi = await memoize(key, () => computeKpiCompta(userId, year, asOf, deviseCourante))
  if (!options?.parDevise) {
    verifierDeviseCalcul(kpi.deviseCourante,
      kpi.revenusYtdParDevise, kpi.depensesYtdParDevise, kpi.revenusN1YtdParDevise, kpi.revenusN1TotalParDevise,
      kpi.depensesN1YtdParDevise, kpi.depensesN1TotalParDevise, kpi.revenusNonPayesYtdParDevise, kpi.depensesNonPayeesYtdParDevise)
    if (Object.entries(kpi).some(([cle, v]) => v === null && cle !== 'margePercentYtd')) throw new ErreurDevisesIncompatibles()
  }
  return kpi
}

async function computeKpiCompta(
  userId: string,
  year: number,
  asOf: Date,
  deviseCourante: Devise,
): Promise<KPICompta> {
  const startOfYearN1 = new Date(year - 1, 0, 1, 0, 0, 0, 0)
  const endOfYearN1 = new Date(year - 1, 11, 31, 23, 59, 59, 999)
  // Ticket DEV2 #1 — Borne haute "YTD" : pour l'année passée, on lit
  // l'année entière. Sinon une sélection 2024 retournait tout depuis
  // 2024 jusqu'à `now`.
  const isCurrentYear = asOf.getFullYear() === year
  const { debut: startOfYear, fin: upperBound } = bornesExerciceKpi(year, asOf)
  const asOfN1 = isCurrentYear ? shiftToPrevYear(asOf) : endOfYearN1

  // ============================================================
  // REVENUS : VenteManuelle + LigneFacture (factures non annulées)
  // ============================================================
  // Ticket cmvflua2x (2026-10-19) : les revenus de l'exercice sont lus ligne à
  // ligne et ventilés par module dans le même calcul ; le total exposé est la
  // somme de cette ventilation, qui ne peut donc plus s'en écarter.
  // Lot devise-totaux-api (16/11/2026) : les mêmes lignes sont ventilées par
  // devise (une pièce garde sa devise figée, un montant sans devise figée suit
  // la devise courante) ; deux devises ne s'additionnent jamais côté écran.
  const [revenusExercice, revenusN1] = await Promise.all([
    chargerRevenusExercice(userId, startOfYear, upperBound, deviseCourante),
    chargerLignesRevenusDevise(userId, startOfYearN1, endOfYearN1, deviseCourante),
  ])
  const revenusN1YtdLignes = revenusN1.filter((l) => l.date <= asOfN1)

  const revenusN1YtdParDevise = sommerParDevise(revenusN1YtdLignes, l => l.monnaie, l => l.montant, deviseCourante)
  const revenusN1TotalParDevise = sommerParDevise(revenusN1, l => l.monnaie, l => l.montant, deviseCourante)

  // ============================================================
  // DÉPENSES : DepenseManuelle
  // ============================================================
  // Lot devise-totaux-api, tour 2 (inventaire du 16/11/2026) : une dépense n'a
  // pas de colonne de devise, mais une dépense réglée a un dossier de
  // règlement dont la devise est figée ; elle fait foi. Sans dossier, la
  // dépense suit la devise courante de l'exploitation.
  const depensesLues = await chargerLignesDepensesDevise(userId, startOfYearN1, plusTardive(upperBound, endOfYearN1), deviseCourante)
  const depensesExercice = depensesLues.filter((l) => l.date >= startOfYear && l.date <= upperBound)
  const depensesN1Total = depensesLues.filter((l) => l.date <= endOfYearN1)
  const depensesN1YtdLignes = depensesN1Total.filter((l) => l.date <= asOfN1)
  const parDeviseDepenses = (lignes: LigneDepenseDevise[]) => sommerParDevise(lignes, (l) => l.monnaie, (l) => l.montant, deviseCourante)

  const encours = await chargerEncoursCompta(userId, startOfYear, upperBound, deviseCourante)

  const revenusYtdParDevise = revenusExercice.parDevise
  const depensesYtdParDevise = parDeviseDepenses(depensesExercice)
  const depensesN1YtdParDevise = parDeviseDepenses(depensesN1YtdLignes)
  const depensesN1TotalParDevise = parDeviseDepenses(depensesN1Total)
  const beneficeYtdParDevise = soustraireParDevise(revenusYtdParDevise, depensesYtdParDevise)
  const depensesNonPayeesYtdParDevise = sommerParDevise(
    encours.dettes.items, d => d.monnaie === undefined ? deviseCourante : d.monnaie, d => d.montant, deviseCourante)
  const revenusNonPayesYtdParDevise = sommerParDevise(
    encours.creances.items, i => monnaieImpayee(i, deviseCourante), i => i.montant, deviseCourante)

  return {
    year,
    asOf,
    deviseCourante,
    revenusYtd: totalSiUneDevise(revenusYtdParDevise),
    revenusYtdParDevise,
    revenusParModuleYtd: revenusExercice.ventilation,
    revenusN1Ytd: totalSiUneDevise(revenusN1YtdParDevise),
    revenusN1YtdParDevise,
    revenusN1Total: totalSiUneDevise(revenusN1TotalParDevise),
    revenusN1TotalParDevise,
    depensesYtd: totalSiUneDevise(depensesYtdParDevise),
    depensesYtdParDevise,
    depensesN1Ytd: totalSiUneDevise(depensesN1YtdParDevise),
    depensesN1YtdParDevise,
    depensesN1Total: totalSiUneDevise(depensesN1TotalParDevise),
    depensesN1TotalParDevise,
    beneficeYtd: totalSiUneDevise(beneficeYtdParDevise),
    beneficeYtdParDevise,
    margePercentYtd: margeParDevise(revenusYtdParDevise, depensesYtdParDevise),
    depensesNonPayeesYtd: totalSiUneDevise(depensesNonPayeesYtdParDevise),
    depensesNonPayeesYtdParDevise,
    nbDepensesNonPayees: encours.dettes.nombre,
    revenusNonPayesYtd: totalSiUneDevise(revenusNonPayesYtdParDevise),
    revenusNonPayesYtdParDevise,
    nbRevenusNonPayes: encours.creances.items.length,
  }
}

/** Ligne de revenu réduite à sa date, son montant signé et sa devise. */
interface LigneRevenuDevise { date: Date; montant: number; monnaie: Devise | null }

/**
 * Revenus d'une période, ligne à ligne et au centime, avec leur devise : mêmes
 * ventes et mêmes factures (avoirs soustraits) que le total des revenus.
 */
async function chargerLignesRevenusDevise(
  userId: string,
  debut: Date,
  fin: Date,
  deviseCourante: Devise | null,
): Promise<LigneRevenuDevise[]> {
  const [ventes, factures] = await Promise.all([
    prisma.venteManuelle.findMany({
      where: whereVentesRevenus(userId, debut, fin),
      select: { ...SELECT_IDENTITE_DEPENSE, date: true, montant: true, ...SELECT_CONTEXTE_FISCAL_VENTE },
    }),
    prisma.facture.findMany({
      where: whereFacturesRevenus(userId, debut, fin),
      select: { date: true, type: true, totalTTC: true, emetteurSnapshot: true },
    }),
  ])
  return [
    ...(await avecDeviseVersee(userId, ventes, deviseCourante)).map((v) => ({ date: v.date, montant: arrondiEuros(v.montant), monnaie: monnaieVente(v, deviseCourante) })),
    ...factures.map((f) => ({
      date: f.date,
      montant: (f.type === 'avoir' ? -1 : 1) * arrondiEuros(f.totalTTC),
      monnaie: monnaieFacture(f.emetteurSnapshot, f.date),
    })),
  ]
}

/** Dépense comptable réduite à sa date, son montant et sa devise (dossier figé, sinon courante). */
interface LigneDepenseDevise { date: Date; montant: number; monnaie: Devise | null }

/** Fin de la lecture des dépenses : l'exercice en cours et toute l'année N-1. */
function plusTardive(a: Date, b: Date): Date {
  return a > b ? a : b
}

/**
 * Dépenses comptables d'une période, ligne à ligne et au centime, avec leur
 * devise : même périmètre que le total (`whereDepensesComptables`).
 */
export async function chargerLignesDepensesDevise(
  userId: string,
  debut: Date,
  fin: Date,
  deviseCourante: Devise | null,
): Promise<Array<LigneDepenseDevise & { id: number; categorie: string; module: string | null }>> {
  const depenses = await prisma.depenseManuelle.findMany({
    where: whereDepensesComptables(userId, debut, fin),
    select: { ...SELECT_IDENTITE_DEPENSE, date: true, montant: true, categorie: true, module: true },
  })
  const monnaies = await chargerMonnaiesDepenses(userId, depenses, deviseCourante)
  return depenses.map((d) => ({
    id: d.id, date: d.date, montant: arrondiEuros(d.montant), categorie: d.categorie, module: d.module,
    monnaie: monnaies.has(d.id) ? monnaies.get(d.id)! : deviseCourante,
  }))
}

/**
 * Revenus et dépenses comptables mois par mois (index 0 = janvier), sur les
 * mêmes écritures et les mêmes bornes que `getKpiCompta` : la somme des mois
 * redonne les totaux affichés. Revue du 2026-11-01 : le graphique mensuel
 * relisait les tables brutes (consommations d'aliments, fertilisations et
 * soins, qui sont des coûts analytiques ; ni l'achat d'un lot ni les factures)
 * et la somme de ses mois s'écartait des dépenses comptables affichées.
 */
export async function chargerMensuelCompta(
  userId: string,
  year: number,
  asOf: Date = new Date(),
): Promise<Array<{ revenus: number; depenses: number }>> {
  const exploitation = await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
  const deviseCourante = deviseCouranteExploitation(exploitation)
  const mois = await chargerMensuelComptaParDevise(userId, year, asOf, deviseCourante)
  verifierDeviseCalcul(deviseCourante, ...mois.flatMap(m => [m.revenusParDevise, m.depensesParDevise]))
  return mois.map(({ revenus, depenses }) => {
    if (revenus === null || depenses === null) throw new ErreurDevisesIncompatibles()
    return { revenus, depenses }
  })
}

/**
 * `chargerMensuelCompta` avec, pour chaque mois, ses revenus devise par devise
 * (même règle que `getKpiCompta` : devise figée de la pièce, sinon
 * `deviseCourante`) ; ses dépenses de même (devise du dossier de règlement,
 * sinon `deviseCourante`).
 */
export async function chargerMensuelComptaParDevise(
  userId: string,
  year: number,
  asOf: Date,
  deviseCourante: Devise | null,
): Promise<Array<{ revenus: number | null; depenses: number | null; revenusParDevise: TotalDevise[]; depensesParDevise: TotalDevise[] }>> {
  const { debut, fin } = bornesExerciceKpi(year, asOf)
  const [revenus, depenses] = await Promise.all([
    chargerLignesRevenusDevise(userId, debut, fin, deviseCourante),
    chargerLignesDepensesDevise(userId, debut, fin, deviseCourante),
  ])
  const mois = Array.from({ length: 12 }, () => ({ revenus: [] as LigneRevenuDevise[], depenses: [] as LigneDepenseDevise[] }))
  for (const r of revenus) mois[r.date.getMonth()].revenus.push(r)
  for (const d of depenses) mois[d.date.getMonth()].depenses.push(d)
  return mois.map((m) => {
    const revenusParDevise = sommerParDevise(m.revenus, l => l.monnaie, l => l.montant, deviseCourante)
    const depensesParDevise = sommerParDevise(m.depenses, l => l.monnaie, l => l.montant, deviseCourante)
    return { revenus: totalSiUneDevise(revenusParDevise), depenses: totalSiUneDevise(depensesParDevise), revenusParDevise, depensesParDevise }
  })
}

/** Ventes métier qu'une facture peut porter (relations de `Facture`). */
const VENTES_PORTEES = {
  ventesProduits: true,
  abattages: true,
  recoltesArbres: true,
  productionsBois: true,
  commandesBoutique: true,
} as const

/** Ce qui range chaque ligne d'une facture dans son atelier, et sa part ; dans l'ordre de la pièce, qui départage un centime. */
const LIGNES_PAR_ATELIER = {
  select: { id: true, description: true, articleStockType: true, articleStockId: true, atelier: true, categorieComptable: true, tauxTVA: true, montantTVA: true, montantTTC: true },
  orderBy: [{ ordre: 'asc' as const }, { id: 'asc' as const }],
}

/**
 * Factures du périmètre comptable, rangées par atelier. Une facture se partage
 * ligne par ligne (FB-T6US3I) : une ligne prise dans un stock revient à son
 * atelier, une ligne libre à la vente métier que porte la pièce, sinon à
 * « Autre ». Un avoir suit sa facture d'origine.
 */
export const chargerFacturesRevenus = (userId: string, debut: Date, fin: Date) =>
  rangerFactures(userId, whereFacturesRevenus(userId, debut, fin))

/** Les mêmes, choisies une à une : pièces réglées dans une période, quelle que soit leur date (journal des encaissements). */
export async function chargerFacturesParId(userId: string, ids: readonly number[]) {
  return ids.length ? rangerFactures(userId, { userId, id: { in: [...new Set(ids)] } }) : []
}

async function rangerFactures(userId: string, where: Prisma.FactureWhereInput) {
  const factures = lignesAuCentime(await prisma.facture.findMany({
    where,
    select: { id: true, numero: true, type: true, statut: true, date: true, clientNom: true, objet: true,
      totalTTC: true, factureOrigineId: true, modePaiement: true, emetteurSnapshot: true,
      lignes: LIGNES_PAR_ATELIER, _count: { select: VENTES_PORTEES } },
  }), 'totalTTC')
  // Un avoir suit sa facture d'origine, qui peut dater d'un exercice antérieur.
  const chargees = new Set(factures.map((f) => f.id))
  const originesManquantes = [
    ...new Set(
      factures
        .filter((f) => f.type === 'avoir' && f.factureOrigineId != null && !chargees.has(f.factureOrigineId))
        .map((f) => f.factureOrigineId as number),
    ),
  ]
  const origines = originesManquantes.length
    ? await prisma.facture.findMany({
        where: { userId, id: { in: originesManquantes } },
        select: { id: true, lignes: LIGNES_PAR_ATELIER, _count: { select: VENTES_PORTEES } },
      })
    : []

  // Les récoltes du potager portent `factureId` sans relation Prisma.
  const ids = [...factures.map((f) => f.id), ...origines.map((o) => o.id)].filter((id): id is number => id != null)
  const recoltes = ids.length
    ? await prisma.recolte.findMany({ where: { userId, factureId: { in: ids } }, select: { factureId: true } })
    : []
  const recoltesParFacture = new Map<number, number>()
  for (const r of recoltes) {
    if (r.factureId != null) recoltesParFacture.set(r.factureId, (recoltesParFacture.get(r.factureId) ?? 0) + 1)
  }

  // Ligne prise dans la boutique sans atelier gardé (facture d'avant le
  // 2026-12-25) : celui de son produit, comme au stock (FB-K0MBA3).
  const idsBoutique = [...new Set([...factures, ...origines].flatMap((f) => f.lignes).filter((l) => l.articleStockType === 'boutique' && !l.atelier).map((l) => Number(l.articleStockId)).filter(Number.isSafeInteger))]
  const produitsBoutique = new Map(idsBoutique.length
    ? (await prisma.produitBoutique.findMany({ where: { userId, id: { in: idsBoutique } }, select: { id: true, recolteId: true, stockLieType: true, laitCruLitres: true, categorie: true } })).map((p) => [String(p.id), p] as const)
    : [])

  const rangements = new Map([...factures, ...origines].map((f) => {
    const typesStock = [...new Set(f.lignes.map((l) => l.articleStockType).filter((t): t is string => !!t))]
    const ventePortee = moduleDesVentesPortees({ ...f._count, recoltes: recoltesParFacture.get(f.id) ?? 0 })
    const lignes = f.lignes.map((l) => {
      const atelier: ModuleCompta = atelierLienStock(l, produitsBoutique) ?? ventePortee ?? 'autre'
      return { ...l, atelier }
    })
    // Atelier de toute la pièce quand ses lignes n'en mêlent pas plusieurs.
    const unique: ModuleCompta | null = new Set(lignes.map((l) => l.atelier)).size > 1 ? 'autre' : lignes[0]?.atelier ?? ventePortee
    return [f.id, {
      lignes,
      module: typesStock.length || ventePortee || f.lignes.some((l) => l.atelier) ? unique : null,
      // Catégorie gardée à l'émission, quand toute la pièce est du même compte.
      categorieGardee: f.lignes.length && f.lignes.every((l) => l.categorieComptable === f.lignes[0].categorieComptable) ? f.lignes[0].categorieComptable : null,
      // Facture à ligne de stock qui ne porte aucune vente d'atelier : son revenu
      // n'existe dans aucune table de ventes (la sortie de stock ne crée ni vente
      // ni lot « vendu »). Le graphique des revenus la range par ce type (D395).
      stockSansVente: typesStock.length && !ventePortee ? (typesStock.length === 1 ? typesStock[0] : 'mixte') : null,
    }] as const
  }))

  // Un avoir suit sa facture d'origine, pour les ateliers comme pour le type de stock.
  const avoirsPrecedents = await chargerAvoirsPrecedents(prisma, userId, factures)
  return factures.map(f => {
    const reference = f.type === 'avoir' ? f.factureOrigineId : f.id
    const rangement = reference != null ? rangements.get(reference) : undefined
    const ateliers = rangement ? partsFacture(f, rangement.lignes, avoirsPrecedents(f.id)) : []
    return {
      ...f,
      ateliers,
      /** Lignes de la pièce, de celle d'origine pour un avoir, chacune dans son atelier. */
      lignesRangees: rangement?.lignes ?? [],
      moduleSource: atelierPrincipal(ateliers) ?? rangement?.module ?? null,
      stockSansVente: rangement?.stockSansVente ?? null,
      categorieGardee: rangement?.categorieGardee ?? null,
    }
  })
}

/** Revenus par devise et module ; ventilation scalaire indisponible en mélange. */
export async function chargerRevenusExercice(userId: string, debut: Date, fin: Date, deviseCourante: Devise) {
  const [ventes, factures] = await Promise.all([
    prisma.venteManuelle.findMany({
      where: whereVentesRevenus(userId, debut, fin),
      select: { ...SELECT_VENTE_EN_LIGNE, module: true, ...SELECT_CONTEXTE_FISCAL_VENTE },
    }),
    chargerFacturesRevenus(userId, debut, fin),
  ])
  const parDevise = ventilerRevenusParDevise(
    await repartirVentesEnLigne(prisma, userId, await avecDeviseVersee(userId, ventes, deviseCourante)), factures,
    v => monnaieVente(v, deviseCourante),
    f => monnaieFacture(f.emetteurSnapshot, f.date),
    deviseCourante,
  )
  const ventilation: VentilationRevenus | null = parDevise.length === 1
    ? { total: parDevise[0].total, parModule: parDevise[0].parModule, composition: parDevise[0].composition }
    : null
  return { ventilation, parDevise }
}
