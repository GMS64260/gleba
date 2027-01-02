/**
 * Chronologie du cheptel : un animal ne sort pas avant d'être entré.
 *
 * Le registre d'élevage imprimait une sortie (abattage) datée de la veille de
 * l'arrivée du lot, parce qu'aucune écriture ne comparait les deux dates
 * (équipe debug, D97). La comparaison se fait en jours civils : une date
 * d'arrivée est un jour, pas un instant.
 */
import { jourCivilStocke } from '@/lib/jour-civil'
import { ErreurElevage } from './erreurs'

type Presence = {
  dateArrivee?: Date | string | null
  dateNaissance?: Date | string | null
}

const jourFr = (jour: string) => jour.split('-').reverse().join('/')

/** Premier jour de présence connu : l'arrivée, à défaut la naissance. */
export function debutPresence(sujet: Presence): string | null {
  return jourCivilStocke(sujet.dateArrivee) ?? jourCivilStocke(sujet.dateNaissance)
}

/**
 * Message de refus si `date` précède l'entrée du sujet, sinon `null`.
 * Sans date d'entrée connue, rien n'est contrôlé : se rabattre sur la date de
 * création de la fiche interdirait toute saisie d'historique.
 */
export function motifSortieAvantEntree(
  date: Date | string,
  sujet: Presence,
  libelles: { evenement: string; sujet: string },
): string | null {
  const jour = jourCivilStocke(date)
  const entree = debutPresence(sujet)
  if (!jour || !entree || jour >= entree) return null
  const origine = jourCivilStocke(sujet.dateArrivee) ? "l'arrivée" : 'la naissance'
  return `${libelles.evenement} du ${jourFr(jour)} : cette date précède ${origine} ${libelles.sujet} (${jourFr(entree)}). Corrigez l'une des deux dates.`
}

/**
 * Message de refus si l'arrivée précède la naissance, sinon `null`.
 *
 * Un animal créé avec une arrivée la veille de sa naissance était accepté ; le
 * registre d'élevage et la dépense d'achat portaient cette date (équipe debug,
 * D220). Le jour même est accepté : un animal né sur l'exploitation y arrive
 * le jour de sa naissance.
 */
export function motifArriveeAvantNaissance(sujet: Presence): string | null {
  const naissance = jourCivilStocke(sujet.dateNaissance)
  const arrivee = jourCivilStocke(sujet.dateArrivee)
  if (!naissance || !arrivee || arrivee >= naissance) return null
  return `Arrivée du ${jourFr(arrivee)} : cette date précède la naissance de l'animal (${jourFr(naissance)}). Corrigez l'une des deux dates.`
}

/**
 * Vrai si la date envoyée désigne un autre jour que celle de la fiche.
 *
 * L'écran renvoie toujours ses deux dates, même inchangées : une fiche ancienne
 * déjà incohérente doit rester modifiable sur ses autres champs. Le formulaire
 * préremplit le jour UTC de la date stockée ; les deux lectures sont admises.
 */
export function jourChange(envoyee: Date | string | null | undefined, enBase: Date | null | undefined): boolean {
  const jour = jourCivilStocke(envoyee)
  if (!enBase) return jour !== null
  return jour !== jourCivilStocke(enBase) && jour !== enBase.toISOString().slice(0, 10)
}

type Dates = { dateNaissance?: Date | null; dateArrivee?: Date | null; dateSortie?: Date | null }

/**
 * Refus d'une fiche dont les dates finales se contredisent : arrivée avant la naissance, sortie avant l'entrée.
 * Seulement si l'une des trois change de jour. `champ` : celle que la saisie vient de changer.
 */
export function refusDatesFiche(avant: Dates, finales: Dates): { error: string; champ: 'dateArrivee' | 'dateSortie' } | null {
  const entreeChange = jourChange(finales.dateNaissance, avant.dateNaissance) || jourChange(finales.dateArrivee, avant.dateArrivee)
  const arrivee = entreeChange ? motifArriveeAvantNaissance(finales) : null
  if (arrivee) return { error: arrivee, champ: 'dateArrivee' }
  if (!finales.dateSortie || !(entreeChange || jourChange(finales.dateSortie, avant.dateSortie))) return null
  const sortie = motifSortieAvantEntree(finales.dateSortie, finales, { evenement: 'Sortie', sujet: "de l'animal" })
  return sortie ? { error: sortie, champ: entreeChange ? 'dateArrivee' : 'dateSortie' } : null
}

/** Message de refus si la mise-bas précède la saillie à laquelle on la rattache (D106), sinon `null`. */
export function motifMiseBasAvantSaillie(dateMiseBas: Date | string, dateSaillie: Date | string): string | null {
  const miseBas = jourCivilStocke(dateMiseBas)
  const saillie = jourCivilStocke(dateSaillie)
  if (!miseBas || !saillie || miseBas >= saillie) return null
  return `Mise-bas du ${jourFr(miseBas)} : cette date précède la saillie choisie (${jourFr(saillie)}). Choisissez une autre saillie ou corrigez la date.`
}

/** Message de refus si la saillie est redatée après la mise-bas qui la clôt ou la gestation qu'elle a donnée, sinon `null`. */
export function motifSaillieApresSuites(dateSaillie: Date | string, suites: { miseBas?: Date | string | null; gestation?: Date | string | null }): string | null {
  const saillie = jourCivilStocke(dateSaillie)
  const miseBas = jourCivilStocke(suites.miseBas)
  const gestation = jourCivilStocke(suites.gestation)
  if (saillie && miseBas && saillie > miseBas) return `Saillie du ${jourFr(saillie)} : cette date suit la mise-bas qui lui est rattachée (${jourFr(miseBas)}). Corrigez d'abord la naissance, ou gardez une date antérieure.`
  if (saillie && gestation && saillie > gestation) return `Saillie du ${jourFr(saillie)} : cette date suit la confirmation de gestation (${jourFr(gestation)}). Corrigez l'une des deux dates.`
  return null
}

/** Message de refus si la fin précède le début (jours civils), sinon `null` (D151, D154). */
export function motifFinAvantDebut(
  debut: Date | string | null | undefined,
  fin: Date | string | null | undefined,
  quoi: string,
): string | null {
  const jourDebut = jourCivilStocke(debut)
  const jourFin = jourCivilStocke(fin)
  if (!jourDebut || !jourFin || jourFin >= jourDebut) return null
  return `${quoi} : la fin (${jourFr(jourFin)}) précède le début (${jourFr(jourDebut)}). Corrigez l'une des deux dates.`
}

/** Message de refus si la mise-bas ne suit pas la naissance de la mère, sinon `null` (D190). */
export function motifMiseBasAvantNaissanceMere(dateMiseBas: Date | string, mere: Presence): string | null {
  const jour = jourCivilStocke(dateMiseBas)
  const naissance = jourCivilStocke(mere.dateNaissance)
  if (!jour || !naissance || jour > naissance) return null
  return `Mise-bas du ${jourFr(jour)} : la mère est née le ${jourFr(naissance)}. Corrigez l'une des deux dates.`
}

/**
 * Message de refus si la saillie ne suit pas la naissance d'un des deux
 * reproducteurs, sinon `null` (D347 : saillie datée de la veille de la
 * naissance de la femelle, reprise au carnet de saillies avec une mise-bas
 * attendue). La date d'arrivée n'est pas regardée : une femelle achetée pleine
 * a été saillie avant d'arriver.
 */
export function motifSaillieAvantNaissance(
  dateSaillie: Date | string,
  reproducteur: Presence | null | undefined,
  role: 'femelle' | 'mâle',
): string | null {
  const jour = jourCivilStocke(dateSaillie)
  const naissance = jourCivilStocke(reproducteur?.dateNaissance)
  if (!jour || !naissance || jour > naissance) return null
  const sujet = role === 'femelle' ? 'la femelle est née' : 'le mâle est né'
  return `Saillie du ${jourFr(jour)} : ${sujet} le ${jourFr(naissance)}. Corrigez l'une des deux dates.`
}

/**
 * Message de refus si la pesée précède la naissance connue de l'animal, sinon
 * `null`. L'arrivée n'est pas regardée : un poids relevé chez le vendeur reste juste.
 */
export function motifPeseeAvantNaissance(datePesee: Date | string, animal: Presence): string | null {
  const jour = jourCivilStocke(datePesee)
  const naissance = jourCivilStocke(animal.dateNaissance)
  if (!jour || !naissance || jour >= naissance) return null
  return `Pesée du ${jourFr(jour)} : l'animal est né le ${jourFr(naissance)}. La date de pesée va du ${jourFr(naissance)} à aujourd'hui.`
}

/**
 * Message de refus si un soin (fait, prévu ou rappelé) précède la naissance connue de l'animal, sinon `null`. Le
 * jour de la naissance est admis : une boucle se pose à la mise bas. L'arrivée n'est pas regardée : un vaccin
 * fait chez l'éleveur d'origine se note.
 */
export function motifSoinAvantNaissance(date: Date | string | null | undefined, animal: Presence, quoi = 'Soin'): string | null {
  const jour = jourCivilStocke(date)
  const naissance = jourCivilStocke(animal.dateNaissance)
  if (!jour || !naissance || jour >= naissance) return null
  return `${quoi} du ${jourFr(jour)} : l'animal est né le ${jourFr(naissance)}. Choisissez une date à partir du ${jourFr(naissance)}, ou corrigez sa date de naissance.`
}

/** Lève un refus 422 si l'événement précède l'entrée du sujet. */
export function refuserSortieAvantEntree(
  date: Date | string,
  sujet: Presence,
  libelles: { evenement: string; sujet: string },
): void {
  const motif = motifSortieAvantEntree(date, sujet, libelles)
  if (motif) throw new ErreurElevage(motif, 422)
}
