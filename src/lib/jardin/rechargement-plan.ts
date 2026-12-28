/**
 * Rechargement du plan sans perte des modifications en attente.
 *
 * PLAN-01 (revue Codex du 2026-11-12) : le plan s'écrit 1 s après le dernier
 * geste (`handleSave`, sauvegarde différentielle). Tout rechargement —
 * changement de parcelle, création, suppression, renommage, duplication —
 * remplaçait les tableaux ET la référence sauvegardée par la base : déplacer
 * A puis changer de parcelle avant la sauvegarde effaçait le déplacement, et
 * la sauvegarde suivante annonçait « Plan sauvegardé » sans rien envoyer.
 *
 * Règle : la référence suit la base relue, mais une entité modifiée et pas
 * encore écrite garde ses champs persistés locaux. Si elle sort de la vue
 * (autre parcelle), elle attend dans une file « hors vue » que la sauvegarde
 * suivante envoie. Une entité supprimée ne va jamais en file.
 */

import { entitesModifiees, type EmpreinteEntite } from "./sauvegarde-differentielle"

type Id = string | number
type Entite = { id: Id }

/** Ce qu'aucun champ ne vaut : sa valeur en base n'est pas connue. */
const INCONNU = { inconnu: true }

/** Empreinte, champs changés et report construits sur la MÊME liste de champs persistés. */
export function champsPersistes<T>(champs: readonly (keyof T)[]) {
  const valeurs = (sauvee: string | undefined): unknown[] => (sauvee === undefined ? champs.map(() => INCONNU) : JSON.parse(sauvee))
  /**
   * Champs différents du dernier état connu en base : les seuls à écrire. Envoyée
   * entière, la fiche d'un plan resté ouvert remettait l'état, la note et le prix
   * d'achat corrigés ailleurs entre-temps (revue du 2026-12-28).
   */
  const changes = (entite: T, sauvee: string | undefined): Partial<T> => {
    const avant = valeurs(sauvee)
    const partiel: Partial<T> = {}
    champs.forEach((champ, i) => {
      if (JSON.stringify(avant[i] ?? null) !== JSON.stringify(entite[champ] ?? null)) partiel[champ] = entite[champ]
    })
    return partiel
  }
  return {
    /** Valeurs des champs, dans l'ordre : comparée à la référence sauvée. */
    empreinte: (entite: T) => JSON.stringify(champs.map((champ) => entite[champ])),
    changes,
    /** Valeur en base d'un champ, `undefined` si elle n'est pas connue. */
    enBase: (sauvee: string | undefined, champ: keyof T): unknown => {
      const valeur = valeurs(sauvee)[champs.indexOf(champ)]
      return JSON.stringify(valeur) === JSON.stringify(INCONNU) ? undefined : valeur
    },
    /** Référence une fois ces champs écrits, ou partis sans que l'on sache s'ils le sont. */
    avancer: (sauvee: string | undefined, envoyes: Partial<T>, ecrits: boolean): string => {
      const apres = valeurs(sauvee)
      champs.forEach((champ, i) => { if (champ in envoyes) apres[i] = ecrits ? envoyes[champ] : INCONNU })
      return JSON.stringify(apres)
    },
    /** Version relue en base, avec les champs modifiés ici et pas encore écrits. */
    reporter: (serveur: T, locale: T, sauvee?: string): T => ({ ...serveur, ...changes(locale, sauvee) }),
  }
}

/** Un élément à écrire, réduit à ses champs changés. */
export interface EnvoiPlan<T> { entite: T; champs: Partial<T> }

export interface ResultatRechargement<T> {
  /** Entités à afficher. */
  entites: T[]
  /** Nouvelle référence : l'état relu en base. */
  etatSauve: Map<Id, string>
  /** Modifications non écrites dont l'entité n'est plus affichée. */
  horsVue: Map<Id, T>
}

/** Fonction pure : ne modifie ni `etatSauve` ni `horsVue` reçus. */
export function fusionnerRechargement<T extends Entite>(params: {
  /** Entités relues (éventuellement posées localement pour l'affichage). */
  rechargees: readonly T[]
  /** Empreintes de l'état relu EN BASE (avant tout positionnement local). */
  etatServeur: Map<Id, string>
  /** Entités affichées juste avant le rechargement. */
  locales: readonly T[]
  /** Référence sauvée avant le rechargement. */
  etatSauve: ReadonlyMap<Id, string>
  /** File hors vue avant le rechargement. */
  horsVue: ReadonlyMap<Id, T>
  /** Entités supprimées : leurs modifications n'ont plus lieu d'être écrites. */
  supprimees?: Iterable<Id>
  /**
   * Empreintes des placements faits par l'écran seul (planche sans position
   * posée à l'affichage) : une entité restée à ce placement n'est pas une
   * modification de l'utilisateur. Elle est replacée au prochain affichage et
   * n'entre pas en file : sa position dépend de la vue quittée.
   */
  placementsLocaux?: ReadonlyMap<Id, string>
  empreinte: EmpreinteEntite<T>
  reporter: (serveur: T, locale: T, sauvee?: string) => T
}): ResultatRechargement<T> {
  const enAttente = new Map(params.horsVue)
  for (const locale of entitesModifiees(params.locales, params.etatSauve, params.empreinte)) {
    if (params.placementsLocaux?.get(locale.id) === params.empreinte(locale)) continue
    enAttente.set(locale.id, locale)
  }
  for (const id of params.supprimees ?? []) enAttente.delete(id)

  const entites = params.rechargees.map((serveur) => {
    const locale = enAttente.get(serveur.id)
    if (!locale) return serveur
    enAttente.delete(serveur.id)
    return params.reporter(serveur, locale, params.etatSauve.get(serveur.id))
  })
  // Hors de la vue, un élément en attente garde sa référence : lui seul dira ce qui a changé.
  const etatSauve = new Map(params.etatServeur)
  for (const id of enAttente.keys()) {
    const reference = params.etatSauve.get(id)
    if (reference !== undefined && !etatSauve.has(id)) etatSauve.set(id, reference)
  }
  return { entites, etatSauve, horsVue: enAttente }
}

/** Entités de la file hors vue qui ne sont pas (ou plus) affichées. */
export function enAttenteHorsVue<T extends Entite>(entites: readonly T[], horsVue: ReadonlyMap<Id, T>): T[] {
  const affichees = new Set(entites.map((e) => e.id))
  return [...horsVue.values()].filter((e) => !affichees.has(e.id))
}

/** Tout ce que la sauvegarde doit envoyer : modifications affichées + file hors vue. */
export function aSauvegarder<T extends Entite>(
  entites: readonly T[],
  etatSauve: ReadonlyMap<Id, string>,
  horsVue: ReadonlyMap<Id, T>,
  empreinte: EmpreinteEntite<T>
): T[] {
  return [...entitesModifiees(entites, etatSauve, empreinte), ...enAttenteHorsVue(entites, horsVue)]
}

type Avancer<T> = (sauvee: string | undefined, envoyes: Partial<T>, ecrits: boolean) => string

/** Pendant l'envoi, la valeur en base des champs partis est inconnue : ils restent à envoyer, même revenus à leur valeur d'avant. */
export function oublierEtatSauve<T extends Entite>(etatSauve: Map<Id, string>, envois: readonly EnvoiPlan<T>[], avancer: Avancer<T>): void {
  for (const { entite, champs } of envois) etatSauve.set(entite.id, avancer(etatSauve.get(entite.id), champs, false))
}

/**
 * Après un envoi réussi : la référence avance pour les champs envoyés, et la
 * file hors vue oublie l'élément, sauf si une version plus récente y a été mise
 * pendant l'envoi.
 */
export function confirmerSauvegarde<T extends Entite>(
  etatSauve: Map<Id, string>,
  horsVue: Map<Id, T>,
  envois: readonly EnvoiPlan<T>[],
  avancer: Avancer<T>
): void {
  for (const { entite, champs } of envois) {
    etatSauve.set(entite.id, avancer(etatSauve.get(entite.id), champs, true))
    if (horsVue.get(entite.id) === entite) horsVue.delete(entite.id)
  }
}

export interface AnnonceSauvegarde {
  variant?: "destructive"
  title: string
  description: string
}

/** Premier élément refusé d'un envoi, avec la raison donnée par le serveur. */
export interface RefusSauvegarde {
  /** « planche « P12 » », « arbre « Pommier » »… */
  element: string
  motif: string
  /** Autres éléments refusés dans le même envoi. */
  autres: number
}

/** Message de fin de sauvegarde ; null quand rien n'a été envoyé. */
export function annonceSauvegarde(bilan: { envoyes: number; differes: number; reussi: boolean; refus?: RefusSauvegarde }): AnnonceSauvegarde | null {
  if (!bilan.reussi && bilan.refus) {
    const { element, motif, autres } = bilan.refus
    const suite = autres > 1 ? `${autres} autres éléments sont` : "Un autre élément est"
    return {
      variant: "destructive",
      title: `Non enregistré : ${element}`,
      description: autres > 0 ? `${motif.replace(/\.$/, "")}. ${suite} dans le même cas.` : motif,
    }
  }
  if (!bilan.reussi) {
    return { variant: "destructive", title: "Erreur", description: "Certaines positions n'ont pas pu être enregistrées" }
  }
  if (bilan.envoyes === 0) return null
  const n = bilan.differes
  return {
    title: "Plan sauvegardé",
    description: n > 0
      ? `Positions enregistrées. ${n} arbre${n > 1 ? "s" : ""} en attente de confirmation GPS ${n > 1 ? "n'ont" : "n'a"} pas été déplacé${n > 1 ? "s" : ""}.`
      : "Les positions ont été enregistrées",
  }
}
