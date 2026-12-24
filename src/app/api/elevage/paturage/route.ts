import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { ugbParTete } from '@/lib/elevage/ugb'
import { chargeParParcelle } from '@/lib/elevage/charge-parcelles'

const patchSchema = z.object({
  parcelleId: z.string().min(1),
  disponibiliteFourragereKgMsHa: z.coerce.number().min(0).max(100_000).nullable().optional(),
  eauDisponible: z.boolean().nullable().optional(),
  etatCloture: z.enum(['bon', 'a_surveiller', 'a_reparer']).nullable().optional(),
})
export async function GET() {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const userId = session.user.id
  const [parcelles, lotsBruts, mouvements, fiches] = await Promise.all([
    prisma.parcelleGeo.findMany({
      where: { userId, OR: [{ couches: { has: 'PATURAGE' } }, { usage: { contains: 'prairie', mode: 'insensitive' } }, { lotsAnimaux: { some: {} } }, { animaux: { some: { statut: 'actif' } } }] },
      select: { id: true, nom: true, surface: true, disponibiliteFourragereKgMsHa: true, eauDisponible: true, etatCloture: true },
      orderBy: { nom: 'asc' },
    }),
    prisma.lotAnimaux.findMany({ where: { userId, statut: 'actif' }, select: { id: true, nom: true, quantiteInitiale: true, quantiteActuelle: true, parcelleGeoId: true, especeAnimale: { select: { id: true, nom: true } } } }),
    // Déplacements de lots ET d'animaux suivis en fiche : un animal déplacé seul
    // occupait le paddock sans date d'entrée, affiché « Libre ».
    prisma.mouvementCheptel.findMany({ where: { userId, OR: [{ lotId: { not: null } }, { animalId: { not: null } }] }, select: { lotId: true, parcelleAvantId: true, parcelleApresId: true, date: true }, orderBy: { date: 'asc' } }),
    // D361 — animaux suivis en fiche et posés sur une parcelle (comme la carte).
    prisma.animal.findMany({ where: { userId, statut: 'actif', parcelleGeoId: { not: null } }, select: { parcelleGeoId: true, lotId: true, especeAnimale: { select: { id: true, nom: true } } } }),
  ])
  // Revue 2026-10-20 — têtes et UGB sur l'effectif reconstitué (écran Lots),
  // pas sur le compteur stocké qui dérive (champ `quantiteActuelle` conservé).
  const effectifs = await reconstituerEffectifsLots(userId, lotsBruts)
  const lots = lotsBruts.map((l) => ({
    ...l,
    quantiteActuelle: effectifs.get(l.id)?.effectifCalcule ?? l.quantiteActuelle,
  }))
  const now = new Date()
  const jours = (d: Date) => Math.max(0, Math.floor((now.getTime() - d.getTime()) / 86_400_000))
  const charges = chargeParParcelle(
    lots.map((l) => ({ id: l.id, parcelleGeoId: l.parcelleGeoId, effectif: l.quantiteActuelle, ugbParTete: ugbParTete(l.especeAnimale) })),
    fiches.map((f) => ({ parcelleGeoId: f.parcelleGeoId, lotId: f.lotId, ugbParTete: ugbParTete(f.especeAnimale) })),
  )
  const data = parcelles.map(p => {
    const charge = charges.get(p.id)
    const presents = lots
      .filter(l => l.parcelleGeoId === p.id)
      .map(l => ({ ...l, tetesPresentes: charge?.tetesParLot.get(l.id) ?? l.quantiteActuelle }))
    const totalUgb = charge?.ugb ?? 0
    const mv = mouvements.filter(m => m.parcelleAvantId === p.id || m.parcelleApresId === p.id)
    const derniereEntree = [...mv].reverse().find(m => m.parcelleApresId === p.id)?.date ?? null
    const derniereSortie = [...mv].reverse().find(m => m.parcelleAvantId === p.id)?.date ?? null
    const occupee = (charge?.tetes ?? 0) > 0 || presents.length > 0
    return {
      ...p, lots: presents, totalTetes: charge?.tetes ?? 0, animauxIndividuels: charge?.individuels ?? 0,
      ugb: Math.round(totalUgb * 100) / 100,
      chargementUgbHa: p.surface && p.surface > 0 ? Math.round(totalUgb / p.surface * 100) / 100 : null,
      joursOccupation: occupee && derniereEntree ? jours(derniereEntree) : null,
      joursRepos: !occupee && derniereSortie ? jours(derniereSortie) : null,
      fourrageDisponibleKgMs: p.surface && p.disponibiliteFourragereKgMsHa != null ? Math.round(p.surface * p.disponibiliteFourragereKgMsHa) : null,
    }
  })
  return NextResponse.json({ data, lotsSansParcelle: lots.filter(l => !l.parcelleGeoId) })
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const parsed = patchSchema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
  const { parcelleId, ...data } = parsed.data
  const owned = await prisma.parcelleGeo.findFirst({ where: { id: parcelleId, userId: session.user.id }, select: { id: true } })
  if (!owned) return NextResponse.json({ error: 'Parcelle introuvable' }, { status: 404 })
  const result = await prisma.parcelleGeo.update({ where: { id: parcelleId }, data })
  return NextResponse.json({ data: result })
}
