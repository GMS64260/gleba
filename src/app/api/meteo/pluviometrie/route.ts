/**
 * API Route - Pluviométrie par planche
 * GET /api/meteo/pluviometrie?plancheId=X
 *
 * Retourne l'historique 30j et les prévisions 7j de précipitations pour une planche.
 * Les planches de type Serre, Tunnel ou Châssis sont marquées "sousAbri" et
 * ne reçoivent pas de précipitations directes.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { fetchOpenMeteoForecast } from '@/lib/meteo'
import { estSousAbri } from '@/lib/irrigation/abri'
import { chargerMeteoBilan, joursSansPluieRecue, pluieSeptDerniersJours } from '@/lib/irrigation/meteo-bilan'

export interface PluviometriePlancheResponse {
  plancheId: string
  plancheNom: string
  parcelleId: string | null
  parcelleNom: string | null
  typePlanche: string | null
  sousAbri: boolean
  pluviometrie: {
    previsions: { date: string; mm: number; proba: number }[]  // 7 prochains jours
    historique: { date: string; mm: number }[]    // 30 derniers jours, hier compris
    total7j: number | null    // null : pluie passée inconnue
    total30j: number | null
    /** Pluie passée indisponible : les cumuls sont inconnus, pas nuls. */
    historiqueIndisponible?: boolean
    joursSansPluie: number    // même compteur que le conseil d'irrigation, aujourd'hui compris ; 0 si inconnu
    prochainePluie: string | null  // date ISO de la prochaine pluie prévue >= 5mm
    prochaineQuantite: number
  } | null
}

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)
    const plancheId = searchParams.get('plancheId')

    if (!plancheId) {
      return NextResponse.json({ error: 'Paramètre plancheId requis' }, { status: 400 })
    }

    // Récupérer la planche avec sa parcelle géographique
    const planche = await prisma.planche.findFirst({
      where: { id: plancheId, userId },
      select: {
        id: true,
        nom: true,
        type: true,
        parcelleGeo: {
          select: {
            id: true,
            nom: true,
            centroidLat: true,
            centroidLng: true,
          },
        },
      },
    })

    if (!planche) {
      return NextResponse.json({ error: 'Planche non trouvée' }, { status: 404 })
    }

    const sousAbri = estSousAbri(planche.type)

    // Si sous abri, on retourne directement sans données météo
    if (sousAbri) {
      return NextResponse.json({
        plancheId: planche.id,
        plancheNom: planche.nom,
        parcelleId: planche.parcelleGeo?.id ?? null,
        parcelleNom: planche.parcelleGeo?.nom ?? null,
        typePlanche: planche.type,
        sousAbri: true,
        pluviometrie: null,
      } satisfies PluviometriePlancheResponse)
    }

    // La pluie est une donnée de la parcelle liée à la planche. Ne jamais
    // emprunter les coordonnées d'une autre parcelle : cela attribuerait un
    // contexte pluviométrique trompeur à la sélection.
    const lat = planche.parcelleGeo?.centroidLat
    const lng = planche.parcelleGeo?.centroidLng

    if (lat == null || lng == null) {
      return NextResponse.json({
        plancheId: planche.id,
        plancheNom: planche.nom,
        parcelleId: planche.parcelleGeo?.id ?? null,
        parcelleNom: planche.parcelleGeo?.nom ?? null,
        typePlanche: planche.type,
        sousAbri: false,
        pluviometrie: null,
      } satisfies PluviometriePlancheResponse)
    }

    // Pluie passée : la série du bilan hydrique, pour que la planche et son
    // conseil d'irrigation donnent le même cumul. L'archive seule ignorait les
    // derniers jours, pas encore publiés : l'orage d'hier manquait. Son échec
    // ne coupe pas les prévisions, mais il est dit (`null`, jamais 0 mm).
    const [bilan, forecast] = await Promise.all([
      chargerMeteoBilan(lat, lng).catch(() => null),
      fetchOpenMeteoForecast(lat, lng),
    ])
    const previsions = forecast.daily
    const derniers30j = bilan?.historique.slice(-30) ?? []
    const historique = derniers30j.map(d => ({ date: d.date, mm: Math.round(d.pluie * 10) / 10 }))

    // Formater les prévisions (garder seulement date, mm, proba)
    const previsionsFmt = previsions.map(d => ({
      date: d.date,
      mm: Math.round(d.precipitation * 10) / 10,
      proba: (d as typeof d & { precipitationProba?: number }).precipitationProba ?? 0,
    }))

    // Prochaine pluie >= 5mm
    let prochainePluie: string | null = null
    let prochaineQuantite = 0
    for (const p of previsionsFmt) {
      if (p.mm >= 5) {
        prochainePluie = p.date
        prochaineQuantite = p.mm
        break
      }
    }

    return NextResponse.json({
      plancheId: planche.id,
      plancheNom: planche.nom,
      parcelleId: planche.parcelleGeo?.id ?? null,
      parcelleNom: planche.parcelleGeo?.nom ?? null,
      typePlanche: planche.type,
      sousAbri: false,
      pluviometrie: {
        historique,
        previsions: previsionsFmt,
        total7j: bilan ? Math.round(pluieSeptDerniersJours(bilan) * 10) / 10 : null,
        total30j: bilan ? Math.round(derniers30j.reduce((sum, d) => sum + d.pluie, 0) * 10) / 10 : null,
        joursSansPluie: bilan ? joursSansPluieRecue(bilan) : 0,
        ...(bilan ? {} : { historiqueIndisponible: true }),
        prochainePluie,
        prochaineQuantite,
      },
    } satisfies PluviometriePlancheResponse)
  } catch (err) {
    console.error('GET /api/meteo/pluviometrie error:', err)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des données de pluviométrie' },
      { status: 500 }
    )
  }
}
