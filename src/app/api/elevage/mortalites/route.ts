/**
 * API Mortalites Elevage - Agregation par cause et par mois
 * GET /api/elevage/mortalites?annee=2026
 */

import { isFiliere } from '@/lib/elevage/filiere'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerCheptelAuJour, finAnneePassee, mortalitesLots } from '@/lib/elevage/effectif-au-jour.server'
import prisma from '@/lib/prisma'

const currentYear = () => new Date().getUTCFullYear()
const yearSchema = z.coerce.number().int().min(1990).max(currentYear() + 1)

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const parsedYear = yearSchema.safeParse(
      searchParams.get('annee') || String(currentYear()),
    )
    if (!parsedYear.success) {
      return NextResponse.json({ error: 'Année invalide' }, { status: 400 })
    }
    const annee = parsedYear.data
    const userId = session.user.id
    // Filière de l'atelier affiché. Le bon d'enlèvement et le registre ne
    // concernent que les animaux de rente : sans ce filtre, l'écran proposait
    // les décès des chiens (D79).
    const filiereLue = searchParams.get('filiere')
    const filtreFiliere = isFiliere(filiereLue) ? { especeAnimale: { filiere: filiereLue } } : {}
    const startOfYear = new Date(annee, 0, 1)
    const endOfYear = new Date(annee + 1, 0, 1)

    // Morts notées en nombre dans un lot, puis animaux morts qui avaient leur fiche
    const lots = await mortalitesLots(userId, annee, isFiliere(filiereLue) ? filiereLue : null)
    const mortalites = await prisma.animal.findMany({
      where: {
        userId,
        statut: 'mort',
        dateSortie: { gte: startOfYear, lt: endOfYear },
        ...filtreFiliere,
      },
      select: {
        id: true,
        nom: true,
        identifiant: true,
        causeSortie: true,
        dateSortie: true,
        especeAnimale: { select: { id: true, nom: true } },
        lot: { select: { id: true, nom: true } },
      },
      orderBy: { dateSortie: 'desc' },
    })

    // Agreger par cause
    const parCause: Record<string, number> = {}
    mortalites.forEach(m => {
      const cause = m.causeSortie || 'inconnu'
      parCause[cause] = (parCause[cause] || 0) + 1
    })
    for (const m of lots.morts) parCause[m.precision || 'inconnu'] = (parCause[m.precision || 'inconnu'] || 0) + m.quantite

    // Agreger par mois
    const parMois: Record<number, number> = {}
    mortalites.forEach(m => {
      if (m.dateSortie) {
        const mois = new Date(m.dateSortie).getMonth() + 1
        parMois[mois] = (parMois[mois] || 0) + 1
      }
    })
    for (const m of lots.morts) parMois[m.date.getUTCMonth() + 1] = (parMois[m.date.getUTCMonth() + 1] || 0) + m.quantite

    // Agreger par espece
    const parEspece: Record<string, { nom: string; count: number }> = {}
    mortalites.forEach(m => {
      const id = m.especeAnimale.id
      if (!parEspece[id]) parEspece[id] = { nom: m.especeAnimale.nom, count: 0 }
      parEspece[id].count++
    })
    for (const m of lots.morts) (parEspece[m.especeId] ??= { nom: m.espece, count: 0 }).count += m.quantite

    // Même règle que le tableau de bord (/api/elevage/stats) : un lot n'entre au
    // dénominateur que si une mort y a été notée.
    // Année passée : les fiches présentes le 31 décembre, pas celles d'aujourd'hui.
    const fin = finAnneePassee(annee)
    const totalActifs = await prisma.animal.count({
      where: { userId, ...(fin ? { id: { in: (await chargerCheptelAuJour(userId, fin)).animaux.map((a) => a.id) } } : { statut: 'actif' }), ...filtreFiliere },
    })
    const totalMorts = mortalites.length + lots.tetes
    const suivis = totalActifs + totalMorts + lots.presentes
    const tauxMortalite = suivis > 0
      ? (totalMorts / suivis) * 100
      : 0

    return NextResponse.json({
      data: mortalites,
      lots: lots.morts.map((m) => ({ id: m.id, lotId: m.lotId, lot: m.lot, espece: m.espece, date: m.date, quantite: m.quantite, precision: m.precision })),
      stats: {
        total: totalMorts,
        tauxMortalite: Math.round(tauxMortalite * 10) / 10,
        parCause: Object.entries(parCause).map(([cause, count]) => ({ cause, count })),
        parMois: Array.from({ length: 12 }, (_, i) => ({
          mois: i + 1,
          count: parMois[i + 1] || 0,
        })),
        parEspece: Object.values(parEspece),
      },
    })
  } catch (error) {
    console.error('GET /api/elevage/mortalites error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des mortalités', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
