import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { ugbParTete } from '@/lib/elevage/ugb'
import { chargeParParcelle } from '@/lib/elevage/charge-parcelles'
import { estLotApicole } from '@/lib/elevage/produits-ruche'
import { occupationParcelle, type MouvementUnite, type UniteAuPre } from '@/lib/elevage/occupation-parcelle'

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
  const [parcelles, lotsBruts, mouvements, fichesBrutes] = await Promise.all([
    prisma.parcelleGeo.findMany({
      where: { userId, OR: [{ couches: { has: 'PATURAGE' } }, { usage: { contains: 'prairie', mode: 'insensitive' } }, { lotsAnimaux: { some: {} } }, { animaux: { some: { statut: 'actif' } } }] },
      select: { id: true, nom: true, surface: true, disponibiliteFourragereKgMsHa: true, eauDisponible: true, etatCloture: true },
      orderBy: { nom: 'asc' },
    }),
    prisma.lotAnimaux.findMany({ where: { userId, statut: 'actif' }, select: { id: true, nom: true, quantiteInitiale: true, quantiteActuelle: true, parcelleGeoId: true, createdAt: true, especeAnimale: { select: { id: true, nom: true, production: true } } } }),
    // Déplacements de lots ET d'animaux suivis en fiche : un animal déplacé seul
    // occupait le paddock sans date d'entrée, affiché « Libre ». Une bête vendue
    // ou un lot terminé libère aussi sa parcelle : leur date de sortie est lue ici.
    prisma.mouvementCheptel.findMany({
      where: { userId, OR: [{ lotId: { not: null } }, { animalId: { not: null } }] },
      select: {
        lotId: true, animalId: true, parcelleAvantId: true, parcelleApresId: true, date: true,
        lot: { select: { dateReforme: true, createdAt: true, especeAnimale: { select: { id: true, nom: true, production: true } } } },
        animal: { select: { dateSortie: true, createdAt: true, especeAnimale: { select: { id: true, nom: true, production: true } } } },
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    }),
    // D361 — animaux suivis en fiche et posés sur une parcelle (comme la carte).
    prisma.animal.findMany({ where: { userId, statut: 'actif', parcelleGeoId: { not: null } }, select: { id: true, parcelleGeoId: true, lotId: true, createdAt: true, especeAnimale: { select: { id: true, nom: true, production: true } } } }),
  ])
  // Revue 2026-10-20 — têtes et UGB sur l'effectif reconstitué (écran Lots),
  // pas sur le compteur stocké qui dérive (champ `quantiteActuelle` conservé).
  const effectifs = await reconstituerEffectifsLots(userId, lotsBruts)
  // Un rucher est posé quelque part sans pâturer : il s'affiche sur sa parcelle,
  // hors des têtes, des UGB, de l'occupation et du repos.
  const lots = lotsBruts.map((l) => ({
    ...l,
    rucher: estLotApicole(l),
    quantiteActuelle: effectifs.get(l.id)?.effectifCalcule ?? l.quantiteActuelle,
  }))
  const lotsAuPre = lots.filter((l) => !l.rucher)
  const fiches = fichesBrutes.filter((f) => !estLotApicole(f))
  const now = new Date()
  const jours = (d: Date) => Math.max(0, Math.floor((now.getTime() - d.getTime()) / 86_400_000))
  const charges = chargeParParcelle(
    lotsAuPre.map((l) => ({ id: l.id, parcelleGeoId: l.parcelleGeoId, effectif: l.quantiteActuelle, ugbParTete: ugbParTete(l.especeAnimale) })),
    fiches.map((f) => ({ parcelleGeoId: f.parcelleGeoId, lotId: f.lotId, ugbParTete: ugbParTete(f.especeAnimale) })),
  )
  // Chaque lot et chaque animal en fiche, avec ses déplacements dans l'ordre.
  const unites = new Map<string, UniteAuPre & { mouvements: MouvementUnite[] }>()
  // Un lot vendu en entier mais pas encore clôturé n'occupe plus rien, ni celui
  // dont toutes les bêtes suivies en fiche sont posées ailleurs.
  const occupe = (l: (typeof lots)[number]) => l.quantiteActuelle > 0 && !!l.parcelleGeoId && (charges.get(l.parcelleGeoId)?.tetes ?? 0) > 0
  for (const l of lotsAuPre) unites.set(`lot-${l.id}`, { parcelleId: occupe(l) ? l.parcelleGeoId : null, connueDepuis: l.createdAt, sortieLe: null, mouvements: [] })
  for (const f of fiches) unites.set(`animal-${f.id}`, { parcelleId: f.parcelleGeoId, connueDepuis: f.createdAt, sortieLe: null, mouvements: [] })
  for (const m of mouvements) {
    if (estLotApicole(m.lot ?? m.animal ?? {})) continue
    const cle = m.lotId ? `lot-${m.lotId}` : `animal-${m.animalId}`
    let unite = unites.get(cle)
    if (!unite) {
      unite = {
        parcelleId: null,
        connueDepuis: (m.lot ?? m.animal)?.createdAt ?? m.date,
        sortieLe: m.lot?.dateReforme ?? m.animal?.dateSortie ?? null,
        mouvements: [],
      }
      unites.set(cle, unite)
    }
    unite.mouvements.push(m)
  }
  const data = parcelles.map(p => {
    const charge = charges.get(p.id)
    const presents = lots
      .filter(l => l.parcelleGeoId === p.id)
      .map(l => ({ ...l, tetesPresentes: charge?.tetesParLot.get(l.id) ?? l.quantiteActuelle }))
    const totalUgb = charge?.ugb ?? 0
    const { occupeeDepuis, auReposDepuis } = occupationParcelle(p.id, [...unites.values()], now)
    return {
      ...p, lots: presents, totalTetes: charge?.tetes ?? 0, animauxIndividuels: charge?.individuels ?? 0,
      ugb: Math.round(totalUgb * 100) / 100,
      chargementUgbHa: p.surface && p.surface > 0 ? Math.round(totalUgb / p.surface * 100) / 100 : null,
      joursOccupation: occupeeDepuis ? jours(occupeeDepuis) : null,
      occupeeDepuis,
      joursRepos: auReposDepuis ? jours(auReposDepuis) : null,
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
