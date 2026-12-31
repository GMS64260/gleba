/**
 * Les apports d'engrais et d'amendements d'une ferme, sous une seule forme.
 *
 * Deux tables portent un apport, jamais la même ligne dans les deux :
 * - `Intervention` de type « fertilisation » : tout ce qui se saisit (journal,
 *   assistant), relié ou non à un fertilisant du catalogue ;
 * - `Fertilisation` : ce qui vient d'un import, d'une restauration ou de la
 *   ferme de démonstration.
 * L'historique d'une planche n'affichait que la seconde, donc jamais ce qu'on
 * venait de noter. Tout écran qui compte de l'azote passe désormais par ici,
 * pour que la planche, le registre et le bilan additionnent la même chose.
 * Lecture en base : `charger-apports.ts`.
 */
import { anneeCivile } from "@/lib/jour-civil"
import { NATURE_LIQUIDE, nDisponibleParDefaut } from "./natures"
import { ELEMENTS, elementsKg, masseKg, type Element, type ElementsKg, type RaisonNonCalcule, type Teneurs } from "./quantites"

/** Ce qu'il faut lire d'un fertilisant pour nommer et compter ses apports. */
export interface FertilisantLu extends Teneurs {
  /** Clé technique, jamais affichée : le nom vit dans `nom`. */
  id: string
  nom: string
  type: string | null
  densite: number | null
  /** Part de l'azote disponible l'année de l'apport, en % ; `null` si elle n'est pas renseignée. */
  nDisponiblePct: number | null
}

/** Une fiche telle que le sélecteur d'une saisie et l'écran des fertilisants la reçoivent. */
export interface FertilisantCatalogue extends FertilisantLu {
  /** Vrai pour une fiche de la ferme, faux pour une fiche du catalogue Gleba. */
  personnel: boolean
  description: string | null
  /** Faux pour une fiche retirée des listes de choix. */
  actif: boolean
}

/** Sélection Prisma correspondante. */
export const SELECT_FERTILISANT_LU = { id: true, nom: true, type: true, n: true, p: true, k: true, densite: true, nDisponiblePct: true } as const

export interface Apport extends ElementsKg {
  /** Unique entre les deux tables : « intervention:12 », « import:7 ». */
  cle: string
  source: "intervention" | "import"
  id: number
  date: Date
  plancheId: string | null
  /** Culture nommée par la saisie ; `null` pour un apport fait à la planche. */
  cultureId: number | null
  fertilisantId: string | null
  /** Nom du fertilisant du catalogue, sinon l'intrant tel qu'il a été noté. */
  libelle: string
  quantite: number | null
  unite: string | null
  /** Kilos de produit brut ; `null` si l'unité ou la densité ne permet pas de les calculer. */
  kg: number | null
  /** Pourquoi N, P2O5 et K2O ne sont pas comptés ; `null` quand ils le sont. */
  nonCalcule: RaisonNonCalcule | null
  /**
   * Kilos d'azote que la culture peut prélever l'année de l'apport : l'azote
   * total (`n`) fois la part disponible du produit. `null` quand `n` l'est.
   */
  nDisponible: number | null
}

/**
 * Part de l'azote d'un produit disponible l'année de l'apport, entre 0 et 1 :
 * celle de sa fiche, sinon le repère de sa nature, sinon tout l'azote. Compter
 * tout l'azote d'un produit mal connu, c'est annoncer un manque plus petit :
 * le bilan ne pousse jamais à épandre davantage sur une supposition.
 */
export function partAzoteDisponible(fertilisant: Pick<FertilisantLu, "type" | "nDisponiblePct">): number {
  const pourCent = fertilisant.nDisponiblePct ?? nDisponibleParDefaut(fertilisant.type) ?? 100
  return Math.min(Math.max(pourCent, 0), 100) / 100
}

const azoteDisponible = (n: number | null, fertilisant: FertilisantLu | null): number | null =>
  n === null || !fertilisant ? null : n * partAzoteDisponible(fertilisant)

export interface InterventionFertilisation {
  id: number
  date: Date
  cultureId: number | null
  intrantNom: string | null
  intrantQuantite: number | null
  intrantUnite: string | null
  fertilisant: FertilisantLu | null
}

export const INTRANT_SANS_NOM = "Intrant non précisé"

/** Type d'intervention qui porte un apport d'engrais ou d'amendement. */
export const TYPE_FERTILISATION = "fertilisation"

/**
 * Vrai pour une fertilisation, quelle que soit la casse laissée par un import.
 * Même comparaison que les requêtes (`equals`, casse ignorée) et que la
 * migration (`lower(type)`) : un écran ne chiffre pas une ligne que les totaux
 * ignorent. La saisie retire les espaces autour du type (`validations/intervention.ts`).
 */
export function estFertilisation(type: string | null | undefined): boolean {
  return (type ?? "").toLowerCase() === TYPE_FERTILISATION
}

/** Une fertilisation du journal, sur la planche que la lecture lui a trouvée. */
export function apportDIntervention(i: InterventionFertilisation, plancheId: string | null): Apport {
  const masse = masseKg({ quantite: i.intrantQuantite, unite: i.intrantUnite, densite: i.fertilisant?.densite })
  const elements = elementsKg(i.fertilisant ? masse.kg : null, i.fertilisant)
  return {
    cle: `intervention:${i.id}`,
    source: "intervention",
    id: i.id,
    date: i.date,
    plancheId,
    cultureId: i.cultureId,
    fertilisantId: i.fertilisant?.id ?? null,
    libelle: i.fertilisant?.nom ?? (i.intrantNom?.trim() || INTRANT_SANS_NOM),
    quantite: i.intrantQuantite,
    unite: i.intrantUnite,
    kg: masse.kg,
    nonCalcule: i.fertilisant ? masse.raison : "sans_fertilisant",
    ...elements,
    nDisponible: azoteDisponible(elements.n, i.fertilisant),
  }
}

/**
 * Unité d'une `Fertilisation` importée, dont la table ne garde pas l'unité :
 * des litres pour un fertilisant de type « liquide », des kilos sinon. Règle
 * déjà appliquée par la liste des interventions et le registre de culture.
 */
export function uniteImportee(typeFertilisant: string | null | undefined): "L" | "kg" {
  return typeFertilisant === NATURE_LIQUIDE ? "L" : "kg"
}

export interface FertilisationImportee {
  id: number
  date: Date
  plancheId: string
  quantite: number
  fertilisant: FertilisantLu
}

export function apportImporte(f: FertilisationImportee): Apport {
  const unite = uniteImportee(f.fertilisant.type)
  const masse = masseKg({ quantite: f.quantite, unite, densite: f.fertilisant.densite })
  const elements = elementsKg(masse.kg, f.fertilisant)
  return {
    cle: `import:${f.id}`,
    source: "import",
    id: f.id,
    date: f.date,
    plancheId: f.plancheId,
    cultureId: null,
    fertilisantId: f.fertilisant.id,
    libelle: f.fertilisant.nom,
    quantite: f.quantite,
    unite,
    kg: masse.kg,
    nonCalcule: masse.raison,
    ...elements,
    nDisponible: azoteDisponible(elements.n, f.fertilisant),
  }
}

/** Ce qu'une ligne de liste dit d'un apport : ses kilos d'éléments, ou pourquoi ils manquent. */
export interface PoidsApport extends ElementsKg {
  nonCalcule: RaisonNonCalcule | null
}

export function poidsApport({ n, p2o5, k2o, nonCalcule }: Apport): PoidsApport {
  return { n, p2o5, k2o, nonCalcule }
}

export interface TotalElements {
  /** Somme des apports comptés, en kilos. */
  n: number
  p2o5: number
  k2o: number
  /** Éléments dont un apport au moins n'a pas pu être compté : leur total est un minimum. */
  partiels: Element[]
  /** Nombre d'apports additionnés, comptés ou non. */
  apports: number
}

/** Somme élément par élément. Un apport non compté ne vaut pas zéro : il rend le total partiel. */
export function totaliser(apports: readonly ElementsKg[]): TotalElements {
  const total: TotalElements = { n: 0, p2o5: 0, k2o: 0, partiels: [], apports: apports.length }
  for (const element of ELEMENTS) {
    let partiel = false
    for (const apport of apports) {
      const kg = apport[element]
      if (kg === null) partiel = true
      else total[element] += kg
    }
    if (partiel) total.partiels.push(element)
  }
  return total
}

/**
 * Totaux par année civile de l'apport, la plus récente d'abord. C'est le
 * classement d'un journal ; un bilan range plutôt l'apport avec la culture
 * qu'il nourrit (un fumier d'octobre sert la culture du printemps suivant).
 */
export function totauxParAnnee<T extends ElementsKg & { date: Date | string }>(apports: readonly T[]): { annee: number; total: TotalElements }[] {
  const parAnnee = new Map<number, T[]>()
  for (const apport of apports) {
    const annee = anneeCivile(apport.date)
    if (annee === null) continue
    const liste = parAnnee.get(annee)
    if (liste) liste.push(apport)
    else parAnnee.set(annee, [apport])
  }
  return [...parAnnee.entries()].sort((a, b) => b[0] - a[0]).map(([annee, liste]) => ({ annee, total: totaliser(liste) }))
}
