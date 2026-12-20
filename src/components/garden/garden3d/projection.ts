import { contacts, implantation } from "./implantation"
import { rangJourAnnee } from "@/lib/dates/jours-civils"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { croissanceCulture, type CultureCroissanceInput } from "@/lib/plan-croissance"
import type { Culture3D, Planche3D } from "./types"

function calendrier(c: Culture3D): CultureCroissanceInput {
  return {
    dateSemis: c.dateSemis ?? null,
    datePlantation: c.datePlantation ?? null,
    dateRecolte: c.dateRecolte ?? null,
    finRecolte: c.finRecolte ?? null,
    espece: c.espece,
    itp: {
      dureeCulture: c.itp?.dureeCulture ?? null,
      dureeRecolte: c.itp?.dureeRecolte ?? null,
    },
  }
}

/**
 * Réserver les bandes sur la campagne complète avant de filtrer par date.
 * Si deux cultures se succèdent sans se chevaucher, la seconde reprend la
 * première bande libre. La largeur reste fixe tant qu'une culture est en place.
 */
export function projeterPlanche(p: Planche3D, date: Date): Planche3D {
  const campagne = p.cultures.map((c) => {
    const dates = calendrier(c)
    const debut = jourCivilStocke(c.datePlantation) ?? jourCivilStocke(c.dateSemis) ?? ""
    return { c, dates, debut, croissance: croissanceCulture(dates, date, 0), bande: 0 }
  })

  // Les imports sans début occupent la planche en permanence. À jour égal,
  // l'identifiant garantit une place stable, quel que soit l'ordre de l'API.
  const chronologie = [...campagne].sort((a, b) => a.debut.localeCompare(b.debut) || a.c.id - b.c.id)
  let bandes: CultureCroissanceInput[] = []
  let bandesDuJour: CultureCroissanceInput[] = []
  let maxBandes = 0
  for (const entree of chronologie) {
    const debut = entree.debut ? new Date(entree.debut) : null
    // Interroger la même fonction que le rendu au premier jour de la nouvelle
    // culture conserve la fin de récolte inclusive, les durées ITP et les vivaces.
    const libres = bandes.map((dates) => debut !== null && croissanceCulture(dates, debut, 0) === null)
    if (libres.every(Boolean)) bandes = []
    const libre = libres.indexOf(true)
    entree.bande = libre === -1 ? bandes.length : libre
    bandes[entree.bande] = entree.dates
    maxBandes = Math.max(maxBandes, bandes.length)
    // Garder le tableau de cette séquence : les cultures qui démarrent plus
    // tard dans la même séquence peuvent encore en augmenter la largeur.
    if (entree.croissance !== null) bandesDuJour = bandes
  }

  const cultures = campagne.flatMap(({ c, croissance, bande }) => {
    if (croissance === null) return []
    return [{ ...c, bande, croissance: c.datePlantation ? 0.22 + 0.78 * croissance : croissance }]
  })
  return { ...p, cultures, nbBandes: bandesDuJour.length, maxBandes }
}

/** Entre deux fins de culture, les emprises des plants ne peuvent que
 * s'agrandir. Tester la veille de chaque départ puis chercher le premier
 * contact par dichotomie évite de reconstruire la planche 365 fois. */
export function premierContact(p: Planche3D, annee: number, budget: number) {
  if (p.cultures.length < 2) return null
  const date = (j: number) => new Date(annee, 0, j, 12)
  const dernier = new Date(annee, 1, 29).getMonth() === 1 ? 366 : 365
  const fins = new Set([dernier])
  for (const c of p.cultures) {
    const dates = calendrier(c)
    const debut = jourCivilStocke(c.datePlantation) ?? jourCivilStocke(c.dateSemis)
    if (!debut || debut > annee + "-12-31") continue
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
  function rencontre(j: number) {
    const planche = projeterPlanche(p, date(j))
    if (planche.cultures.length < 2) return null
    return contacts(implantation(planche, budget))[0] ?? null
  }
  let debut = 1
  for (const fin of [...fins].sort((a, b) => a - b)) {
    if (!rencontre(fin)) {
      debut = fin + 1
      continue
    }
    let limite = fin
    while (debut < limite) {
      const milieu = (debut + limite) >> 1
      if (rencontre(milieu)) limite = milieu
      else debut = milieu + 1
    }
    const ids = rencontre(debut)!.cultures
    const noms = p.cultures
      .filter((c) => ids.includes(c.id))
      .map((c) => c.espece.nom)
      .join(" et ")
    return { date: jourLocalISO(date(debut)), id: ids[0], noms }
  }
  return null
}
