/**
 * API Routes pour une Planche spécifique
 * GET /api/planches/[id] - Détail d'une planche
 * PUT /api/planches/[id] - Modifier une planche
 * DELETE /api/planches/[id] - Supprimer une planche
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { irrigationCache } from '@/lib/irrigation-cache'
import { updatePlancheSchema } from '@/lib/validations'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalidateKpi } from '@/lib/kpi'
import { resoudreIdPlanche } from '@/lib/planches/resolution'
import { decoderSegment } from '@/lib/segment-adresse'
import { compterTracesPlanches, refusSuppressionPlanche } from '@/lib/planches/traces'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { masquerItinerairesPrives } from '@/lib/rotations/itp-etapes'
import { parcelleRefusee } from '@/lib/parcelles/appartenance'
import { surfaceRetenue } from '@/lib/planches/surface'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { SELECT_FERTILISANT_LU } from '@/lib/fertilisation/apports'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { ecartsPlanche, lireValeursLues, phraseEcarts } from '@/lib/planches/valeurs-lues'

type RouteParams = { params: Promise<{ id: string }> }

// GET /api/planches/[id]
// Le paramètre est l'identifiant de la planche ; son nom reste accepté en
// repli pour les liens et favoris antérieurs (cf. lib/planches/resolution).
export async function GET(
  request: NextRequest,
  { params }: RouteParams
) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const reference = decoderSegment(id)
    const plancheId = await resoudreIdPlanche(prisma, reference, session!.user.id)

    const planche = plancheId ? await prisma.planche.findUnique({
      where: { id: plancheId },
      include: {
        rotation: {
          include: {
            details: {
              include: { itp: true },
              orderBy: { annee: 'asc' },
            },
          },
        },
        cultures: {
          include: {
            espece: true,
            variete: true,
          },
          orderBy: { annee: 'desc' },
          take: 20,
        },
        fertilisations: {
          // Nom et teneurs seulement : ni le propriétaire de la fiche ni sa clé de comparaison.
          include: { fertilisant: { select: SELECT_FERTILISANT_LU } },
          orderBy: { date: 'desc' },
          take: 10,
        },
        analyses: {
          orderBy: { dateAnalyse: 'desc' },
          take: 5,
        },
        parcelleGeo: {
          select: { id: true, nom: true, surface: true, centroidLat: true, centroidLng: true },
        },
      },
    }) : null

    if (!planche) {
      return NextResponse.json(
        { error: `Planche "${reference}" non trouvée` },
        { status: 404 }
      )
    }

    // ITP des étapes de rotation, espèce et variété des cultures : jamais l'id
    // de l'auteur d'une entrée partagée par un autre compte (revue 2026-10-20),
    // ni l'ITP d'une étape resté privé.
    const userId = session!.user.id
    const rotation = planche.rotation && {
      ...planche.rotation,
      details: masquerItinerairesPrives(planche.rotation.details, userId),
    }
    return NextResponse.json(masquerReferentielsEmbarques({ ...planche, rotation }, userId))
  } catch (error) {
    console.error('GET /api/planches/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération de la planche' },
      { status: 500 }
    )
  }
}

// PUT /api/planches/[id] — identifiant, ou nom en repli.
export async function PUT(
  request: NextRequest,
  { params }: RouteParams
) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const reference = decoderSegment(id)
    const body = await request.json()

    // Validation
    const validationResult = updatePlancheSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: validationResult.error.issues[0]?.message ?? 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    // Vérifier existence et propriété
    const plancheId = await resoudreIdPlanche(prisma, reference, session!.user.id)
    const existing = plancheId
      ? await prisma.planche.findUnique({ where: { id: plancheId } })
      : null

    if (!existing) {
      return NextResponse.json(
        { error: `Planche "${reference}" non trouvée` },
        { status: 404 }
      )
    }

    const data = validationResult.data

    // Renommage : l'unicité (nom, userId) est une contrainte SQL. On la teste
    // avant l'update pour renvoyer un message compréhensible plutôt qu'un
    // échec Prisma générique.
    if (data.nom !== undefined && data.nom !== existing.nom) {
      const collision = await prisma.planche.findUnique({
        where: { nom_userId: { nom: data.nom, userId: session!.user.id } },
        select: { id: true },
      })
      if (collision) {
        return NextResponse.json(
          { error: `Vous avez déjà une planche nommée « ${data.nom} ».` },
          { status: 409 }
        )
      }
    }

    const parcelle = await parcelleRefusee(prisma, session!.user.id, data.parcelleGeoId)
    if (parcelle) return NextResponse.json(parcelle, { status: 400 })

    // Recalculer la surface si nécessaire. Une dimension EFFACÉE (null) n'est
    // pas une dimension absente : `??` reprenait l'ancienne valeur et gardait
    // une surface que plus rien ne justifiait (revue du 2026-11-04). Une
    // surface saisie sans dimensions, elle, reste en place tant qu'aucune
    // dimension connue n'est effacée.
    const largeur = 'largeur' in data ? data.largeur ?? null : existing.largeur
    const longueur = 'longueur' in data ? data.longueur ?? null : existing.longueur
    const dimensionEffacee =
      ('largeur' in data && data.largeur == null && existing.largeur != null) ||
      ('longueur' in data && data.longueur == null && existing.longueur != null)
    // Une dimension à zéro retire la surface, comme une dimension effacée (D337).
    const surface = surfaceRetenue(
      largeur,
      longueur,
      'surface' in data ? data.surface : dimensionEffacee ? null : undefined,
    )

    // Mise à jour
    const ecrire = (db: Pick<typeof prisma, 'planche'>) => db.planche.update({
      where: { id: existing.id },
      data: {
        ...data,
        surface,
      },
      include: {
        rotation: true,
        parcelleGeo: {
          select: { id: true, nom: true, surface: true, centroidLat: true, centroidLng: true },
        },
      },
    })
    // La fiche envoie la valeur qu'elle montrait : corrigée ailleurs depuis, elle se relit avant d'être remplacée.
    const lu = lireValeursLues(body)
    const planche = Object.keys(lu).length === 0 ? await ecrire(prisma) : await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM planches WHERE id = ${existing.id} FOR UPDATE`
      const ecarts = ecartsPlanche(await tx.planche.findUniqueOrThrow({ where: { id: existing.id } }), data, lu)
      return ecarts.length ? { ecarts } : ecrire(tx)
    })
    if ('ecarts' in planche) {
      return NextResponse.json(
        { error: `Cette planche a changé depuis l’ouverture de la page (${phraseEcarts(planche.ecarts)}). Rien n’a été enregistré : vérifiez la valeur affichée, puis recommencez si besoin.`, code: CODE_FICHE_CHANGEE, ecarts: planche.ecarts },
        { status: 409 },
      )
    }

    invalidateKpi(session!.user.id)
    // Sol et système d'arrosage de la planche nourrissent le conseil d'irrigation.
    irrigationCache.invalidateUser(session!.user.id)
    return NextResponse.json(planche)
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('PUT /api/planches/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour de la planche' },
      { status: 500 }
    )
  }
}

// DELETE /api/planches/[id] — identifiant, ou nom en repli.
export async function DELETE(
  request: NextRequest,
  { params }: RouteParams
) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const reference = decoderSegment(id)

    // Vérifier existence, propriété et dépendances
    const plancheId = await resoudreIdPlanche(prisma, reference, session!.user.id)
    const planche = plancheId ? await prisma.planche.findUnique({
      where: { id: plancheId },
      select: { id: true, nom: true },
    }) : null

    if (!planche) {
      return NextResponse.json(
        { error: `Planche "${reference}" non trouvée` },
        { status: 404 }
      )
    }

    // QA cmv29i9ad — cultures et interventions retiennent la planche, sinon
    // l'intervention perd son emplacement (voir traces.ts pour ce qui ne la
    // retient pas).
    // QA cmvgdp9fn — le refus nomme les années des cultures et porte un lien
    // vers la liste filtrée ; l'écran l'affiche tel quel.
    const traces = (await compterTracesPlanches(prisma, [planche], session!.user.id)).get(planche.id)!
    const refus = refusSuppressionPlanche(planche, traces)
    if (refus) {
      return NextResponse.json(refus, { status: 409 })
    }

    // Suppression
    await prisma.planche.delete({
      where: { id: planche.id },
    })

    invalidateKpi(session!.user.id)
    return NextResponse.json({ success: true, deleted: planche.nom, deletedId: planche.id })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('DELETE /api/planches/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression de la planche' },
      { status: 500 }
    )
  }
}
