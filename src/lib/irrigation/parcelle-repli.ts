/**
 * Lieu météo d'une planche : sa parcelle, sinon la parcelle de repli de
 * l'exploitation. Un seul choix pour le conseil, le conseiller et la pluie de
 * la liste des cultures : la plus ancienne parcelle localisée, comme pour le
 * gel (`gel-parcelle.ts`). Sans ordre fixé, chaque écran pouvait en prendre
 * une autre.
 */
import prisma from '@/lib/prisma'

/** Au-delà de cet écart (environ 5 km), la météo d'une autre parcelle peut différer. */
const ECART_AUTRE_LIEU_DEGRES = 0.05

export interface ParcelleRepli {
  id: string
  lat: number
  lng: number
  typeSol: string | null
  /** À ajouter au motif quand une parcelle éloignée rend le choix ambigu ; null sinon. */
  mention: string | null
}

export async function parcelleDeRepli(userId: string): Promise<ParcelleRepli | null> {
  const localisee = { userId, centroidLat: { not: null }, centroidLng: { not: null } }
  const parcelle = await prisma.parcelleGeo.findFirst({
    where: localisee,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, nom: true, centroidLat: true, centroidLng: true, typeSol: true },
  })
  if (!parcelle || parcelle.centroidLat === null || parcelle.centroidLng === null) return null
  const { centroidLat: lat, centroidLng: lng } = parcelle

  const eloignee = await prisma.parcelleGeo.findFirst({
    where: {
      ...localisee,
      id: { not: parcelle.id },
      OR: [
        { centroidLat: { lt: lat - ECART_AUTRE_LIEU_DEGRES } },
        { centroidLat: { gt: lat + ECART_AUTRE_LIEU_DEGRES } },
        { centroidLng: { lt: lng - ECART_AUTRE_LIEU_DEGRES } },
        { centroidLng: { gt: lng + ECART_AUTRE_LIEU_DEGRES } },
      ],
    },
    select: { id: true },
  })

  return {
    id: parcelle.id,
    lat,
    lng,
    typeSol: parcelle.typeSol,
    mention: eloignee && eloignee.id !== parcelle.id
      ? `Planche sans parcelle localisée : météo de « ${parcelle.nom} ».`
      : null,
  }
}

type Centroide = { centroidLat: number | null; centroidLng: number | null } | null | undefined

/** Vrai quand la planche n'a pas de lieu à elle : sa météo vient du repli. */
export function sansLieu(parcelle: Centroide): boolean {
  return parcelle?.centroidLat == null || parcelle.centroidLng == null
}

/** Point météo d'une planche ; null sans parcelle localisée ni repli. */
export function lieuMeteo(
  parcelle: Centroide,
  repli: Pick<ParcelleRepli, 'lat' | 'lng'> | null,
): { lat: number; lng: number } | null {
  if (parcelle?.centroidLat != null && parcelle.centroidLng != null) {
    return { lat: parcelle.centroidLat, lng: parcelle.centroidLng }
  }
  return repli ? { lat: repli.lat, lng: repli.lng } : null
}
