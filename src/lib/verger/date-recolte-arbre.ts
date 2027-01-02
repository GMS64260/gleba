/**
 * Chronologie d'une récolte réalisée sur un arbre : jamais datée dans le futur
 * (FB-EFZIYD) ni avant la plantation connue de l'arbre (FB-LSBHGO). Règle
 * commune à la création, à la correction, à l'assistant et au déplacement de la
 * date de plantation.
 */
import type { Prisma } from '@prisma/client'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { cibleDe, SELECT_LOT_CIBLE } from './cible'
import { ErreurVerger } from './erreur'
import { libelleOperationArbre } from './operation-label'

/**
 * Un jour de marge, comme au maraîchage : en Nouvelle-Calédonie, la récolte du
 * matin est déjà datée du lendemain de Paris. L'écran, lui, compare au jour du
 * navigateur, sans marge.
 */
export function refusRecolteArbreFuture(date: Date | string, maintenant: Date = new Date()): string | null {
  if (!apresDemain(new Date(date), maintenant)) return null
  return `Une récolte se date au plus tard aujourd’hui (${formatJourPiece(maintenant)}) : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite.`
}

/** Même règle pour le bois : le lot se vend dès son enregistrement. */
export function refusProductionBoisFuture(date: Date | string, maintenant: Date = new Date()): string | null {
  if (!apresDemain(new Date(date), maintenant)) return null
  return `Une production de bois se date au plus tard aujourd’hui (${formatJourPiece(maintenant)}) : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite.`
}

/** Sans date de plantation connue, rien n'est refusé. */
export function refusRecolteAvantPlantation(date: Date | string, datePlantation: Date | string | null | undefined, genre: 'arbre' | 'lot' = 'arbre'): string | null {
  if (!datePlantation || dateIsoFacture(date) >= dateIsoFacture(datePlantation)) return null
  if (genre === 'lot') return `Date de récolte refusée : ce lot d’arbres a pour date de plantation le ${formatJourPiece(datePlantation)}, après la récolte du ${formatJourPiece(date)}. Corrigez la date de la récolte ou, si elle est fausse, la date de plantation du lot.`
  return `Date de récolte refusée : cet arbre a pour date de plantation le ${formatJourPiece(datePlantation)}, après la récolte du ${formatJourPiece(date)}. Corrigez la date de la récolte ou, si elle est fausse, la date de plantation sur la fiche de l’arbre.`
}

/**
 * Même borne basse pour le bois : un arbre ne donne pas de bois avant d'être en
 * terre. Le bois d'un lot clos s'accepte à toute date après la plantation : il
 * se débite après l'arrachage. Sans date de plantation connue, rien n'est refusé.
 */
export function refusBoisAvantPlantation(date: Date | string, datePlantation: Date | string | null | undefined, genre: 'arbre' | 'lot' = 'arbre'): string | null {
  if (!datePlantation || dateIsoFacture(date) >= dateIsoFacture(datePlantation)) return null
  const qui = genre === 'lot' ? 'ce lot d’arbres a' : 'cet arbre a'
  const ou = genre === 'lot' ? 'la date de plantation du lot' : 'la date de plantation sur la fiche de l’arbre'
  return `Date de production refusée : ${qui} pour date de plantation le ${formatJourPiece(datePlantation)}, après la production de bois du ${formatJourPiece(date)}. Corrigez la date de la production ou, si elle est fausse, ${ou}.`
}

/**
 * Borne haute : un arbre retiré ne se récolte plus. Le jour du retrait reste
 * accepté, et les récoltes d'avant se saisissent toujours. Sans date de retrait
 * connue (arbre noté mort sans date), rien n'est refusé.
 */
export function refusRecolteApresRetrait(date: Date | string, dateSuppression: Date | string | null | undefined): string | null {
  if (!dateSuppression || dateIsoFacture(date) <= dateIsoFacture(dateSuppression)) return null
  return `Date de récolte refusée : cet arbre a été retiré le ${formatJourPiece(dateSuppression)}, avant la récolte du ${formatJourPiece(date)}. Corrigez la date de la récolte ou, si elle est fausse, la date de retrait sur la fiche de l’arbre.`
}

export function exigerDateRecolteArbre(date: Date, datePlantation: Date | null | undefined, genre: 'arbre' | 'lot' = 'arbre', dateSuppression?: Date | null) {
  const refus = refusRecolteArbreFuture(date) ?? refusRecolteAvantPlantation(date, datePlantation, genre) ?? refusRecolteApresRetrait(date, dateSuppression)
  if (refus) throw new ErreurVerger(refus, 400, 'date')
}

/**
 * Sens inverse : dater le retrait avant une récolte, un travail fait ou une
 * observation déjà enregistrés les rendrait impossibles (même règle que la
 * clôture d'un lot). Seulement si le jour change : une fiche déjà incohérente reste
 * corrigeable sur ses autres champs. Effacer la date reste toujours permis.
 */
export async function exigerRetraitCoherent(
  tx: Prisma.TransactionClient, userId: string,
  arbre: { id: number; nom: string; dateSuppression: Date | null }, nouvelle: Date | null | undefined,
) {
  if (!nouvelle) return
  const jour = dateIsoFacture(nouvelle)
  if (arbre.dateSuppression && dateIsoFacture(arbre.dateSuppression) === jour) return
  const derniere = await tx.recolteArbre.findFirst({ where: { userId, arbreId: arbre.id }, orderBy: { date: 'desc' }, select: { date: true } })
  if (derniere && dateIsoFacture(derniere.date) > jour) {
    throw new ErreurVerger(
      `Date de retrait refusée : « ${arbre.nom} » a une récolte du ${formatJourPiece(derniere.date)}, après le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette récolte dans Verger > Productions, ou choisissez une date de retrait postérieure.`,
      409, 'dateSuppression',
    )
  }
  const travail = await tx.operationArbre.findFirst({ where: { userId, arbreId: arbre.id, fait: true }, orderBy: { date: 'desc' }, select: { date: true, type: true } })
  if (travail && dateIsoFacture(travail.date) > jour) {
    throw new ErreurVerger(
      `Date de retrait refusée : « ${arbre.nom} » a un travail fait le ${formatJourPiece(travail.date)} (${libelleOperationArbre(travail.type).toLocaleLowerCase('fr-FR')}), après le ${formatJourPiece(nouvelle)}. Corrigez d’abord ce travail dans Verger > Opérations, ou choisissez une date de retrait postérieure.`,
      409, 'dateSuppression',
    )
  }
  const observation = await tx.observationSante.findFirst({ where: { userId, arbreId: arbre.id }, orderBy: { date: 'desc' }, select: { date: true } })
  if (observation && dateIsoFacture(observation.date) > jour) {
    throw new ErreurVerger(
      `Date de retrait refusée : « ${arbre.nom} » a une observation du ${formatJourPiece(observation.date)}, après le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette observation dans Verger > Santé & Phyto, ou choisissez une date de retrait postérieure.`,
      409, 'dateSuppression',
    )
  }
}

/**
 * Repousser la plantation après une récolte déjà enregistrée rendrait celle-ci
 * impossible. Avancer la date, l'effacer ou la garder reste toujours permis.
 * À appeler dans la transaction, avant l'écriture de l'arbre.
 */
export async function exigerPlantationAvantRecoltes(
  tx: Prisma.TransactionClient, userId: string,
  arbres: readonly { id: number; datePlantation: Date | null }[], nouvelle: Date | null | undefined, genre: 'arbre' | 'lot' = 'arbre',
) {
  if (!nouvelle) return
  const jour = dateIsoFacture(nouvelle)
  const repousses = arbres.filter(a => !a.datePlantation || dateIsoFacture(a.datePlantation) < jour).map(a => a.id)
  if (!repousses.length) return
  const premiere = await tx.recolteArbre.findFirst({
    where: { userId, ...(genre === 'lot' ? { lotArbresId: { in: repousses } } : { arbreId: { in: repousses } }) }, orderBy: { date: 'asc' },
    select: { date: true, arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
  })
  if (premiere && dateIsoFacture(premiere.date) < jour) {
    throw new ErreurVerger(
      `Date de plantation refusée : « ${cibleDe(premiere).nom} » a déjà une récolte du ${formatJourPiece(premiere.date)}, avant le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette récolte dans Verger > Productions, ou choisissez une date de plantation antérieure.`,
      409, 'datePlantation',
    )
  }
  // Même règle pour ce qui a aussi été fait sur l'arbre en place (revue du
  // 2026-12-31) : son bois, ses greffes, les mouvements d'effectif d'un lot.
  const cible = genre === 'lot' ? { lotArbresId: { in: repousses } } : { arbreId: { in: repousses } }
  const bois = await tx.productionBois.findFirst({
    where: { userId, ...cible }, orderBy: { date: 'asc' },
    select: { date: true, arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
  })
  if (bois && dateIsoFacture(bois.date) < jour) {
    throw new ErreurVerger(
      `Date de plantation refusée : « ${cibleDe(bois).nom} » a déjà une production de bois du ${formatJourPiece(bois.date)}, avant le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette production dans Verger > Productions, ou choisissez une date de plantation antérieure.`,
      409, 'datePlantation',
    )
  }
  if (genre === 'lot') {
    // Une correction d'effectif porte le jour de sa saisie, pas celui du fait : elle ne compte pas.
    const mouvement = await tx.mouvementLotArbres.findFirst({ where: { userId, lotArbresId: { in: repousses }, type: { not: 'correction' } }, orderBy: { date: 'asc' }, select: { date: true } })
    if (mouvement && dateIsoFacture(mouvement.date) < jour) {
      throw new ErreurVerger(
        `Date de plantation refusée : ce lot a déjà un mouvement d’effectif du ${formatJourPiece(mouvement.date)}, avant le ${formatJourPiece(nouvelle)}. Annulez d’abord ce mouvement, ou choisissez une date de plantation antérieure.`,
        409, 'datePlantation',
      )
    }
    return
  }
  // `Arbre.dateGreffe` n'est pas contrôlée : c'est justement la greffe antérieure à la mise en terre.
  const greffe = await tx.greffe.findFirst({ where: { userId, arbreId: { in: repousses } }, orderBy: { date: 'asc' }, select: { date: true, arbre: { select: { nom: true } } } })
  if (greffe && dateIsoFacture(greffe.date) < jour) {
    throw new ErreurVerger(
      `Date de plantation refusée : « ${greffe.arbre.nom} » a déjà une greffe du ${formatJourPiece(greffe.date)}, avant le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette greffe dans l’onglet Greffes ou, si elle a été faite avant la mise en terre, notez-la dans « Date de greffe ».`,
      409, 'datePlantation',
    )
  }
}
