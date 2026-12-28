/**
 * Historique du régime de TVA de l'exploitation.
 *
 * Le régime de la fiche est celui d'aujourd'hui : il sert aux émissions du
 * jour (factures, tickets, commandes), qui figent ensuite leur contexte. Une
 * opération sans contexte figé (récolte vendue sans facture, paie de lait,
 * vente de cave, dépense) suit le régime en vigueur À SA DATE, lu ici.
 *
 * Sans historique (compte ancien, fixture), le régime de la fiche vaut pour
 * toutes les dates : c'est le comportement d'avant.
 */
import type { Prisma } from '@prisma/client'
import { collecteTvaFrancaise } from '@/lib/territoires'
import { verrouillerReglements } from './verrou-reglements'

/** `dateEffet` : jour civil `AAAA-MM-JJ` (Europe/Paris), `null` = depuis l'origine. */
export type PeriodeRegimeTva = { regimeTva: string; dateEffet: string | null }
export type HistoriqueRegimeTva = PeriodeRegimeTva[]

const JOUR_PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Jour civil à Paris d'un instant, comme le découpage des exercices. */
export const jourParisIso = (d: Date) => JOUR_PARIS.format(d)
const JOUR = /^\d{4}-\d{2}-\d{2}$/
export const estJourIso = (s: unknown): s is string => typeof s === 'string' && JOUR.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s

const trier = (h: HistoriqueRegimeTva) => [...h].sort((a, b) => (a.dateEffet ?? '').localeCompare(b.dateEffet ?? ''))

/**
 * Régime en vigueur à une date. Avant la première période connue, c'est elle
 * qui vaut : on ne suppose jamais un régime que personne n'a déclaré.
 */
export function regimeTvaAu(historique: HistoriqueRegimeTva, date: Date | string, regimeCourant: string | null | undefined): string | null {
  if (!historique.length) return regimeCourant ?? null
  const jour = typeof date === 'string' ? date : jourParisIso(date)
  const periodes = trier(historique)
  let retenu = periodes[0]
  for (const p of periodes) if (p.dateEffet === null || p.dateEffet <= jour) retenu = p
  return retenu.regimeTva
}

export function collecteTvaAu(historique: HistoriqueRegimeTva, date: Date | string, regimeCourant: string | null | undefined): boolean {
  return collecteTvaFrancaise(regimeTvaAu(historique, date, regimeCourant))
}

/** Régimes qui se succèdent entre deux jours inclus, dans l'ordre. */
export function periodesEntre(historique: HistoriqueRegimeTva, debut: Date | string, fin: Date | string, regimeCourant: string | null | undefined): Array<{ regimeTva: string | null; du: string; au: string }> {
  const du = typeof debut === 'string' ? debut : jourParisIso(debut)
  const au = typeof fin === 'string' ? fin : jourParisIso(fin)
  const coupes = trier(historique).map((p) => p.dateEffet).filter((d): d is string => d !== null && d > du && d <= au)
  const debuts = [du, ...coupes]
  return debuts.map((d, i) => ({
    regimeTva: regimeTvaAu(historique, d, regimeCourant), du: d,
    au: i + 1 < debuts.length ? new Date(Date.parse(`${debuts[i + 1]}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : au,
  }))
}

/** Une période au régime réel touche-t-elle l'intervalle ? */
export function collecteTvaEntre(historique: HistoriqueRegimeTva, debut: Date | string, fin: Date | string, regimeCourant: string | null | undefined): boolean {
  return periodesEntre(historique, debut, fin, regimeCourant).some((p) => collecteTvaFrancaise(p.regimeTva))
}

/** Date comptable d'une paie de lait sans date propre : le premier du mois. */
export const datePaieLait = (annee: number, mois: number) => new Date(annee, mois - 1, 1)

type DbHistorique = Pick<Prisma.TransactionClient, 'regimeTvaPeriode'>

export async function chargerHistoriqueRegimeTva(db: DbHistorique, userId: string): Promise<HistoriqueRegimeTva> {
  const lignes = await db.regimeTvaPeriode.findMany({ where: { userId }, select: { regimeTva: true, dateEffet: true } })
  // Colonne DATE : lue à minuit UTC, le jour civil est sa partie date.
  return trier(lignes.map((l) => ({ regimeTva: l.regimeTva, dateEffet: l.dateEffet ? l.dateEffet.toISOString().slice(0, 10) : null })))
}

export class ErreurRegimeTva extends Error {
  constructor(message: string, readonly status: 400 | 409 = 400, readonly champ: 'regimeTvaDateEffet' | 'optionTvaDebitsDateEffet' = 'regimeTvaDateEffet') { super(message); this.name = 'ErreurRegimeTva' }
}
const dateSql = (jour: string) => new Date(`${jour}T00:00:00Z`)
const jourFr = (jour: string) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}/${jour.slice(0, 4)}`

/** Une vente (écritures automatiques comprises), une dépense ou une facture émise existe déjà. */
async function aDesEcritures(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  await verrouillerReglements(tx, userId)
  const trouvees = await Promise.all([
    tx.venteManuelle.findFirst({ where: { userId }, select: { id: true } }),
    tx.depenseManuelle.findFirst({ where: { userId, comptable: true }, select: { id: true } }),
    tx.facture.findFirst({ where: { userId, statut: { not: 'brouillon' } }, select: { id: true } }),
  ])
  return trouvees.some((ecriture) => ecriture !== null)
}

/**
 * Enregistre un changement de régime fait sur la fiche. `dateEffet` par
 * défaut : aujourd'hui. À appeler dans la transaction qui écrit la fiche, la
 * ligne de l'exploitation verrouillée.
 */
export async function enregistrerChangementRegimeTva(tx: Prisma.TransactionClient, userId: string, o: { ancien: string; nouveau: string; dateEffet?: string; depuisOrigine?: boolean; maintenant?: Date }): Promise<void> {
  if (o.ancien === o.nouveau) return
  if (o.depuisOrigine && o.dateEffet === undefined) {
    // Premier choix du régime (inscription) : la fiche portait une valeur par
    // défaut que personne n'a déclarée. Le régime choisi vaut depuis l'origine,
    // sauf si un changement daté existe déjà : on retombe alors sur la règle commune.
    // Une fois des ventes ou des dépenses enregistrées, il réécrirait leur TVA
    // (paie de 527,50 € ramenée à 500 € au FEC, revue du 2026-12-19) : une date est demandée.
    if (await aDesEcritures(tx, userId)) {
      throw new ErreurRegimeTva('Vous avez déjà des ventes ou des dépenses enregistrées. Indiquez à partir de quelle date ce régime de TVA s’applique : ce qui est daté d’avant garde l’ancien régime.', 409)
    }
    const dates = await tx.regimeTvaPeriode.count({ where: { userId, dateEffet: { not: null } } })
    if (dates === 0) {
      await tx.regimeTvaPeriode.deleteMany({ where: { userId } })
      await tx.regimeTvaPeriode.create({ data: { userId, regimeTva: o.nouveau, dateEffet: null, origine: 'profil' } })
      return
    }
  }
  const aujourdhui = jourParisIso(o.maintenant ?? new Date())
  const jour = o.dateEffet ?? aujourdhui
  if (!estJourIso(jour)) throw new ErreurRegimeTva('Date d’effet du régime de TVA invalide.')
  if (jour > aujourdhui) throw new ErreurRegimeTva('La date d’effet du nouveau régime de TVA ne peut pas être future. Enregistrez le changement le jour venu.')
  let historique = await chargerHistoriqueRegimeTva(tx, userId)
  if (!historique.length) {
    // Fiche créée après la reprise : son régime valait depuis l'origine.
    await tx.regimeTvaPeriode.create({ data: { userId, regimeTva: o.ancien, dateEffet: null, origine: 'reprise' } })
    historique = [{ regimeTva: o.ancien, dateEffet: null }]
  }
  const derniere = historique[historique.length - 1]
  if (derniere.dateEffet !== null && jour < derniere.dateEffet) {
    throw new ErreurRegimeTva(`Un changement de régime de TVA est déjà enregistré au ${jourFr(derniere.dateEffet)}. Choisissez une date postérieure, ou corrigez l’historique du régime de TVA.`, 409)
  }
  if (derniere.dateEffet === jour) {
    // Deux changements le même jour : le dernier remplace, et disparaît s'il
    // ramène au régime de la période précédente.
    const precedente = historique[historique.length - 2]
    if (precedente?.regimeTva === o.nouveau) await tx.regimeTvaPeriode.deleteMany({ where: { userId, dateEffet: dateSql(jour) } })
    else await tx.regimeTvaPeriode.updateMany({ where: { userId, dateEffet: dateSql(jour) }, data: { regimeTva: o.nouveau, origine: 'profil' } })
    return
  }
  await tx.regimeTvaPeriode.create({ data: { userId, regimeTva: o.nouveau, dateEffet: dateSql(jour), origine: 'profil' } })
}

/**
 * Valide un historique saisi : première période depuis l'origine, dates
 * strictement croissantes et non futures, deux périodes voisines de régimes
 * différents, dernière période au régime de la fiche (qui reste le régime du
 * jour). Une période passée peut porter un régime d'un autre territoire :
 * l'exploitation a pu en changer.
 */
export function validerHistoriqueRegimeTva(brut: unknown, o: { regimeCourant: string; regimesPermis: readonly string[]; maintenant?: Date }): HistoriqueRegimeTva {
  if (!Array.isArray(brut) || brut.length === 0 || brut.length > 50) throw new ErreurRegimeTva('Historique du régime de TVA invalide.')
  const aujourdhui = jourParisIso(o.maintenant ?? new Date())
  const periodes: HistoriqueRegimeTva = brut.map((p) => {
    const { regimeTva, dateEffet } = (p ?? {}) as Record<string, unknown>
    if (typeof regimeTva !== 'string' || !o.regimesPermis.includes(regimeTva)) throw new ErreurRegimeTva('Un régime de TVA de l’historique est inconnu.')
    if (dateEffet !== null && !estJourIso(dateEffet)) throw new ErreurRegimeTva('Une date de l’historique du régime de TVA est invalide.')
    return { regimeTva, dateEffet: dateEffet as string | null }
  })
  if (periodes[0].dateEffet !== null) throw new ErreurRegimeTva('La première période de l’historique vaut depuis l’origine : elle n’a pas de date.')
  for (let i = 1; i < periodes.length; i++) {
    const p = periodes[i], avant = periodes[i - 1]
    if (p.dateEffet === null) throw new ErreurRegimeTva('Seule la première période vaut depuis l’origine.')
    if (avant.dateEffet !== null && p.dateEffet <= avant.dateEffet) throw new ErreurRegimeTva('Les dates de l’historique du régime de TVA doivent se suivre.')
    if (p.dateEffet > aujourdhui) throw new ErreurRegimeTva('Une date de l’historique du régime de TVA est future.')
    if (p.regimeTva === avant.regimeTva) throw new ErreurRegimeTva('Deux périodes qui se suivent portent le même régime de TVA : fusionnez-les.')
  }
  if (periodes[periodes.length - 1].regimeTva !== o.regimeCourant) throw new ErreurRegimeTva('La dernière période doit porter le régime de TVA actuel de votre fiche. Pour changer de régime aujourd’hui, modifiez la fiche de l’exploitation.')
  return periodes
}

export async function remplacerHistoriqueRegimeTva(tx: Prisma.TransactionClient, userId: string, periodes: HistoriqueRegimeTva): Promise<void> {
  await tx.regimeTvaPeriode.deleteMany({ where: { userId } })
  await tx.regimeTvaPeriode.createMany({ data: periodes.map((p) => ({ userId, regimeTva: p.regimeTva, dateEffet: p.dateEffet ? dateSql(p.dateEffet) : null, origine: 'historique' })) })
}
