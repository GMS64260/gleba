/**
 * Ce que la carte des parcelles montre à l'éleveur, lu par `GET /api/elevage/carte`.
 * Où sont les bêtes et combien : `GET /api/carte` le dit déjà. Ici, ce qu'il y a à
 * leur faire, où elles logent, et ce que la carte ne montre pas encore.
 */
import prisma from '@/lib/prisma'
import type { ElevageDeLaCarte } from '@/lib/elevage/batiments'
import { CHAMPS_LOT, chargerSuivi, decrireBatiment, resumerLot, suiviSelonFiliere } from '@/lib/elevage/batiments.server'
import { nomAnimal } from '@/lib/elevage/cible'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { libelleEspeceAnimale } from '@/lib/elevage/espece-base'
import { estLotApicole } from '@/lib/elevage/produits-ruche'
import { STATUT_ACTIF } from '@/lib/elevage/sortie-animal'
import { estBatiment } from '@/lib/jardin/ouvrages-plan'

export async function chargerElevageDeLaCarte(userId: string, maintenant = new Date()): Promise<ElevageDeLaCarte> {
  const [objets, lots, seules] = await Promise.all([
    prisma.objetJardin.findMany({ where: { userId }, select: { id: true, nom: true, type: true, largeur: true, longueur: true, parcelleGeoId: true } }),
    prisma.lotAnimaux.findMany({ where: { userId, statut: 'actif' }, select: { ...CHAMPS_LOT, parcelleGeoId: true }, orderBy: { id: 'asc' } }),
    // Les bêtes qui ne se lisent pas avec leur lot : placées elles-mêmes sur une parcelle, ou dans aucun lot présent.
    prisma.animal.findMany({
      where: { userId, statut: STATUT_ACTIF, OR: [{ parcelleGeoId: { not: null } }, { lotId: null }, { lot: { statut: { not: 'actif' } } }] },
      select: { id: true, nom: true, identifiant: true, lotId: true, parcelleGeoId: true, dateArrivee: true, dateNaissance: true, especeAnimale: { select: { id: true, nom: true, filiere: true } } },
      orderBy: { id: 'asc' },
    }),
  ])
  const [effectifs, suivi] = await Promise.all([
    reconstituerEffectifsLots(userId, lots),
    lots.length + seules.length > 0 ? chargerSuivi(userId, maintenant) : null,
  ])
  const poseesDuLot = new Map<number, number>()
  for (const { lotId, parcelleGeoId } of seules) if (lotId != null && parcelleGeoId) poseesDuLot.set(lotId, (poseesDuLot.get(lotId) ?? 0) + 1)

  return {
    lots: lots.map((l) => {
      const resume = resumerLot(l, effectifs)
      return {
        ...resume,
        ...suiviSelonFiliere(suivi?.lots.get(l.id), l.especeAnimale.filiere),
        parcelleGeoId: l.parcelleGeoId,
        batimentId: l.batimentId,
        presentes: Math.max(0, resume.tetes - (poseesDuLot.get(l.id) ?? 0)),
        rucher: estLotApicole(l),
      }
    }),
    betes: seules.flatMap((b) => {
      const sien = suiviSelonFiliere(suivi?.deLaBete(b), b.especeAnimale.filiere)
      return sien.soins.length + (sien.attentes?.length ?? 0) > 0 ? [{ id: b.id, nom: nomAnimal(b), sansParcelle: !b.parcelleGeoId, ...sien }] : []
    }),
    batiments: objets
      // Un bâtiment devenu autre chose sur le plan reste montré tant qu'un lot y est noté.
      .filter((o) => estBatiment(o) || lots.some((l) => l.batimentId === o.id))
      .map((o) => ({ ...decrireBatiment(o), parcelleGeoId: o.parcelleGeoId }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
    animauxSansParcelle: seules.filter((b) => !b.parcelleGeoId).map((b) => ({ id: b.id, nom: nomAnimal(b), espece: libelleEspeceAnimale(b.especeAnimale) })),
  }
}
