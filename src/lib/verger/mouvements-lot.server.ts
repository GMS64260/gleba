/**
 * Écriture des mouvements d'un lot d'arbres. Toujours dans la transaction de
 * l'appelant, sous `verrouillerStockCommercial` : le même verrou que les
 * saisies portées par le lot.
 */
import type { LotArbres, MouvementLotArbres, Prisma } from '@prisma/client'
import { formatJourPiece } from '@/lib/facture-regles'
import { MESSAGE_REALISEE_FUTURE, apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { normaliserDateApi } from '@/lib/validations/date-api'
import { exigerClotureCoherente } from './cloture-lot'
import { ErreurVerger } from './erreur'
import { exigerLotEnPlace } from './lot-clos'
import { bilanLot, effetMouvement, jourEffectifNegatif, type TypeMouvementLot } from './mouvements-lot'
import { suiviIndividuelExiste } from './suivi-individuel'

type Tx = Prisma.TransactionClient

export async function lotSousVerrou(tx: Tx, userId: string, id: number): Promise<LotArbres> {
  await tx.$queryRaw`SELECT id FROM lots_arbres WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const lot = await tx.lotArbres.findFirst({ where: { id, userId } })
  if (!lot) throw new ErreurVerger('Lot introuvable', 404)
  return lot
}

/** Jour du mouvement : entre la plantation et aujourd'hui, jamais après la clôture. */
export function jourMouvement(valeur: unknown, lot: Pick<LotArbres, 'nom' | 'datePlantation' | 'closLe'>): Date {
  const lu = normaliserDateApi(valeur)
  const jour = lu.ok && lu.value ? jourCivilStocke(lu.value) : null
  if (!jour) throw new ErreurVerger('Indiquez la date du mouvement.', 400, 'date')
  const date = new Date(`${jour}T00:00:00.000Z`)
  if (apresDemain(date)) throw new ErreurVerger(MESSAGE_REALISEE_FUTURE, 400, 'date')
  const plantation = jourCivilStocke(lot.datePlantation)
  if (plantation && jour < plantation) throw new ErreurVerger(`Ce lot a été planté le ${formatJourPiece(plantation)} : datez ce mouvement de ce jour-là ou d’après.`, 400, 'date')
  exigerLotEnPlace(lot, date)
  return date
}

interface Mouvement { date: Date; type: TypeMouvementLot; quantite: number; motif?: string | null; notes?: string | null }

/** Note le mouvement et met l'effectif à jour. À zéro, le lot se clôt ce jour-là. */
export async function enregistrerMouvementLot(tx: Tx, userId: string, lot: LotArbres, mouvement: Mouvement): Promise<{ lot: LotArbres; mouvement: MouvementLotArbres }> {
  const effectif = lot.effectif + effetMouvement(mouvement)
  if (effectif < 0) throw new ErreurVerger(`Le lot ne compte que ${lot.effectif} arbre${lot.effectif > 1 ? 's' : ''}.`, 409, 'quantite')
  // Le journal rejoué dans l'ordre des dates : le solde final ne dit rien d'un
  // jour passé. Seuls les jours à partir de ce mouvement sont jugés : un ancien
  // journal déjà négatif ne bloque pas toute nouvelle perte.
  const journal = await tx.mouvementLotArbres.findMany({ where: { userId, lotArbresId: lot.id }, select: { date: true, type: true, quantite: true } })
  const jour = jourCivilStocke(mouvement.date)!
  // Un ajout ne retire rien : il ne se refuse pas pour un journal déjà négatif, qu'il répare en partie.
  const negatif = effetMouvement(mouvement) < 0 ? jourEffectifNegatif(bilanLot(lot.effectif, journal).depart, [...journal, mouvement], jour) : null
  if (negatif) {
    throw new ErreurVerger(
      `Le ${formatJourPiece(negatif)}, ce lot ne comptait pas assez d’arbres pour ce mouvement : son effectif serait négatif ce jour-là. Corrigez la date ou le nombre.`,
      409, 'quantite',
    )
  }
  const cloture = effectif === 0
  // Vidé par une perte antidatée, le lot se clôt au jour de son dernier mouvement, pas avant lui.
  const closLe = cloture ? jourDeCloture(mouvement.date, journal) : null
  if (closLe) await exigerClotureCoherente(tx, userId, lot, closLe)
  const ecrit = await tx.mouvementLotArbres.create({
    data: { userId, lotArbresId: lot.id, date: mouvement.date, type: mouvement.type, quantite: mouvement.quantite, effectifApres: effectif, motif: mouvement.motif?.trim() || null, notes: mouvement.notes?.trim() || null },
  })
  const maj = await tx.lotArbres.update({ where: { id: lot.id, userId }, data: { effectif, ...(closLe ? { closLe } : {}), version: { increment: 1 } } })
  return { lot: maj, mouvement: ecrit }
}

/** Jour le plus tardif entre ce mouvement et ceux du journal, corrections exclues (elles portent le jour de leur saisie). */
function jourDeCloture(date: Date, journal: readonly { date: Date; type: string }[]): Date {
  return journal.reduce((max, m) => (m.type !== 'correction' && m.date.getTime() > max.getTime() ? m.date : max), date)
}

/** Des arbres suivis un par un ont pris la suite du lot : rouvert, il les compterait une seconde fois. */
export const ROUVERTURE_IMPOSSIBLE = (suivi: { nom: string; espece: string }) =>
  `Depuis la clôture de ce lot, des arbres de cette espèce sont suivis un par un sur la parcelle (« ${suivi.nom} », ${suivi.espece}) : il ne peut pas être rouvert.`

/** Quand le lot s'est clos : à l'enregistrement du mouvement qui l'a vidé, sinon le jour choisi. */
export async function momentDeCloture(tx: Tx, userId: string, lot: LotArbres): Promise<Date | undefined> {
  const dernier = await tx.mouvementLotArbres.findFirst({ where: { userId, lotArbresId: lot.id }, orderBy: { id: 'desc' } })
  return dernier?.effectifApres === 0 ? dernier.createdAt : lot.closLe ?? undefined
}

/**
 * Annule le dernier mouvement noté : une perte saisie deux fois, un lot vidé
 * par erreur. Un passage en fiches ne s'annule pas ainsi, ses arbres vivent
 * leur vie ; ils se suppriment un par un s'ils ne portent rien.
 */
export async function annulerDernierMouvement(tx: Tx, userId: string, lot: LotArbres, mouvementId: number): Promise<LotArbres> {
  const dernier = await tx.mouvementLotArbres.findFirst({ where: { userId, lotArbresId: lot.id }, orderBy: { id: 'desc' } })
  if (!dernier || dernier.id !== mouvementId) throw new ErreurVerger('Seul le dernier mouvement s’annule. Relisez le lot : un autre a été noté depuis.', 409)
  if (dernier.type === 'individualisation') throw new ErreurVerger('Ces arbres ont maintenant leur propre fiche : ce passage ne s’annule pas.', 409)
  const effectif = lot.effectif - effetMouvement(dernier)
  if (effectif < 0) throw new ErreurVerger('L’effectif du lot a changé depuis : ce mouvement ne peut plus être annulé.', 409)
  // Un lot vidé par ce mouvement retrouve ses arbres ; une clôture décidée à part ne bouge pas.
  // La clôture posée par ce mouvement est au jour du mouvement le plus tardif du
  // journal ; avant la revue du 2026-12-31, au jour du mouvement lui-même.
  const journal = await tx.mouvementLotArbres.findMany({ where: { userId, lotArbresId: lot.id }, select: { date: true, type: true } })
  const jourClos = lot.closLe ? jourCivilStocke(lot.closLe) : null
  const vide = dernier.effectifApres === 0 && jourClos !== null && (jourClos === jourCivilStocke(jourDeCloture(dernier.date, journal)) || jourClos === jourCivilStocke(dernier.date))
  const suivi = vide ? await suiviIndividuelExiste(tx, userId, lot.parcelleGeoId, lot.espece, lot.id, dernier.createdAt) : null
  if (suivi) throw new ErreurVerger(ROUVERTURE_IMPOSSIBLE(suivi), 409)
  await tx.mouvementLotArbres.delete({ where: { id: dernier.id, userId } })
  return tx.lotArbres.update({ where: { id: lot.id, userId }, data: { effectif, ...(vide ? { closLe: null } : {}), version: { increment: 1 } } })
}
