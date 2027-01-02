/**
 * API Coûts de Production
 * GET /api/comptabilite/couts-production
 * Agrège TOUTES les données des modules pour calculer la rentabilité.
 * Le calcul vit dans src/lib/comptabilite/couts-production.ts (SSOT partagée
 * avec l'outil assistant `get_marges_ateliers`) — lot assistant 2026-08-11.
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/prisma'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { requireAuthApi } from '@/lib/auth-utils'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { MODULES_COMPTA, type ModuleCompta } from '@/lib/comptabilite/modules'
import { ErreurDevisesIncompatibles } from '@/lib/comptabilite/totaux-devise'
import { formatMontantDevise } from '@/lib/format-utils'

// Exercice clos : aucune écriture comptable ici, seulement la valeur d'une heure de travail.

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const year = parseInt(searchParams.get('annee') || new Date().getFullYear().toString())
    const moduleDemande = searchParams.get('module') || 'all'

    const { detail, ...couts } = await computeCoutsProduction(session.user.id, year)
    const demande = searchParams.get('detail')
    if (demande !== null) {
      if (!(MODULES_COMPTA as readonly string[]).includes(demande)) return NextResponse.json({ error: 'Atelier inconnu.' }, { status: 400 })
      const lignes = detail[demande as ModuleCompta].sort((a, b) => (a.date ?? '') < (b.date ?? '') ? 1 : -1)
      return NextResponse.json({ data: lignes, total: arrondiEuros(lignes.reduce((s, l) => s + l.montant, 0)) })
    }

    return NextResponse.json({
      ...couts,
      meta: {
        annee: year,
        module: moduleDemande,
        generatedAt: new Date().toISOString(),
      },
    })
  } catch (error) {
    if (error instanceof ErreurDevisesIncompatibles) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/comptabilite/couts-production error:', error)
    return NextResponse.json(
      { error: 'Erreur lors du calcul des coûts de production', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/**
 * Prix que l'exploitant donne à une heure de son temps : un repère de comparaison, jamais une charge.
 * `vu` : la valeur que l'écran montrait. Changée ailleurs depuis, elle se lit avant d'être remplacée.
 */
export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lu = z.object({ tauxHoraireFamilial: z.number().min(0).max(10_000).nullable(), vu: z.number().nullable().optional() }).safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: 'Indiquez un montant par heure.' }, { status: 400 })
  const userId = session.user.id, tauxHoraireFamilial = lu.data.tauxHoraireFamilial || null, { vu } = lu.data
  const { count } = await prisma.exploitation.updateMany({ where: { userId, ...(vu === undefined ? {} : { OR: [{ tauxHoraireFamilial: vu }, { tauxHoraireFamilial }] }) }, data: { tauxHoraireFamilial } })
  if (count === 0) {
    const e = await prisma.exploitation.findUnique({ where: { userId }, select: { tauxHoraireFamilial: true, devise: true, territoire: true } })
    if (!e) return NextResponse.json({ error: 'Renseignez d’abord votre exploitation dans Paramètres.' }, { status: 409 })
    const valeur = e.tauxHoraireFamilial === null ? 'votre temps n’est plus valorisé' : `elle est maintenant de ${formatMontantDevise(e.tauxHoraireFamilial, deviseCouranteExploitation(e))}`
    return NextResponse.json({ error: `Cette valeur a changé depuis l’affichage de la page : ${valeur}. Enregistrez de nouveau pour la remplacer.`, code: CODE_FICHE_CHANGEE, actuel: { tauxHoraireFamilial: e.tauxHoraireFamilial } }, { status: 409 })
  }
  return NextResponse.json({ data: { tauxHoraireFamilial } })
}
