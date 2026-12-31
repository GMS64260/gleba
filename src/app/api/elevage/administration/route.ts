import { motifFinAvantDebut } from '@/lib/elevage/chronologie'
import { champsEcheance } from '@/lib/elevage/echeances-administratives'
import { chargerEcheancesAdministratives, traiterEcheance } from '@/lib/elevage/echeances-administratives.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { corpsRefusElevage } from '@/lib/elevage/sortie-animal.server'
import { todayLocalISO } from '@/lib/format-utils'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { sansChamps } from '@/lib/sans-champs'
import { dateReelle } from '@/lib/validations/jour-reel'

const contratSchema = z.object({ entity: z.literal('contrat'), client: z.string().trim().min(1, 'Client : champ obligatoire.').max(200), production: z.string().trim().min(1, 'Production : champ obligatoire.').max(100), dateDebut: dateReelle(), dateFin: dateReelle().nullable().optional(), prix: z.string().trim().max(500).nullable().optional(), notes: z.string().trim().max(5000).nullable().optional() })
const echeanceSchema = z.object({ entity: z.literal('echeance'), ...champsEcheance, dateEcheance: dateReelle() })

export async function GET() {
  const { session, error } = await requireAuthApi(); if (error) return error
  const userId = session.user.id
  const [contrats, echeances] = await Promise.all([
    prisma.contratElevage.findMany({ where: { userId }, orderBy: [{ actif: 'desc' }, { dateFin: 'asc' }] }),
    chargerEcheancesAdministratives(userId),
  ])
  return NextResponse.json({ data: { contrats, echeances } })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi(); if (error) return error
  const body = await request.json()
  if (body.entity === 'contrat') {
    const parsed = contratSchema.safeParse(body); if (!parsed.success) return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    const refusPeriode = motifFinAvantDebut(parsed.data.dateDebut, parsed.data.dateFin, 'Contrat')
    if (refusPeriode) return NextResponse.json({ error: refusPeriode, champ: 'dateFin' }, { status: 400 })
    const data = sansChamps(parsed.data, 'entity')
    return NextResponse.json({ data: await prisma.contratElevage.create({ data: { ...data, userId: session.user.id } }) }, { status: 201 })
  }
  const parsed = echeanceSchema.safeParse(body); if (!parsed.success) return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
  const data = sansChamps(parsed.data, 'entity')
  return NextResponse.json({ data: await prisma.echeanceAdministrativeElevage.create({ data: { ...data, userId: session.user.id } }) }, { status: 201 })
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi(); if (error) return error
  const body = await request.json(); const id = typeof body.id === 'string' ? body.id : ''
  if (!id || !['contrat', 'echeance'].includes(body.entity)) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  if (body.entity === 'contrat') {
    const found = await prisma.contratElevage.findFirst({ where: { id, userId: session.user.id } }); if (!found) return NextResponse.json({ error: 'Contrat introuvable' }, { status: 404 })
    return NextResponse.json({ data: await prisma.contratElevage.update({ where: { id }, data: { actif: Boolean(body.actif) } }) })
  }
  // Ancien contrat, sans date ni motif : le geste passe par le même suivi (`echeances/[id]`).
  const statut = z.enum(['a_faire', 'fait', 'annule']).safeParse(body.statut); if (!statut.success) return NextResponse.json({ error: 'Statut invalide' }, { status: 400 })
  const date = todayLocalISO(), motif = 'Motif non précisé'
  try {
    return NextResponse.json({ data: await traiterEcheance(session.user.id, session.user.name ?? null, id,
      statut.data === 'fait' ? { geste: 'faite', date } : statut.data === 'annule' ? { geste: 'annulee', date, motif } : { geste: 'rouverte', date, motif }) })
  } catch (e) {
    if (e instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(e), { status: e.status })
    throw e
  }
}
