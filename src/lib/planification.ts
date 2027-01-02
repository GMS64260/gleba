/**
 * Bibliotheque de calcul pour la planification des cultures
 * Logique métier historique.
 */

import { chargerOccupantsPlanches, chargerRealisesParCulture, dateDuReste, resteARecolter, surfacePrevisionCulture, type OccupantPlanche } from '@/lib/recolte/prevision-culture'
import { vueProposition } from '@/lib/rotation/vue-proposition'
import prisma from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { differenceInCalendarISOWeeks, getISOWeek, getISOWeekYear, getISOWeeksInYear } from 'date-fns'
import { whereItpUtilisable } from './itp-acces'
import { masquerItinerairesPrives } from './rotations/itp-etapes'
import { estVisibleReferentiel, visibiliteReferentiel } from './referentiel-communaute'
import {
  chargerContexteEspeces,
  evaluerAssociations,
  includeDetailsEvaluation,
  whereAssociationsConcernant,
} from './associations-alertes'
import { assemblerAssociations, semainesRecolteEffectives, type CultureAutreSaison } from './associations-voisinage'
import { periodeOccupee } from './cultures/chevauchements-planche'
import { semainesDeRecolte } from './cultures/fenetre-recolte'
import { appliquerDecalageItp, decalageItpPourLecteur } from './calendrier-climat'
import { datesDepuisItp, semaineVersDate } from './cultures/dates-itp'
import { projectionRecolte, rendementProjetable, type UniteQuantite } from './recolte/projection'
import {
  ajouterQuantite,
  arrondirQuantites,
  fusionnerQuantites,
  partKg,
  type QuantiteParUnite,
} from './recolte/quantites'
import { chargerSurchargesRendement, rendementEffectif } from './recolte/rendement-effectif'
import { doseDeSemis, quantiteEntiereAvecMarge, type BesoinSemenceInput, type StatutSemence } from './semences/calcul'
import { stockSemencesEffectifG, type SourceStockSemences } from './semences/stock-effectif'
import { datesDeComptage, MESURES_STOCK, SELECT_COMPTAGES, type MesureStock } from './stocks/stock-variete'
import { zoneEffectiveUser } from './terroir'
import { etapeCycleRotation } from './rotation/etape-cycle'
import { evaluerOccupationPlanche } from './planche-validation'
import { lireVivaceEspeces, selectCulturesOccupation, vivaceACreer } from './planches/occupation'
import { debutOccupation, estVivaceEnPlace, finDeCycle, finRecolteDepuisItp, type CycleCulture } from './cultures/fenetre-recolte'
import { compteDesSupports, nbPlantsCulture } from './cultures/quantite-plants'
import { dateJourSeul, jourCivilStocke } from './jour-civil'
import { surfaceCultureM2 } from './culture-surface'
import { ensurePlaceholderVariete } from './varietes'
import { aIrriguerALaCreation } from './cultures/a-irriguer'
import { verrouillerOccupationExploitation } from '@/lib/cultures/occupation-modification'

export { etapeCycleRotation, EPOCH_ROTATION_SANS_ANCRAGE } from './rotation/etape-cycle'

/**
 * Bug #4 — Si la planche n'a pas d'îlot explicite, dériver depuis le préfixe
 * alpha du nom (A1 → A, B3 → B, Rang 01 → Rang). Évite que l'écran
 * "Par planches" affiche "-" sur l'intégralité des lignes pour les utilisateurs
 * qui n'ont pas formalisé leurs îlots.
 */
function deriveIlot(ilot: string | null, nom: string | null | undefined): string | null {
  if (ilot && ilot.trim().length > 0) return ilot
  if (!nom) return null
  const match = nom.match(/^[A-Za-zÀ-ÿ]+/)
  return match ? match[0] : null
}

// ============================================================
// TYPES
// ============================================================

export interface CulturePrevue {
  plancheId: string
  /**
   * Identifiant de la planche. `plancheId` porte son NOM (affichage, tri) : un
   * nom se réutilise, et la création d'un lot rattachait la culture à une
   * autre planche qui avait repris ce nom (équipe debug, D159).
   */
  plancheRef?: string | null
  plancheLongueur: number | null
  plancheLargeur: number | null
  plancheSurface: number | null
  /** Portion de longueur réellement allouée à la culture, si saisie. */
  cultureLongueur: number | null
  /**
   * Nombre de plants calculé et ENREGISTRÉ par la fiche culture (champ
   * `quantite`). C'est le chiffre que l'utilisateur a validé : les écrans
   * de besoins doivent le reprendre tel quel plutôt que de le recalculer
   * (QA cmsqm5f3f : Poireau 198 plants sur la fiche, 66 à l'écran Plants).
   */
  cultureQuantite: number | null
  /**
   * Date de récolte RÉELLEMENT stockée sur la culture, quand elle existe.
   *
   * `semaineRecolte` en est dérivée et perd de l'information : une semaine ISO
   * chevauche deux mois, si bien qu'une récolte du 2 juillet appartient à une
   * semaine dont le lundi tombe le 29 juin. Ventiler les kilos sur la semaine
   * plaçait donc cette récolte en juin sur Planification, quand le tableau de
   * bord et le Calendrier la lisent en juillet depuis la même date. La date
   * fait foi partout ailleurs : elle doit descendre jusqu'ici.
   *
   * Null pour les suggestions de rotation, qui n'ont pas de date par
   * construction — la semaine de l'ITP est alors la seule information
   * disponible.
   */
  cultureDateRecolte: Date | null
  /**
   * Mise en place enregistrée sur la planche : `semainePlantation` l'oublie hors de l'année affichée.
   * Le semis y compte quand l'itinéraire ne prévoit pas de plantation ; sinon il se fait en pépinière.
   */
  cultureDebut?: Date | null
  /** Vivace non terminée : elle garde sa planche après sa récolte. */
  cultureSansFin?: boolean
  /**
   * Fin de récolte enregistrée sur la culture (dérivée de l'itinéraire à la
   * création, ou prolongée à la main). Null pour une suggestion de rotation.
   */
  cultureFinRecolte: Date | null
  /**
   * Semaine ISO de la fin de récolte dans l'année affichée (dernière semaine
   * de l'année quand la récolte se prolonge au-delà). `semaineRecolte` est le
   * DÉBUT de la récolte : la planche reste occupée jusqu'à celle-ci.
   */
  semaineFinRecolte?: number | null
  ilot: string | null
  rotationId: string | null
  rotationAnnee: number // Annee dans le cycle (1, 2, 3...)
  /**
   * QA cmswy9fyr — deux planches sur la MÊME rotation et la même année peuvent
   * légitimement être à des étapes différentes : la phase est ancrée sur
   * `Planche.annee` (« l'année où cette planche est à l'étape 1 »), ce qui permet
   * d'étaler un même cycle sur plusieurs planches. Mais rien ne l'exposait, et
   * une planche SANS année d'ancrage retombe sur un epoch fixe, donc sur une
   * phase arbitraire. Les écrans peuvent désormais nommer l'ancrage et la
   * position dans le cycle — ou signaler qu'il n'y en a pas.
   */
  rotationNbAnnees: number | null
  rotationAncrage: number | null
  itpId: string | null
  especeId: string | null
  especeCouleur: string | null
  varieteId: string | null
  annee: number // Annee reelle
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  dureeCulture: number | null
  nbRangs: number | null
  espacement: number | null
  surface: number
  existante: boolean // Culture deja creee ?
  cultureId: number | null // ID si existante
  /**
   * Plantation rangée avant la semaine 1 de l'année affichée, et qui prend ses
   * plants dans le stock avant elle : voir `plantationServieAvant`. Semaine ISO
   * de cette plantation (« 2026-53 »), absente sinon.
   */
  planteeAvant?: string
  /** Étapes cochées faites : ce qui est semé ou planté ne se commande plus (QA-184, QA-185). */
  semisFait?: boolean
  plantationFaite?: boolean
  /** Étapes faites qui ont pris dans le stock compté (option `stockPreleve`). */
  prisAuStock?: { semis: MesureStock[]; plantation: MesureStock[] }
  /** Terminée, en récolte ou d'un autre millésime : lue pour ce qu'elle a pris au stock, jamais pour un besoin. */
  prelevementSeul?: boolean
}

/**
 * Étape de rotation prévue pour l'année mais non suivie : la planche porte déjà
 * des cultures d'autres espèces cette année-là.
 *
 * QA cmv2r2rl8 (2026-10-10) — la règle « R3/B » écarte ces étapes des listes et
 * des projections (proposer une culture à créer sur une planche déjà occupée
 * polluait l'inventaire réel), mais en silence : « Créer les cultures »
 * annonçait 31 prévues, 31 créées, 0 à créer alors que l'Oignon de l'étape 4/4
 * n'existait pas, comme si le Radis et le Zinnia de la planche l'avaient
 * remplacé. L'étape reste hors des listes et des besoins, mais elle est
 * désormais nommée, avec les espèces qui occupent la planche, et peut être
 * créée quand même.
 */
export interface EtapeRotationNonSuivie {
  /** Nom de la planche (même convention que `CulturePrevue.plancheId`). */
  plancheId: string
  /** Identifiant de la planche (voir `CulturePrevue.plancheRef`). */
  plancheRef?: string | null
  ilot: string | null
  rotationId: string | null
  rotationAnnee: number
  rotationNbAnnees: number
  annee: number
  itpId: string | null
  especeId: string | null
  especeCouleur: string | null
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  surface: number
  /** Espèces d'AUTRES étapes ou hors rotation, déjà sur la planche cette année. */
  especesPresentes: string[]
  /** Une autre culture de la même étape (succession) est déjà créée. */
  etapeEntamee: boolean
  /** L'itinéraire de l'étape, ou son espèce, n'est plus partagé : « Créer » le refuserait. */
  itineraireIndisponible: boolean
}

export interface RecoltePrevue {
  periode: string // "Janvier", "Fevrier"... ou "S1", "S2"...
  periodeNum: number // 1-12 pour mois, 1-52 pour semaines
  especes: {
    especeId: string
    especeCouleur: string | null
    /** PART EN KILOS. Vaut 0 pour une espèce comptée en tiges, pièces ou bottes. */
    quantite: number
    /** Ventilation complète, seule forme affichable (cf. recolte/quantites). */
    quantiteParUnite: QuantiteParUnite
    /** Pas de rendement au m² : la quantité est inconnue, pas nulle. */
    rendementInconnu: boolean
    surface: number // m2
  }[]
  /** Part en kilos du total de la période. */
  totalKg: number
  /** Ventilation complète du total de la période. */
  totalParUnite: QuantiteParUnite
  totalSurface: number
}

/** Unités possibles de `Espece.uniteDose` (cf. prisma/schema.prisma). */
export type UniteDoseSemence = 'g_m2' | 'pieces_m2' | 'graines_plant' | 'caieux_m2' | null

type QuantitesASemer = { grammes: number; graines: number | null; unites: number }
export interface ResteASemer {
  /** Nombre de cultures ni semées ni plantées : zéro, tout est en culture. */
  cultures: number
  avecMarge: QuantitesASemer
  sansMarge: QuantitesASemer
}

export interface BesoinSemence {
  especeId: string
  especeCouleur: string | null
  varieteId: string | null
  surfaceTotale: number
  nbPlants: number
  /** Mode de propagation décidé par l'espèce (cf. `Espece.modeSemis`). */
  mode: 'graine_directe' | 'plant_repique' | 'bulbe_caieu' | 'bouture'
  /** L'espèce n'en déclare pas : déduit de la plantation prévue ou non (`modeDeSemisRetenu`). */
  modeDeduit: boolean
  /** Besoin en grammes — 0 si `mode === 'bulbe_caieu'`. */
  grainesNecessaires: number
  /** Besoin en caieux/bulbes/plants entiers — 0 si mode graine_*. */
  besoinCaieux: number
  margeSecuritePct: number
  /** Stock actuel en grammes (modes graine). */
  stockActuel: number
  /** Origine du stock en grammes : mesuré, estimé depuis le nombre de graines… */
  stockSource: SourceStockSemences
  /** Nombre de graines en stock (indépendant du poids), null si non saisi. */
  stockNbGraines: number | null
  /** Message d'avertissement sur le stock (graines/g manquant), sinon null. */
  stockMessage: string | null
  /** Stock compté dans l'unité de `besoinCaieux` : plants, caïeux, ou graines d'un plant à repiquer. */
  stockUnites: number
  /** Plants de la variété déjà en stock : ils ne sont pas des graines à semer. */
  stockPlants: number
  /** Nombre de graines par gramme. Valeur de la variété, ou fallback par espèce
   *  si non saisie (cf. nbGrainesGEstime). */
  nbGrainesG: number | null
  /** true si nbGrainesG est une estimation (fallback espèce), pas la valeur saisie. */
  nbGrainesGEstime: boolean
  doseSemis: number | null
  /** Plusieurs conduites : dose moyenne pondérée par surface ou nombre de plants. */
  doseMoyenne?: boolean
  /**
   * Une partie des cultures du couple n'a pas de dose : le besoin ne compte que
   * les cultures dosées. Le statut reste `DONNEE_MANQUANTE` et `doseSemis` null.
   */
  besoinPartiel?: boolean
  /** Unité dans laquelle est exprimée la dose (cf. Espece.uniteDose). */
  uniteDose: 'g_m2' | 'pieces_m2' | 'graines_plant' | 'caieux_m2' | null
  /** Taux de germination réaliste (mémo pour tooltip marge). */
  tauxGerminationPct: number | null
  /** Manque à commander (en grammes pour modes graine). */
  aCommander: number
  /** Manque à commander (en unités pour mode bulbe_caieu). */
  caieuxACommander: number
  /**
   * Les mêmes sans la marge de sécurité, et le statut qui va avec : l'écran les
   * lit quand le réglage « Marge sécurité » est désactivé (équipe debug, D107).
   */
  besoinCaieuxSansMarge: number
  caieuxACommanderSansMarge: number
  grainesNecessairesSansMarge: number
  aCommanderSansMarge: number
  /** Nombre de graines des plants à repiquer (`calculerBesoin`), null si le besoin ne se compte pas en graines. */
  besoinGraines: number | null
  grainesACommander: number | null
  besoinGrainesSansMarge: number | null
  grainesACommanderSansMarge: number | null
  statutSansMarge: BesoinSemence['statut']
  /**
   * Ce qui reste à semer (à planter, pour un bulbe) quand une partie des cultures
   * l'est déjà : les champs ci-dessus disent le besoin de la saison, et seul ce
   * reste se compare au stock. Absent tant que rien n'est fait (QA-185).
   */
  reste?: ResteASemer
  /** Part du stock que les semis faits depuis son comptage ont déjà prise, récoltés compris. */
  stockDejaSeme?: { avecMarge: QuantitesASemer; sansMarge: QuantitesASemer }
  /**
   * Statut métier : OK / LOW / MISSING / IGNORE / DONNEE_MANQUANTE
   * (QA cmswxo3ri — culture planifiée dont le référentiel ne permet aucun calcul).
   */
  statut: StatutSemence
  /** Date de la dernière mise à jour du stock pour la variété (null si absent). */
  stockDateMaj: string | null
}

export interface BesoinPlant {
  especeId: string
  /** Mode de semis absent du référentiel : compté ici parce qu'une plantation est prévue. */
  modeDeduit: boolean
  especeCouleur: string | null
  varieteId: string | null
  nbPlants: number
  semainePlantation: number | null
  stockActuel: number
  /** Première ligne de la variété : plants du stock déjà pris par des plantations d'avant la semaine 1. */
  stockPrisAvant?: number
  /** Part de `nbPlants` déjà en place : elle ne se commande plus (QA-184). */
  dejaPlantes?: number
  /** Part de `stockActuel` plantée depuis le comptage du stock, par elle ou par une culture sans ligne. */
  stockPlante?: number
  /** Ce qui reste à planter n'a ni quantité ni dimensions : le besoin est inconnu, pas couvert. */
  aPreciser: boolean
  aCommander: number
  cultures: {
    plancheId: string
    plancheRef?: string | null
    surface: number
    nbPlants: number
  }[]
}

export interface AssociationCulture {
  plancheId: string
  /** Identifiant de la planche (voir `CulturePrevue.plancheRef`). */
  plancheRef?: string | null
  ilot: string | null
  cultureEspeceId: string | null
  /** Nom de l'espèce : l'identifiant d'une espèce personnelle est technique. */
  cultureEspeceNom?: string | null
  cultureSemaine: number | null
  planchesVoisines: string[]
  /** Identifiant de chaque planche voisine, par nom. */
  refsVoisines?: Record<string, string>
  culturesVoisines: {
    plancheId: string
    especeId: string | null
    especeNom?: string | null
    /** Autre culture de la MÊME planche, en place en même temps. */
    memePlanche?: boolean
    /** Renseignée pour une culture d'une autre saison encore en place. */
    saison?: number | null
    // Bug #6 — Évaluation de l'association culture⟷voisin pour signaler
    // les paires bénéfiques/néfastes (la promesse du bandeau d'info).
    eval: "favorable" | "defavorable" | "neutre"
    evalMessage: string | null
  }[]
  // Synthèse au niveau de la planche pour pouvoir trier / colorer la ligne.
  scoreAssociation: "favorable" | "defavorable" | "mixte" | "neutre"
}

// ============================================================
// FONCTIONS UTILITAIRES
// ============================================================


/**
 * Calcule le nombre de plants pour une planche/ITP donne. Même règle que la
 * création d'une culture et ses écrans (`nbPlantsCulture`, ticket cmvnpkkhp) :
 * Plants recalcule ce que la fiche aurait dû enregistrer.
 */
function calculerNbPlants(
  longueur: number | null,
  _largeur: number | null,
  nbRangs: number | null,
  espacement: number | null
): number {
  return nbPlantsCulture(longueur, nbRangs, espacement) ?? 0
}

/**
 * Convertit une date en numero de semaine ISO (1-53) — sert de fallback
 * quand Culture.semaineRecolte n'est pas fourni par un ITP rattache.
 */
function dateVersSemaine(d: Date, anneeAttendue?: number): number | null {
  // Bug (testeur) : une récolte en janvier 2027 (carotte conservation) ne doit pas
  // apparaître en semaine 2 du calendrier 2026. Si la date n'est pas dans l'année
  // affichée, on retourne null (la culture sera exclue de cette vue annuelle).
  const midi = midiDuJourCivil(d)
  if (!midi) return null
  if (anneeAttendue != null && getISOWeekYear(midi) !== anneeAttendue) return null
  return getISOWeek(midi)
}

/**
 * Semaine ISO d'une fin de récolte, bornée à l'année affichée : une récolte
 * qui se prolonge l'année suivante occupe la planche jusqu'à la dernière
 * semaine ; une fin antérieure à l'année ne dit rien de celle-ci.
 */
function semaineFinRecolteDans(fin: Date | null, annee: number): number | null {
  const midi = fin ? midiDuJourCivil(fin) : null
  if (!midi) return null
  const anneeIso = getISOWeekYear(midi)
  if (anneeIso < annee) return null
  if (anneeIso > annee) return getISOWeeksInYear(new Date(annee, 6, 1))
  return getISOWeek(midi)
}

/**
 * QA-134 : semaine ISO (« 2026-53 ») d'une plantation rangée avant la semaine 1
 * de l'année affichée et servie avant elle par le même stock de plants ;
 * `undefined` sinon.
 *
 * Le dimanche 3 janvier 2027 est en semaine 53 de 2026 : la vue 2026 lui donnait
 * ses plants, et la vue 2027 redistribuait tout le stock aux suivantes. Une
 * culture du millésime, plantée dans ces premiers jours de l'année, compte
 * comme si elle tombait le lundi. Toute autre ne compte que si elle reste à
 * planter : une plantation passée a déjà pris ses plants.
 */
function plantationServieAvant(
  culture: { annee: number | null; datePlantation: Date | null; plantationFaite: boolean },
  annee: number,
): string | undefined {
  const midi = culture.datePlantation ? midiDuJourCivil(culture.datePlantation) : null
  if (!midi || getISOWeekYear(midi) >= annee) return undefined
  const jour = jourCivilStocke(culture.datePlantation)!
  const jonction = culture.annee === annee && jour.startsWith(`${annee}-`)
  if (!jonction && (culture.plantationFaite || jour < jourCivilParis())) return undefined
  return `${getISOWeekYear(midi)}-${String(getISOWeek(midi)).padStart(2, '0')}`
}

/** Jour civil du moment à Paris, AAAA-MM-JJ. */
const jourCivilParis = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })

/**
 * Une étape faite a-t-elle pris dans le stock affiché ? Aucune étape ne le décompte :
 * il est celui du dernier comptage. Compté avant l'étape, il contient encore ses plants
 * ou ses graines, et les redonner à la suivante ferait commander trop peu. Compté le
 * même jour ou après, il est ce qui reste (QA-184). Jamais daté : compté avant.
 *
 * `noteeLe` : dernière écriture de la fiche, donc au plus tôt le jour où la case a été
 * cochée. Une étape cochée en avance sur sa date, ou sans date, est faite ce jour-là.
 */
function prisSurLeStock(etape: Date | null, noteeLe: Date, comptage: Date | null): boolean {
  const compteLe = jourCivilStocke(comptage)
  if (!compteLe) return true
  const note = jourCivilStocke(noteeLe)!, prevue = jourCivilStocke(etape) ?? note
  return (prevue < note ? prevue : note) > compteLe
}

/**
 * Midi local du jour civil d'une date stockée (règle `jourCivilStocke`).
 *
 * Revue du 2026-11-11 — l'ancien « instant + 12 h » ne valait que pour les
 * dates sans heure : une étape cochée « faite » un dimanche à 15 h porte
 * l'instant du clic, et + 12 h la poussait au lundi, donc dans la semaine
 * suivante (et dans l'année ISO suivante un 3 janvier).
 */
function midiDuJourCivil(d: Date): Date | null {
  const jour = jourCivilStocke(d)
  if (!jour) return null
  const [a, m, j] = jour.split('-').map(Number)
  return new Date(a, m - 1, j, 12)
}

/**
 * Mois (1-12) d'une semaine ISO, borné à l'année affichée : le lundi de la
 * semaine 1 tombe souvent en décembre de l'année précédente (29/12/2025 pour
 * 2026), et celui d'une semaine 53 peut déborder sur janvier. Sans borne, une
 * suggestion « récolte S01 » se rangeait en décembre de l'année affichée,
 * onze mois trop tard.
 */
function moisDeSemaineDansAnnee(annee: number, semaine: number): number {
  const lundi = semaineVersDate(annee, semaine)
  if (lundi.getFullYear() < annee) return 1
  if (lundi.getFullYear() > annee) return 12
  return lundi.getMonth() + 1
}

const MOIS_NOMS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
]

/**
 * Bug #1 (testeur) — Cohérence temporelle semis ≤ plantation ≤ récolte.
 *
 * Cas réel : Pomme de terre B3 (mode bulbe/tubercule) sans date de semis
 * saisie mais avec une date de plantation réelle (S15). Le calcul mélangeait
 * la semaine de semis THÉORIQUE de l'ITP (S16) avec la plantation RÉELLE
 * (S15) → « plantation avant semis ». Les tubercules/bulbes/semis directs
 * n'ont d'ailleurs pas d'étape de semis en pépinière distincte.
 *
 * Règle : la donnée RÉELLE (saisie) prime toujours. Si une semaine provient
 * d'un fallback ITP et casse l'ordre chronologique vis-à-vis d'une donnée
 * réelle, on la supprime (null) plutôt que d'afficher une incohérence.
 */
function coherenceSemaines(input: {
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  semisReel: boolean
  plantationReelle: boolean
  recolteReelle: boolean
}): { semaineSemis: number | null; semainePlantation: number | null; semaineRecolte: number | null } {
  let { semaineSemis, semainePlantation, semaineRecolte } = input

  // Semis théorique (ITP) postérieur à une plantation réelle → on l'écarte.
  if (
    semaineSemis != null &&
    semainePlantation != null &&
    semaineSemis > semainePlantation
  ) {
    if (!input.semisReel && input.plantationReelle) {
      semaineSemis = null
    } else if (input.semisReel && !input.plantationReelle) {
      // Plantation théorique antérieure au semis réel → on l'écarte.
      semainePlantation = null
    }
  }

  // Plantation théorique postérieure à une récolte réelle → on l'écarte.
  if (
    semainePlantation != null &&
    semaineRecolte != null &&
    semainePlantation > semaineRecolte
  ) {
    if (!input.plantationReelle && input.recolteReelle) {
      semainePlantation = null
    } else if (input.plantationReelle && !input.recolteReelle) {
      semaineRecolte = null
    }
  }

  // Semis théorique postérieur à une récolte réelle (sans plantation) → écarté.
  if (
    semaineSemis != null &&
    semaineRecolte != null &&
    semaineSemis > semaineRecolte &&
    !input.semisReel &&
    input.recolteReelle
  ) {
    semaineSemis = null
  }

  return { semaineSemis, semainePlantation, semaineRecolte }
}

// ============================================================
// FONCTIONS PRINCIPALES
// ============================================================

type OptionsCulturesPrevues = {
  especeId?: string
  ilot?: string
  plancheId?: string
  /**
   * Les écrans d'inventaire et leurs compteurs doivent conserver toutes les
   * cultures réellement créées, y compris celles déjà récoltées/terminées.
   * Les calculs de besoins et de récoltes restantes gardent le filtre
   * historique quand cette option est absente.
   */
  includeAllCultures?: boolean
  /**
   * QA cmsbterw9 — une culture « en récolte » (recolteFaite=true mais non
   * terminée) occupe encore physiquement la planche : les associations
   * doivent la voir comme voisine. Les cultures terminées restent exclues.
   */
  inclureEnRecolte?: boolean
  /**
   * Ajoute les cultures des années ANTÉRIEURES dont la plantation ou la récolte
   * tombe dans l'année demandée (ail planté en octobre et récolté en juin,
   * carotte de conservation, arbre récolté trois ans après sa plantation). Rangées dans leur année de début, elles
   * n'apparaissaient dans « Récoltes prévues » et « Plants » d'aucune année :
   * exclues de la leur par la date, absentes de la suivante par l'année. Seules
   * leurs dates réelles sont lues, jamais les semaines de l'itinéraire.
   */
  inclureReportees?: boolean
  /**
   * Ajoute les cultures d'avant l'année demandée qui restent à planter : elles
   * prennent leurs plants dans le même stock (QA-134). Aucune semaine de l'année
   * ne les porte, seul `planteeAvant` les signale.
   */
  inclurePlantationsAVenir?: boolean
  /**
   * Dit de chaque étape faite si elle a pris dans le stock compté (`prisAuStock`), et
   * ajoute en fin de liste les cultures qui l'ont fait sans plus y figurer : leurs plants
   * et leurs graines reviendraient sinon au stock dès leur première récolte.
   */
  stockPreleve?: boolean
  /** Les suggestions de rotation seulement, sans lire les cultures créées. */
  suggestionsSeules?: boolean
}

/**
 * Recupere les cultures prevues pour une annee donnee
 * Basee sur les rotations assignees aux planches
 */
export async function getCulturesPrevues(
  userId: string,
  annee: number,
  options?: OptionsCulturesPrevues
): Promise<CulturePrevue[]> {
  return (await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, options)).cultures
}

/**
 * Même calcul que `getCulturesPrevues`, avec en plus les étapes de rotation de
 * l'année que la planche ne suit pas (voir `EtapeRotationNonSuivie`).
 */
export async function getCulturesPrevuesEtEtapesNonSuivies(
  userId: string,
  annee: number,
  options?: OptionsCulturesPrevues
): Promise<{
  cultures: CulturePrevue[]
  etapesNonSuivies: EtapeRotationNonSuivie[]
  /** Cycle daté de chaque suggestion : celui qu'aura la culture une fois créée. */
  cyclesSuggeres: Map<CulturePrevue, CycleCulture>
}> {
  const userZone = await zoneEffectiveUser(prisma, userId)

  // Mode 1: Cultures basées sur rotations
  const planches = await prisma.planche.findMany({
    where: {
      userId,
      rotationId: { not: null },
      ...(options?.ilot && { ilot: options.ilot }),
      ...(options?.plancheId && { nom: options.plancheId }),
    },
    include: {
      rotation: {
        include: {
          details: {
            include: {
              itp: {
                include: {
                  espece: true,
                },
              },
            },
            orderBy: { annee: 'asc' },
          },
        },
      },
      cultures: {
        where: { annee, userId },
        select: {
          especeId: true,
          espece: { select: { nom: true } },
          itpId: true,
        },
      },
    },
  })

  const culturesPrevues: CulturePrevue[] = []
  const etapesNonSuivies: EtapeRotationNonSuivie[] = []
  const cyclesSuggeres = new Map<CulturePrevue, CycleCulture>()
  /** Position dans le cycle de rotation, par planche (cf. QA cmswy9fyr). */
  const phaseParPlanche = new Map<
    string,
    { etape: number; nbAnnees: number; ancrage: number | null }
  >()

  for (const planche of planches) {
    if (!planche.rotation || planche.rotation.details.length === 0) continue
    const etapes = masquerItinerairesPrives(planche.rotation.details, userId)

    const nbAnneesCycle = planche.rotation.nbAnnees || planche.rotation.details.length

    // Étape courante du cycle, ancrée sur planche.annee (année où la rotation
    // est à l'étape 1). Auparavant anneeBase = annee - 10 était relatif à
    // l'année demandée, donc l'équation de correspondance était constante et
    // la même étape ressortait chaque année (audit 2026-07, #26). Repli sur un
    // epoch fixe si planche.annee absent : la phase est alors arbitraire mais
    // progresse correctement d'une année sur l'autre.
    const etapeCourante = etapeCycleRotation(annee, planche.annee, nbAnneesCycle)
    // QA cmswy9fyr — la phase doit aussi être lisible sur les planches DÉJÀ
    // cultivées : elles passent par le mode 2 ci-dessous, qui ne connaît pas le
    // cycle. Sans ça, comparer une planche neuve à une planche en culture sur la
    // même rotation était impossible — c'est exactement ce qui a été signalé.
    phaseParPlanche.set(planche.id, {
      etape: etapeCourante,
      nbAnnees: nbAnneesCycle,
      ancrage: planche.annee ?? null,
    })

    // Espèces prévues par l'étape courante (plusieurs ITP = successions).
    const especesEtape = new Set(
      planche.rotation.details
        .filter((d) => d.annee === etapeCourante && d.itp?.especeId)
        .map((d) => d.itp!.especeId as string)
    )

    for (const [i, detail] of etapes.entries()) {
      if (detail.annee !== etapeCourante) continue

      // Filtrer par espece si demande
      if (options?.especeId && detail.itp?.especeId !== options.especeId) {
        continue
      }

      // Revue du 2026-12-19 : une étape honorée par une culture de l'année
      // (même itinéraire, ou même espèce sous un autre itinéraire) ne produit
      // plus de ligne ici. La culture, pas l'étape, dit ce qui est cultivé :
      // sa ligne vient du mode 2, construite sur SES données (son itinéraire,
      // donc sa dose, sa durée et ses semaines ; ses dates, rangs, espacement
      // et quantité). Les semences d'une culture de radis créée avec un autre
      // itinéraire que celui de l'étape prenaient la dose de l'étape, et une
      // étape à deux itinéraires de l'espèce comptait la culture deux fois.
      // Récoltée ou terminée, elle honore aussi l'étape (pas de suggestion
      // fantôme) ; le mode 2 applique ses filtres d'inventaire.
      // L'espèce se compare avant le masque : une culture déjà créée honore aussi une étape indisponible.
      const especePrevue = planche.rotation.details[i].itp?.especeId
      if (planche.cultures.some((c) => c.itpId === detail.itpId || c.especeId === especePrevue)) continue

      const itineraireIndisponible = !!detail.itpId && (!detail.itp || (!!detail.itp.espece && !estVisibleReferentiel(detail.itp.espece, userId)))

      // Bug R3/B (testeur) : ne pas injecter de culture « fantôme » à créer
      // quand la planche est DÉJÀ occupée par des cultures réelles cette
      // année (la suggestion de rotation polluait l'inventaire réel).
      // Même chose pour un itinéraire que son auteur ne partage plus.
      if (itineraireIndisponible || planche.cultures.length > 0) {
        // QA cmv2r2rl8 — écartée des listes, mais pas en silence.
        const itp = itineraireIndisponible ? null : detail.itp
        const itpEtape = itp ? appliquerDecalageItp(itp, decalageItpPourLecteur(itp, userZone, userId)) : null
        const semainesEtape = coherenceSemaines({
          semaineSemis: itpEtape?.semaineSemis || null,
          semainePlantation: itpEtape?.semainePlantation || null,
          semaineRecolte: itpEtape?.semaineRecolte || null,
          semisReel: false,
          plantationReelle: false,
          recolteReelle: false,
        })
        etapesNonSuivies.push({
          plancheId: planche.nom,
          plancheRef: planche.id,
          ilot: deriveIlot(planche.ilot, planche.nom),
          rotationId: planche.rotationId,
          rotationAnnee: detail.annee,
          rotationNbAnnees: nbAnneesCycle,
          annee,
          itpId: itineraireIndisponible ? null : detail.itpId,
          especeId: itp?.especeId || null,
          especeCouleur: itp?.espece?.couleur || null,
          semaineSemis: semainesEtape.semaineSemis,
          semainePlantation: semainesEtape.semainePlantation,
          semaineRecolte: semainesEtape.semaineRecolte,
          surface: surfaceCultureM2({ planche }),
          // Une succession de la même étape (deux ITP la même année) n'est pas
          // une « autre espèce » : elle est dite à part (revue du 2026-10-11).
          especesPresentes: [
            ...new Set(
              planche.cultures
                .filter((c) => !especesEtape.has(c.especeId))
                .map((c) => c.espece?.nom ?? c.especeId)
                .filter(Boolean)
            ),
          ],
          etapeEntamee: planche.cultures.some((c) => especesEtape.has(c.especeId)),
          itineraireIndisponible,
        })
        continue
      }

      // Suggestion de l'étape sur une planche sans culture cette année : les
      // semaines théoriques de son itinéraire, calé sur la zone du lecteur.
      const itpCalibreM1 = detail.itp
        ? appliquerDecalageItp(
            detail.itp,
            decalageItpPourLecteur(detail.itp, userZone, userId)
          )
        : null
      const semainesM1 = coherenceSemaines({
        semaineSemis: itpCalibreM1?.semaineSemis || null,
        semainePlantation: itpCalibreM1?.semainePlantation || null,
        semaineRecolte: itpCalibreM1?.semaineRecolte || null,
        semisReel: false,
        plantationReelle: false,
        recolteReelle: false,
      })

      const suggestion: CulturePrevue = {
        plancheId: planche.nom,
        plancheRef: planche.id,
        plancheLongueur: planche.longueur,
        plancheLargeur: planche.largeur,
        plancheSurface: planche.surface,
        cultureLongueur: null,
        cultureQuantite: null,
        cultureDateRecolte: null,
        cultureFinRecolte: null,
        semaineFinRecolte: null,
        ilot: deriveIlot(planche.ilot, planche.nom),
        rotationId: planche.rotationId,
        rotationAnnee: detail.annee,
        rotationNbAnnees: nbAnneesCycle,
        rotationAncrage: planche.annee ?? null,
        itpId: detail.itpId,
        especeId: detail.itp?.especeId || null,
        especeCouleur: detail.itp?.espece?.couleur || null,
        varieteId: null, // À définir lors de la création
        annee,
        semaineSemis: semainesM1.semaineSemis,
        semainePlantation: semainesM1.semainePlantation,
        semaineRecolte: semainesM1.semaineRecolte,
        dureeCulture: detail.itp?.dureeCulture || null,
        nbRangs: detail.itp?.nbRangs || null,
        espacement: detail.itp?.espacement || null,
        // Source unique (`surfaceCultureM2`) : surface saisie de la planche,
        // sinon longueur × largeur.
        surface: surfaceCultureM2({ planche }),
        existante: false,
        cultureId: null,
      }
      culturesPrevues.push(suggestion)
      if (itpCalibreM1) {
        const dates = datesDepuisItp(annee, itpCalibreM1)
        cyclesSuggeres.set(suggestion, {
          ...dates,
          finRecolte: finRecolteDepuisItp(dates.dateRecolte, itpCalibreM1),
          espece: { vivace: detail.itp?.espece?.vivace },
        })
      }
    }
  }

  if (options?.suggestionsSeules) return { cultures: culturesPrevues, etapesNonSuivies, cyclesSuggeres }

  // Mode 2 : toute culture créée, avec ou sans rotation, sur ses propres
  // données (la phase de rotation de sa planche vient de `phaseParPlanche`).
  //
  // Bug feedback testeur 2026-05-25 (cmplk8h0e) — `getRecoltesPrevues`
  // utilisait toutes les cultures de l'année (y compris celles dont la
  // récolte est déjà faite ou terminées), tandis que `getRecoltesAnneeAggregat`
  // (utilisé par le header) filtre `recolteFaite=false AND terminee=null`.
  // Résultat : header 1367 kg attendu vs somme du détail 1692 kg.
  // On aligne ici en excluant les cultures déjà récoltées/terminées : la
  // récolte réelle saisie remplace la projection pour ces cultures (cf.
  // KPI annuel). La projection détaillée ne couvre désormais que ce qu'il
  // RESTE à produire — cohérent avec l'agrégat unifié.
  // Bornes larges de l'année demandée (le tri fin est fait par semaine ISO).
  const debutAnnee = new Date(Date.UTC(annee, 0, 1) - 7 * 86_400_000)
  const finAnnee = new Date(Date.UTC(annee + 1, 0, 1) + 7 * 86_400_000)
  const dansAnnee = { gte: debutAnnee, lt: finAnnee }
  // Lundi de la semaine 1 ISO de l'année suivante (la semaine du 4 janvier).
  const quatreJanvier = new Date(Date.UTC(annee + 1, 0, 4))
  const lundiSemaineUn = new Date(quatreJanvier.getTime() - ((quatreJanvier.getUTCDay() + 6) % 7) * 86_400_000)
  const avantPremiereSemaineSuivante = { gte: debutAnnee, lt: lundiSemaineUn }
  const include = {
    espece: {
      select: {
        id: true,
        couleur: true,
        rendement: true,
        vivace: true,
      },
    },
    itp: true,
    planche: true,
  } satisfies Prisma.CultureInclude
  const culturesDirectes = await prisma.culture.findMany({
    where: {
      userId,
      ...(options?.inclureReportees
        ? // Relecture du 2026-11-12 — toute année antérieure, pas seulement la
          // précédente : un avocatier planté en 2026 et récolté en 2029 n'entrait
          // dans les récoltes d'aucune année. Une culture n'a qu'un millésime :
          // elle sort de la branche `annee` ou de celle-ci, jamais des deux.
          //
          // Millésime SUIVANT aussi, pour ses seules dates tombées dans la
          // dernière semaine ISO de l'année demandée : une récolte du 2 janvier
          // 2027 est en S53 de 2026, et n'apparaissait dans les semaines
          // d'aucune des deux années (équipe debug, D306). Comme toute culture
          // « reportée », seules ses dates réelles sont lues.
          { OR: [
            { annee },
            { annee: { lt: annee }, OR: [{ dateRecolte: dansAnnee }, { datePlantation: dansAnnee }] },
            { annee: annee + 1, OR: [{ dateRecolte: avantPremiereSemaineSuivante }, { datePlantation: avantPremiereSemaineSuivante }, { dateSemis: avantPremiereSemaineSuivante }] },
            // Un jour de marge : `plantationServieAvant` juge le jour civil.
            ...(options.inclurePlantationsAVenir ? [{ annee: { lt: annee }, plantationFaite: false, datePlantation: { gte: new Date(Date.now() - 2 * 86_400_000), lt: finAnnee } }] : []),
          ] }
        : { annee }),
      ...(!options?.includeAllCultures && {
        terminee: null,
        ...(options?.inclureEnRecolte ? {} : { recolteFaite: false }),
      }),
      ...(options?.especeId && { especeId: options.especeId }),
      // Un seul objet : deux clés `planche` successives s'écrasaient, et le
      // filtre par îlot faisait oublier celui par planche.
      ...((options?.plancheId || options?.ilot) && {
        planche: {
          ...(options.plancheId && { nom: options.plancheId }),
          ...(options.ilot && { ilot: options.ilot }),
        },
      }),
    },
    include,
  })

  const comptages = options?.stockPreleve
    ? new Map((await prisma.userStockVariete.findMany({
      where: { userId, varieteId: { in: [...new Set(culturesDirectes.flatMap((c) => c.varieteId ?? []))] } },
      select: { varieteId: true, ...SELECT_COMPTAGES },
    })).map((s) => [s.varieteId, datesDeComptage(s)]))
    : null
  // Graines pesées, graines comptées et plants ont chacun leur jour de comptage : une étape peut
  // avoir pris sur l'un et précéder l'autre. `datee` : un comptage sans date ne compte pas.
  const prisAuStockPar = (c: (typeof culturesDirectes)[number], datee = false) => {
    const comptage = c.varieteId ? comptages?.get(c.varieteId) : undefined
    if (!comptage) return undefined
    const surLesquels = (faite: boolean, etape: Date | null) => MESURES_STOCK.filter((m) =>
      faite && (!datee || comptage[m] !== null) && prisSurLeStock(etape, c.updatedAt, comptage[m]))
    return {
      // Un semis sans date a précédé la plantation de ses plants.
      semis: surLesquels(c.semisFait, c.dateSemis ?? (c.plantationFaite ? c.datePlantation : null)),
      plantation: surLesquels(c.plantationFaite, c.datePlantation),
    }
  }
  const dates = [...(comptages ?? [])].flatMap(([varieteId, le]) => MESURES_STOCK.flatMap((m) => (le[m] ? [{ varieteId, le: le[m] }] : [])))
  const servies = dates.length
    ? (await prisma.culture.findMany({
      where: {
        userId,
        varieteId: { in: [...new Set(dates.map((d) => d.varieteId))] },
        id: { notIn: culturesDirectes.map((c) => c.id) },
        OR: [{ semisFait: true }, { plantationFaite: true }],
        // Cochée après le comptage, la fiche a été écrite après lui.
        updatedAt: { gte: new Date(Math.min(...dates.map((d) => d.le.getTime()))) },
      },
      include,
    })).filter((c) => { const pris = prisAuStockPar(c, true); return !!pris && pris.semis.length + pris.plantation.length > 0 })
    : []
  const idsServies = new Set(servies.map((c) => c.id))

  // Le mode 1 n'émet plus de culture créée : toutes viennent d'ici. Garde-fou
  // conservé contre un doublon.
  const idsDejaPrevus = new Set(culturesPrevues.map((cp) => cp.cultureId))
  for (const culture of [...culturesDirectes, ...servies]) {
    // `CulturePrevue.plancheId` contient le NOM affiché tandis que
    // `Culture.plancheId` contient le cuid. Les comparer empêchait la
    // déduplication et ajoutait une seconde ligne après création depuis une
    // rotation. L'identifiant de culture est globalement unique et suffit.
    const dejaPresente = idsDejaPrevus.has(culture.id)

    // QA cmsw8wni8 (2026-08-16) — une culture SANS planche (saisie sans
    // planche, ou orpheline après suppression de sa planche) était écartée
    // silencieusement du tableau et des compteurs : Planification annonçait
    // 23 cultures quand l'écran Cultures et le tableau de bord en comptaient
    // 25. La planche est optionnelle sur Culture : on inclut ces lignes avec
    // plancheId vide (affiché « sans planche ») au lieu de les perdre.
    if (!dejaPresente) {
      const planche = culture.planche
      const phase = planche ? phaseParPlanche.get(planche.id) : undefined

      // Bug R19/R26 : la DATE RÉELLE saisie sur la culture prime sur la semaine
      // théorique de l'ITP (sinon 2 cultures en succession affichent la même
      // semaine ITP). Année-aware → exclut les récoltes d'une autre année.
      // Bug #1 : `coherenceSemaines` écarte le fallback ITP (ex. semis S16 pour
      // une PdT/tubercule) lorsqu'il devient postérieur à la plantation RÉELLE
      // (S15) — « plantation avant semis ».
      const itpCalibreM2 = culture.itp
        ? appliquerDecalageItp(
            culture.itp,
            decalageItpPourLecteur(culture.itp, userZone, userId)
          )
        : null
      // Culture reportée de l'année précédente : dates réelles seulement (les
      // semaines de l'itinéraire décrivent son année de début).
      const reportee = culture.annee != null && culture.annee !== annee
      const semainesM2 = coherenceSemaines({
        semaineSemis: culture.dateSemis ? dateVersSemaine(culture.dateSemis, annee) : reportee ? null : (itpCalibreM2?.semaineSemis ?? null),
        semainePlantation: culture.datePlantation
          ? dateVersSemaine(culture.datePlantation, annee)
          : reportee ? null : (itpCalibreM2?.semainePlantation ?? null),
        semaineRecolte: culture.dateRecolte
          ? dateVersSemaine(culture.dateRecolte, annee)
          : reportee ? null : (itpCalibreM2?.semaineRecolte ?? null),
        semisReel: !!culture.dateSemis,
        plantationReelle: !!culture.datePlantation,
        recolteReelle: !!culture.dateRecolte,
      })

      culturesPrevues.push({
        plancheId: planche?.nom || '',
        plancheRef: planche?.id ?? null,
        plancheLongueur: planche?.longueur ?? null,
        plancheLargeur: planche?.largeur ?? null,
        plancheSurface: planche?.surface ?? null,
        cultureLongueur: culture.longueur,
        cultureQuantite: culture.quantite ?? null,
        cultureDateRecolte: culture.dateRecolte ?? null,
        cultureDebut: culture.datePlantation || semainesM2.semainePlantation == null ? debutOccupation(culture) : null,
        cultureSansFin: estVivaceEnPlace(culture),
        cultureFinRecolte: culture.finRecolte ?? null,
        semaineFinRecolte: semaineFinRecolteDans(culture.finRecolte ?? null, annee),
        ilot: planche ? deriveIlot(planche.ilot, planche.nom) : null,
        rotationId: planche?.rotationId ?? null,
        // 0 = planche sans rotation. Si elle en a une, on expose sa position
        // réelle dans le cycle et son ancrage (QA cmswy9fyr).
        rotationAnnee: phase?.etape ?? 0,
        rotationNbAnnees: phase?.nbAnnees ?? null,
        rotationAncrage: phase?.ancrage ?? planche?.annee ?? null,
        itpId: culture.itpId,
        especeId: culture.especeId,
        especeCouleur: culture.espece?.couleur || null,
        varieteId: culture.varieteId,
        annee: culture.annee || annee,
        semaineSemis: semainesM2.semaineSemis,
        semainePlantation: semainesM2.semainePlantation,
        semaineRecolte: semainesM2.semaineRecolte,
        dureeCulture: culture.itp?.dureeCulture || null,
        nbRangs: culture.nbRangs || culture.itp?.nbRangs || null,
        espacement: culture.espacement || culture.itp?.espacement || null,
        surface: surfaceCultureM2({ longueur: culture.longueur, planche }),
        existante: true, // Culture déjà créée
        cultureId: culture.id,
        ...(options?.inclurePlantationsAVenir ? { planteeAvant: plantationServieAvant(culture, annee) } : {}),
        semisFait: culture.semisFait,
        plantationFaite: culture.plantationFaite,
        prisAuStock: prisAuStockPar(culture, idsServies.has(culture.id)),
        ...(idsServies.has(culture.id) ? { prelevementSeul: true } : {}),
      })
    }
  }

  return { cultures: culturesPrevues, etapesNonSuivies, cyclesSuggeres }
}

/**
 * Surface de planche revenant à chaque ligne prévue : une seule règle pour les
 * récoltes, les semences et les plants. Des cycles qui se recouvrent se
 * partagent la planche, des cycles successifs la gardent chacun entière. Le
 * partage par nombre de lignes de l'année ne faisait commander que 20 g de
 * radis pour deux cycles de 20 g, en mars puis en juin (revue du 2026-12-24).
 */
async function chargerSurfacesRetenues(
  userId: string,
  prevues: CulturePrevue[],
  cyclesSuggeres: Map<CulturePrevue, CycleCulture>,
) {
  const ids = prevues.flatMap((c) => (c.existante && c.cultureId ? [c.cultureId] : []))
  const creees = ids.length
    ? await prisma.culture.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, annee: true, recolteFaite: true, plancheId: true, longueur: true, dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true, terminee: true,
        espece: { select: { vivace: true } }, planche: { select: { surface: true, largeur: true, longueur: true } } },
    })
    : []
  const occupants = await chargerOccupantsPlanches(prisma, userId, creees.flatMap((c) => (c.plancheId ? [c.plancheId] : [])))
  const creeeParId = new Map(creees.map((c) => [c.id, c]))

  // Une suggestion n'existe que sur une planche sans culture de l'année : elle
  // ne se compare qu'aux autres suggestions de la même planche.
  const suggestions = new Map<CulturePrevue, OccupantPlanche>()
  const suggereesParPlanche = new Map<string, OccupantPlanche[]>()
  for (const [i, c] of prevues.entries()) {
    const cycle = cyclesSuggeres.get(c)
    if (!cycle || !c.plancheRef) continue
    const occupant: OccupantPlanche = { ...cycle, id: -1 - i, plancheId: c.plancheRef, longueur: null, annee: c.annee }
    suggestions.set(c, occupant)
    suggereesParPlanche.set(c.plancheRef, [...(suggereesParPlanche.get(c.plancheRef) ?? []), occupant])
  }

  const surface = (c: CulturePrevue): number => {
    const creee = c.cultureId ? creeeParId.get(c.cultureId) : undefined
    if (creee) return surfacePrevisionCulture(creee, creee.plancheId ? occupants.get(creee.plancheId) ?? [] : [])
    const suggestion = suggestions.get(c)
    if (!suggestion) return c.surface
    return surfacePrevisionCulture(
      { ...suggestion, planche: { surface: c.plancheSurface, largeur: c.plancheLargeur, longueur: c.plancheLongueur } },
      suggereesParPlanche.get(c.plancheRef!) ?? [],
    )
  }
  return { creeeParId, surface }
}

/**
 * Recupere les recoltes prevues groupees par mois ou semaine
 */
/**
 * Détail des récoltes prévues : les périodes affichées ET la ventilation de la
 * projection entre cultures déjà créées et suggestions de rotation.
 *
 * QA cmswxpaer — l'écran « Récoltes prévues » affichait « 0,0 kg attendu » en
 * en-tête et sur ses trois cartes alors que sa ligne Juillet annonçait 361,9 kg.
 * Les deux nombres ne venaient pas de la même population : les cartes lisent
 * `getRecoltesAnneeAggregat`, borné aux cultures RÉELLEMENT créées, tandis que
 * le tableau projette aussi les cultures suggérées par les rotations. En 2028,
 * une seule culture était créée → cartes à zéro, tableau à 361,9 kg. La
 * ventilation permet à l'écran d'annoncer un total qui couvre ce qu'il montre,
 * comme le font déjà Semences et Plants (QA cmsob4f5t).
 */
export interface RecoltesPrevuesDetail {
  periodes: RecoltePrevue[]
  /** Projection des cultures déjà créées (kg) — déjà comprise dans l'agrégat annuel. */
  projectionCreeesKg: number
  /** Projection des cultures suggérées par les rotations, pas encore créées (kg). */
  projectionSuggestionsKg: number
  /** Mêmes deux populations, toutes unités comprises. */
  projectionCreeesParUnite: QuantiteParUnite
  projectionSuggestionsParUnite: QuantiteParUnite
  /** Chaque culture créée, avec la période où sa récolte commence et le jour où elle finit. */
  /** `debut` : jour prévu d'une récolte pas encore commencée ; `null` quand elle est en cours ou sans date. */
  recoltesCreees: { especeId: string; unite: UniteQuantite; quantite: number; rendementInconnu: boolean; periodeNum: number; fin: string | null; debut: string | null }[]
}

export async function getRecoltesPrevues(
  userId: string,
  annee: number,
  groupBy: 'mois' | 'semaine' = 'mois'
): Promise<RecoltePrevue[]> {
  return (await getRecoltesPrevuesDetail(userId, annee, groupBy)).periodes
}

export async function getRecoltesPrevuesDetail(
  userId: string,
  annee: number,
  groupBy: 'mois' | 'semaine' = 'mois',
  maintenant: Date = new Date(),
): Promise<RecoltesPrevuesDetail> {
  // Les récoltes commencées restent dans la liste pour leur RESTE à récolter
  // (revue du 2026-12-19), comme dans l'agrégat annuel.
  const { cultures: prevuesAnnee, cyclesSuggeres } = await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, { inclureReportees: true, inclureEnRecolte: true })
  const { creeeParId, surface: surfaceAnnee } = await chargerSurfacesRetenues(userId, prevuesAnnee, cyclesSuggeres)
  // Une suggestion plantée à l'automne se récolte l'année suivante : elle compte
  // dans l'année de sa récolte, comme la culture une fois créée. L'an passé
  // révolu, une suggestion restée sans culture n'a pas été plantée.
  const precedentes = maintenant.getFullYear() < annee
    ? await getCulturesPrevuesEtEtapesNonSuivies(userId, annee - 1, { suggestionsSeules: true })
    : { cultures: [], cyclesSuggeres: new Map<CulturePrevue, CycleCulture>() }
  const { surface: surfacePrecedente } = await chargerSurfacesRetenues(userId, precedentes.cultures, precedentes.cyclesSuggeres)
  const semaineRecolteSuggeree = (c: CulturePrevue): number | null => {
    const recolte = (cyclesSuggeres.get(c) ?? precedentes.cyclesSuggeres.get(c))?.dateRecolte
    return recolte ? dateVersSemaine(recolte, annee) : null
  }
  const reportees = precedentes.cultures.filter((c) => semaineRecolteSuggeree(c) !== null)
  const culturesPrevues = [...prevuesAnnee, ...reportees]
  const surfaceDe = (c: CulturePrevue) => (precedentes.cyclesSuggeres.has(c) ? surfacePrecedente(c) : surfaceAnnee(c))
  const realisesParCulture = await chargerRealisesParCulture(prisma, userId, [...creeeParId.values()].filter((c) => c.recolteFaite).map((c) => c.id))
  const projectionCreees: QuantiteParUnite = {}
  const projectionSuggestions: QuantiteParUnite = {}
  const recoltesCreees: RecoltesPrevuesDetail['recoltesCreees'] = []

  // Grouper par periode
  const groupedMap = new Map<number, {
    especes: Map<
      string,
      {
        especeId: string
        especeCouleur: string | null
        quantite: number
        quantiteParUnite: QuantiteParUnite
        rendementInconnu: boolean
        surface: number
      }
    >
  }>()

  // Recuperer les rendements des especes
  const especeIds = [...new Set(culturesPrevues.map(c => c.especeId).filter(Boolean))]
  const [especes, surcharges] = await Promise.all([
    prisma.espece.findMany({
      where: { id: { in: especeIds as string[] } },
      // `rendement` est un nombre dont le sens dépend de `uniteRendement` : sans
      // elle, un Kiwi à 25 kg/ARBRE était projeté à 750 kg sur 30 m².
      select: { id: true, rendement: true, uniteRendement: true, couleur: true },
    }),
    // Le rendement déclaré par la ferme prime sur celui du catalogue : c'est le
    // seul chemin d'accès aux unités en tiges/pièces pour une espèce officielle,
    // qu'un membre ne peut pas modifier.
    chargerSurchargesRendement(userId, especeIds as string[]),
  ])
  const especeMap = new Map(especes.map(e => [e.id, e]))

  for (const culture of culturesPrevues) {
    if (!culture.especeId) continue

    // Deux calendriers, à ne pas mélanger (revue du 2026-11-11) :
    //  - par SEMAINES, l'année ISO : `semaineRecolte` est déjà nulle hors de
    //    l'année ISO affichée ;
    //  - par MOIS, l'année CIVILE de la date stockée, celle que lisent le
    //    tableau de bord et le Calendrier. Trier par année ISO puis ranger par
    //    mois civil plaçait une récolte du 2 janvier 2027 (S53 de 2026) en
    //    janvier 2026, et une du 29 décembre 2025 (S01 de 2026) en décembre 2026.
    // La semaine ne sert au mois que pour les lignes sans date (suggestions de
    // rotation), bornée à l'année affichée.
    // Surface partagée avec les voisines simultanées, et, une fois la récolte
    // d'une culture créée commencée, seulement ce qu'il reste, là où il reste.
    const creee = culture.cultureId ? creeeParId.get(culture.cultureId) : undefined
    const realises = creee?.recolteFaite ? realisesParCulture.get(creee.id) ?? [] : null
    // Marquée « récoltée » sans aucune pesée : rien ne dit ce qui reste.
    if (realises && !realises.length) continue
    const dateReste = creee && realises ? dateDuReste(creee, maintenant) : null
    if (realises && !dateReste) continue
    const surfaceRetenue = surfaceDe(culture)
    const semaineRecolte = culture.existante ? culture.semaineRecolte : semaineRecolteSuggeree(culture)

    let periodeNum: number
    if (dateReste) {
      if (groupBy === 'mois') {
        if (dateReste.getFullYear() !== annee) continue
        periodeNum = dateReste.getMonth() + 1
      } else {
        const semaine = dateVersSemaine(dateReste, annee)
        if (!semaine) continue
        periodeNum = semaine
      }
    } else if (groupBy === 'mois') {
      const jourRecolte = jourCivilStocke(culture.cultureDateRecolte)
      if (jourRecolte) {
        if (Number(jourRecolte.slice(0, 4)) !== annee) continue
        periodeNum = Number(jourRecolte.slice(5, 7))
      } else {
        if (!semaineRecolte) continue
        periodeNum = moisDeSemaineDansAnnee(annee, semaineRecolte)
      }
    } else {
      if (!semaineRecolte) continue
      periodeNum = semaineRecolte
    }

    if (!groupedMap.has(periodeNum)) {
      groupedMap.set(periodeNum, { especes: new Map() })
    }

    const group = groupedMap.get(periodeNum)!
    const especeData = especeMap.get(culture.especeId)

    const effectif = rendementEffectif(especeData, surcharges.get(culture.especeId))
    const prevu = projectionRecolte(
      surfaceRetenue,
      effectif.rendement,
      effectif.uniteRendement,
    )
    const unite = prevu.unite
    const inconnu = !rendementProjetable(effectif.rendement, effectif.uniteRendement)
    const quantite = realises ? resteARecolter(prevu, realises) : prevu.quantite
    // Récolte commencée : plus rien à attendre, sauf si on ne sait pas l'estimer.
    if (realises && !inconnu && !(quantite > 0)) continue
    ajouterQuantite(culture.existante ? projectionCreees : projectionSuggestions, unite, quantite)
    const key = culture.especeId

    if (!group.especes.has(key)) {
      group.especes.set(key, {
        especeId: culture.especeId,
        especeCouleur: culture.especeCouleur,
        quantite: 0,
        quantiteParUnite: {},
        rendementInconnu: inconnu,
        surface: 0,
      })
    }

    const especeGroup = group.especes.get(key)!
    ajouterQuantite(especeGroup.quantiteParUnite, unite, quantite)
    if (culture.existante) {
      recoltesCreees.push({ especeId: key, unite, quantite, rendementInconnu: inconnu, periodeNum, fin: creee?.finRecolte ? jourCivilStocke(creee.finRecolte) : null, debut: creee && !creee.recolteFaite && creee.dateRecolte ? jourCivilStocke(creee.dateRecolte) : null })
    }
    if (unite === 'kg') especeGroup.quantite += quantite
    especeGroup.surface += surfaceRetenue
  }

  // Convertir en tableau
  const result: RecoltePrevue[] = []
  const maxPeriode = groupBy === 'mois' ? 12 : getISOWeeksInYear(new Date(annee, 6, 1))

  for (let i = 1; i <= maxPeriode; i++) {
    const group = groupedMap.get(i)
    const especesArray = group ? Array.from(group.especes.values()) : []

    const totalParUnite = arrondirQuantites(
      fusionnerQuantites(...especesArray.map((e) => e.quantiteParUnite)),
    )

    result.push({
      // Bug cmp8scj32 (Marc 2026-05-16) — uniformisation format semaine
      // (padStart 2) pour cohérence avec formatSemaine() et tri texte stable.
      periode: groupBy === 'mois' ? MOIS_NOMS[i - 1] : `S${i.toString().padStart(2, '0')}`,
      periodeNum: i,
      especes: especesArray.map((e) => ({
        ...e,
        quantiteParUnite: arrondirQuantites(e.quantiteParUnite),
      })),
      totalKg: partKg(totalParUnite),
      totalParUnite,
      totalSurface: especesArray.reduce((sum, e) => sum + e.surface, 0),
    })
  }

  const creees = arrondirQuantites(projectionCreees)
  const suggestions = arrondirQuantites(projectionSuggestions)
  return {
    periodes: result,
    projectionCreeesKg: partKg(creees),
    projectionSuggestionsKg: partKg(suggestions),
    projectionCreeesParUnite: creees,
    projectionSuggestionsParUnite: suggestions,
    recoltesCreees,
  }
}

/**
 * Ce que « pèse » une culture pour les écrans de besoins : sa surface et son
 * nombre de plants.
 *
 * Il en existait DEUX implémentations, qui ne rendaient pas les mêmes chiffres
 * pour la même ligne de base — Plants nécessaires annonçait 1 000 plants de
 * tomate là où Semences en annonçait 100, et la fiche culture 1 000. Deux
 * divergences en cause :
 *
 *  1. `Culture.quantite` — le nombre de plants que l'utilisateur a validé sur
 *     la fiche — faisait foi côté Plants et était purement ignoré côté
 *     Semences, qui repartait d'un calcul géométrique.
 *  2. Le prorata des planches partagées, conçu pour ne pas compter plusieurs
 *     fois la SURFACE d'une planche, était appliqué côté Semences au nombre de
 *     plants et à la surface propre de la culture : l'oignon annonçait
 *     « 37 bulbilles » pour 100 plants, la carotte 1,5 g pour 5 m² de rang.
 *     L'utilisateur commandait le tiers de ses semences.
 *
 * Une seule règle, ici, pour les deux écrans :
 *  - la quantité enregistrée sur la fiche est la vérité quand elle existe ;
 *  - le prorata ne s'applique QU'AUX grandeurs dérivées de la planche entière.
 *    Une culture qui porte sa propre longueur décrit déjà sa part : 198
 *    poireaux plantés demandent 198 plants, quelle que soit la colocation de
 *    la planche.
 */
export type MesureCulture = {
  /** Surface imputable à cette culture (m²). */
  surfaceM2: number
  /** Plants imputables à cette culture. */
  nbPlants: number
}

export function mesurerCulture(
  culture: Pick<CulturePrevue, 'especeId' | 'surface' | 'cultureLongueur' | 'cultureQuantite' | 'nbRangs' | 'espacement' | 'plancheLargeur' | 'plancheLongueur'>,
  refs: {
    /** Part de la planche qui lui revient (m²), cf. `chargerSurfacesRetenues`. */
    surfaceRetenue: number
    itpFallback: Map<string, { nbRangs: number; espacement: number }>
    densiteFallback: Map<string, number>
  },
): MesureCulture {
  // La culture porte sa propre longueur : sa surface est déjà la sienne, et
  // tout ce qui en dérive aussi. Sinon la mesure vient de la planche entière,
  // partagée avec les cultures présentes au même moment.
  const longueurPropre = culture.cultureLongueur ?? null
  const facteurPlanche = longueurPropre || !(culture.surface > 0) ? 1 : refs.surfaceRetenue / culture.surface

  const surfaceM2 = culture.surface * facteurPlanche

  if (culture.cultureQuantite && culture.cultureQuantite > 0) {
    return { surfaceM2, nbPlants: Math.round(culture.cultureQuantite) }
  }

  // Fallbacks en cascade quand la fiche est incomplètement saisie :
  // nbRangs/espacement de la culture, puis d'un ITP de l'espèce, puis
  // densité (plants/m²) de l'espèce.
  const especeId = culture.especeId
  const fb = especeId ? refs.itpFallback.get(especeId) : undefined
  const nbRangs = culture.nbRangs ?? fb?.nbRangs ?? null
  const espacement = culture.espacement ?? fb?.espacement ?? null
  const longueurEffective =
    longueurPropre ??
    (culture.plancheLargeur && culture.surface > 0
      ? culture.surface / culture.plancheLargeur
      : culture.plancheLongueur)

  let nbPlantsBrut = calculerNbPlants(
    longueurEffective,
    culture.plancheLargeur,
    nbRangs,
    espacement,
  )
  if (nbPlantsBrut === 0 && especeId) {
    const dens = refs.densiteFallback.get(especeId)
    // Ce repli part de `culture.surface`, donc de la planche entière quand la
    // culture n'a pas de longueur propre : il suit le même facteur que tout
    // le reste.
    if (dens && culture.surface > 0) nbPlantsBrut = Math.ceil(culture.surface * dens)
  }

  return { surfaceM2, nbPlants: Math.round(nbPlantsBrut * facteurPlanche) }
}

/**
 * Rangs et espacement prêtés par l'itinéraire le plus long de l'espèce à une
 * culture qui ne porte pas les siens. Itinéraires visibles du compte seulement :
 * le privé d'un autre compte ne prête pas ses rangs (revue 2026-10-20).
 */
export async function chargerRangsDeRepli(userId: string, especeIds: string[]): Promise<Map<string, { nbRangs: number; espacement: number }>> {
  const itps = await prisma.iTP.findMany({
    where: {
      especeId: { in: especeIds },
      nbRangs: { not: null },
      espacement: { not: null },
      AND: [visibiliteReferentiel(userId)],
    },
    select: { especeId: true, nbRangs: true, espacement: true },
    orderBy: { dureeCulture: 'desc' },
  })
  const parEspece = new Map<string, { nbRangs: number; espacement: number }>()
  for (const itp of itps) {
    if (!itp.especeId || parEspece.has(itp.especeId)) continue
    if (itp.nbRangs && itp.espacement) parEspece.set(itp.especeId, { nbRangs: itp.nbRangs, espacement: itp.espacement })
  }
  return parEspece
}

/**
 * Calcule les besoins en semences pour une annee.
 *
 * Refactor PROMPT 06 : on délègue le calcul à `calculerBesoin` qui couvre
 * les 3 modes (graine_directe, plant_repique, bulbe_caieu) et applique une
 * marge de sécurité paramétrée sur l'espèce.
 */
export async function getBesoinsSemences(
  userId: string,
  annee: number
): Promise<BesoinSemence[]> {
  const { calculerBesoin, grainesParGrammeRetenues, modeDeSemisRetenu } = await import('./semences/calcul')
  // QA cmsob4f5t — les suggestions (existante: false) comptent dans les
  // besoins, comme le fait déjà getBesoinsPlants : l'écran Plants incluait
  // les tomates suggérées, Semences ignorait les haricots suggérés. Le
  // Bug #8 historique (testeur Marc : suggestions gonflant les surfaces)
  // est couvert depuis par deux garde-fous : pas de suggestion sur une planche
  // déjà occupée par des cultures réelles, et planche partagée entre cultures
  // simultanées (BUG-21), identiques à ceux de Plants.
  const { cultures: culturesPrevues, cyclesSuggeres } = await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, { stockPreleve: true })
  const { surface: surfaceDe } = await chargerSurfacesRetenues(userId, culturesPrevues, cyclesSuggeres)

  // Référentiel : modes/dose par espèce, graines/g par variété, stocks user.
  // Feedback Marc 2026-05-16 — Bug 12 : on ajoute `densite` au select
  // pour pouvoir calculer nbPlants à partir de surface × densite quand
  // les ITPs/cultures n'ont pas nbRangs/espacement renseignés.
  //
  // Revue du 2026-11-11 — chaque lecture est bornée aux identifiants des
  // cultures de l'année : sans `where`, l'écran chargeait à chaque affichage
  // toutes les espèces et toutes les variétés de la base, celles des autres
  // comptes comprises.
  const especeIdsPrevues = [
    ...new Set(culturesPrevues.map(c => c.especeId).filter((v): v is string => !!v)),
  ]
  const varieteIdsPrevues = [
    ...new Set(culturesPrevues.map(c => c.varieteId).filter((v): v is string => !!v)),
  ]
  // Doses de l'ITP RATTACHÉ à la culture.
  //
  // Deux doses de semis contradictoires cohabitaient : celle de l'ITP ne
  // servait qu'au décrément automatique de stock, cet écran ne lisait que
  // celle de l'espèce. Un épinard rattaché à un ITP affichant « Dose semis
  // 30 g/m² » recevait ici le bandeau « aucune dose de semis n'est renseignée
  // au référentiel », et corriger la dose de l'ITP ne déplaçait pas un gramme.
  // L'itinéraire décrit la conduite choisie : sa dose prime sur celle,
  // générique, de l'espèce.
  const itpIdsRattaches = [
    ...new Set(culturesPrevues.map(c => c.itpId).filter((v): v is string => !!v)),
  ]
  const [especes, varietes, userStocks, itpFallbackSemences, itpsRattaches] = await Promise.all([
    prisma.espece.findMany({
      where: { id: { in: especeIdsPrevues } },
      select: {
        id: true,
        // Nom affiché : clé du repli graines/g (`grainesParGrammeRetenues`).
        nom: true,
        couleur: true,
        modeSemis: true,
        doseSemis: true,
        uniteDose: true,
        tauxGermination: true,
        margeSecuritePct: true,
        densite: true,
        type: true,
        famille: { select: { couleur: true } },
      },
    }),
    varieteIdsPrevues.length
      ? prisma.variete.findMany({
          where: { id: { in: varieteIdsPrevues } },
          select: { id: true, especeId: true, nbGrainesG: true },
        })
      : Promise.resolve([]),
    prisma.userStockVariete.findMany({
      where: { userId, varieteId: { in: varieteIdsPrevues } },
      select: {
        varieteId: true,
        ...SELECT_COMPTAGES,
      },
    }),
    chargerRangsDeRepli(userId, especeIdsPrevues),
    itpIdsRattaches.length
      ? prisma.iTP.findMany({
          where: { id: { in: itpIdsRattaches } },
          select: { id: true, doseSemis: true, nbGrainesPlant: true },
        })
      : Promise.resolve([]),
  ])
  const especeMap = new Map(especes.map(e => [e.id, e]))
  const varieteMap = new Map(varietes.map(v => [v.id, v]))
  const userStockMap = new Map(userStocks.map(us => [us.varieteId, us]))

  const itpDoseMap = new Map(itpsRattaches.map(i => [i.id, i]))
  // Un seul mode par espèce et variété : dès qu'une de leurs cultures se plante,
  // l'écran « Plants » compte ses plants, et celui-ci leurs graines.
  const plantees = new Set(culturesPrevues.filter((c) => c.semainePlantation !== null && !c.prelevementSeul).map((c) => `${c.especeId}|${c.varieteId || ''}`))
  const modeRetenu = (especeId: string, varieteId: string | null) =>
    modeDeSemisRetenu(especeMap.get(especeId)?.modeSemis, plantees.has(`${especeId}|${varieteId || ''}`))
  // La quantité comptée que `calculerBesoin` oppose au besoin d'une variété : ses pièces (caïeux, boutures, dose
  // en pièces/m²), ses graines à l'unité quand leur poids ne dit rien, sinon leur poids ou, à défaut, leur nombre.
  const mesureRetenue = (especeId: string, varieteId: string | null, mode: string): MesureStock => {
    const espece = especeMap.get(especeId), stock = varieteId ? userStockMap.get(varieteId) : undefined
    if (mode === 'bulbe_caieu' || mode === 'bouture' || (mode === 'graine_directe' && espece?.uniteDose === 'pieces_m2')) return 'plants'
    if (mode === 'plant_repique' && !grainesParGrammeRetenues(varieteId ? varieteMap.get(varieteId)?.nbGrainesG : null, espece?.nom ?? especeId)) return 'nbGraines'
    return (stock?.stockGraines ?? 0) > 0 || (stock?.stockGraines != null && !((stock.stockNbGraines ?? 0) > 0)) ? 'graines' : 'nbGraines'
  }

  // Accumulation par couple espèce + variété : le besoin de la saison, ce qui reste
  // à semer, et ce qui l'a été depuis le dernier comptage du stock (`prisSurLeStock`).
  // Opposer au stock un semis déjà fait redemandait ses graines (QA-185).
  type Cumul = {
    surfaceTotale: number
    nbPlants: number
    sommeDosePonderee: number
    doseManquante: boolean
    /** Bulbes : caïeux des cultures sans nombre de plants, comptés à leur surface. */
    caieuxALaSurface: number
    /** Bulbes : une culture sans nombre de plants n'a pas non plus de dose en caïeux/m². */
    caieuxInconnus: boolean
  }
  const cumulVide = (): Cumul => ({ surfaceTotale: 0, nbPlants: 0, sommeDosePonderee: 0, doseManquante: false, caieuxALaSurface: 0, caieuxInconnus: false })
  type Acc = {
    especeId: string
    especeCouleur: string | null
    varieteId: string | null
    doses: Set<number>
    aDoseItp: boolean
    saison: Cumul
    aSemer: Cumul
    semeDepuisComptage: Cumul
    nbSemees: number
    nbFaites: number
    nbAFaire: number
  }
  const densiteFallbackSemences = new Map<string, number>()
  for (const e of especes) {
    if (e.densite) densiteFallbackSemences.set(e.id, e.densite)
  }

  const accMap = new Map<string, Acc>()
  for (const culture of culturesPrevues) {
    // Un champignon s'ensemence au mycélium : ses sacs ne sont ni des plants ni des graines à commander.
    if (!culture.especeId || compteDesSupports(especeMap.get(culture.especeId)?.type)) continue
    const key = `${culture.especeId}|${culture.varieteId || ''}`
    if (culture.prelevementSeul && !accMap.has(key)) continue

    // Mesure commune aux deux écrans de besoins (cf. `mesurerCulture`) :
    // `Culture.quantite` fait foi, et le prorata de planche partagée ne
    // touche que ce qui dérive de la planche entière.
    const mesure = mesurerCulture(culture, {
      surfaceRetenue: surfaceDe(culture),
      itpFallback: itpFallbackSemences,
      densiteFallback: densiteFallbackSemences,
    })

    const cur: Acc = accMap.get(key) || {
      especeId: culture.especeId,
      especeCouleur: culture.especeCouleur,
      varieteId: culture.varieteId,
      doses: new Set<number>(),
      aDoseItp: false,
      saison: cumulVide(),
      aSemer: cumulVide(),
      semeDepuisComptage: cumulVide(),
      nbSemees: 0,
      nbFaites: 0,
      nbAFaire: 0,
    }
    const mode = modeRetenu(culture.especeId, culture.varieteId).mode
    const cumuls: Cumul[] = []
    if (!culture.prelevementSeul) {
      cumuls.push(cur.saison)
      // Plantée sans semis coché : des plants achetés, ou un semis oublié. Ses graines ne manquent plus.
      if (culture.semisFait || culture.plantationFaite) cur.nbFaites++
      else { cur.nbAFaire++; cumuls.push(cur.aSemer) }
    }
    // Repiquée sans semis coché, elle vient de plants achetés : elle n'a pris aucune graine.
    const etapePrise = culture.semisFait || mode === 'plant_repique' ? culture.prisAuStock?.semis : culture.prisAuStock?.plantation
    if (etapePrise?.includes(mesureRetenue(culture.especeId, culture.varieteId, mode))) {
      cur.nbSemees++
      cumuls.push(cur.semeDepuisComptage)
    }
    // Chaque culture garde la dose de SA conduite. La moyenne permet de
    // cumuler le besoin avant marge/arrondi et de déduire le stock une seule
    // fois, sans dépendre de l'ordre des cultures d'une même variété.
    const espece = especeMap.get(culture.especeId)
    const unite = (espece?.uniteDose ?? null) as UniteDoseSemence
    const { dose, deLItineraire } = doseDeSemis(espece && { ...espece, modeSemis: mode }, culture.itpId ? itpDoseMap.get(culture.itpId) : null)
    const poids = unite === 'graines_plant' ? mesure.nbPlants : mesure.surfaceM2
    if (!culture.prelevementSeul) {
      cur.aDoseItp ||= deLItineraire
      if (dose != null) cur.doses.add(dose)
    }
    for (const cumul of cumuls) {
      cumul.surfaceTotale += mesure.surfaceM2
      cumul.nbPlants += mesure.nbPlants
      if (poids > 0) {
        if (dose == null || dose <= 0) cumul.doseManquante = true
        else cumul.sommeDosePonderee += dose * poids
      }
    }
    // Bulbe sans nombre de plants (planche connue par sa seule surface) : ses
    // caïeux se comptent à SA surface et s'ajoutent aux plants des autres
    // planches, au lieu de disparaître dès que l'une d'elles porte une quantité.
    if (espece?.modeSemis === 'bulbe_caieu' && mesure.nbPlants <= 0 && mesure.surfaceM2 > 0) {
      for (const cumul of cumuls) {
        if (unite === 'caieux_m2' && dose != null && dose > 0) cumul.caieuxALaSurface += mesure.surfaceM2 * dose
        else cumul.caieuxInconnus = true
      }
    }
    accMap.set(key, cur)
  }

  // Pour chaque couple, on applique le mode déclaré sur l'espèce.
  const results: BesoinSemence[] = []
  for (const acc of accMap.values()) {
    const espece = especeMap.get(acc.especeId)
    const variete = acc.varieteId ? varieteMap.get(acc.varieteId) : null
    const stock = acc.varieteId ? userStockMap.get(acc.varieteId) : undefined
    // Repli graines/g : la table est indexée par NOM d'espèce. L'identifiant
    // ne vaut le nom que pour le catalogue officiel ; celui d'une espèce
    // personnelle est un cuid, qui ne trouvait jamais rien (« Tomate » perso
    // sans graines/g, donc besoin à 0 g).
    const grainesParGramme = grainesParGrammeRetenues(variete?.nbGrainesG, espece?.nom ?? acc.especeId)

    // Dose : l'itinéraire rattaché prime, l'espèce sert de repli. L'ITP
    // exprime sa dose de semis en g/m² et ses graines/plant dans un champ
    // distinct : chacune ne peut suppléer l'espèce que dans l'unité qui lui
    // correspond. Une espèce comptée en pièces/m² ou en caïeux/m² garde donc
    // la sienne — substituer des g/m² à des pièces/m² changerait la grandeur.
    const uniteEspece = (espece?.uniteDose ?? null) as UniteDoseSemence
    // Une culture sans dose n'annule plus le besoin de tout son couple : comptée
    // à dose nulle, la moyenne sur toute la surface (ou tous les plants) redonne
    // la somme des seules cultures dosées. Aucune culture dosée : pas de dose.
    const doseMoyenneDe = (cumul: Cumul) => {
      const poids = uniteEspece === 'graines_plant' ? cumul.nbPlants : cumul.surfaceTotale
      return cumul.doseManquante && cumul.sommeDosePonderee <= 0 ? null : poids > 0
        ? cumul.sommeDosePonderee / poids
        : acc.doses.values().next().value ?? null
    }
    const uniteEffective: UniteDoseSemence =
      acc.aDoseItp && uniteEspece === null ? 'g_m2' : uniteEspece

    // Stock en g : mesuré, sinon estimé depuis le nombre de graines (lecture
    // seule, rien n'est écrit en base), avec les mêmes graines/g que le besoin.
    const stockEffectif = stockSemencesEffectifG({
      stockGraines: stock?.stockGraines,
      stockNbGraines: stock?.stockNbGraines,
      nbGrainesG: grainesParGramme,
    })
    const grainesComptees = stockEffectif.source === 'mesure' ? null : stock?.stockNbGraines ?? null

    const { mode, deduit: modeDeduit } = modeRetenu(acc.especeId, acc.varieteId)
    // Un plant à repiquer se sème : des plants prêts n'en sont pas les graines.
    const stockUnites = (mode === 'plant_repique' ? stock?.stockNbGraines : stock?.stockPlants) ?? 0
    const entreeDe = (cumul: Cumul): BesoinSemenceInput => ({
      mode: mode as 'graine_directe' | 'plant_repique' | 'bulbe_caieu' | 'bouture',
      surfaceM2: cumul.surfaceTotale,
      nbPlants: cumul.nbPlants,
      caieuxALaSurface: cumul.caieuxALaSurface,
      doseGParM2: doseMoyenneDe(cumul),
      uniteDose: uniteEffective,
      tauxGerminationPct: espece?.tauxGermination ?? null,
      // Fallback PMG par espèce si la variété n'a pas de graines/g saisi
      // (évite « 0 g / — à commander » silencieux — cmpm700xw).
      grainesParGramme,
      margeSecuritePct: espece?.margeSecuritePct ?? 15,
      stockGrammes: stockEffectif.grammes,
      grainesComptees,
      stockUnites,
    })

    /** Besoin et statut d'un cumul, face au stock moins ce qui y est déjà pris. */
    const juger = (cumul: Cumul, pris?: { avecMarge: QuantitesASemer; sansMarge: QuantitesASemer }) => {
      const entree = entreeDe(cumul)
      const face = (p: QuantitesASemer | undefined): BesoinSemenceInput => {
        if (!p) return entree
        // Compté en graines, le stock se décompte en graines : deux poids arrondis laissaient une graine fantôme.
        const restantes = grainesComptees === null ? null : grainesComptees - (p.graines ?? 0)
        return {
          ...entree,
          stockGrammes: p.graines
            ? stockSemencesEffectifG({ stockGraines: null, stockNbGraines: restantes, nbGrainesG: grainesParGramme }).grammes
            : Math.round((stockEffectif.grammes - p.grammes) * 1e6) / 1e6,
          grainesComptees: restantes,
          stockUnites: stockUnites - p.unites,
        }
      }
      const avec = calculerBesoin(face(pris?.avecMarge))
      const sans = calculerBesoin({ ...face(pris?.sansMarge), margeSecuritePct: 0 })
      // Besoin partiel : sans les cultures dosées, la dose manquante l'annulait.
      // Il garde le statut « Dose manquante » (bandeau qui renvoie au référentiel,
      // jamais de « OK » sur un besoin sous-estimé) et n'affiche pas de dose.
      // Même règle pour un bulbe : des caïeux comptés sur certaines planches
      // seulement ne font pas un besoin complet.
      const partiel = (cumul.doseManquante && avec.statut !== 'DONNEE_MANQUANTE' &&
        calculerBesoin({ ...entree, doseGParM2: null }).statut === 'DONNEE_MANQUANTE') ||
        (cumul.caieuxInconnus && avec.besoinCaieux > 0)
      // Toute ligne vient d'une culture prévue : sans planche, ni longueur, ni
      // plants, elle dit ce qui manque au lieu de sortir de l'écran (`IGNORE`).
      const manqueSansDimension: StatutSemence | null = avec.statut !== 'IGNORE' ? null
        : calculerBesoin({ ...entree, surfaceM2: 1, nbPlants: 1 }).statut === 'DONNEE_MANQUANTE'
          ? 'DONNEE_MANQUANTE'
          : 'SURFACE_MANQUANTE'
      const statutDe = (b: typeof avec): StatutSemence => partiel ? 'DONNEE_MANQUANTE' : manqueSansDimension ?? b.statut
      return { avec, sans, partiel, statut: statutDe(avec), statutSansMarge: statutDe(sans) }
    }
    const saison = juger(acc.saison)
    const { avec: calc, sans: calcSansMarge, partiel: besoinPartiel } = saison
    // Une ligne comptée en graines le reste quand il n'y a plus rien à semer : zéro graine, pas « sans objet ».
    const enGraines = (n: number | null) => n ?? (calc.besoinGraines === null ? null : 0)
    const quantitesDe = (b: typeof calc): QuantitesASemer => ({ grammes: b.besoinGrammes, graines: enGraines(b.besoinGraines), unites: b.besoinCaieux })
    /** Ce que les semis faits depuis le comptage ont pris au stock, au plus ce qu'il contenait. */
    const semes = acc.nbSemees > 0 ? juger(acc.semeDepuisComptage) : null
    const prisDe = (b: typeof calc): QuantitesASemer => ({
      grammes: Math.min(stockEffectif.grammes, b.besoinGrammes),
      graines: grainesComptees === null ? null : Math.min(grainesComptees, b.besoinGraines ?? 0),
      // Des graines sont parties avec leur marge ; des caïeux ou des plants en terre se comptent tels quels.
      unites: Math.min(stockUnites, (mode === 'plant_repique' ? b : semes!.sans).besoinCaieux),
    })
    const pris = semes && { avecMarge: prisDe(semes.avec), sansMarge: prisDe(semes.sans) }
    const aPris = pris && [pris.avecMarge.grammes, pris.avecMarge.graines ?? 0, pris.avecMarge.unites].some((n) => n > 0)
    // Le manque et le statut se jugent sur ce qui reste à semer ; le besoin affiché reste celui de la saison.
    const reste = acc.nbFaites > 0 || pris ? juger(acc.aSemer, pris ?? undefined) : saison
    // Tout est en culture : plus rien à compléter ni à acheter, même si le besoin de la saison reste inconnu.
    const statutDuReste = (statut: StatutSemence): StatutSemence => acc.nbAFaire === 0 ? 'OK' : statut

    results.push({
      especeId: acc.especeId,
      especeCouleur: acc.especeCouleur,
      varieteId: acc.varieteId,
      surfaceTotale: Math.round(acc.saison.surfaceTotale * 10) / 10,
      nbPlants: acc.saison.nbPlants,
      mode: calc.mode,
      modeDeduit,
      grainesNecessaires: calc.besoinGrammes,
      besoinCaieux: calc.besoinCaieux,
      margeSecuritePct: calc.margeSecuritePct,
      stockActuel: calc.stockGrammes,
      stockSource: stockEffectif.source,
      stockNbGraines: stock?.stockNbGraines ?? null,
      stockMessage: stockEffectif.message,
      stockUnites: calc.stockUnites,
      stockPlants: stock?.stockPlants ?? 0,
      // Bug #7 (testeur Marc) : on retournait null alors que le calcul utilise le
      // fallback par espèce → l'UI affichait « - » avec un besoin pourtant calculé.
      // On expose la valeur réellement utilisée + un flag « estimé » pour la transparence.
      nbGrainesG: grainesParGramme,
      nbGrainesGEstime: variete?.nbGrainesG == null,
      // Diluée par les cultures sans dose, la moyenne n'est pas une dose : « - ».
      doseSemis: acc.saison.doseManquante ? null : doseMoyenneDe(acc.saison),
      doseMoyenne: acc.doses.size > 1,
      besoinPartiel,
      uniteDose: uniteEffective,
      tauxGerminationPct: espece?.tauxGermination ?? null,
      aCommander: reste.avec.manqueGrammes,
      caieuxACommander: reste.avec.manqueCaieux,
      besoinCaieuxSansMarge: calcSansMarge.besoinCaieux,
      caieuxACommanderSansMarge: reste.sans.manqueCaieux,
      grainesNecessairesSansMarge: calcSansMarge.besoinGrammes,
      aCommanderSansMarge: reste.sans.manqueGrammes,
      besoinGraines: calc.besoinGraines,
      grainesACommander: enGraines(reste.avec.manqueGraines),
      besoinGrainesSansMarge: calcSansMarge.besoinGraines,
      grainesACommanderSansMarge: enGraines(reste.sans.manqueGraines),
      ...(acc.nbFaites > 0 ? { reste: { cultures: acc.nbAFaire, avecMarge: quantitesDe(reste.avec), sansMarge: quantitesDe(reste.sans) } } : {}),
      ...(aPris ? { stockDejaSeme: pris } : {}),
      statutSansMarge: statutDuReste(reste.statutSansMarge),
      statut: statutDuReste(reste.statut),
      stockDateMaj: datesDeComptage(stock)[mesureRetenue(acc.especeId, acc.varieteId, mode)]?.toISOString() ?? null,
    })
  }

  // Trier : on garde IGNORE en fin de liste, sinon par espèce/variété.
  return results
    .filter(b => b.statut !== 'IGNORE')
    .concat(results.filter(b => b.statut === 'IGNORE'))
    .sort((a, b) => {
      // IGNORE toujours après les autres.
      if (a.statut === 'IGNORE' && b.statut !== 'IGNORE') return 1
      if (b.statut === 'IGNORE' && a.statut !== 'IGNORE') return -1
      return a.especeId.localeCompare(b.especeId)
    })
}

/**
 * Calcule les besoins en plants pour une annee
 * (cultures avec plantation, pas semis direct)
 */
export async function getBesoinsPlants(
  userId: string,
  annee: number
): Promise<BesoinPlant[]> {
  const { cultures: culturesPrevues, cyclesSuggeres } = await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, { inclureReportees: true, inclurePlantationsAVenir: true, stockPreleve: true })

  // Bug R5 : « Plants à produire » ne concerne que les espèces semées en pépinière
  // puis repiquées (ou bouturées). Les bulbes/caïeux/tubercules (oignon, ail, PdT)
  // se plantent directement → ils relèvent de « Semences/bulbilles », PAS de « Plants »
  // (sinon double comptage entre les deux écrans).
  // Revue du 2026-11-11 — lecture bornée aux espèces des cultures lues (toute
  // la table était chargée), et la densité vient de la même requête.
  const especeIdsPrevues = [
    ...new Set(culturesPrevues.map(c => c.especeId).filter((v): v is string => !!v)),
  ]
  const especesRef = await prisma.espece.findMany({
    where: { id: { in: especeIdsPrevues } },
    select: { id: true, type: true, modeSemis: true, densite: true },
  })
  const modeMap = new Map(especesRef.map(e => [e.id, e.modeSemis]))
  const sansPlants = new Set(especesRef.filter((e) => compteDesSupports(e.type)).map((e) => e.id))

  // Filtrer les cultures avec plantation (hors bulbe/caïeu et semis direct)
  // Celles d'avant la semaine 1, ou sorties de la liste, ne font pas de ligne : elles ne prennent que du stock.
  const sansLigne = (c: CulturePrevue) => c.prelevementSeul || (c.semainePlantation === null && !c.planteeAvant)
  const culturesAvecPlantation = culturesPrevues.filter((c) => {
    if (!c.especeId || sansPlants.has(c.especeId) || (sansLigne(c) && !c.prisAuStock?.plantation.includes('plants'))) return false
    const mode = modeMap.get(c.especeId)
    return mode !== 'bulbe_caieu' && mode !== 'graine_directe'
  })

  // Même surface que `getBesoinsSemences`, pour que « Graines » et « Plants à
  // produire » s'accordent (audit Marc 2026-05-15). Elle vient des périodes
  // d'occupation, pas de la liste lue : les cultures reportées que cet écran
  // ajoute ne changent plus la part des cultures de l'année.
  const { surface: surfaceDe } = await chargerSurfacesRetenues(userId, culturesPrevues, cyclesSuggeres)

  // BUG #4 — fallback nbRangs/espacement sur ITP référentiel par espèce
  // pour les cultures où les valeurs ne sont pas saisies (l'Aubergine
  // tombait à 0 plants alors qu'elle a 9,6 m² × densité 2/m² = 19).
  const especeIds = [...new Set(culturesAvecPlantation.map(c => c.especeId!).filter(Boolean))]
  const varieteIds = [
    ...new Set(culturesAvecPlantation.map(c => c.varieteId).filter((v): v is string => !!v)),
  ]
  const [itpFallback, userStocks] = await Promise.all([
    chargerRangsDeRepli(userId, especeIds),
    // Stocks du compte, pour les seules variétés affichées.
    prisma.userStockVariete.findMany({
      where: { userId, varieteId: { in: varieteIds } },
      select: { varieteId: true, ...SELECT_COMPTAGES },
    }),
  ])
  // Feedback Marc 2026-05-16 — Bug 12 : fallback densite (plants/m²)
  // quand ni la culture ni l'ITP ne fournissent nbRangs/espacement.
  const densiteFallback = new Map<string, number>()
  for (const e of especesRef) {
    if (e.densite) densiteFallback.set(e.id, e.densite)
  }
  const userStockMap = new Map(userStocks.map(us => [us.varieteId, us]))

  // Grouper par espece/variete
  const besoinsMap = new Map<string, BesoinPlant>()
  /** Plants des plantations d'avant la semaine 1, par variété puis par semaine ISO. */
  const avantAnnee = new Map<string, Map<string, number>>()
  /** Plants en place mis en terre depuis le comptage : par variété avant la semaine 1, par ligne ensuite. */
  const plantesAvant = new Map<string, number>()
  const plantesDepuis = new Map<BesoinPlant, number>()
  /** Mis en terre depuis le comptage par des cultures qui n'ont plus de ligne ici (récolte faite, autre millésime). */
  const plantesSansLigne = new Map<string, number>()

  for (const culture of culturesAvecPlantation) {
    if (!culture.especeId) continue

    // La semaine de plantation entre dans la clé : sans elle, une succession
    // (Poireau planté S29 puis S32) s'agrégeait en une seule ligne portant la
    // semaine de la PREMIÈRE culture rencontrée. L'écran annonçait « S29 —
    // 112 plants » : le maraîcher produisait 112 poireaux pour la semaine 29,
    // dont 60 ne sont plantés qu'en S32, et n'avait plus rien pour la seconde
    // plantation.
    const key = `${culture.especeId}|${culture.varieteId || ''}|${culture.semainePlantation}`

    // QA cmsqm5f3f — mesure commune aux deux écrans de besoins : la quantité
    // enregistrée sur la fiche fait foi, et le prorata des planches
    // partagées ne touche que ce qui dérive de la planche entière (cf.
    // `mesurerCulture`).
    const { nbPlants, surfaceM2: surfaceEffective } = mesurerCulture(culture, {
      surfaceRetenue: surfaceDe(culture),
      itpFallback,
      densiteFallback,
    })

    const surLeStock = !!culture.prisAuStock?.plantation.includes('plants')
    const cle = `${culture.especeId}|${culture.varieteId || ''}`
    if (sansLigne(culture)) {
      // Des plants comptés sans date ne disent pas lesquelles de ces plantations passées ils ont servies.
      if (datesDeComptage(userStockMap.get(culture.varieteId!)).plants) plantesSansLigne.set(cle, (plantesSansLigne.get(cle) ?? 0) + nbPlants)
      continue
    }
    if (culture.semainePlantation === null) {
      if (culture.plantationFaite) {
        if (surLeStock) plantesAvant.set(cle, (plantesAvant.get(cle) ?? 0) + nbPlants)
        continue
      }
      const semaines = avantAnnee.get(cle) ?? new Map<string, number>()
      semaines.set(culture.planteeAvant!, (semaines.get(culture.planteeAvant!) ?? 0) + nbPlants)
      avantAnnee.set(cle, semaines)
      continue
    }

    if (!besoinsMap.has(key)) {
      besoinsMap.set(key, {
        especeId: culture.especeId,
        modeDeduit: !modeMap.get(culture.especeId),
        especeCouleur: culture.especeCouleur,
        varieteId: culture.varieteId,
        nbPlants: 0,
        semainePlantation: culture.semainePlantation,
        stockActuel: culture.varieteId ? (userStockMap.get(culture.varieteId)?.stockPlants || 0) : 0,
        aPreciser: false,
        aCommander: 0,
        cultures: [],
      })
    }

    const besoin = besoinsMap.get(key)!
    besoin.nbPlants += nbPlants
    if (surLeStock) plantesDepuis.set(besoin, (plantesDepuis.get(besoin) ?? 0) + nbPlants)
    if (culture.plantationFaite) besoin.dejaPlantes = (besoin.dejaPlantes ?? 0) + nbPlants
    else besoin.aPreciser ||= nbPlants <= 0
    besoin.cultures.push({
      plancheId: culture.plancheId,
      plancheRef: culture.plancheRef ?? null,
      surface: Math.round(surfaceEffective * 10) / 10,
      nbPlants,
    })
  }

  // Calculer les plants a commander.
  //
  // Le stock de plants est détenu par VARIÉTÉ, alors qu'une succession produit
  // désormais une ligne par semaine de plantation. Le déduire intégralement de
  // chaque ligne annoncerait « OK » partout : 100 plants en stock couvriraient
  // à la fois les 52 poireaux de S29 et les 60 de S32. On l'alloue donc dans
  // l'ordre chronologique — les premières plantations consomment le stock —,
  // ce qui conserve l'invariant « somme des à commander = besoin total − stock ».
  // `stockActuel` porte alors la part allouée à la ligne, pour que son
  // arithmétique reste lisible (plants + marge − stock = à commander).
  const parVariete = new Map<string, BesoinPlant[]>()
  for (const besoin of besoinsMap.values()) {
    const cle = `${besoin.especeId}|${besoin.varieteId || ''}`
    const lignes = parVariete.get(cle) ?? []
    lignes.push(besoin)
    parVariete.set(cle, lignes)
  }
  for (const [cle, lignes] of parVariete) {
    lignes.sort(
      (a, b) => (a.semainePlantation ?? Infinity) - (b.semainePlantation ?? Infinity)
    )
    let stockRestant = lignes[0]?.stockActuel ?? 0
    const prendre = (n: number) => {
      const pris = Math.min(stockRestant, n)
      stockRestant -= pris
      return pris
    }
    // D'abord ce qui est en terre depuis le comptage : ses plants n'y sont plus, sans marge.
    const plantesAvantPris = prendre(plantesAvant.get(cle) ?? 0)
    for (const [i, besoin] of lignes.entries()) {
      // Sans ligne à elles, les autres plantations se lisent sous la première.
      const pris = prendre((plantesDepuis.get(besoin) ?? 0) + (i === 0 ? plantesSansLigne.get(cle) ?? 0 : 0))
      if (pris > 0) besoin.stockPlante = pris
    }
    // Les plantations d'avant la semaine 1 se servent d'abord, avec la même marge
    // par semaine que la ligne qui les montre dans la vue de leur année.
    const demandeAvant = [...(avantAnnee.get(cle)?.values() ?? [])].reduce((s, n) => s + quantiteEntiereAvecMarge(n, 10), 0)
    const prisAvant = plantesAvantPris + prendre(demandeAvant)
    if (prisAvant > 0) lignes[0].stockPrisAvant = prisAvant
    for (const besoin of lignes) {
      // Ajouter 10% de marge pour pertes. Ce qui est planté n'attend plus rien.
      const aPlanter = besoin.nbPlants - (besoin.dejaPlantes ?? 0)
      besoin.aPreciser &&= aPlanter <= 0
      const nbPlantsAvecMarge = quantiteEntiereAvecMarge(aPlanter, 10)
      const couvert = prendre(nbPlantsAvecMarge)
      besoin.stockActuel = (besoin.stockPlante ?? 0) + couvert
      // Un semis fait ne change rien ici : ses plants manquent tant qu'ils ne sont ni comptés en stock, ni plantés.
      besoin.aCommander = nbPlantsAvecMarge - couvert
    }
  }

  return Array.from(besoinsMap.values()).sort(
    (a, b) =>
      a.especeId.localeCompare(b.especeId) ||
      (a.semainePlantation ?? Infinity) - (b.semainePlantation ?? Infinity)
  )
}

/**
 * Recupere les associations de cultures (planches voisines)
 */
export async function getAssociations(
  userId: string,
  annee: number
): Promise<AssociationCulture[]> {
  // QA cmsbterw9 — une culture « en récolte » occupe encore la planche : elle
  // compte comme voisine (les terminées restent hors jeu).
  const culturesPrevues = await getCulturesPrevues(userId, annee, { inclureEnRecolte: true })

  // Bug cmp8sbe6d (Marc 2026-05-16) — Avant : on lisait uniquement le champ
  // CSV `planchesInfluencees` qui n'est exposé nulle part dans l'UI, donc
  // 0/19 cultures avaient des voisins en permanence. On dérive désormais les
  // voisinages automatiquement à partir des positions géographiques :
  // deux planches sont voisines si leurs bounding boxes se touchent
  // (distance ≤ 2 m). Le champ CSV reste prioritaire s'il est renseigné.
  const planches = await prisma.planche.findMany({
    where: { userId },
    select: {
      id: true,
      nom: true,
      ilot: true,
      planchesInfluencees: true,
      posX: true,
      posY: true,
      largeur: true,
      longueur: true,
      rotation2D: true,
    },
  })

  // Durée de récolte des itinéraires : sans elle on ne sait pas jusqu'à quand
  // une culture occupe sa planche, donc si deux cultures cohabitent.
  const itpIds = Array.from(new Set(culturesPrevues.map(c => c.itpId).filter((id): id is string => !!id)))
  const itps = itpIds.length
    ? await prisma.iTP.findMany({
        where: { id: { in: itpIds } },
        select: { id: true, semaineRecolte: true, semaineRecolteFin: true, dureeRecolte: true },
      })
    : []
  const recolteParItp = new Map(itps.map(i => [i.id, semainesDeRecolte(i)]))
  const autresSaisons = await chargerVoisinesAutresSaisons(userId, annee)

  // Une seule lecture des règles pour toutes les espèces de l'année (alias,
  // groupes et familles compris), puis évaluation en mémoire.
  const especeIds = Array.from(new Set([...culturesPrevues, ...autresSaisons].map(c => c.especeId).filter((id): id is string => !!id)))
  const contexte = await chargerContexteEspeces(prisma, especeIds, userId)
  const alertes = especeIds.length >= 2
    ? evaluerAssociations(
        await prisma.association.findMany({
          where: whereAssociationsConcernant(especeIds, contexte, userId),
          include: includeDetailsEvaluation(userId),
        }),
        especeIds,
        contexte
      )
    : []

  const semaine = semainesDepuis(annee)
  // Géométrie (rotation comprise), chevauchement des périodes, cultures d'une
  // même planche : voir `assemblerAssociations`.
  return assemblerAssociations(
    culturesPrevues.map(c => ({
      plancheId: c.plancheId,
      plancheRef: c.plancheRef,
      ilot: c.ilot,
      especeId: c.especeId,
      semaineSemis: c.semaineSemis,
      semainePlantation: c.semainePlantation,
      semaineRecolte: c.semaineRecolte,
      // FB D10 : la fin de récolte enregistrée fait foi ; la durée de
      // l'itinéraire n'est que le repli d'une culture sans fin connue.
      semainesRecolte: semainesRecolteEffectives(
        c.cultureDateRecolte,
        c.cultureFinRecolte,
        c.itpId ? recolteParItp.get(c.itpId) ?? null : null
      ),
      // FB-R5U369 : l'ail d'octobre se récolte l'an prochain, et n'a jamais côtoyé la fève de ce printemps.
      dates: { debut: c.cultureDebut ? semaine(c.cultureDebut) : null, recolte: c.cultureDateRecolte ? semaine(c.cultureDateRecolte) : null },
      sansFin: c.cultureSansFin,
    })),
    planches,
    alertes,
    new Map(Array.from(contexte, ([id, info]) => [id, info.nom])),
    autresSaisons
  )
}

/** Semaine d'une date comptée depuis la semaine 1 de l'année : 0 ou moins avant elle, au-delà de 52 après. */
function semainesDepuis(annee: number) {
  const semaineUn = new Date(annee, 0, 4, 12)
  return (d: Date) => differenceInCalendarISOWeeks(midiDuJourCivil(d) ?? d, semaineUn) + 1
}

/** Cultures d'autres saisons encore sur leur planche pendant l'année affichée, sur leurs seules dates réelles. */
async function chargerVoisinesAutresSaisons(userId: string, annee: number): Promise<CultureAutreSaison[]> {
  const cultures = await prisma.culture.findMany({
    where: { userId, terminee: null, plancheId: { not: null }, OR: [{ annee: { not: annee } }, { annee: null }] },
    select: { annee: true, especeId: true, dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true, terminee: true, espece: { select: { vivace: true } }, planche: { select: { nom: true } } },
  })
  const semaine = semainesDepuis(annee)
  return cultures.flatMap((c) => {
    const occupee = periodeOccupee(c)
    if (!occupee || !c.planche?.nom) return []
    const periode: [number, number] = [semaine(occupee.du), occupee.au ? semaine(occupee.au) : Infinity]
    return periode[1] >= 1 && periode[0] <= getISOWeeksInYear(new Date(annee, 6, 1)) ? [{ plancheId: c.planche.nom, especeId: c.especeId, saison: c.annee, periode }] : []
  })
}

/** Les propositions du moment pour les années des lignes qui portent une `vue` ; `null` si aucune n'en porte. */
async function vuesDesPropositionsActuelles(userId: string, lignes: readonly LigneLot[]): Promise<Set<string> | null> {
  const annees = [...new Set(lignes.filter((l) => l.vue !== undefined).map((l) => l.annee))]
  if (!annees.length) return null
  const vues = new Set<string>()
  for (const annee of annees) {
    const { cultures, etapesNonSuivies } = await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, { includeAllCultures: true })
    for (const l of [...cultures.filter((c) => !c.existante), ...etapesNonSuivies]) vues.add(vueProposition(l))
  }
  return vues
}

/** Lignes d'un lot de création, telles que l'écran « Créer les cultures » les envoie ; `vue` : la proposition affichée. */
type LigneLot = { plancheId: string; plancheRef?: string | null; itpId: string; annee: number; varieteId?: string; vue?: string }

type ResultatLot = {
  created: number
  cultures: { id: number; plancheId: string; especeId: string }[]
  ignorees: { plancheId: string; itpId: string; motif: string }[]
  /** Lignes créées sans que l'occupation de la planche ait pu être vérifiée. */
  avertissements: { plancheId: string; itpId: string; message: string }[]
}

/** Durée laissée à un lot complet (500 lignes, deux requêtes chacune). */
const DELAI_LOT_MS = 60_000

/**
 * Cree les cultures en batch a partir des cultures prevues.
 *
 * Relecture du 2026-11-12 — le lot est une transaction, sous un verrou
 * consultatif par exploitation :
 * - une erreur en ligne N annule les lignes 1 à N-1 (elles restaient créées,
 *   derrière une réponse 500 qui n'en disait rien) ;
 * - deux envois simultanés du même lot ne créent plus chaque culture en double :
 *   le second attend le premier, puis lit ses cultures (« déjà une culture »,
 *   occupation des planches) ;
 * - la création unitaire (POST /api/cultures) prend le même verrou et relit
 *   l'occupation de la planche sous ce verrou : elle ne s'intercale plus.
 */
export async function creerCulturesBatch(userId: string, cultures: LigneLot[]): Promise<ResultatLot> {
  // Lecture seule, hors transaction : la zone ne dépend pas des cultures.
  const userZone = await zoneEffectiveUser(prisma, userId)
  // Relues avant toute création : deux itinéraires d'une même étape ne se périment pas l'un l'autre. Et
  // hors de la transaction : elle ne demande pas d'autres connexions pendant qu'elle tient le verrou.
  const propositions = await vuesDesPropositionsActuelles(userId, cultures)
  return prisma.$transaction(
    async (tx) => {
      await verrouillerOccupationExploitation(tx, userId)
      return creerCulturesDuLot(tx, userId, userZone, cultures, propositions)
    },
    { timeout: DELAI_LOT_MS, maxWait: DELAI_LOT_MS }
  )
}

async function creerCulturesDuLot(
  tx: Prisma.TransactionClient,
  userId: string,
  userZone: Awaited<ReturnType<typeof zoneEffectiveUser>>,
  cultures: LigneLot[],
  /** Propositions du moment (`vuesDesPropositionsActuelles`) ; `null` : aucune ligne ne dit ce que l'écran montrait. */
  propositions: Set<string> | null = null
): Promise<ResultatLot> {
  const results: { id: number; plancheId: string; especeId: string }[] = []
  // Quatre motifs faisaient jusqu'ici disparaître une ligne en silence : la
  // réponse annonçait « 3 cultures créées » sur 5 demandées sans dire lesquelles
  // ni pourquoi. Même famille que la QA cmsw8wni8 (2 cultures absentes du
  // total) : on n'écarte plus rien sans le nommer.
  const ignorees: { plancheId: string; itpId: string; motif: string }[] = []
  const avertissements: { plancheId: string; itpId: string; message: string }[] = []

  // Recuperer les ITPs pour avoir les infos necessaires
  const itpIds = [...new Set(cultures.map(c => c.itpId))]
  // Le correctif IDOR de 2026-07 avait borné la résolution des PLANCHES à
  // celles de l'utilisateur (cf. plus bas) mais laissé l'ITP en accès libre :
  // n'importe quel identifiant faisait l'affaire, y compris l'itinéraire privé
  // d'un autre membre ou un itinéraire retiré du service.
  const itps = await tx.iTP.findMany({
    where: { AND: [{ id: { in: itpIds } }, whereItpUtilisable(userId)] },
    include: { espece: true },
  })
  const itpMap = new Map(itps.map(itp => [itp.id, itp]))
  // revue-adv-183 : `vivace` de l'espèce réelle de chaque culture (celle de
  // l'itinéraire), lue dans le référentiel visible du compte comme au POST.
  const vivaceParEspece = await lireVivaceEspeces(
    tx, userId, itps.map(itp => itp.especeId).filter((id): id is string => !!id)
  )

  // Resolve planche noms to cuid IDs
  const plancheNoms = [...new Set(cultures.map(c => c.plancheId))]
  const plancheRefs = [...new Set(cultures.map(c => c.plancheRef).filter((ref): ref is string => !!ref))]
  // Résolution par nom OU par id, mais UNIQUEMENT parmi les planches de
  // l'utilisateur (audit 2026-07, #42 IDOR : le fallback sur l'id brut du
  // client permettait de rattacher une culture à la planche d'un autre compte).
  // Cultures en place lues comme la création unitaire (selectCulturesOccupation) :
  // même verdict d'occupation que POST /api/cultures (revue du 2026-10-11).
  const planchesDb = await tx.planche.findMany({
    where: { userId, OR: [{ nom: { in: plancheNoms } }, { id: { in: [...plancheNoms, ...plancheRefs] } }] },
    select: {
      id: true,
      nom: true,
      largeur: true,
      longueur: true,
      cultures: { where: { terminee: null }, select: selectCulturesOccupation },
    },
  })
  const plancheNomToId = new Map(planchesDb.map(p => [p.nom, p.id]))
  const plancheIdsUser = new Set(planchesDb.map(p => p.id))
  const plancheParId = new Map(planchesDb.map(p => [p.id, p]))

  // Revue du 2026-11-11 — la variété envoyée par le client était écrite telle
  // quelle : n'importe quel identifiant passait, y compris la variété privée
  // d'un autre compte ou celle d'une autre espèce. Même règle que POST
  // /api/cultures : visible du compte ET rattachée à l'espèce de l'itinéraire.
  const varieteIdsDemandees = [
    ...new Set(cultures.map(c => c.varieteId).filter((v): v is string => !!v)),
  ]
  const varietesVisibles = varieteIdsDemandees.length
    ? await tx.variete.findMany({
        where: { AND: [{ id: { in: varieteIdsDemandees } }, visibiliteReferentiel(userId)] },
        select: { id: true, especeId: true },
      })
    : []
  const especeParVariete = new Map(varietesVisibles.map(v => [v.id, v.especeId]))
  // Variété de repli « Non spécifiée », résolue une fois par espèce du lot.
  const varieteRepliParEspece = new Map<string, string>()

  for (const culture of cultures) {
    const itp = itpMap.get(culture.itpId)
    if (!itp) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: "itinéraire introuvable, privé ou retiré du service",
      })
      continue
    }
    if (!itp.especeId) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: "itinéraire sans espèce rattachée",
      })
      continue
    }
    // Même règle que POST /api/cultures : une espèce introuvable ou privée
    // d'une autre exploitation ne porte aucune culture.
    const especeVivace = vivaceParEspece.get(itp.especeId)
    if (especeVivace === undefined) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: "espèce de l'itinéraire introuvable ou privée",
      })
      continue
    }
    const vivace = vivaceACreer(especeVivace)
    const itpCalibre = appliquerDecalageItp(
      itp,
      decalageItpPourLecteur(itp, userZone, userId)
    )

    // Resolve planche nom → cuid (appartenance vérifiée : nom OU id de l'user)
    // L'identifiant d'abord : la planche que l'écran montrait, même renommée ;
    // jamais une autre planche qui aurait repris son nom entre-temps (D159).
    const plancheCuidId = culture.plancheRef
      ? (plancheIdsUser.has(culture.plancheRef) ? culture.plancheRef : null)
      : plancheNomToId.get(culture.plancheId)
        ?? (plancheIdsUser.has(culture.plancheId) ? culture.plancheId : null)
    if (!plancheCuidId) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: culture.plancheRef
          ? "planche supprimée depuis l'ouverture de la page : actualisez-la"
          : "planche inconnue dans votre exploitation",
      })
      continue
    }

    // Verifier si la culture existe deja
    const existing = await tx.culture.findFirst({
      where: {
        userId,
        plancheId: plancheCuidId,
        especeId: itp.especeId,
        annee: culture.annee,
      },
    })

    if (existing) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        // Nom affiché : l'identifiant d'une espèce personnelle est un cuid.
        motif: `déjà une culture de ${itp.espece?.nom ?? itp.especeId} sur cette planche en ${culture.annee}`,
      })
      continue
    }

    // Après le contrôle d'existence : créée entre-temps sur un autre poste, la culture se dit « déjà là ».
    // La proposition cochée n'est plus celle du plan : rien n'est créé pour elle, la liste relue montre la nouvelle.
    // Une culture hors plan reste possible, volontairement, par « Nouvelle culture ».
    if (culture.vue !== undefined && propositions && !propositions.has(culture.vue)) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: "le plan de rotation de cette planche a changé depuis l’affichage : cette proposition n’est plus la sienne",
      })
      continue
    }

    if (culture.varieteId && especeParVariete.get(culture.varieteId) !== itp.especeId) {
      ignorees.push({
        plancheId: culture.plancheId,
        itpId: culture.itpId,
        motif: "variété introuvable, privée ou rattachée à une autre espèce",
      })
      continue
    }

    // Calculer les dates a partir des semaines
    const annee = culture.annee
    // Chronologie : récolte/plantation antérieures au semis tombent l'année suivante.
    // QA cmsfxvbab — 173 ITP du référentiel n'ont ni semaine de semis ni semaine
    // de plantation : la culture concrétisée n'obtenait qu'une date de récolte,
    // sans début de cycle (état « Non défini », aucun décrément de semences).
    // La fenêtre d'implantation sert de jalon de semis.
    // QA cmswxqnaz — ce chemin écrit des dates en base, relues en semaine ISO :
    // les jalons sont des lundis de semaine ISO (jan. 4).
    //
    // Revue du 2026-11-11 — même calcul que la création unitaire
    // (`datesDepuisItp`). L'ancien report « + 52 semaines » tombait une semaine
    // trop tôt quand l'année de départ compte 53 semaines ISO (2026, 2032 :
    // semis S45, plantation S05 posée au 25/01/2027, en S04), et ignorait les
    // itinéraires pluriannuels (récolte sept jours après la plantation d'un
    // arbre). Ici chaque jalon est replacé à SA semaine de l'année suivante.
    const {
      dateSemis: semisLocal,
      datePlantation: plantationLocale,
      dateRecolte: recolteLocale,
    } = datesDepuisItp(annee, itpCalibre)
    // Fenêtre de récolte dérivée de l'itinéraire, comme à la création unitaire
    // (décalage en jours civils locaux, avant la conversion ci-dessous).
    const finRecolteLocale = finRecolteDepuisItp(recolteLocale, itpCalibre)
    // Ticket QA cmvnulry1 (2026-10-25) — `semaineVersDate` rend un minuit
    // LOCAL : écrit tel quel, le semis du lundi 12/04/2027 était stocké le
    // 11/04 à 22:00 UTC, que le Registre de culture (jour UTC) affichait au
    // 11 avr. alors que la fiche (jour local) disait le 12. Une date au jour
    // seul s'écrit à minuit UTC, comme une saisie « Nouvelle culture ».
    const dateSemis = dateJourSeul(semisLocal)
    const datePlantation = dateJourSeul(plantationLocale)
    const dateRecolte = dateJourSeul(recolteLocale)
    const finRecolte = dateJourSeul(finRecolteLocale)

    // QA cmv29cg0h — une culture concrétisée depuis la rotation arrivait sans
    // longueur, espacement ni quantité : la fiche affichait des champs vides
    // et la liste « — », alors que la création unitaire (NewCultureDialog)
    // reprend la longueur de la planche, l'espacement de l'itinéraire et en
    // déduit les plants. Même règle ici : longueur de la planche, espacement
    // sur le rang de l'ITP (cm), quantité = rangs × plants par rang.
    const planche = plancheParId.get(plancheCuidId)
    const longueur = planche?.longueur ?? null
    const espacement = itp.espacement && itp.espacement > 0 ? Math.round(itp.espacement) : null
    const nbPlants = calculerNbPlants(longueur, null, itp.nbRangs, espacement)
    const quantite = nbPlants > 0 ? nbPlants : null

    // Revue du 2026-10-11 (QA cmv2r1v63, cmv2r2rl8) — même règle d'occupation
    // que POST /api/cultures : « Créer quand même » une étape de rotation sur
    // une planche déjà occupée ne contourne plus le refus de largeur.
    if (planche) {
      const verdict = evaluerOccupationPlanche({
        planche: { largeur: planche.largeur, longueur: planche.longueur },
        culturesEnPlace: planche.cultures,
        espacementRangs: itp.espacementRangs ?? null,
        nbRangs: itp.nbRangs,
        longueur,
        debut: debutOccupation({ dateSemis, datePlantation }),
        fin: finDeCycle({ dateRecolte, finRecolte }),
        vivace,
      })
      // Espacement entre rangs inconnu : créée, mais dite (la création
      // unitaire rend le même avertissement).
      if (!verdict.verifie) {
        avertissements.push({
          plancheId: culture.plancheId,
          itpId: culture.itpId,
          message: verdict.avertissement,
        })
      }
      if (verdict.verifie && !verdict.possible) {
        const ajustement = verdict.ajustements.find((a) => a.reduireRangs)
        ignorees.push({
          plancheId: culture.plancheId,
          itpId: culture.itpId,
          motif: `${verdict.message}${ajustement ? `. Créez-la depuis « Nouvelle culture » en réduisant à ${ajustement.reduireRangs} rang${ajustement.reduireRangs! > 1 ? "s" : ""}` : ""}`,
        })
        continue
      }
    }

    // Aucune culture ne reste sans variété (règle de POST /api/cultures) : à
    // défaut de variété demandée, celle de repli de l'espèce.
    let varieteId = culture.varieteId || null
    if (!varieteId) {
      varieteId = varieteRepliParEspece.get(itp.especeId) ?? (await ensurePlaceholderVariete(itp.especeId, tx))
      varieteRepliParEspece.set(itp.especeId, varieteId)
    }

    // Creer la culture
    const newCulture = await tx.culture.create({
      data: {
        userId,
        especeId: itp.especeId,
        varieteId,
        itpId: culture.itpId,
        plancheId: plancheCuidId,
        annee: culture.annee,
        dateSemis,
        datePlantation,
        dateRecolte,
        finRecolte,
        nbRangs: itp.nbRangs,
        longueur,
        espacement,
        quantite,
        // Espèce gourmande en eau : à irriguer, comme à la création unitaire.
        aIrriguer: aIrriguerALaCreation(undefined, itp.espece),
      },
    })
    // Une seconde ligne du même lot sur cette planche compte celle-ci.
    planche?.cultures.push({
      id: newCulture.id,
      espece: { id: itp.especeId, vivace: especeVivace },
      dateSemis,
      datePlantation,
      dateRecolte,
      finRecolte,
      nbRangs: itp.nbRangs,
      longueur,
      itp: { espacementRangs: itp.espacementRangs ?? null },
    })

    // Pas de décrément automatique du stock de semences ici.
    //
    // Ce chemin en portait un, mort depuis toujours : la culture est créée
    // sans `longueur`, dont dépendaient les deux formules — aucun gramme n'a
    // jamais bougé par « Créer les cultures », là où le formulaire unitaire
    // débitait. Le stock est désormais tenu par le seul écran Semences, qui
    // affiche le besoin et le manque (cf. POST /api/cultures).

    results.push({
      id: newCulture.id,
      plancheId: culture.plancheId, // Keep nom for display
      especeId: itp.especeId,
    })
  }

  return {
    created: results.length,
    cultures: results,
    ignorees,
    avertissements,
  }
}

/**
 * Statistiques de planification
 */
export async function getStatsPlanification(userId: string, annee: number) {
  const [{ cultures: culturesPrevues, etapesNonSuivies }, recoltesPrevues] = await Promise.all([
    getCulturesPrevuesEtEtapesNonSuivies(userId, annee, { includeAllCultures: true }),
    getRecoltesPrevues(userId, annee, 'mois'),
  ])

  // Bug #2 (testeur) — Le compteur « Cultures prévues » affichait 24 (longueur
  // de `culturesPrevues` qui inclut les cultures DÉRIVÉES des rotations non
  // encore créées en base) alors que la liste « Cultures » montre 22 (cultures
  // réellement créées). On aligne le chiffre mis en avant sur les cultures
  // créées ; les cultures planifiées via rotation restent exposées via
  // `culturesACreer` (sous-libellé « X à créer »).
  const culturesExistantes = culturesPrevues.filter(c => c.existante).length
  const culturesACreer = culturesPrevues.length - culturesExistantes
  const totalCultures = culturesExistantes
  const surfaceTotale = culturesPrevues.reduce((sum, c) => sum + c.surface, 0)
  const recoltesTotales = recoltesPrevues.reduce((sum, r) => sum + r.totalKg, 0)

  // Especes uniques (projection rotation/ITP)
  const especesUniques = new Set(culturesPrevues.map(c => c.especeId).filter(Boolean))

  // BUG-14 — Variétés réellement planifiées : on compte les variétés
  // distinctes des `Culture` créées en base pour l'année (pas les
  // détails de rotation, qui multiplient × N le compteur). On filtre
  // aussi les variétés null (cultures pour lesquelles le maraîcher n'a
  // pas encore choisi une variété précise).
  // Bug R6 : exclure les variétés « placeholder » (« Non spécifiée ») du compteur.
  const cultureRows = await prisma.culture.findMany({
    where: { userId, annee, varieteId: { not: null }, variete: { isPlaceholder: false } },
    select: { varieteId: true, especeId: true },
    distinct: ['varieteId'],
  })
  const nbVarietes = cultureRows.length
  const especesAvecVariete = new Set(cultureRows.map(c => c.especeId).filter(Boolean))

  return {
    totalCultures,
    culturesExistantes,
    culturesACreer,
    // QA cmv2r2rl8 — un plan « prêt » ne doit pas taire une étape de rotation
    // que la planche ne suit pas.
    etapesRotationNonSuivies: etapesNonSuivies.length,
    surfaceTotale: Math.round(surfaceTotale * 100) / 100,
    recoltesTotales: Math.round(recoltesTotales * 100) / 100,
    nbEspeces: especesUniques.size,
    nbVarietes,
    nbEspecesAvecVariete: especesAvecVariete.size,
  }
}
