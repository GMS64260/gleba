import type { z } from 'zod'

import type { BatimentDeLaCarte } from '@/lib/elevage/batiments'
import { decrireBatiment } from '@/lib/elevage/batiments.server'
import { nomAnimal, nomLot } from '@/lib/elevage/cible'
import { creerMouvementCheptel, ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import type { ajoutBatimentSchema, placementSchema } from '@/lib/elevage/placement'
import { STATUT_ACTIF } from '@/lib/elevage/sortie-animal'
import { MOTIF_AFFECTATION_INITIALE } from '@/lib/elevage/traces-animal'
import { MOTIF_MISE_EN_PLACE_LOT } from '@/lib/elevage/traces-lot'
import { placerPlanches } from '@/lib/jardin/grille-planches'
import { cadres, placeACote } from '@/lib/jardin/place-libre'
import { parcelleRefusee } from '@/lib/parcelles/appartenance'
import prisma from '@/lib/prisma'

const JOUR = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' })
const PLUS_LA = 'Un de ces lots ou de ces animaux n’est plus présent dans l’élevage. Rechargez la page : rien n’a été enregistré.'

/**
 * Place des lots et des animaux sur une parcelle, ou les retire de la carte : tous, ou aucun.
 * Chacun a son mouvement au journal, daté de l'instant. Une date sans heure passait avant un
 * déplacement noté plus tôt le même jour : la bête ne bougeait pas, et l'écran disait le contraire.
 */
export async function placerCheptel(userId: string, { parcelleId, lots, animaux }: z.output<typeof placementSchema>): Promise<void> {
  const ids = (cibles: typeof lots) => [...new Set(cibles.map((c) => c.id))]
  const idsLots = ids(lots), idsAnimaux = ids(animaux)
  await prisma.$transaction(async (tx) => {
    const presents = [
      await tx.lotAnimaux.count({ where: { userId, id: { in: idsLots }, statut: 'actif' } }),
      await tx.animal.count({ where: { userId, id: { in: idsAnimaux }, statut: STATUT_ACTIF } }),
    ]
    if (presents[0] !== idsLots.length || presents[1] !== idsAnimaux.length) throw new ErreurMouvementCheptel(PLUS_LA, 409)
    const date = new Date()
    // Toujours dans le même ordre : deux envois croisés s'attendent au lieu de se bloquer.
    const parId = (a: { id: number }, b: { id: number }) => a.id - b.id
    const cibles = [
      ...[...lots].sort(parId).map((l) => ({ lotId: l.id, parcelleAvantId: l.depuis })),
      ...[...animaux].sort(parId).map((a) => ({ animalId: a.id, parcelleAvantId: a.depuis })),
    ]
    const DE = { userId, OR: [{ lotId: { in: idsLots } }, { animalId: { in: idsAnimaux } }] }
    const deja = await tx.mouvementCheptel.findMany({ where: DE, select: { lotId: true, animalId: true }, distinct: ['lotId', 'animalId'] })
    for (const cible of cibles) {
      const estLot = 'lotId' in cible
      // La première parcelle vaut celle choisie à la création : elle ne retient pas une fiche créée par erreur.
      const premiere = parcelleId !== null && cible.parcelleAvantId === null && !deja.some((m) => (estLot ? m.lotId === cible.lotId : m.animalId === cible.animalId))
      const motif = !premiere ? 'Depuis la carte' : estLot ? MOTIF_MISE_EN_PLACE_LOT : MOTIF_AFFECTATION_INITIALE
      await creerMouvementCheptel(tx, userId, { ...cible, parcelleApresId: parcelleId, date, motif }, { verifierOrigine: true })
    }
    // Un déplacement daté de demain fait encore foi : ne pas annoncer placée une bête qui ne l'est pas.
    const places = [
      await tx.lotAnimaux.count({ where: { userId, id: { in: idsLots }, parcelleGeoId: parcelleId } }),
      await tx.animal.count({ where: { userId, id: { in: idsAnimaux }, parcelleGeoId: parcelleId } }),
    ]
    if (places[0] !== idsLots.length || places[1] !== idsAnimaux.length) {
      const prevu = await tx.mouvementCheptel.findFirst({
        where: { ...DE, date: { gt: date } }, orderBy: { date: 'desc' },
        select: { date: true, lot: { select: { id: true, nom: true } }, animal: { select: { id: true, nom: true, identifiant: true } } },
      })
      const qui = prevu?.lot ? nomLot(prevu.lot) : prevu?.animal ? nomAnimal(prevu.animal) : 'Un de ces lots ou de ces animaux'
      const quand = prevu ? `le ${JOUR.format(prevu.date)}` : 'un jour à venir'
      // La fiche du lot change sa parcelle malgré tout ; celle de l'animal attend cette date.
      const issue = prevu?.animal ? 'Décochez cet animal, et placez-le après cette date.' : 'Choisissez sa parcelle dans sa fiche.'
      throw new ErreurMouvementCheptel(`${qui} a déjà un déplacement noté pour ${quand} : rien n’a été enregistré. ${issue}`, 409)
    }
  }, { timeout: 30_000 })
}

/** Pose un bâtiment sur le plan, à une place libre, et y loge les lots choisis. */
export async function ajouterBatiment(userId: string, { nom, type, largeur, longueur, parcelleId, lots }: z.output<typeof ajoutBatimentSchema>): Promise<BatimentDeLaCarte> {
  const ids = [...new Set(lots)]
  return prisma.$transaction(async (tx) => {
    if (await parcelleRefusee(tx, userId, parcelleId)) throw new ErreurMouvementCheptel('Cette parcelle n’existe plus. Rechargez la page.', 404)
    if (await tx.lotAnimaux.count({ where: { userId, id: { in: ids }, statut: 'actif' } }) !== ids.length) throw new ErreurMouvementCheptel(PLUS_LA, 409)
    const champs = { posX: true, posY: true, largeur: true, longueur: true, rotation2D: true, parcelleGeoId: true } as const
    // Même ordre que `GET /api/jardin` : la place d'une planche jamais posée en dépend.
    const planches = await tx.planche.findMany({ where: { userId }, select: champs, orderBy: { nom: 'asc' } })
    const objets = await tx.objetJardin.findMany({ where: { userId }, select: champs })
    const arbres = await tx.arbre.findMany({ where: { userId }, select: { posX: true, posY: true, envergure: true, parcelleGeoId: true } })
    const dIci = <T extends { parcelleGeoId: string | null }>(liste: T[]) => liste.filter((e) => e.parcelleGeoId === parcelleId)
    // Le plan d'une parcelle et celui de la ferme ne mettent pas les planches jamais posées au même endroit : éviter les deux.
    const proches = cadres([...placerPlanches(dIci(planches)).planches, ...dIci(objets)], dIci(arbres))
    const tous = [...proches, ...cadres([...placerPlanches(planches).planches, ...objets], arbres)]
    const objet = await tx.objetJardin.create({
      data: { userId, nom: nom || null, type, largeur, longueur, ...placeACote(proches, tous, { largeur, longueur }), parcelleGeoId: parcelleId },
    })
    // Pas de version de fiche : le formulaire du lot n'écrit jamais ce champ (`logerLot`).
    if (ids.length > 0) await tx.lotAnimaux.updateMany({ where: { userId, id: { in: ids } }, data: { batimentId: objet.id } })
    return { ...decrireBatiment(objet), parcelleGeoId: objet.parcelleGeoId }
  })
}
