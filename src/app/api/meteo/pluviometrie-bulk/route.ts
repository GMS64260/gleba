/**
 * API Route - Pluviométrie en bulk pour plusieurs planches
 * GET /api/meteo/pluviometrie-bulk?ids=id1,id2,id3
 *
 * Retourne uniquement le total 7j et le statut sousAbri pour chaque planche.
 * Optimisé pour le tableau des cultures (une seule requête pour N planches).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { estSousAbri } from '@/lib/irrigation/abri'
import { chargerMeteoBilan, joursSansPluieRecue, pluieSeptDerniersJours } from '@/lib/irrigation/meteo-bilan'
import { lieuMeteo, parcelleDeRepli, sansLieu } from '@/lib/irrigation/parcelle-repli'

export interface PluviometrieBulkItem {
  plancheId: string
  sousAbri: boolean
  total7j: number | null  // null sans parcelle localisée ou sans météo
  joursSansPluie: number | null
}

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)
    const idsParam = searchParams.get('ids')

    if (!idsParam) {
      return NextResponse.json({ error: 'Paramètre ids requis' }, { status: 400 })
    }

    const ids = idsParam.split(',').filter(Boolean).slice(0, 50) // max 50 planches

    // Récupérer les planches avec leurs coordonnées
    const planches = await prisma.planche.findMany({
      where: { id: { in: ids }, userId },
      select: {
        id: true,
        type: true,
        parcelleGeo: {
          select: { centroidLat: true, centroidLng: true },
        },
      },
    })

    // Même parcelle de repli que le conseil d'irrigation.
    const repli = planches.some(p => sansLieu(p.parcelleGeo)) ? await parcelleDeRepli(userId) : null

    // Regrouper les planches par coordonnées pour minimiser les appels API
    const coordsMap = new Map<string, { lat: number; lng: number; plancheIds: string[] }>()

    for (const planche of planches) {
      if (estSousAbri(planche.type)) continue // sous abri, pas besoin

      const lieu = lieuMeteo(planche.parcelleGeo, repli)
      if (!lieu) continue
      const { lat, lng } = lieu

      const key = `${Math.round(lat * 100)}_${Math.round(lng * 100)}`
      if (!coordsMap.has(key)) {
        coordsMap.set(key, { lat, lng, plancheIds: [] })
      }
      coordsMap.get(key)!.plancheIds.push(planche.id)
    }

    const pluieParCoords = new Map<string, { total7j: number; joursSansPluie: number }>()

    await Promise.all(
      Array.from(coordsMap.entries()).map(async ([key, { lat, lng }]) => {
        try {
          // Série du bilan hydrique : mêmes chiffres que le conseil d'irrigation.
          const bilan = await chargerMeteoBilan(lat, lng)
          if (!bilan) return
          pluieParCoords.set(key, {
            total7j: Math.round(pluieSeptDerniersJours(bilan) * 10) / 10,
            joursSansPluie: joursSansPluieRecue(bilan),
          })
        } catch {
          // Ignorer les erreurs individuelles
        }
      })
    )

    // Construire la réponse
    const result: PluviometrieBulkItem[] = planches.map(planche => {
      const sousAbri = estSousAbri(planche.type)
      if (sousAbri) {
        return { plancheId: planche.id, sousAbri: true, total7j: null, joursSansPluie: null }
      }

      const lieu = lieuMeteo(planche.parcelleGeo, repli)
      if (!lieu) {
        return { plancheId: planche.id, sousAbri: false, total7j: null, joursSansPluie: null }
      }

      const key = `${Math.round(lieu.lat * 100)}_${Math.round(lieu.lng * 100)}`
      const pluie = pluieParCoords.get(key)
      return {
        plancheId: planche.id,
        sousAbri: false,
        total7j: pluie?.total7j ?? null,
        joursSansPluie: pluie?.joursSansPluie ?? null,
      }
    })

    return NextResponse.json(result)
  } catch (err) {
    console.error('GET /api/meteo/pluviometrie-bulk error:', err)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des données de pluviométrie' },
      { status: 500 }
    )
  }
}
