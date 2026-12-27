import { nomCulture } from "./detail"
import { contacts, implantation } from "./implantation"
import { rangJourAnnee, veille } from "@/lib/dates/jours-civils"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { croissanceCulture, type CultureCroissanceInput } from "@/lib/plan-croissance"
import type { Culture3D, Planche3D } from "./types"

function calendrier(c: Culture3D): CultureCroissanceInput {
  return {
    dateSemis: c.dateSemis ?? null,
    datePlantation: c.datePlantation ?? null,
    dateRecolte: c.dateRecolte ?? null,
    finRecolte: c.finRecolte ?? null,
    // Une culture terminée s'arrête à sa sortie (`croissanceAu`), pas à la fin que calcule le dessin.
    espece: c.terminee ? { vivace: true } : c.espece,
    itp: {
      dureeCulture: c.itp?.dureeCulture ?? null,
      dureeRecolte: c.itp?.dureeRecolte ?? null,
    },
  }
}

/** Premier jour de la culture sur sa planche, `null` sans date. */
export function debutCulture3D(c: Culture3D): string | null {
  return jourCivilStocke(c.datePlantation) ?? jourCivilStocke(c.dateSemis)
}

/** Croissance de 0 à 1, `null` hors de la planche. */
function croissanceAu(c: Culture3D, dates: CultureCroissanceInput, date: Date): number | null {
  if (c.terminee && jourCivilStocke(date)! > c.sortie!) return null
  return croissanceCulture(dates, date, 0)
}

/**
 * Cultures dont le plan tient compte à cette date. Les terminées n'existent
 * qu'avant `aujourdhui`, et seulement si leur séjour est daté.
 */
function campagneAu(p: Planche3D, date: Date, aujourdhui?: Date): Culture3D[] {
  const passe = aujourdhui !== undefined && jourCivilStocke(date)! < jourLocalISO(aujourdhui)
  return p.cultures.filter((c) => !c.terminee || (passe && !!c.sortie && debutCulture3D(c) !== null))
}

/** Cultures dessinées à cette date. */
export function culturesEnPlace(p: Planche3D, date: Date, aujourdhui: Date): Culture3D[] {
  return campagneAu(p, date, aujourdhui).filter((c) => croissanceAu(c, calendrier(c), date) !== null)
}

/** Dernière projection de chaque planche lue. */
const projections = new WeakMap<Planche3D, Planche3D>()

function memeDessin(a: Planche3D, b: Planche3D): boolean {
  return a.nbBandes === b.nbBandes && a.maxBandes === b.maxBandes && a.cultures.length === b.cultures.length &&
    a.cultures.every((c, i) => {
      const autre = b.cultures[i]
      return c.id === autre.id && c.bande === autre.bande && c.croissance === autre.croissance
    })
}

/**
 * Réserver les bandes sur la campagne complète avant de filtrer par date.
 * Si deux cultures se succèdent sans se chevaucher, la seconde reprend la
 * première bande libre. La largeur reste fixe tant qu'une culture est en place.
 *
 * Avec `aujourdhui`, les cultures terminées paraissent dans le passé, et une
 * planche où rien n'a changé depuis l'appel précédent est rendue telle quelle :
 * la scène ne la redessine pas.
 */
export function projeterPlanche(p: Planche3D, date: Date, aujourdhui?: Date): Planche3D {
  const campagne = campagneAu(p, date, aujourdhui).map((c) => {
    const dates = calendrier(c)
    return { c, dates, debut: debutCulture3D(c) ?? "", croissance: croissanceAu(c, dates, date), bande: 0 }
  })

  // Interroger la même fonction que le rendu conserve la fin de récolte
  // inclusive, les durées ITP et les vivaces. Les imports sans début occupent
  // la planche en permanence.
  type Entree = (typeof campagne)[number]
  const enPlaceLe = ({ c, dates }: Entree, jour: string) => !jour || croissanceAu(c, dates, new Date(jour)) !== null
  const seCroisent = (a: Entree, b: Entree) => enPlaceLe(a, b.debut) || enPlaceLe(b, a.debut)

  // Une planche vide sépare deux suites : la largeur des bandes y repart de zéro.
  // À jour égal, l'identifiant garantit une place stable, quel que soit l'ordre de l'API.
  const suites: Entree[][] = []
  for (const entree of [...campagne].sort((a, b) => a.debut.localeCompare(b.debut) || a.c.id - b.c.id)) {
    const suite = suites[suites.length - 1]
    if (suite?.some((autre) => enPlaceLe(autre, entree.debut))) suite.push(entree)
    else suites.push([entree])
  }
  let nbBandes = 0
  let maxBandes = 0
  for (const suite of suites) {
    const placees: Entree[] = []
    // Les cultures en cours d'abord : elles ont dans le passé leur place d'aujourd'hui.
    for (const entree of [...suite.filter((e) => !e.c.terminee), ...suite.filter((e) => e.c.terminee)]) {
      const prises = placees.filter((autre) => seCroisent(autre, entree)).map((autre) => autre.bande)
      while (prises.includes(entree.bande)) entree.bande++
      placees.push(entree)
    }
    const largeur = Math.max(...suite.map((e) => e.bande + 1))
    maxBandes = Math.max(maxBandes, largeur)
    if (suite.some((e) => e.croissance !== null)) nbBandes = largeur
  }

  const cultures = campagne.flatMap(({ c, croissance, bande }) => {
    if (croissance === null) return []
    return [{ ...c, bande, croissance: c.datePlantation ? 0.22 + 0.78 * croissance : croissance }]
  })
  const projection = { ...p, cultures, nbBandes, maxBandes }
  if (!aujourdhui) return projection
  const precedente = projections.get(p)
  if (precedente && memeDessin(precedente, projection)) return precedente
  projections.set(p, projection)
  return projection
}

/** Entre deux fins de culture, les emprises des plants ne peuvent que
 * s'agrandir. Tester la veille de chaque départ puis chercher le premier
 * contact par dichotomie évite de reconstruire la planche 365 fois.
 * Seul se prévient un contact entre cultures en cours : rien, donc, si une
 * culture terminée a touché sa voisine avant elles. */
export function premierContact(planche: Planche3D, annee: number, budget: number, aujourdhui: Date) {
  if (planche.cultures.filter((c) => !c.terminee).length < 2) return null
  // La copie laisse à la scène sa dernière projection de la planche.
  const p = { ...planche }
  const date = (j: number) => new Date(annee, 0, j, 12)
  const dernier = new Date(annee, 1, 29).getMonth() === 1 ? 366 : 365
  const fins = new Set([dernier])
  // Les terminées quittent le plan à la fin de leur séjour, au plus tard hier.
  for (const jour of [veille(jourLocalISO(aujourdhui)), ...p.cultures.map((c) => c.terminee && c.sortie)]) {
    if (jour && jour.startsWith(annee + "-")) fins.add(rangJourAnnee(new Date(jour + "T12:00:00")) + 1)
  }
  for (const c of p.cultures) {
    const dates = calendrier(c)
    const debut = debutCulture3D(c)
    if (c.terminee || !debut || debut > annee + "-12-31") continue
    const miseEnPlace = new Date(debut + "T12:00:00")
    let a = miseEnPlace.getFullYear() < annee ? 1 : rangJourAnnee(miseEnPlace) + 1
    let b = dernier
    if (croissanceCulture(dates, date(a)) === null || croissanceCulture(dates, date(b)) !== null) continue
    while (b - a > 1) {
      const m = (a + b) >> 1
      if (croissanceCulture(dates, date(m)) === null) b = m
      else a = m
    }
    fins.add(a)
  }
  function rencontres(j: number) {
    const projetee = projeterPlanche(p, date(j), aujourdhui)
    return projetee.cultures.length < 2 ? [] : contacts(implantation(projetee, budget)).map((c) => c.cultures)
  }
  let debut = 1
  for (const fin of [...fins].sort((a, b) => a - b)) {
    if (!rencontres(fin).length) {
      debut = fin + 1
      continue
    }
    let limite = fin
    while (debut < limite) {
      const milieu = (debut + limite) >> 1
      if (rencontres(milieu).length) limite = milieu
      else debut = milieu + 1
    }
    const paires = rencontres(debut)
    if (p.cultures.some((c) => c.terminee && paires.some((ids) => ids.includes(c.id)))) return null
    const ids = paires[0]
    const noms = p.cultures.filter((c) => ids.includes(c.id)).map(nomCulture).join(" et ")
    return { date: jourLocalISO(date(debut)), id: ids[0], noms }
  }
  return null
}
