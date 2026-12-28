/** Suivi d'une échéance administrative : chaque geste laisse un événement, jamais réécrit. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { controlerVersionFiche, INCREMENT_VERSION, type VersionLue } from '@/lib/api/version-fiche'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke, jourEnLettres } from '@/lib/jour-civil'
import type { GesteDemande } from './echeances-administratives'
import { ErreurElevage } from './erreurs'
import { verifierFichierJustificatif } from './justificatif-fichier.server'

export const SELECT_EVENEMENT_ECHEANCE = {
  id: true, type: true, date: true, motif: true, ancienneDate: true, nouvelleDate: true, fichierUrl: true, nomFichier: true, auteur: true, createdAt: true,
} satisfies Prisma.EvenementEcheanceElevageSelect

export const chargerEcheancesAdministratives = (userId: string) =>
  prisma.echeanceAdministrativeElevage.findMany({
    where: { userId },
    orderBy: [{ dateEcheance: 'asc' }, { id: 'asc' }],
    include: { evenements: { select: SELECT_EVENEMENT_ECHEANCE, orderBy: { createdAt: 'desc' } }, suivante: { select: { id: true, dateEcheance: true } } },
  })

export async function traiterEcheance(userId: string, auteur: string | null, id: string, demande: GesteDemande, versionLue?: VersionLue) {
  if (demande.geste !== 'modifier' && apresDemain(new Date(demande.date))) throw new ErreurElevage('Cette date est dans le futur. Indiquez le jour où c’est arrivé.', 400)
  const fichierUrl = 'fichierUrl' in demande ? demande.fichierUrl : null
  const fichier = fichierUrl ? await verifierFichierJustificatif(userId, fichierUrl) : null
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM echeances_administratives_elevage WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
    const avant = await tx.echeanceAdministrativeElevage.findFirst({ where: { id, userId }, include: { suivante: { select: { dateEcheance: true } } } })
    if (!avant) throw new ErreurElevage('Échéance introuvable.', 404)
    await controlerVersionFiche(tx, 'echeances_administratives_elevage', id, versionLue, `Échéance « ${avant.libelle} »`)
    if (demande.geste === 'modifier') {
      const { libelle, categorie, montant, notes, responsable, annuelle } = demande
      return tx.echeanceAdministrativeElevage.update({ where: { id }, data: { libelle, categorie, montant, notes, responsable, annuelle, ...INCREMENT_VERSION } })
    }
    const ouverte = avant.statut === 'a_faire'
    if (demande.geste !== 'piece' && (demande.geste === 'rouverte' ? ouverte : !ouverte)) {
      const etat = ouverte ? 'encore à faire' : avant.statut === 'fait' ? 'déjà marquée faite' : 'déjà annulée'
      throw new ErreurElevage(`Cette échéance est ${etat}. Rechargez la page pour voir où elle en est.`, 409)
    }
    const ancienne = jourCivilStocke(avant.dateEcheance)!
    if (demande.geste === 'reportee' && demande.nouvelleDate === ancienne) throw new ErreurElevage('La nouvelle date est celle déjà notée.', 400)
    const suite = 'suivante' in demande ? demande.suivante : null
    if (suite && suite <= ancienne) throw new ErreurElevage(`La prochaine échéance doit venir après le ${jourEnLettres(ancienne)}.`, 400)
    // Rouverte puis refaite, l'échéance a déjà sa suite : il n'y en a jamais deux.
    const notee = jourCivilStocke(avant.suivante?.dateEcheance)
    if (suite && notee && suite !== notee) throw new ErreurElevage(`La prochaine échéance est déjà notée au ${jourEnLettres(notee)}. Reportez-la pour changer sa date.`, 409)
    await tx.evenementEcheanceElevage.create({ data: {
      userId, echeanceId: id, type: demande.geste, date: new Date(demande.date), motif: demande.motif || null, auteur,
      ...(demande.geste === 'reportee' && { ancienneDate: avant.dateEcheance, nouvelleDate: new Date(demande.nouvelleDate) }),
      ...(fichier && 'fichierUrl' in demande && { fichierUrl, nomFichier: demande.nomFichier || null, ...fichier }),
    } })
    if (suite && !avant.suivante) {
      const { libelle, categorie, montant, notes, responsable, annuelle } = avant
      await tx.echeanceAdministrativeElevage.create({ data: { userId, libelle, categorie, montant, notes, responsable, annuelle, dateEcheance: new Date(suite), precedenteId: id } })
    }
    return tx.echeanceAdministrativeElevage.update({
      where: { id },
      data: {
        ...(demande.geste === 'reportee' ? { dateEcheance: new Date(demande.nouvelleDate) }
          : demande.geste === 'rouverte' ? { statut: 'a_faire', clotureLe: null }
            : demande.geste === 'piece' ? {}
              : { statut: demande.geste === 'faite' ? 'fait' : 'annule', clotureLe: new Date(demande.date) }),
        ...INCREMENT_VERSION,
      },
    })
  })
}
