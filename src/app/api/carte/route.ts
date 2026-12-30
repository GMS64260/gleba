import { creationRejouable } from '@/lib/api/creation-rejouable'
import { filtreArbresVivants } from "@/lib/verger/arbres-vivants"
/**
 * API Routes pour les Parcelles Géoréférencées
 * GET /api/carte - Liste des parcelles de l'utilisateur
 * POST /api/carte - Créer une nouvelle parcelle
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { createParcelleSchema } from '@/lib/validations/parcelle'
import { calculateCentroid, calculateSurfaceHa } from '@/lib/geo-utils'
import { nomCopieParcelle } from '@/lib/geo-duplication'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { estLotApicole } from '@/lib/elevage/produits-ruche'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

// GET /api/carte - Liste des parcelles de l'utilisateur
export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const parcelles = await prisma.parcelleGeo.findMany({
      where: { userId: session!.user.id },
      select: {
        id: true,
        version: true,
        nom: true,
        userId: true,
        geometry: true,
        centroidLat: true,
        centroidLng: true,
        surface: true,
        commune: true,
        section: true,
        numero: true,
        prefixe: true,
        contenance: true,
        typeSol: true,
        usage: true,
        couleur: true,
        notes: true,
        couches: true,
        _count: {
          select: {
            planches: true,
            arbres: { where: filtreArbresVivants(session!.user.id) },
            lotsAnimaux: true,
            // D406 — murs, clôtures et autres ouvrages du plan : rattachés à
            // la parcelle, ils manquaient à ses « entités rattachées ».
            objetsJardin: true,
          },
        },
      },
      // QA 2026-07-30 — Sans tri, l'ordre des parcelles n'était pas garanti :
      // les écrans qui retiennent « la première parcelle » par défaut (météo,
      // conseils d'irrigation) pouvaient changer de périmètre d'un chargement
      // à l'autre.
      orderBy: { nom: "asc" },
    })

    // Cartographie élevage — bétail présent par parcelle : lots rattachés
    // (LotAnimaux.parcelleGeoId) + animaux gérés en individuel rattachés
    // directement (Animal.parcelleGeoId). Actifs uniquement.
    const userId = session!.user.id
    const [lots, animauxIndiv] = await Promise.all([
      prisma.lotAnimaux.findMany({
        where: { userId, parcelleGeoId: { not: null }, statut: 'actif' },
        select: { id: true, nom: true, parcelleGeoId: true, quantiteInitiale: true, quantiteActuelle: true, especeAnimale: { select: { id: true, nom: true, production: true } } },
        orderBy: { id: 'asc' },
      }),
      prisma.animal.findMany({
        where: { userId, parcelleGeoId: { not: null }, statut: 'actif' },
        select: { id: true, nom: true, identifiant: true, parcelleGeoId: true, lotId: true, lot: { select: { statut: true } }, especeAnimale: { select: { nom: true } } },
        orderBy: { id: 'asc' },
      }),
    ])

    // Revue 2026-10-20 — un lot compte son effectif reconstitué (celui de
    // l'écran Lots, fiches rattachées comprises), pas le compteur stocké qui
    // dérive. Une fiche du lot posée sur la carte est déjà comptée en
    // individuel : elle est retirée de la part du lot dans les totaux.
    const effectifsLots = await reconstituerEffectifsLots(userId, lots)
    const fichesCarteParLot = new Map<number, number>()
    for (const an of animauxIndiv) {
      if (an.lotId != null) fichesCarteParLot.set(an.lotId, (fichesCarteParLot.get(an.lotId) ?? 0) + 1)
    }

    type Agg = {
      totalTetes: number
      /** Colonies des ruchers : une ruche n'est pas une tête, elle ne pâture pas. */
      ruches: number
      animauxIndividuels: number
      /** `duLot` : sans parcelle à elle, la bête se compte de nouveau avec son lot. */
      animaux: Array<{ id: number; nom: string | null; identifiant: string | null; espece: string; duLot: boolean }>
      /** `presentes` : sans les fiches du lot posées elles-mêmes sur une parcelle, comptées à part. */
      lots: Array<{ id: number; nom: string | null; espece: string; quantiteActuelle: number; presentes: number; rucher: boolean }>
      parEspece: Record<string, number>
    }
    const parParcelle = new Map<string, Agg>()
    const ensure = (pid: string): Agg => {
      let a = parParcelle.get(pid)
      if (!a) { a = { totalTetes: 0, ruches: 0, animauxIndividuels: 0, animaux: [], lots: [], parEspece: {} }; parParcelle.set(pid, a) }
      return a
    }
    for (const l of lots) {
      if (!l.parcelleGeoId) continue
      const a = ensure(l.parcelleGeoId)
      const effectif = effectifsLots.get(l.id)?.effectifCalcule ?? l.quantiteActuelle
      const tetesDuLot = Math.max(0, effectif - (fichesCarteParLot.get(l.id) ?? 0))
      const rucher = estLotApicole(l)
      a.lots.push({ id: l.id, nom: l.nom, espece: l.especeAnimale.nom, quantiteActuelle: effectif, presentes: tetesDuLot, rucher })
      if (rucher) { a.ruches += tetesDuLot; continue }
      a.totalTetes += tetesDuLot
      a.parEspece[l.especeAnimale.nom] = (a.parEspece[l.especeAnimale.nom] ?? 0) + tetesDuLot
    }
    for (const an of animauxIndiv) {
      if (!an.parcelleGeoId) continue
      const a = ensure(an.parcelleGeoId)
      a.animauxIndividuels += 1
      a.animaux.push({ id: an.id, nom: an.nom, identifiant: an.identifiant, espece: an.especeAnimale.nom, duLot: an.lot?.statut === 'actif' })
      a.totalTetes += 1
      a.parEspece[an.especeAnimale.nom] = (a.parEspece[an.especeAnimale.nom] ?? 0) + 1
    }

    const withBetail = parcelles.map((p) => {
      const a = parParcelle.get(p.id)
      return {
        ...p,
        betail: a
          ? {
              totalTetes: a.totalTetes,
              ruches: a.ruches,
              animauxIndividuels: a.animauxIndividuels,
              animaux: a.animaux,
              lots: a.lots,
              parEspece: Object.entries(a.parEspece)
                .map(([espece, count]) => ({ espece, count }))
                .sort((x, y) => y.count - x.count),
            }
          : null,
      }
    })

    return NextResponse.json(withBetail)
  } catch (err) {
    console.error('GET /api/carte error:', err)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des parcelles' },
      { status: 500 }
    )
  }
}

// POST /api/carte - Créer une nouvelle parcelle
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation Zod des champs principaux (nom, geometry, couches)
    const parsed = createParcelleSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Données invalides' },
        { status: 400 }
      )
    }

    const { nom, geometry, couches, commune, section, numero, prefixe, contenance, typeSol, usage, couleur, notes, surface: providedSurface } = parsed.data

    // Calcul automatique du centroïde
    const centroid = calculateCentroid(geometry)

    // Calcul automatique de la surface si non fournie
    const surface = providedSurface ?? calculateSurfaceHa(geometry)

    // QA cmsp57mck — un ré-import cadastre créait N lignes homonymes
    // (6 × « Mellionnec - WK 0016 » sur le compte démo le 2026-08-10),
    // rendant indiscernables tous les sélecteurs de parcelle. La garde
    // client (jardin/carte) ne couvre ni la course au double-clic ni un
    // POST direct : l'unicité (commune, section, numéro) est arbitrée ici.
    // Les parcelles dessinées à la main (sans référence cadastrale) restent
    // libres de porter le même nom.
    if (commune && section && numero) {
      const existante = await prisma.parcelleGeo.findFirst({
        where: {
          userId: session!.user.id,
          commune: { equals: commune.trim(), mode: 'insensitive' },
          section: { equals: section.trim(), mode: 'insensitive' },
          numero: numero.trim(),
        },
        select: { id: true, nom: true },
      })
      if (existante) {
        return NextResponse.json(
          {
            error: `La parcelle cadastrale ${commune} ${section} ${numero} est déjà importée (« ${existante.nom} »). Modifiez-la plutôt que de la dupliquer.`,
            id: existante.id,
          },
          { status: 409 }
        )
      }
    }

    // Copie d'une parcelle : le serveur nomme la copie, sous verrou. Nommée par
    // l'écran, deux onglets (ou un double clic) calculaient le même nom sur leur
    // liste périmée et créaient deux copies homonymes (équipe debug, D120).
    const copieDe = typeof body?.copieDe === 'string' && body.copieDe.trim() ? body.copieDe.trim() : null
    const parcelle = await prisma.$transaction(async (tx) => {
      let nomFinal = nom.trim()
      if (copieDe) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:copie-parcelle:${session!.user.id}`}))`
        const existantes = await tx.parcelleGeo.findMany({ where: { userId: session!.user.id }, select: { nom: true } })
        nomFinal = nomCopieParcelle(copieDe, existantes.map((p) => p.nom))
      }
      return tx.parcelleGeo.create({
      data: {
        nom: nomFinal,
        userId: session!.user.id,
        geometry,
        couches,
        centroidLat: centroid?.lat ?? null,
        centroidLng: centroid?.lng ?? null,
        surface: surface ?? null,
        commune: commune ?? null,
        section: section ?? null,
        numero: numero ?? null,
        prefixe: prefixe ?? null,
        contenance: contenance ?? null,
        typeSol: typeSol ?? null,
        usage: usage ?? null,
        couleur: couleur ?? null,
        notes: notes ?? null,
      },
      select: {
        id: true,
        version: true,
        nom: true,
        userId: true,
        geometry: true,
        centroidLat: true,
        centroidLng: true,
        surface: true,
        commune: true,
        section: true,
        numero: true,
        prefixe: true,
        contenance: true,
        typeSol: true,
        usage: true,
        couleur: true,
        notes: true,
        couches: true,
      },
    })
    })

    return NextResponse.json(parcelle, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    console.error('POST /api/carte error:', err)
    return NextResponse.json(
      { error: 'Erreur lors de la création de la parcelle' },
      { status: 500 }
    )
  }
}
