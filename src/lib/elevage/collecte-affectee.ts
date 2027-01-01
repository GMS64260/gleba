import type { Prisma } from '@prisma/client'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { formatNombre } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { avecTrace } from '@/lib/recolte/sortie-sous-dar'
import { jourParis } from './bilan-lait'
import { ErreurElevage } from './erreurs'

/**
 * Le lait ne s'affecte à un fromage qu'à la création de la fabrication, qui
 * contrôle l'écartement, la chronologie, le volume du lot et le lait
 * disponible. Revue du 2026-12-19 : la route des collectes acceptait de
 * rattacher après coup une traite (même écartée) à un lot existant, sans aucun
 * de ces contrôles ; le bilan matière et l'économie du lait divergeaient.
 * Une collecte libre ne reçoit donc jamais de lot par cette route.
 */
export function refuserAffectationHorsFabrication(lotFromageId: string | null | undefined) {
  if (!lotFromageId) return
  throw new ErreurElevage(
    'Le lait s’affecte à une fabrication au moment où elle est créée (Lait, puis Nouvelle fabrication) : une traite ne se rattache pas après coup à un fromage existant.',
    409,
    'AFFECTATION_PAR_FABRICATION',
  )
}

/**
 * Ce qui interdit de supprimer une fabrication : ses ventes, même annulées, et
 * ses sorties de cave. Une sortie vide, acceptée avant le 2026-12-21, ne dit
 * rien du stock.
 */
export const HISTORIQUE_FROMAGE = {
  ventesProduit: true,
  mouvements: { where: { NOT: { nbPieces: 0, poidsKg: 0 } } },
} satisfies Prisma.LotFromageCountOutputTypeSelect

export const fromageVerrouille = (historique: { ventesProduit: number; mouvements: number } | null | undefined) =>
  Boolean(historique && (historique.ventesProduit || historique.mouvements))

type FromageDeLaTraite = { id: string; numeroLot: string; volumeLaitUtiliseL: unknown; notes: string | null; verrouille: boolean }
type Collecte = { lotFromageId: string | null; quantiteLitres: unknown; date: Date; traite: string }

async function lireFromage(tx: Prisma.TransactionClient, userId: string, id: string): Promise<FromageDeLaTraite | null> {
  const lot = await tx.lotFromage.findFirst({
    where: { id, userId },
    select: { id: true, numeroLot: true, volumeLaitUtiliseL: true, notes: true, _count: { select: HISTORIQUE_FROMAGE } },
  })
  return lot && { ...lot, verrouille: fromageVerrouille(lot._count) }
}

const OU_CORRIGER = '« Corriger le volume », sous la traite ou sous la grille de sa semaine (onglet Collecte)'

/**
 * QA-132 : « Annulez cette fabrication » était impossible à suivre dès qu'une
 * vente avait existé, même annulée. Le refus dit donc si la fabrication peut
 * encore se supprimer, et dans tous les cas comment rectifier.
 */
function messageLaitTransforme(lot: FromageDeLaTraite | null, demande: 'volume' | 'autre' | 'suppression'): string {
  if (!lot) return 'Cette traite est déjà dans une fabrication : elle ne se modifie plus seule.'
  const constat = lot.verrouille
    ? `Ce lait est dans le fromage ${lot.numeroLot}, qui garde des ventes, même annulées, ou des sorties de cave : cette fabrication ne se supprime plus, pour la traçabilité.`
    : `Ce lait est dans le fromage ${lot.numeroLot}, sans vente ni sortie de cave.`
  if (demande === 'volume') return `${constat} Un volume mal saisi se rectifie par ${OU_CORRIGER} : le lait du fromage est corrigé avec la traite, et les deux valeurs restent notées.`
  const fige = demande === 'suppression' ? 'La traite ne se supprime donc pas.' : 'La date, la traite et le fromage de ce lait restent donc figés.'
  if (lot.verrouille) return `${constat} ${fige} Seul son volume se rectifie, par ${OU_CORRIGER}.`
  return demande === 'suppression'
    ? `${constat} Supprimez d’abord cette fabrication (onglet Fabrications), puis la traite.`
    : `${constat} Supprimez d’abord cette fabrication (onglet Fabrications), corrigez la traite, puis refaites la fabrication.`
}

/** Ce que l'écran montrait quand la personne a corrigé le volume d'une traite déjà transformée. */
export type RectificationVue = { quantiteLitres: number; volumeLaitUtiliseL: number }

/**
 * Une correction de traite ne peut pas réutiliser du lait déjà transformé.
 * Seul son volume se rectifie, avec celui du fromage et sur demande explicite
 * (`vue`) : le fromage à rectifier est alors rendu. `null` : rien ne touche au
 * lait transformé.
 */
export async function protegerCollecteAffectee(
  tx: Prisma.TransactionClient,
  userId: string,
  collecte: Collecte,
  updates: { lotFromageId?: string | null; quantiteLitres?: number; date?: Date; traite?: string },
  vue?: RectificationVue,
): Promise<FromageDeLaTraite | null> {
  if (!collecte.lotFromageId) {
    refuserAffectationHorsFabrication(updates.lotFromageId)
    return null
  }
  const volume = updates.quantiteLitres !== undefined && updates.quantiteLitres !== Number(collecte.quantiteLitres)
  const autre = (updates.lotFromageId !== undefined && updates.lotFromageId !== collecte.lotFromageId) ||
    (updates.date !== undefined && updates.date.getTime() !== collecte.date.getTime()) ||
    (updates.traite !== undefined && updates.traite !== collecte.traite)
  if (!volume && !autre) return null
  const lot = await lireFromage(tx, userId, collecte.lotFromageId)
  if (!lot || autre || !vue) throw new ErreurElevage(messageLaitTransforme(lot, autre ? 'autre' : 'volume'), 409, 'COLLECTE_DEJA_TRANSFORMEE')
  if (vue.quantiteLitres !== Number(collecte.quantiteLitres) || vue.volumeLaitUtiliseL !== Number(lot.volumeLaitUtiliseL)) {
    throw new ErreurElevage('Cette traite ou son fromage a changé depuis l’ouverture de la correction : rien n’a été enregistré. Vérifiez les volumes puis recommencez.', 409, CODE_FICHE_CHANGEE)
  }
  return lot
}

/** Une traite transformée ne se supprime pas seule. */
export async function refuserSuppressionCollecteAffectee(tx: Prisma.TransactionClient, userId: string, lotFromageId: string | null) {
  if (!lotFromageId) return
  throw new ErreurElevage(messageLaitTransforme(await lireFromage(tx, userId, lotFromageId), 'suppression'), 409, 'COLLECTE_DEJA_TRANSFORMEE')
}

const arrondiL = (v: number) => Math.round(v * 100) / 100
const jourFr = (iso: string | null) => (iso ?? '').split('-').reverse().join('/')
const litres = (v: number) => `${formatNombre(v, 3)} L`

/**
 * Rectifie le lait du fromage avec sa traite, AVANT l'écriture de celle-ci.
 * Ventes, pièces, poids et cave ne bougent pas. Les deux valeurs restent
 * écrites dans les notes de la traite et du fromage.
 */
export async function rectifierLaitDuFromage(
  tx: Prisma.TransactionClient,
  userId: string,
  collecte: Collecte & { notes: string | null },
  lot: FromageDeLaTraite,
  quantite: number,
) {
  const { _sum } = await tx.collecteLait.aggregate({ where: { userId, lotFromageId: lot.id }, _sum: { quantiteLitres: true } })
  const avant = Number(lot.volumeLaitUtiliseL), traites = Number(_sum.quantiteLitres ?? 0)
  const ecart = quantite - Number(collecte.quantiteLitres)
  // Une fabrication contient ses traites entières. Une ancienne (avant le
  // 2026-11-01) peut déclarer un autre volume, du lait acheté par exemple : elle
  // garde cet écart, tant que le résultat reste possible.
  const apres = arrondiL(Math.abs(avant - traites) <= 0.01 || avant + ecart <= 0 ? traites + ecart : avant + ecart)
  const trace = `Volume corrigé le ${jourFr(jourParis(new Date()))} : traite du ${jourFr(jourCivilStocke(collecte.date))} (${collecte.traite.toLowerCase()}), de ${litres(Number(collecte.quantiteLitres))} à ${litres(quantite)} ; lait du fromage ${lot.numeroLot}, de ${litres(avant)} à ${litres(apres)}.`
  await tx.lotFromage.update({ where: { id: lot.id }, data: { volumeLaitUtiliseL: apres, notes: avecTrace(lot.notes, trace, 2000) } })
  return { trace, fromage: { numeroLot: lot.numeroLot, avant, apres } }
}
