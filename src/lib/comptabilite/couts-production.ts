/**
 * Coûts de production et rentabilité par module/espèce — source unique de
 * vérité de l'écran Comptabilité > Coûts de production.
 *
 * Extrait de GET /api/comptabilite/couts-production (lot assistant 2026-08-11)
 * pour être partagé entre la route et l'outil assistant `get_marges_ateliers` :
 * la rentabilité citée par l'assistant doit être EXACTEMENT celle de l'écran
 * (marge = revenus − coûts), jamais « rentabilité = ventes ».
 *
 * Sources agrégées : cultures, récoltes, interventions, fertilisations,
 * dépenses manuelles, opérations arbres ; revenus des ateliers par `getKpiCompta`.
 */

import prisma from '@/lib/prisma'
import { getKpiCompta } from '@/lib/kpi'
import { bornesExerciceKpi, whereDepensesComptables } from '@/lib/kpi/compta'
import { chargerMontantsFigesConsommations, coutConsommation } from '@/lib/elevage/cout-consommation'
import { depensesIntervention, type CoutsIntervention } from '@/lib/interventions/couts'
import { tauxMarge } from './taux-marge'
import { ErreurDevisesIncompatibles, verifierDeviseCalcul } from './totaux-devise'
import { uniteQuantiteRecolte, type UniteQuantite } from '@/lib/recolte/projection'
import {
  ajouterQuantite,
  arrondirQuantitesPesees,
  fusionnerQuantites,
  partKg,
  type QuantiteParUnite,
} from '@/lib/recolte/quantites'
import { chargerSurchargesRendement, rendementEffectif } from '@/lib/recolte/rendement-effectif'
import { surfaceCultureM2 } from '@/lib/culture-surface'
import { chargerOccupantsPlanches, surfaceOccupeeCulture } from '@/lib/recolte/prevision-culture'
import { jourCivilStocke } from '@/lib/jour-civil'
import { libelleTypeIntervention } from '@/lib/interventions/types'
import type { SemencesAPreciser } from '@/lib/semences/cout-semis'
import { chargerCoutsSemis } from '@/lib/semences/couts-semis-cultures'
import { arrondiEuros, lignesAuCentime } from './arrondi'
import { repartirAuProrata } from './categorie-fec'
import { bucketModuleCompta, MODULES_COMPTA, type ModuleCompta } from './modules'
import { annuellesEnPlace, culturesDuTravail } from './occupation-du-jour'
import { chargerPlantesRestees } from './plantes-restees'
import { compteAchat } from './plan-comptable-agricole'
import { POSTES_COUT, type CoutsParPoste } from './postes-couts'
import { lignesParAtelier, type BaseRepartition } from './repartition-charges'
import { chargerCles } from './repartition-charges.server'
import { chargerVentesCultures, ventesParUnite, type VentesUnite } from './revenus-cultures'
import { achatsImmobilises, situationBiens } from './immobilisations.server'
import { selectPrixFertilisant, valeurFertilisation } from './valorisation-fertilisation'

/** Une ligne du coût d'un atelier, jusqu'à sa pièce. `total` : la pièce entière, quand l'atelier n'en porte qu'une part. */
export interface LigneCoutAtelier {
  type: 'depense' | 'intervention' | 'operation' | 'valeur' | 'bien'
  id: number | null
  date: string | null
  libelle: string
  montant: number
  total?: number
  piece?: { numero: string | null; url: string | null }
}
type ChargeAtelier = { montant: number; nature: string; id: number; date: string | null; description: string; piece?: { numero: string | null; url: string | null }; total?: number }
/** Usure d'un bien durable, rangée au compte des dotations (E66). */
const COMPTE_USURE = '681100'
export interface ChargePartagee { id: number; date: string; description: string; montant: number; atelier: ModuleCompta; base: BaseRepartition; parts: { atelier: ModuleCompta; montant: number }[] }

export interface CultureCost {
  cultureId: number
  especeId: string
  especeNom: string
  variete: string | null
  plancheNom: string | null
  surface: number
  production: number
  /** Tout ce qui a été récolté, unité par unité. */
  productionParUnite: QuantiteParUnite
  revenus: number
  quantiteVendue: number
  /** Ventes unité par unité : `revenus` en est la somme (FB-YBJ1JF). */
  ventesParUnite: VentesUnite[]
  coutSemences: number
  /** Coût des semences estimé, ou inconnu et compté 0 € ; `null` quand il est sûr. */
  semencesAPreciser: SemencesAPreciser | null
  coutIntrants: number
  coutFertilisation: number
  coutMainOeuvre: number
  coutTotal: number
  margeBrute: number
  /** `null` sans recette (cf. `tauxMarge`). */
  margePercent: number | null
  /**
   * Unité de `production`, `quantiteVendue` et des deux ratios ci-dessous —
   * celle de l'espèce chez cet utilisateur (2026-08-20). Une culture de fleurs
   * coupées se compte en tiges : les ratios étaient nommés et affichés « /kg ».
   */
  unite: UniteQuantite
  /** Coût par UNITÉ produite (€/kg, €/tige, €/botte…), pas par kilo ; `null` quand la récolte mêle deux unités. */
  coutUnitaire: number | null
  /** Prix de vente moyen de cette unité ; `null` sans quantité vendue dans cette unité. */
  prixMoyenUnitaire: number | null
  heuresTravaillees: number
  /**
   * Minutes de main-d'œuvre NON arrondies. `heuresTravaillees` est un affichage
   * au dixième : agréger des dixièmes déjà arrondis gonfle le total (QA
   * cmsqm7fun — 10+15+15 min affichaient 0,8 h au lieu de 0,7). Tout cumul
   * doit repartir de ces minutes.
   */
  minutesTravaillees: number
  rendement: number
}

export interface EspeceAgg {
  especeId: string
  especeNom: string
  nbCultures: number
  surface: number
  production: number
  /** Tout ce qui a été récolté, unité par unité. */
  productionParUnite: QuantiteParUnite
  revenus: number
  quantiteVendue: number
  ventesParUnite: VentesUnite[]
  coutSemences: number
  coutIntrants: number
  coutFertilisation: number
  coutMainOeuvre: number
  coutTotal: number
  margeBrute: number
  /** `null` sans recette (cf. `tauxMarge`). */
  margePercent: number | null
  /** Unité des quantités et des ratios de cette espèce (cf. CultureCost). */
  unite: UniteQuantite
  coutUnitaire: number | null
  prixMoyenUnitaire: number | null
  heuresTravaillees: number
  /** Minutes non arrondies : seule base de cumul valable (cf. CultureCost). */
  minutesTravaillees: number
  rendement: number
}

function round2(n: number) { return Math.round(n * 100) / 100 }

/** Une récolte se pèse au gramme : deux cultures de 0,125 kg font 0,250 kg, pas 0,26 (revue du 2026-12-27). */
const auGramme = (n: number) => Math.round(n * 1000) / 1000

const somme = <T>(liste: readonly T[], valeur: (element: T) => number) => liste.reduce((total, element) => total + valeur(element), 0)

const CATEGORIES_SEMENCES = ['semences', 'plants', 'graines']
/** Plants du verger : déjà comptés au verger par ces mêmes écritures. */
const PLANTS_DU_VERGER = ['achat_arbre', 'campagne_plantation']
const COMPTE_ENGRAIS = compteAchat('fertilisants').num
const COMPTE_ALIMENTS = compteAchat('aliments').num
const COMPTE_SOINS = compteAchat('veterinaire').num

const minutesPersonnes = (travaux: ReadonlyArray<{ dureeMinutes: number | null; nbPersonnes: number | null }>) =>
  somme(travaux, (t) => (t.dureeMinutes || 0) * (t.nbPersonnes || 1))

/**
 * Minutes d'un travail du verger. Son formulaire note un temps total en heures
 * (`tempsHeures`), que ce calcul ne lisait pas : deux heures de taille
 * comptaient zéro. Une ligne qui porte aussi une durée ne compte qu'une fois.
 */
const minutesVerger = (travaux: ReadonlyArray<{ tempsHeures: number | null; dureeMinutes: number | null; nbPersonnes: number | null }>) =>
  somme(travaux, (t) => (t.tempsHeures != null ? t.tempsHeures * 60 : minutesPersonnes([t])))

/** Coûts et minutes d'une liste d'interventions : les mêmes montants que leurs dépenses comptables. */
function cumulInterventions(interventions: ReadonlyArray<CoutsIntervention & { auVerger: boolean; dureeMinutes: number | null; nbPersonnes: number | null }>) {
  // Au verger, ce sont leurs écritures qui comptent : ici, seules les heures.
  const depenses = interventions.filter((i) => !i.auVerger).flatMap(depensesIntervention)
  const [travail, intrants] = [true, false].map((estTravail) =>
    somme(depenses.filter((d) => (d.sourceType === 'intervention_travail') === estTravail), (d) => d.montant))
  return { intrants, travail, minutes: minutesPersonnes(interventions) }
}

/**
 * Production de la ferme ventilée par unité : celle des espèces du potager
 * (déjà ventilée) plus la récolte du verger, en kilos. Jamais un nombre seul :
 * des tiges ne s'additionnent pas à des kilos (QA cmvge3bqj).
 */
export function productionTotaleParUnite(
  productionEspeces: QuantiteParUnite,
  vergerKg: number,
): QuantiteParUnite {
  return arrondirQuantitesPesees(fusionnerQuantites(productionEspeces, { kg: vergerKg }))
}

export async function computeCoutsProduction(userId: string, year: number) {
  const kpiCompta = await getKpiCompta(userId, year, new Date(), { parDevise: true })
  verifierDeviseCalcul(kpiCompta.deviseCourante, kpiCompta.revenusYtdParDevise ?? [], kpiCompta.depensesYtdParDevise ?? [])
  if (kpiCompta.revenusYtd === null || kpiCompta.depensesYtd === null || kpiCompta.revenusParModuleYtd === null) throw new ErreurDevisesIncompatibles()

  // Un franc CFP ne se divise pas : parts et postes y sont des francs entiers,
  // sinon trois fois 33 F ne feraient pas les 100 F affichés.
  const enFrancs = kpiCompta.deviseCourante === 'XPF'
  const arrondir = (montant: number) => (enFrancs ? Math.round(montant) : arrondiEuros(montant))
  const partager = (montant: number, poids: number[]) => (enFrancs
    ? repartirAuProrata(montant / 100, poids).map((part) => Math.round(part * 100))
    : repartirAuProrata(montant, poids))

  // Recettes, dépenses et saisies s'arrêtent à la même date (FB-02YDYI) : une
  // charge datée de demain n'est ni dans les comptes ni dans ce total.
  const { debut: startOfYear, fin: endOfYear } = bornesExerciceKpi(year, new Date())
  const dateRange = { gte: startOfYear, lte: endOfYear }
  const ventesParCulture = new Map<number, Omit<VentesUnite, 'prixMoyen'>[]>()
  for (const v of await chargerVentesCultures(userId, startOfYear, endOfYear)) {
    const ventes = ventesParCulture.get(v.cultureId)
    if (ventes) ventes.push(v)
    else ventesParCulture.set(v.cultureId, [v])
  }

  // ============================================================
  // 1. POTAGER : Cultures + Récoltes + Interventions + Fertilisations
  // ============================================================
  // Travaux de l'exercice, lus avant les cultures : une vivace plantée les années d'avant n'était là que pesée
  // cette année. Ses 15 minutes et ses 7,50 € restaient au maraîchage sans culture, apparaissaient avec une
  // pesée et repartaient avec elle (fiche du 2027-01-01). Un travail nomme sa culture, ou revient aussi aux
  // plantes en place ce jour-là sur sa planche, même d'une campagne d'avant (vivace, ail d'octobre) ; seuls le rendement et le coût par kilo attendent la pesée.
  const travaux = await prisma.intervention.findMany({ where: { userId, fait: true, date: dateRange } })
  const fertilisations = await prisma.fertilisation.findMany({
    where: { userId, date: dateRange },
    include: { fertilisant: { select: selectPrixFertilisant(userId) } },
  })
  const surPlanche = [...travaux.filter((i) => !i.cultureId), ...fertilisations].flatMap((t) => (t.plancheId ? [{ plancheId: t.plancheId, date: t.date }] : []))
  const planchesTravaillees = surPlanche.map((t) => t.plancheId)
  const plantesRestees = await chargerPlantesRestees(prisma, userId, planchesTravaillees)
  const occupantsTravailles = await chargerOccupantsPlanches(prisma, userId, planchesTravaillees)
  const resteesTravaillees = new Set(surPlanche.flatMap((t) => [...plantesRestees(t.plancheId, t.date), ...annuellesEnPlace(occupantsTravailles.get(t.plancheId) ?? [], t.date)]))
  const travaillees = new Set([...resteesTravaillees, ...travaux.flatMap((i) => i.cultureId ?? [])])

  const cultures = await prisma.culture.findMany({
    where: {
      userId,
      OR: [
        ...(ventesParCulture.size ? [{ id: { in: [...ventesParCulture.keys()] } }] : []),
        ...(travaillees.size ? [{ id: { in: [...travaillees] } }] : []),
        { annee: year },
        { recoltes: { some: { date: dateRange } } },
        { dateSemis: dateRange },
        { datePlantation: dateRange },
      ],
    },
    include: {
      espece: true,
      variete: true,
      itp: { select: { doseSemis: true, nbGrainesPlant: true, nbRangs: true, espacement: true, semainePlantation: true } },
      planche: { select: { id: true, nom: true, surface: true, largeur: true, longueur: true } },
      recoltes: { where: { date: dateRange } },
    },
    // Ordre stable : les centimes d'un partage vont toujours aux mêmes cultures.
    orderBy: { id: 'asc' },
  })

  // Les achats de semences valent pour toute l'année, cultures encore à semer
  // comprises ; un coût de semis calculé, lui, attend que le semis ait eu lieu.
  const finAnnee = new Date(year, 11, 31, 23, 59, 59, 999)
  const semeeAvant = (c: (typeof cultures)[number], fin: Date) => {
    const semis = c.dateSemis ?? c.datePlantation
    return semis ? semis >= startOfYear && semis <= fin : c.annee === year
  }
  const semeeDansLAnnee = (c: (typeof cultures)[number]) => semeeAvant(c, finAnnee)
  const semeeDansLExercice = (c: (typeof cultures)[number]) => semeeAvant(c, endOfYear)
  const occupants = await chargerOccupantsPlanches(prisma, userId, cultures.flatMap((c) => (c.plancheId ? [c.plancheId] : [])))
  const surfaces = cultures.map((c) => surfaceOccupeeCulture(c, occupants.get(c.plancheId ?? '') ?? [], { debut: startOfYear, fin: finAnnee }))

  // Rendement déclaré par la ferme : il fixe l'unité dans laquelle se lisent
  // production, quantité vendue, coût unitaire et prix moyen.
  const surchargesRendement = await chargerSurchargesRendement(
    userId,
    [...new Set(cultures.map(c => c.especeId).filter(Boolean))],
  )

  // Toutes les charges de l'exercice, lues une fois : chacune tombe dans un seul
  // poste, celui de son atelier, sinon les frais généraux. Une opération du
  // verger et une intervention du maraîchage se comptent plus bas par leur
  // fiche, qui porte aussi la culture et la durée.
  const charges: Record<ModuleCompta, ChargeAtelier[]> = { potager: [], verger: [], elevage: [], autre: [] }
  const achatsSemences: ChargeAtelier[] = []
  // Charge partagée : elle entre au centime dans chaque atelier, et la pièce reste unique.
  const cles = await chargerCles(userId)
  // Un bien durable coûte son usure de l'année, pas son prix : l'achat sort du coût pour la part que ses fiches portent.
  const situation = await situationBiens(userId, year, jourCivilStocke(endOfYear)!), portes = await achatsImmobilises(userId, startOfYear, endOfYear, situation.parAchat)
  const biens = { achats: 0, usure: 0, sorties: 0 }
  const chargesPartagees: ChargePartagee[] = []
  const interventionsAuVerger = new Set<number | null>()
  for (const d of lignesAuCentime(await prisma.depenseManuelle.findMany({
    where: whereDepensesComptables(userId, startOfYear, endOfYear),
    select: { id: true, date: true, description: true, numeroPiece: true, pjUrl: true, montant: true, module: true, categorie: true, sourceType: true, sourceId: true, auto: true },
  }), 'montant')) {
    const nature = compteAchat(d.categorie).num
    const choisi = bucketModuleCompta(d.module)
    // Sans atelier, l'aliment et le vétérinaire sont ceux de l'élevage.
    const atelier = choisi === 'autre' && [COMPTE_ALIMENTS, COMPTE_SOINS].includes(nature) ? 'elevage' : choisi
    if (d.auto && d.sourceType === 'operation_arbre') continue
    if (d.auto && d.sourceType?.startsWith('intervention')) {
      if (atelier !== 'verger') continue
      interventionsAuVerger.add(d.sourceId)
    }
    // Semences et plants des cultures : du maraîchage ou sans atelier. Ceux du
    // verger et de l'élevage sont comptés chez eux (FB-4YUF17), et la part qu'un
    // partage laisse sans atelier reste dans les frais généraux.
    const cle = cles.get(d.id), porte = portes.get(d.id) ?? 0, reste = arrondir(d.montant * (1 - porte))
    let parts = lignesParAtelier({ montant: d.montant }, atelier, cle, enFrancs ? 0 : 2)
    if (porte > 0) {
      biens.achats += d.montant - reste
      if (reste === 0) continue
      const parAtelier = partager(reste, parts.map((p) => p.montant))
      parts = parts.map((p, i) => ({ ...p, montant: parAtelier[i] }))
    }
    const commune = { id: d.id, date: jourCivilStocke(d.date)!, description: d.description }
    for (const part of parts) {
      const desCultures = cultures.some(semeeDansLAnnee) && (part.atelier === 'potager' || (part.atelier === 'autre' && !cle))
        && CATEGORIES_SEMENCES.includes(d.categorie) && !PLANTS_DU_VERGER.includes(d.sourceType ?? '')
      ;(desCultures ? achatsSemences : charges[part.atelier]).push({ montant: part.montant, nature, ...commune, piece: { numero: d.numeroPiece, url: d.pjUrl }, ...(cle && { total: d.montant }) })
    }
    if (cle) chargesPartagees.push({ ...commune, montant: reste, atelier, base: cle.base, parts: parts.map((p) => ({ atelier: p.atelier, montant: p.montant })) })
  }
  const usure = (bien: (typeof situation.biens)[number], centimes: number, description: string, date: string | null) => {
    const montants = partager(arrondir(centimes / 100), bien.ateliers.map((p) => p.part))
    bien.ateliers.forEach((p, i) => { if (montants[i]) charges[p.atelier].push({ montant: montants[i], nature: COMPTE_USURE, id: bien.id, date, description, ...(bien.ateliers.length > 1 && { total: centimes / 100 }) }) })
  }
  for (const d of situation.dotations) { biens.usure += d.montant / 100; usure(d.bien, d.montant, `Usure de l’année · ${d.bien.libelle}`, null) }
  for (const s of situation.sorties) if (s.net > 0) { biens.sorties += s.net / 100; usure(s.bien, s.net, `Valeur restante à la sortie · ${s.bien.libelle}`, s.bien.cedeLe) }
  const achats = (atelier: ModuleCompta, compte?: string) =>
    somme(charges[atelier].filter((d) => !compte || d.nature === compte), (d) => d.montant)
  // Un achat fait foi : il est dans les comptes. La valeur de ce qui a été
  // mangé, soigné, épandu ou semé ne compte que sans achat de cette nature
  // dans l'exercice : les additionner compterait deux fois la même dépense.
  const sansAchat = (compte: string) => MODULES_COMPTA.every((atelier) => achats(atelier, compte) === 0)

  // Interventions par culture, par planche partagée, ou sans culture cette année
  // Une culture finie, présente ici pour son seul reliquat vendu, n'a rien reçu de sa planche cette année.
  const surPiedDansLAnnee = (c: (typeof cultures)[number]) => c.annee === year || c.recoltes.length > 0 || resteesTravaillees.has(c.id)
    || [c.dateSemis, c.datePlantation].some((d) => d !== null && d >= startOfYear && d <= finAnnee)
  const culturesParPlanche = new Map<string, number[]>()
  for (const c of cultures) if (c.plancheId && surPiedDansLAnnee(c)) culturesParPlanche.set(c.plancheId, [...(culturesParPlanche.get(c.plancheId) ?? []), c.id])
  // Un travail de planche revient aux cultures en place ce jour-là, sinon à la suivante.
  // `[]` : à aucune de cet exercice, il reste au maraîchage. Sans dates, à toutes celles de l'année.
  const culturesVisees = (plancheId: string, date: Date): number[] => {
    const deLAnnee = culturesParPlanche.get(plancheId) ?? [], visees = culturesDuTravail(occupants.get(plancheId) ?? [], plantesRestees(plancheId, date), date)
    return visees.length === 0 ? deLAnnee : deLAnnee.filter((id) => visees.includes(id))
  }
  const interventions = travaux
    .map((i) => ({ ...i, auVerger: i.arbreId != null || interventionsAuVerger.has(i.id) }))
  const idsCultures = new Set(cultures.map((c) => c.id))
  const intByCulture = new Map<number, typeof interventions>()
  /** Travaux partagés, par groupe de cultures qui les portent ensemble. */
  const partages = new Map<string, { ids: number[]; interventions: typeof interventions; fertilisations: typeof fertilisations }>()
  const groupe = (ids: number[]) => { const cle = ids.join(), g = partages.get(cle) ?? { ids, interventions: [], fertilisations: [] }; partages.set(cle, g); return g }
  const intSansCulture: typeof interventions = []
  for (const i of interventions) {
    if (i.cultureId && idsCultures.has(i.cultureId)) intByCulture.set(i.cultureId, [...(intByCulture.get(i.cultureId) ?? []), i])
    else {
      const visees = !i.cultureId && i.plancheId ? culturesVisees(i.plancheId, i.date) : []
      ;(visees.length > 0 ? groupe(visees).interventions : intSansCulture).push(i)
    }
  }
  const fertilisationsSansCulture: typeof fertilisations = []
  for (const f of fertilisations) {
    const visees = culturesVisees(f.plancheId, f.date)
    ;(visees.length > 0 ? groupe(visees).fertilisations : fertilisationsSansCulture).push(f)
  }

  // Un poste partagé se répartit une seule fois, au centime : lignes,
  // sous-totaux et totaux additionnent ces mêmes parts (FB-XJBRLQ).
  const partsDePlanche = new Map<number, { intrants: number; travail: number; minutes: number; fertilisation: number }>()
  for (const g of partages.values()) {
    const cumul = cumulInterventions(g.interventions), poids = g.ids.map(() => 1)
    const intrants = partager(cumul.intrants, poids), travail = partager(cumul.travail, poids)
    const fertilisation = partager(somme(g.fertilisations, (f) => arrondiEuros(valeurFertilisation(f) ?? 0)), poids)
    g.ids.forEach((id, i) => {
      const p = partsDePlanche.get(id) ?? { intrants: 0, travail: 0, minutes: 0, fertilisation: 0 }
      partsDePlanche.set(id, {
        intrants: arrondir(p.intrants + intrants[i]), travail: arrondir(p.travail + travail[i]),
        minutes: p.minutes + cumul.minutes / g.ids.length, fertilisation: arrondir(p.fertilisation + fertilisation[i]),
      })
    })
  }

  // Engrais : chaque culture porte ce qui a été épandu sur sa planche, dans la
  // limite des achats de l'exercice. Le reste des achats garde son poste.
  const achatsEngrais = achats('potager', COMPTE_ENGRAIS) + achats('autre', COMPTE_ENGRAIS)
  const epandu = cultures.map((c) => partsDePlanche.get(c.id)?.fertilisation ?? 0)
  const engraisDepassent = achatsEngrais > 0 && somme(epandu, (e) => e) > achatsEngrais
  const partsEngrais = engraisDepassent ? partager(achatsEngrais, epandu) : epandu
  const engraisAffectes = achatsEngrais > 0 ? somme(partsEngrais, (e) => e) : 0

  // Semences : les achats enregistrés, répartis selon la surface. Sans achat, le
  // coût de semis se calcule au prix de chaque variété, l'année où elle est semée.
  const totalSemences = somme(achatsSemences, (d) => d.montant)
  // Seules les cultures semées ou à semer dans l'année prennent une part : vendre le
  // reliquat d'une ancienne ne lui impute pas les graines de l'année. Chacune
  // pour la surface qu'elle occupe vraiment sur sa planche, comme l'écran
  // Semences ; sans planche mesurée, un mètre carré (revue du 2026-12-27).
  const poidsSemences = cultures.map((c, i) => !semeeDansLAnnee(c) ? 0 : surfaceCultureM2(c) > 0 ? surfaces[i] : 1)
  const partsSemences = totalSemences <= 0 ? [] : partager(totalSemences, poidsSemences.some((p) => p > 0) ? poidsSemences : cultures.map((c) => (semeeDansLAnnee(c) ? 1 : 0)))
  // Sans achat de semences, le coût calculé attend que le semis ait eu lieu : une culture seulement prévue
  // retirait déjà 17,25 € à la marge réalisée, puis plus rien une fois l'échéance reportée au lendemain
  // (fiche du 2026-12-31). Plantée ou déjà récoltée, une culture a bien été semée.
  const semisRealise = (c: (typeof cultures)[number]) => c.semisFait || c.plantationFaite || c.recolteFaite
  const coutsSemis = totalSemences > 0 ? null : await chargerCoutsSemis(userId, cultures.filter((c) => semeeDansLExercice(c) && semisRealise(c)))

  // Calcul coûts par culture
  const cultureCosts: CultureCost[] = []

  for (const [rang, culture] of cultures.entries()) {
    // Unité de l'espèce chez cet utilisateur, et quantités DANS cette unité.
    // Une récolte porte son unité figée : on ne retient que celles de l'unité
    // courante plutôt que d'additionner des tiges à des kilos (même règle que
    // le stock, cf. stocks-helpers). Les REVENUS, eux, s'additionnent toujours :
    // `prixKg` est un prix par unité, l'euro reste l'euro.
    const uniteCulture = uniteQuantiteRecolte(
      rendementEffectif(culture.espece, surchargesRendement.get(culture.especeId)).uniteRendement,
    )
    const estUniteCourante = (r: { unite: string | null }) =>
      ((r.unite ?? 'kg') as UniteQuantite) === uniteCulture
    const production = culture.recoltes.filter(estUniteCourante).reduce((sum, r) => sum + r.quantite, 0)
    // Toutes les unités récoltées, chacune à part : 50 pièces puis 10 kg.
    const productionParUnite = culture.recoltes.reduce<QuantiteParUnite>((acc, r) => ajouterQuantite(acc, (r.unite ?? 'kg') as UniteQuantite, r.quantite), {})
    const ventes = ventesParUnite(ventesParCulture.get(culture.id) ?? [])
    const ventesUniteCourante = ventes.find((v) => v.unite === uniteCulture)
    const revenus = somme(ventes, (v) => v.revenus)

    const surface = surfaces[rang]

    const semis = coutsSemis?.get(culture.id)
    const coutSemences = partsSemences[rang] ?? arrondir(semis?.cout ?? 0)

    // Interventions de la culture, et sa part de ce qui touche toute sa planche.
    const directes = cumulInterventions(intByCulture.get(culture.id) ?? [])
    const part = partsDePlanche.get(culture.id)
    const coutIntrants = arrondir(directes.intrants) + (part?.intrants ?? 0)
    const coutMainOeuvre = arrondir(directes.travail) + (part?.travail ?? 0)
    const coutFertilisation = partsEngrais[rang]
    const dureeMinutes = directes.minutes + (part?.minutes ?? 0)

    const coutTotal = coutSemences + coutIntrants + coutFertilisation + coutMainOeuvre
    const margeBrute = revenus - coutTotal

    cultureCosts.push({
      cultureId: culture.id,
      especeId: culture.especeId,
      // Nom lisible : pour une espèce perso, especeId est un cuid opaque ;
      // le nom affiché vit dans espece.nom (= id pour l'officiel).
      especeNom: culture.espece?.nom ?? culture.especeId,
      // Le nom affiché : l'identifiant d'une variété personnelle est une clé opaque (fiche du 2026-12-31).
      // Une variété que la ferme ne peut plus lire se dit telle quelle, sans montrer la clé.
      variete: culture.variete ? (culture.variete.nom ?? culture.variete.id) : culture.varieteId ? 'Variété indisponible' : null,
      plancheNom: culture.planche?.nom || null,
      surface: round2(surface),
      production: auGramme(production),
      productionParUnite,
      revenus: round2(revenus),
      quantiteVendue: auGramme(ventesUniteCourante?.quantite ?? 0),
      ventesParUnite: ventes,
      coutSemences: round2(coutSemences),
      semencesAPreciser: semis?.aPreciser ?? null,
      coutIntrants: round2(coutIntrants),
      coutFertilisation: round2(coutFertilisation),
      coutMainOeuvre: round2(coutMainOeuvre),
      coutTotal: round2(coutTotal),
      margeBrute: round2(margeBrute),
      margePercent: tauxMarge(revenus, margeBrute),
      unite: uniteCulture,
      // Récoltée au kilo et à la pièce, elle n'a pas un coût du kilo : tout son coût y tomberait.
      coutUnitaire: culture.recoltes.some((r) => !estUniteCourante(r) && r.quantite > 0) ? null : round2(production > 0 ? coutTotal / production : 0),
      prixMoyenUnitaire: ventesUniteCourante?.prixMoyen ?? null,
      heuresTravaillees: Math.round(dureeMinutes / 60 * 10) / 10,
      minutesTravaillees: dureeMinutes,
      rendement: round2(surface > 0 ? production / surface : 0),
    })
  }

  // ============================================================
  // 2. VERGER : Arbres + Récoltes arbres + Opérations + Bois
  // ============================================================
  const [recoltesArbres, opsArbres] = await Promise.all([
    prisma.recolteArbre.findMany({
      where: { userId, date: dateRange },
      include: { arbre: { select: { nom: true, espece: true, especeId: true } } },
    }),
    prisma.operationArbre.findMany({
      where: { userId, fait: true, date: dateRange },
      include: { arbre: { select: { nom: true, espece: true, especeId: true } } },
    }),
  ])

  // Agrégation verger par espece d'arbre
  const vergerProduction = recoltesArbres.reduce((sum, r) => sum + r.quantite, 0)
  const vergerCouts = arrondir(somme(lignesAuCentime(opsArbres, 'cout'), (o) => o.cout || 0) + achats('verger'))
  const vergerHeures = (minutesVerger(opsArbres) + minutesPersonnes(intSansCulture.filter((i) => i.auVerger))) / 60

  // ============================================================
  // 3. ELEVAGE : Coûts alimentation + Soins + Achats
  // ============================================================
  const [consoAliments, soins] = await Promise.all([
    prisma.consommationAliment.findMany({
      where: { userId, date: dateRange },
      include: {
        aliment: { select: { prix: true, userStocks: { where: { userId }, select: { prix: true, coutUnitaire: true }, take: 1 } } },
      },
    }),
    prisma.soinAnimal.findMany({ where: { userId, date: dateRange, fait: true } }),
  ])
  // Au prix du jour de la saisie, comme Économie de l'élevage.
  const montantsFiges = await chargerMontantsFigesConsommations(prisma, userId, consoAliments.map((c) => c.id))
  const achatsAliments = achats('elevage', COMPTE_ALIMENTS), achatsSoins = achats('elevage', COMPTE_SOINS)
  const elevageCoutAlim = arrondir(sansAchat(COMPTE_ALIMENTS) ? somme(consoAliments, (c) => arrondiEuros(coutConsommation(c, montantsFiges))) : achatsAliments)
  const elevageCoutSoins = arrondir(sansAchat(COMPTE_SOINS) ? somme(lignesAuCentime(soins, 'cout'), (s) => s.cout || 0) : achatsSoins)
  const elevageCoutAutre = arrondir(achats('elevage') - achatsAliments - achatsSoins)
  const elevageCoutsTotal = arrondir(elevageCoutAlim + elevageCoutSoins + elevageCoutAutre)

  // ============================================================
  // 4. CE QUI N'A PAS DE CULTURE : maraîchage, puis frais généraux
  // ============================================================
  const sansCulture = cumulInterventions(intSansCulture.filter((i) => !i.auVerger))
  const epanduSansCulture = achatsEngrais > 0 ? 0 : somme(fertilisationsSansCulture, (f) => arrondiEuros(valeurFertilisation(f) ?? 0))
  // Les engrais portés par les cultures quittent d'abord les achats du maraîchage.
  const engraisDuPotager = Math.min(engraisAffectes, achats('potager', COMPTE_ENGRAIS))
  const coutMaraichage = arrondir(achats('potager') - engraisDuPotager + sansCulture.intrants + sansCulture.travail + epanduSansCulture)
  const engraisDesGeneraux = arrondir(engraisAffectes - engraisDuPotager)
  const coutsGeneraux = arrondir(achats('autre') - engraisDesGeneraux)

  // ============================================================
  // DÉTAIL : chaque coût d'atelier jusqu'à sa pièce. La somme des lignes est ce coût.
  // ============================================================
  const pieces = (liste: ChargeAtelier[]): LigneCoutAtelier[] => liste.map((c) => ({ type: c.nature === COMPTE_USURE ? 'bien' : 'depense', id: c.id, date: c.date, libelle: c.description, montant: c.montant, ...(c.piece && { piece: c.piece }), ...(c.total !== undefined && { total: c.total }) }))
  const valeur = (libelle: string, montant: number): LigneCoutAtelier[] => (arrondir(montant) !== 0 ? [{ type: 'valeur', id: null, date: null, libelle, montant: arrondir(montant) }] : [])
  const detail: Record<ModuleCompta, LigneCoutAtelier[]> = {
    potager: [
      ...pieces(charges.potager), ...pieces(achatsSemences),
      ...interventions.filter((i) => !i.auVerger).flatMap((i) => depensesIntervention(i).map((d): LigneCoutAtelier => ({ type: 'intervention', id: i.id, date: jourCivilStocke(i.date), libelle: [libelleTypeIntervention(i.type), d.sourceType === 'intervention_travail' && 'travail', i.description].filter(Boolean).join(', '), montant: d.montant }))),
      ...valeur('Engrais épandus, achetés sans atelier', engraisDesGeneraux),
      ...(achatsEngrais > 0 ? [] : valeur('Engrais épandus, sans achat noté', somme(fertilisations, (f) => arrondiEuros(valeurFertilisation(f) ?? 0)))),
      ...(totalSemences > 0 ? [] : valeur('Semences, au prix des variétés', somme(cultureCosts, (c) => c.coutSemences))),
    ],
    verger: [
      ...pieces(charges.verger),
      ...lignesAuCentime(opsArbres, 'cout').filter((o) => o.cout).map((o): LigneCoutAtelier => ({ type: 'operation', id: o.id, date: jourCivilStocke(o.date), libelle: [o.type, o.description].filter(Boolean).join(', '), montant: o.cout! })),
    ],
    elevage: [
      ...pieces(charges.elevage),
      ...(sansAchat(COMPTE_ALIMENTS) ? valeur('Aliments consommés, sans achat noté', elevageCoutAlim) : []),
      ...(sansAchat(COMPTE_SOINS) ? valeur('Soins, sans achat noté', elevageCoutSoins) : []),
    ],
    autre: [...pieces(charges.autre), ...valeur('Engrais épandus, comptés au maraîchage', -engraisDesGeneraux)],
  }

  // ============================================================
  // AGGREGATION PAR ESPECE (potager)
  // ============================================================
  const especeMap = new Map<string, CultureCost[]>()
  for (const cost of cultureCosts) {
    const list = especeMap.get(cost.especeId) || []
    list.push(cost)
    especeMap.set(cost.especeId, list)
  }

  const parEspece: EspeceAgg[] = []
  for (const [especeId, costs] of especeMap) {
    const surface = costs.reduce((s, c) => s + c.surface, 0)
    const production = costs.reduce((s, c) => s + c.production, 0)
    const revenus = costs.reduce((s, c) => s + c.revenus, 0)
    const ventes = ventesParUnite(costs.flatMap((c) => c.ventesParUnite))
    const ventesUniteCourante = ventes.find((v) => v.unite === costs[0].unite)
    const coutSemences = costs.reduce((s, c) => s + c.coutSemences, 0)
    const coutIntrants = costs.reduce((s, c) => s + c.coutIntrants, 0)
    const coutFertilisation = costs.reduce((s, c) => s + c.coutFertilisation, 0)
    const coutMainOeuvre = costs.reduce((s, c) => s + c.coutMainOeuvre, 0)
    const coutTotal = coutSemences + coutIntrants + coutFertilisation + coutMainOeuvre
    const margeBrute = revenus - coutTotal
    const minutesTravaillees = costs.reduce((s, c) => s + c.minutesTravaillees, 0)

    parEspece.push({
      especeId,
      // Nom lisible partagé par toutes les cultures de cette espèce (garde
      // especeId comme clé de groupement/tri/URL).
      especeNom: costs[0]?.especeNom ?? especeId,
      nbCultures: costs.length,
      surface: round2(surface),
      production: auGramme(production),
      productionParUnite: fusionnerQuantites(...costs.map((c) => c.productionParUnite)),
      revenus: round2(revenus),
      quantiteVendue: auGramme(ventesUniteCourante?.quantite ?? 0),
      ventesParUnite: ventes,
      coutSemences: round2(coutSemences),
      coutIntrants: round2(coutIntrants),
      coutFertilisation: round2(coutFertilisation),
      coutMainOeuvre: round2(coutMainOeuvre),
      coutTotal: round2(coutTotal),
      margeBrute: round2(margeBrute),
      margePercent: tauxMarge(revenus, margeBrute),
      // Toutes les cultures d'une espèce partagent son unité.
      unite: costs[0]?.unite ?? 'kg',
      coutUnitaire: costs.some((c) => c.coutUnitaire === null) ? null : round2(production > 0 ? coutTotal / production : 0),
      prixMoyenUnitaire: ventesUniteCourante?.prixMoyen ?? null,
      heuresTravaillees: Math.round(minutesTravaillees / 60 * 10) / 10,
      minutesTravaillees,
      rendement: round2(surface > 0 ? production / surface : 0),
    })
  }

  parEspece.sort((a, b) => b.revenus - a.revenus)

  // ============================================================
  // TOTAUX GLOBAUX (tous modules)
  // ============================================================

  const potagerRevenusRecoltes = parEspece.reduce((s, e) => s + e.revenus, 0)
  const coutsDesEspeces = parEspece.reduce((s, e) => s + e.coutTotal, 0)
  const potagerCouts = coutsDesEspeces + coutMaraichage
  const potagerMinutes = parEspece.reduce((s, e) => s + e.minutesTravaillees, 0) + sansCulture.minutes

  // Coûts : la formule reste locale (cf. consigne PROMPT 04 — les coûts de
  // production agrègent Interventions, Stocks, fertilisations, etc. au
  // niveau culture, et ce calcul fin reste utile). Le total est la somme des
  // postes que l'écran dessine, rien de plus (FB-4JHEVT).
  const coutsParPoste: CoutsParPoste = {
    coutSemences: round2(somme(parEspece, (e) => e.coutSemences)),
    coutIntrants: round2(somme(parEspece, (e) => e.coutIntrants)),
    coutFertilisation: round2(somme(parEspece, (e) => e.coutFertilisation)),
    coutMainOeuvre: round2(somme(parEspece, (e) => e.coutMainOeuvre)),
    coutMaraichage,
    coutVerger: vergerCouts,
    coutElevage: elevageCoutsTotal,
    coutsGeneraux,
  }
  const totalCouts = round2(somme(POSTES_COUT, (p) => coutsParPoste[p.cle]))

  // Revenus : on s'aligne sur la source unique de vérité (getKpiCompta).
  // Le revenu par culture/espèce rattache les ventes directes et les factures
  // aux lots concernés, mais le TOTAL exposé en haut de la
  // réponse est celui de la SSOT, identique sur tous les autres écrans.
  // Même ventilation que le CA : ventes natives, BL facturés et avoirs,
  // à leur date comptable, sans compter deux fois la sortie physique. Les
  // trois ateliers la lisent, l'élevage compris (FB-LW35SX).
  const vergerRevenus = kpiCompta.revenusParModuleYtd.parModule.verger
  const elevageRevenus = kpiCompta.revenusParModuleYtd.parModule.elevage
  const totalRevenus = kpiCompta.revenusYtd
  const revenusPotagerComptables = kpiCompta.revenusParModuleYtd.parModule.potager

  const totalMarge = totalRevenus - totalCouts

  // QA cmsno0ixf / cmsnogwaz — la ligne TOTAL du tableau « Rentabilité par
  // espèce » reprenait les KPI ferme (SSOT) sans que rien à l'écran
  // n'explique l'écart avec la somme des lignes. On expose le sous-total
  // des espèces affichées pour que l'écran présente la pyramide
  // vérifiable : Σ espèces + non affecté = TOTAL ferme.
  const especesRevenus = potagerRevenusRecoltes
  const especesCouts = coutsDesEspeces
  const especesMarge = especesRevenus - especesCouts
  const productionEspecesParUnite = arrondirQuantitesPesees(fusionnerQuantites(...parEspece.map((e) => e.productionParUnite)))
  const totauxEspeces = {
    revenus: round2(especesRevenus),
    coutTotal: round2(especesCouts),
    margeBrute: round2(especesMarge),
    margePercent: tauxMarge(especesRevenus, especesMarge),
    // Part en kilos, et ventilation complète : sommer les productions de toutes
    // les espèces mêlerait les tiges aux kilos (2026-08-20).
    production: partKg(productionEspecesParUnite),
    productionParUnite: productionEspecesParUnite,
    surface: round2(parEspece.reduce((s, e) => s + e.surface, 0)),
    heuresTravaillees: Math.round(parEspece.reduce((s, e) => s + e.minutesTravaillees, 0) / 60 * 10) / 10,
    nbEspeces: parEspece.length,
    nbCultures: cultureCosts.length,
  }

  // QA cmvge3bqj (2026-10-20) — le total ferme additionnait les productions de
  // toutes les espèces et du verger : 60 tiges de dahlia comptaient 60 kg
  // (14 241,5 « kg » pour 14 181,49 kg et 60 tiges). Même ventilation que la
  // carte Maraîchage : les masses ensemble, les autres unités à part. Le verger
  // se pèse (`RecolteArbre.quantite` en kg).
  const productionFermeParUnite = productionTotaleParUnite(productionEspecesParUnite, vergerProduction)

  // Avant partage, chaque pièce pèse entière sur l'atelier choisi à sa saisie.
  const partage = (atelier: ModuleCompta) => {
    const recu = somme(chargesPartagees.flatMap((c) => c.parts), (p) => (p.atelier === atelier ? p.montant : 0))
    const entier = somme(chargesPartagees, (c) => (c.atelier === atelier ? c.montant : 0))
    return round2(recu - entier)
  }
  // Le temps sans salaire n'est pas une charge : il se valorise à part, au prix que l'éleveur ou le maraîcher lui donne.
  const minutesPayees = (liste: typeof interventions) => minutesPersonnes(liste.filter((i) => (i.coutMainOeuvre ?? 0) > 0))
  const heure = (minutes: number) => Math.round(minutes / 6) / 10
  const { tauxHoraireFamilial } = await prisma.exploitation.findUnique({ where: { userId }, select: { tauxHoraireFamilial: true } }) ?? { tauxHoraireFamilial: null }
  const analyse = (atelier: ModuleCompta, revenus: number, couts: number, minutes: number, payees: number) => {
    const marge = revenus - couts, heures = minutes / 60, propres = Math.max(0, minutes - payees) / 60, effet = partage(atelier)
    return {
      margeAvantPartage: round2(marge + effet), chargesPartagees: effet,
      margeParHeure: heures > 0 ? round2(marge / heures) : null,
      heuresPayees: heure(payees), heuresSansSalaire: heure(minutes - payees),
      tempsValorise: tauxHoraireFamilial ? round2(propres * tauxHoraireFamilial) : null,
      margeApresTemps: tauxHoraireFamilial ? round2(marge - propres * tauxHoraireFamilial) : null,
    }
  }
  // Une opération qui a un coût sans produit est un travail payé : l'élagueur, pas la famille.
  const payeesAuVerger = minutesPayees(interventions.filter((i) => i.auVerger)) + minutesVerger(opsArbres.filter((o) => (o.cout ?? 0) > 0 && !o.produit)), payeesAuPotager = minutesPayees(interventions.filter((i) => !i.auVerger))

  return {
    detail,
    chargesPartagees,
    tauxHoraireFamilial,
    parEspece,
    parCulture: cultureCosts,
    totauxEspeces,
    // Résumé par module
    parModule: {
      potager: {
        revenus: round2(revenusPotagerComptables),
        couts: round2(potagerCouts),
        marge: round2(revenusPotagerComptables - potagerCouts),
        production: partKg(productionEspecesParUnite),
        productionParUnite: productionEspecesParUnite,
        heures: Math.round(potagerMinutes / 60 * 10) / 10,
        ...analyse('potager', revenusPotagerComptables, potagerCouts, potagerMinutes, payeesAuPotager),
      },
      verger: {
        revenus: round2(vergerRevenus),
        couts: round2(vergerCouts),
        marge: round2(vergerRevenus - vergerCouts),
        production: auGramme(vergerProduction),
        heures: Math.round(vergerHeures * 10) / 10,
        ...analyse('verger', vergerRevenus, vergerCouts, vergerHeures * 60, payeesAuVerger),
      },
      elevage: {
        revenus: round2(elevageRevenus),
        couts: round2(elevageCoutsTotal),
        marge: round2(elevageRevenus - elevageCoutsTotal),
        detailCouts: {
          alimentation: elevageCoutAlim,
          soins: elevageCoutSoins,
          autres: elevageCoutAutre,
        },
        ...analyse('elevage', elevageRevenus, elevageCoutsTotal, 0, 0),
      },
      // Avec les trois ateliers, cette part fait les totaux de la ferme : revenus compris.
      general: {
        revenus: round2(kpiCompta.revenusParModuleYtd.parModule.autre),
        couts: round2(coutsGeneraux),
        marge: round2(kpiCompta.revenusParModuleYtd.parModule.autre - coutsGeneraux),
        chargesPartagees: partage('autre'),
      },
    },
    totaux: {
      revenus: round2(totalRevenus),
      coutTotal: round2(totalCouts),
      // Dépenses du tableau de bord (cmsoez28o). Le coût total les compte toutes,
      // plus ce qui a été semé, épandu, mangé ou soigné sans achat enregistré.
      depensesComptables: round2(kpiCompta.depensesYtd),
      /** Achats de biens durables retirés du coût, et ce que ces biens y mettent à la place. */
      biens: { achats: round2(biens.achats), usure: round2(biens.usure), sorties: round2(biens.sorties) },
      ...coutsParPoste,
      coutAlimentation: elevageCoutAlim,
      coutSoins: elevageCoutSoins,
      margeBrute: round2(totalMarge),
      margePercent: tauxMarge(totalRevenus, totalMarge),
      // Part en kilos seulement ; la ventilation complète est à côté.
      production: partKg(productionFermeParUnite),
      productionParUnite: productionFermeParUnite,
      // Ligne « Non affecté aux espèces » du tableau : la récolte du verger.
      productionHorsEspecesParUnite: productionTotaleParUnite({}, vergerProduction),
      surface: round2(parEspece.reduce((s, e) => s + e.surface, 0)),
      heuresTravaillees: Math.round((potagerMinutes / 60 + vergerHeures) * 10) / 10,
      nbEspeces: parEspece.length,
      nbCultures: cultureCosts.length,
    },
  }
}
