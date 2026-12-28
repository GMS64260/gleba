/**
 * Détection PURE des conditions à risque (météo + irrigation).
 *
 * Consomme les données déjà fetchées par `@/lib/meteo` (fetchOpenMeteoForecast,
 * fetchOpenMeteoHistory) — aucune duplication des appels API ici.
 *
 * Seuils calibrés pour des NOTIFICATIONS par email (donc volontairement plus
 * exigeants que les alertes in-app de `meteo-agro.genererAlertesMeteo` :
 * un email pour 19 km/h de vent serait du spam) :
 *   - gel         : tempMin <= 0 °C
 *   - canicule    : tempMax >= 35 °C
 *   - vent fort   : windSpeedMax >= 50 km/h
 *   - pluie abondante : precipitation >= 20 mm/jour
 *   - orage       : code WMO courant 95/96/99 (orage, grêle)
 */

import type { MeteoActuelle, MeteoPrevision } from "@/lib/meteo"
import { DUREE_CULTURE_DEFAUT } from "@/lib/plan-croissance"
import { jourLocalISO } from "@/lib/jour-civil"
import type { AlerteMeteoNotification, AlerteUrgente, TypeAlerteMeteo } from "./types"
import { lienVarieteFicheEspece } from "@/lib/especes/fiche-url"
import { accorderGraines } from "@/lib/stocks/affichage-stock-variete"
import { formatNombre } from "@/lib/format-utils"

export const SEUILS_METEO = {
  gel: { tempMin: 0, danger: -3 },
  canicule: { tempMax: 35, danger: 40 },
  ventFort: { vitesse: 50, danger: 70 },
  pluieAbondante: { mm: 20, danger: 40 },
  codesOrage: [95, 96, 99] as readonly number[],
} as const

/** Code WMO d'un orage avec grêle (danger). */
const CODES_GRÊLE = [96, 99]

function todayIso(): string {
  return jourLocalISO(new Date())
}

/**
 * Détecte les alertes météo notifiables sur l'horizon demandé (défaut : tous
 * les jours de la prévision). En temps réel on limite à 48 h ; le résumé du
 * matin utilise la journée courante.
 */
export function detecterAlertesMeteo(
  previsions: MeteoPrevision[],
  current: MeteoActuelle | null = null,
  options: {
    horizonJours?: number
    seuils?: {
      gel?: number
      canicule?: number
      ventFort?: number
      pluieAbondante?: number
    }
  } = {}
): AlerteMeteoNotification[] {
  const horizon = options.horizonJours ?? previsions.length
  const seuilGel = options.seuils?.gel ?? SEUILS_METEO.gel.tempMin
  const seuilCanicule = options.seuils?.canicule ?? SEUILS_METEO.canicule.tempMax
  const seuilVentFort = options.seuils?.ventFort ?? SEUILS_METEO.ventFort.vitesse
  const seuilPluieAbondante = options.seuils?.pluieAbondante ?? SEUILS_METEO.pluieAbondante.mm
  const alertes: AlerteMeteoNotification[] = []

  for (let i = 0; i < Math.min(horizon, previsions.length); i++) {
    const jour = previsions[i]
    if (!jour) continue

    // ── Gel ── (une température absente n'est pas 0 °C : `null <= 0` est vrai)
    if (Number.isFinite(jour.tempMin) && jour.tempMin <= seuilGel) {
      alertes.push({
        type: "gel",
        date: jour.date,
        niveau: jour.tempMin <= SEUILS_METEO.gel.danger ? "danger" : "attention",
        message: `Risque de gel : ${formatNombre(jour.tempMin, 1)}°C prévu`,
        details:
          jour.tempMin <= SEUILS_METEO.gel.danger
            ? "Gel sévère annoncé. Protéger les cultures sensibles (voile d'hivernage, paillage, tunnel). Risque fort pour les semis récents et les arbres en floraison."
            : "Gel léger possible. Surveiller les cultures non protégées et les semis récents ; un voile de protection peut suffire.",
        key: `gel:${jour.date}`,
      })
    }

    // ── Canicule ──
    if (jour.tempMax >= seuilCanicule) {
      alertes.push({
        type: "canicule",
        date: jour.date,
        niveau: jour.tempMax >= SEUILS_METEO.canicule.danger ? "danger" : "attention",
        message: `Canicule : ${formatNombre(jour.tempMax, 1)}°C prévu`,
        details:
          "Augmenter la fréquence d'irrigation, ombrer les cultures sensibles (salades, épinards). Arroser tôt le matin ou le soir pour limiter l'évaporation.",
        key: `canicule:${jour.date}`,
      })
    }

    // ── Vent fort ──
    if (jour.windSpeedMax >= seuilVentFort) {
      alertes.push({
        type: "vent",
        date: jour.date,
        niveau: jour.windSpeedMax >= SEUILS_METEO.ventFort.danger ? "danger" : "attention",
        message: `Vent fort : ${Math.round(jour.windSpeedMax)} km/h attendu`,
        details:
          "Éviter tout traitement phytosanitaire (interdit au-delà de 19 km/h). Brise-vent et tuteurage à vérifier ; reporter les semis en plein vent si possible.",
        key: `vent:${jour.date}`,
      })
    }

    // ── Pluie abondante ──
    if (jour.precipitation >= seuilPluieAbondante) {
      alertes.push({
        type: "pluie",
        date: jour.date,
        niveau: jour.precipitation >= SEUILS_METEO.pluieAbondante.danger ? "danger" : "attention",
        message: `Pluie abondante : ${formatNombre(jour.precipitation, 1)} mm prévus`,
        details:
          "Reporter les semis et plantations si possible ; surveiller l'engorgement des planches et la sensibilité des jeunes plants. L'irrigation des prochains jours sera probablement inutile.",
        key: `pluie:${jour.date}`,
      })
    }
  }

  // ── Orage (conditions actuelles, code WMO) ──
  if (current && SEUILS_METEO.codesOrage.includes(current.weatherCode)) {
    const avecGrêle = CODES_GRÊLE.includes(current.weatherCode)
    alertes.push({
      type: "orage",
      date: todayIso(),
      niveau: avecGrêle ? "danger" : "attention",
      message: `Orage${avecGrêle ? " avec grêle" : ""} en cours : ${current.weatherDescription}`,
      details: avecGrêle
        ? "Risque de grêle : mettre à l'abri les plants les plus précieux, fermer les tunnels. Débrancher les équipements électriques sensibles."
        : "Orage à proximité : couvrir les semis sensibles si possible ; rester attentif aux rafales.",
      key: `orage:${todayIso()}`,
    })
  }

  return alertes
}

/** Nombre maximal de rappels d'arrosage produits par scan utilisateur. */
export const MAX_RAPPELS_IRRIGATIONS = 5

/** Planche à arroser vue par la détection (sous-ensemble d'`ArrosageDuJour`). */
export interface ArrosageCritiqueInput {
  cle: string
  plancheNom: string | null
  especes: string
  urgence: string
  raison: string
}

/** Clé quotidienne anti-redondance d'une planche à arroser. */
export function creerCleRappelIrrigation(cle: string, aujourdHui: Date = new Date()): string {
  return `irrigation-rappel:${cle}:${dateLocaleIso(aujourdHui)}`
}

/**
 * Rappel d'une planche dont le bilan hydrique est CRITIQUE aujourd'hui.
 *
 * Refonte de l'arrosage du 2026-10-10 : remplace les rappels de « passages
 * planifiés en retard », qui envoyaient des courriels pour un plan à cadence
 * fixe que personne ne suivait. Seule l'urgence critique (déficit marqué, des
 * jours sans eau, pas de pluie prévue) mérite un courriel. Pur.
 */
export function rappelsArrosageCritique(
  arrosages: ArrosageCritiqueInput[],
  aujourdHui: Date = new Date(),
): AlerteUrgente[] {
  return arrosages
    .filter((a) => a.urgence === "critique")
    .slice(0, MAX_RAPPELS_IRRIGATIONS)
    .map((a) => {
      const planche = a.plancheNom ?? "sans planche"
      return {
        type: "irrigation-rappel" as const,
        titre: `arrosage planche ${planche}`,
        message: `La planche ${planche}${a.especes ? ` (${a.especes})` : ""} est à arroser aujourd'hui : ${a.raison}`,
        key: creerCleRappelIrrigation(a.cle, aujourdHui),
      }
    })
}

/** Clé utilisée par les cartes météo pour une coordonnée arrondie. */
export function coordKey(lat: number, lng: number): string {
  return `${Math.round(lat * 100)}_${Math.round(lng * 100)}`
}

/** Date locale du serveur (fuseau TZ, ex. Europe/Paris) au format YYYY-MM-DD. */
export function dateLocaleIso(date: Date = new Date()): string {
  return jourLocalISO(date)
}

/** Début de journée locale (minuit) sous forme de Date. */
export function debutDeJournee(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** Fin de journée locale (minuit + 1 jour). */
export function finDeJournee(date: Date = new Date()): Date {
  const start = debutDeJournee(date)
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
}

export function formatDateFr(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  if (!y || !m || !d) return iso
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`
}

/** Jour de la semaine + date en français (ex. « jeudi 13 août »). */
const FORMATTEUR_DATE_LONGUE = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
})

/**
 * Temporalité lisible d'une alerte météo pour le corps de l'email :
 *   - « Aujourd'hui (jeudi 13 août) » si la date est le jour courant,
 *   - « Demain (vendredi 14 août) » si c'est le lendemain,
 *   - « le samedi 15 août » sinon.
 * `reference` ne sert qu'aux tests (rend la fonction déterministe).
 */
export function formaterTemporaliteAlerte(dateIso: string, reference: Date = new Date()): string {
  const [y, m, d] = dateIso.split("-").map(Number)
  if (!y || !m || !d) return dateIso
  const date = new Date(y, m - 1, d)
  const diffJours = Math.round(
    (debutDeJournee(date).getTime() - debutDeJournee(reference).getTime()) / 86400000
  )
  const label = FORMATTEUR_DATE_LONGUE.format(date)
  if (diffJours === 0) return `Aujourd'hui (${label})`
  if (diffJours === 1) return `Demain (${label})`
  return `le ${label}`
}

/** Indication informative du moment de la journée concerné (petite ligne de l'email). */
export function indicationHoraireAlerte(type: TypeAlerteMeteo): string {
  switch (type) {
    case "gel":
      return "Risque de gel en fin de nuit / au lever du jour."
    case "canicule":
      return "Température maximale attendue en début d'après-midi."
    case "vent":
      return "Rafales les plus fortes attendues l'après-midi."
    case "pluie":
      return "Précipitations concentrées sur la journée."
    case "orage":
      return "Orage possible à proximité immédiate."
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Récoltes mûres (issue #16) — maturité calculée depuis le début du cycle
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fenêtre de déclenchement d'une alerte « récolte mûre » : on prévient à
 * J-3 avant la maturité calculée (date semis/plantation + durée culture ITP).
 */
export const FENETRE_RECOLTE_MURE_AVANCE_JOURS = 3

/**
 * Tolérance de dépassement après la maturité (scans manqués, week-end).
 * Au-delà, la culture est soit déjà récoltée, soit oubliée — pas de spam.
 */
export const FENETRE_RECOLTE_MURE_DEPASSEMENT_JOURS = 2

/** Durée de culture (jours) par défaut quand l'ITP de la culture ne la donne pas. */
export const DUREE_CULTURE_FALLBACK_JOURS = DUREE_CULTURE_DEFAUT

const JOUR_MS = 86_400_000

/** Culture potentiellement mûre (données déjà jointes depuis la base). */
export interface CultureRecolteInput {
  id: number
  dateSemis: Date | string | null
  datePlantation: Date | string | null
  /** true → culture déjà récoltée : jamais notifiable. */
  recolteFaite: boolean
  /** Durée de culture en jours de l'ITP rattaché (null → DUREE_CULTURE_FALLBACK_JOURS). */
  dureeCultureJours: number | null
  especeNom: string
  plancheNom: string | null
}

/** Culture détectée comme mûre ou imminente. */
export interface RecolteMure {
  cultureId: number
  especeNom: string
  plancheNom: string | null
  /** Date de maturité calculée (YYYY-MM-DD, fuseau local). */
  dateMaturite: string
  /** Jours restants avant maturité (0 = aujourd'hui, négatif = déjà dépassée). */
  joursRestants: number
  /** Durée de culture utilisée pour le calcul (jours). */
  dureeJours: number
}

function debutJour(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/**
 * Calcule, parmi des cultures actives, celles dont la maturité est atteinte
 * ou imminente. Maturité = date de mise en place (plantation préférée au
 * semis) + durée de culture (ITP de la culture, sinon défaut 90 j).
 *
 * Fenêtre par défaut : [J-3 avant maturité … J+2 après] — voir constantes.
 * Les cultures déjà récoltées sont exclues ; le résultat est trié des plus
 * urgentes aux moins urgentes.
 *
 * Fonction PURE : testable sans Prisma (utilisée par queries.ts pour les
 * alertes temps réel ET le résumé quotidien).
 */
export function calculerRecoltesMures(
  cultures: CultureRecolteInput[],
  aujourdHui: Date = new Date(),
  options: { avanceJours?: number; depassementJours?: number; dureeDefautJours?: number } = {}
): RecolteMure[] {
  const avance = options.avanceJours ?? FENETRE_RECOLTE_MURE_AVANCE_JOURS
  const depassement = options.depassementJours ?? FENETRE_RECOLTE_MURE_DEPASSEMENT_JOURS
  const dureeDefaut = options.dureeDefautJours ?? DUREE_CULTURE_FALLBACK_JOURS

  const reference = debutJour(aujourdHui).getTime()
  const mures: RecolteMure[] = []

  for (const culture of cultures) {
    if (culture.recolteFaite) continue
    const debut = culture.datePlantation ?? culture.dateSemis
    if (!debut) continue
    const debutDate = debut instanceof Date ? debut : new Date(debut)
    if (Number.isNaN(debutDate.getTime())) continue

    const dureeJours = culture.dureeCultureJours ?? dureeDefaut
    if (!Number.isFinite(dureeJours) || dureeJours <= 0) continue

    const maturite = new Date(debutDate.getTime() + dureeJours * JOUR_MS)
    const joursRestants = Math.round((debutJour(maturite).getTime() - reference) / JOUR_MS)
    if (joursRestants > avance || joursRestants < -depassement) continue

    mures.push({
      cultureId: culture.id,
      especeNom: culture.especeNom,
      plancheNom: culture.plancheNom,
      dateMaturite: dateLocaleIso(maturite),
      joursRestants,
      dureeJours,
    })
  }

  return mures.sort((a, b) => a.joursRestants - b.joursRestants)
}

// ─────────────────────────────────────────────────────────────────────────────
// Stocks bas (issue #16) — détection pure
// ─────────────────────────────────────────────────────────────────────────────

/** Entrée de stock variété pour la détection. */
export interface StockVarieteInput {
  id: number
  varieteId: string
  varieteNom: string
  /** Pour le lien vers sa fiche. */
  especeId?: string
  stockGraines: number | null
  /** Nombre de graines compté : null = jamais saisi, 0 = épuisé. */
  stockNbGraines?: number | null
  stockPlants: number | null
  stockMinGraines: number | null
  stockMinNbGraines?: number | null
  stockMinPlants: number | null
  uniteStock: string | null
}

/** Entrée de stock fertilisant pour la détection. */
export interface StockFertilisantInput {
  id: number
  fertilisantId: string
  fertilisantNom: string
  stock: number | null
  stockMin: number | null
}

/** Entrée de stock aliment pour la détection. */
export interface StockAlimentInput {
  id: number
  alimentId: string
  alimentNom: string
  stock: number | null
  stockMin: number | null
}

/** Stock bas détecté (structure interne pour la détection pure). */
export interface StockBasDetecte {
  type: "variete" | "fertilisant" | "aliment"
  stockId: number
  nom: string
  unite: string
  quantite: number
  seuilMin: number
  ratio: number // quantite / seuilMin
  localisation?: string
  /** Où le corriger ; à défaut, la page des stocks. */
  lien?: string
  /** Clé stable : `stock-bas:<type>:<stockId>:<seuilMin>` */
  key: string
}

/**
 * Détecte les stocks de variétés passés sous leur seuil minimum.
 * Ne considère que les stocks ayant un seuil défini (poids, nombre de graines ou plants, > 0)
 * et une quantité actuelle strictement inférieure au seuil.
 */
export function detecterStocksVarietesBas(
  stocks: StockVarieteInput[]
): StockBasDetecte[] {
  const bas: StockBasDetecte[] = []
  for (const stock of stocks) {
    const lien = stock.especeId ? lienVarieteFicheEspece(stock.especeId, stock.varieteId) : undefined
    // Graines au poids
    if (stock.stockMinGraines != null && stock.stockMinGraines > 0 && stock.stockGraines != null) {
      if (stock.stockGraines < stock.stockMinGraines) {
        const unite = stock.uniteStock || "g"
        bas.push({
          type: "variete",
          stockId: stock.id,
          nom: stock.varieteNom,
          unite,
          quantite: stock.stockGraines,
          seuilMin: stock.stockMinGraines,
          lien,
          ratio: stock.stockGraines / stock.stockMinGraines,
          key: `stock-bas:variete:${stock.id}:${stock.stockMinGraines}:graines`,
        })
      }
    }
    // Graines comptées : un seuil à part, sans conversion avec le poids. L'épuisement
    // a sa propre clé : le rappel du passage sous le seuil ne le tait pas.
    if (stock.stockMinNbGraines != null && stock.stockMinNbGraines > 0 && stock.stockNbGraines != null) {
      if (stock.stockNbGraines < stock.stockMinNbGraines) {
        bas.push({
          type: "variete",
          stockId: stock.id,
          nom: stock.varieteNom,
          unite: accorderGraines(stock.stockNbGraines),
          quantite: stock.stockNbGraines,
          seuilMin: stock.stockMinNbGraines,
          lien,
          ratio: stock.stockNbGraines / stock.stockMinNbGraines,
          key: `stock-bas:variete:${stock.id}:${stock.stockMinNbGraines}:nbgraines${stock.stockNbGraines === 0 ? ":epuise" : ""}`,
        })
      }
    }
    // Plants
    if (stock.stockMinPlants != null && stock.stockMinPlants > 0 && stock.stockPlants != null) {
      if (stock.stockPlants < stock.stockMinPlants) {
        bas.push({
          type: "variete",
          stockId: stock.id,
          nom: stock.varieteNom,
          unite: "plants",
          quantite: stock.stockPlants,
          seuilMin: stock.stockMinPlants,
          lien,
          ratio: stock.stockPlants / stock.stockMinPlants,
          key: `stock-bas:variete:${stock.id}:${stock.stockMinPlants}:plants`,
        })
      }
    }
  }
  return bas.sort((a, b) => a.ratio - b.ratio) // les plus critiques d'abord
}

/**
 * Détecte les stocks de fertilisants passés sous leur seuil minimum.
 */
export function detecterStocksFertilisantsBas(
  stocks: StockFertilisantInput[]
): StockBasDetecte[] {
  const bas: StockBasDetecte[] = []
  for (const stock of stocks) {
    if (stock.stockMin != null && stock.stockMin > 0 && stock.stock != null) {
      if (stock.stock < stock.stockMin) {
        bas.push({
          type: "fertilisant",
          stockId: stock.id,
          nom: stock.fertilisantNom,
          unite: "kg/L",
          quantite: stock.stock,
          seuilMin: stock.stockMin,
          ratio: stock.stock / stock.stockMin,
          key: `stock-bas:fertilisant:${stock.id}:${stock.stockMin}`,
        })
      }
    }
  }
  return bas.sort((a, b) => a.ratio - b.ratio)
}

/**
 * Détecte les stocks d'aliments passés sous leur seuil minimum.
 */
export function detecterStocksAlimentsBas(
  stocks: StockAlimentInput[]
): StockBasDetecte[] {
  const bas: StockBasDetecte[] = []
  for (const stock of stocks) {
    if (stock.stockMin != null && stock.stockMin > 0 && stock.stock != null) {
      if (stock.stock < stock.stockMin) {
        bas.push({
          type: "aliment",
          stockId: stock.id,
          nom: stock.alimentNom,
          unite: "kg",
          quantite: stock.stock,
          seuilMin: stock.stockMin,
          ratio: stock.stock / stock.stockMin,
          key: `stock-bas:aliment:${stock.id}:${stock.stockMin}`,
        })
      }
    }
  }
  return bas.sort((a, b) => a.ratio - b.ratio)
}

/**
 * Fusionne et trie tous les stocks bas détectés (tous types confondus).
 * Les plus critiques (ratio le plus bas) en premier.
 */
export function fusionnerStocksBas(...listes: StockBasDetecte[][]): StockBasDetecte[] {
  const tous = listes.flat()
  return tous.sort((a, b) => a.ratio - b.ratio)
}

/**
 * Formate un stock bas pour l'affichage dans l'email/résumé.
 */
export function formaterStockBas(stock: StockBasDetecte): string {
  if (stock.unite.startsWith("graine")) {
    const seuil = `${formatNombre(stock.seuilMin, 0)} ${accorderGraines(stock.seuilMin)}`
    return `${stock.nom} : ${stock.quantite > 0 ? `il reste ${formatNombre(stock.quantite, 0)} ${stock.unite}` : "plus aucune graine"} (seuil ${seuil})`
  }
  const pct = Math.round(stock.ratio * 100)
  return `${stock.nom} : ${formatNombre(stock.quantite, 3)} ${stock.unite} (seuil ${formatNombre(stock.seuilMin, 3)} ${stock.unite}, ${pct}%)`
}

