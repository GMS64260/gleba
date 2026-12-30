import type { z } from 'zod'

import type { BatimentDeLaCarte } from '@/lib/elevage/batiments'
import { decrireBatiment } from '@/lib/elevage/batiments.server'
import { creerMouvementCheptel, ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import type { ajoutBatimentSchema, placementSchema } from '@/lib/elevage/placement'
import { STATUT_ACTIF } from '@/lib/elevage/sortie-animal'
import { placeACote } from '@/lib/jardin/place-libre'
import { parcelleRefusee } from '@/lib/parcelles/appartenance'
import prisma from '@/lib/prisma'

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
    for (const cible of cibles) {
      await creerMouvementCheptel(tx, userId, { ...cible, parcelleApresId: parcelleId, date, motif: 'Depuis la carte' }, { verifierOrigine: true })
    }
    // Un déplacement daté de demain fait encore foi : ne pas annoncer placée une bête qui ne l'est pas.
    const places = [
      await tx.lotAnimaux.count({ where: { userId, id: { in: idsLots }, parcelleGeoId: parcelleId } }),
      await tx.animal.count({ where: { userId, id: { in: idsAnimaux }, parcelleGeoId: parcelleId } }),
    ]
    if (places[0] !== idsLots.length || places[1] !== idsAnimaux.length) {
      throw new ErreurMouvementCheptel('Un de ces lots ou de ces animaux a déjà un déplacement daté d’un jour à venir. Rien n’a été enregistré : choisissez sa parcelle dans sa fiche.', 409)
    }
  }, { timeout: 30_000 })
}

/** Pose un bâtiment sur le plan, à une place libre, et y loge les lots choisis. */
export async function ajouterBatiment(userId: string, { nom, type, largeur, longueur, parcelleId, lots }: z.output<typeof ajoutBatimentSchema>): Promise<BatimentDeLaCarte> {
  const ids = [...new Set(lots)]
  return prisma.$transaction(async (tx) => {
    if (await parcelleRefusee(tx, userId, parcelleId)) throw new ErreurMouvementCheptel('Cette parcelle n’existe plus. Rechargez la page.', 404)
    if (await tx.lotAnimaux.count({ where: { userId, id: { in: ids }, statut: 'actif' } }) !== ids.length) throw new ErreurMouvementCheptel(PLUS_LA, 409)
    // Le plan se lit parcelle par parcelle ; ce qui n'en a aucune peut se montrer avec n'importe laquelle.
    const where = { userId, OR: [{ parcelleGeoId: parcelleId }, { parcelleGeoId: null }] }
    const champs = { posX: true, posY: true, largeur: true, longueur: true, rotation2D: true } as const
    const [planches, objets, arbres] = [
      await tx.planche.findMany({ where, select: champs }),
      await tx.objetJardin.findMany({ where, select: champs }),
      await tx.arbre.findMany({ where, select: { posX: true, posY: true, envergure: true } }),
    ]
    const objet = await tx.objetJardin.create({
      data: { userId, nom: nom || null, type, largeur, longueur, ...placeACote([...planches, ...objets], arbres, { largeur, longueur }), parcelleGeoId: parcelleId },
    })
    // Pas de version de fiche : le formulaire du lot n'écrit jamais ce champ (`logerLot`).
    if (ids.length > 0) await tx.lotAnimaux.updateMany({ where: { userId, id: { in: ids } }, data: { batimentId: objet.id } })
    return { ...decrireBatiment(objet), parcelleGeoId: objet.parcelleGeoId }
  })
}
