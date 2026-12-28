/**
 * POST /api/planches/[id]/convertir-en-objet — reclasse une planche en objet du plan.
 *
 * Le plan 2D n'ayant longtemps offert aucun élément bâti, l'outil « planche »
 * était le seul à savoir dessiner une forme : des murs et des clôtures ont donc
 * été saisis comme planches de 10 cm de large. Ces entrées polluent la liste des
 * planches, la planification et les rotations, et le plan les dessine comme des
 * cultures.
 *
 * La conversion préserve le travail de placement (position, dimensions,
 * orientation, parcelle) au lieu d'obliger à tout supprimer puis tout redessiner.
 * Elle est refusée dès que la planche porte un historique agronomique : dans ce
 * cas ce n'est pas une erreur de saisie, c'est une vraie planche.
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { decoderSegment } from '@/lib/segment-adresse'
import { invalidateKpi } from '@/lib/kpi'
import { resoudreIdPlanche } from '@/lib/planches/resolution'
import { compterTracesPlanches } from '@/lib/planches/traces'
import { TYPES_OBJETS, typeObjet } from '@/lib/jardin/objets-plan'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type RouteParams = { params: Promise<{ id: string }> }

/** Une planche sans dimension saisie ne doit pas produire un objet invisible. */
const LARGEUR_MINI = 0.1
const LONGUEUR_MINI = 0.5

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id

  try {
    const { id } = await params
    const reference = decoderSegment(id)

    const body = await request.json().catch(() => ({}))
    const typeDemande = typeof body?.type === 'string' ? body.type : ''
    // Un type inconnu deviendrait « autre » en silence : on le refuse, la
    // reclassification n'a d'intérêt que si elle est exacte.
    if (!TYPES_OBJETS.some(t => t.value === typeDemande)) {
      return NextResponse.json(
        {
          error: 'Type d\'objet inconnu',
          details: { attendus: TYPES_OBJETS.map(t => t.value) },
        },
        { status: 400 }
      )
    }

    const plancheId = await resoudreIdPlanche(prisma, reference, userId)
    const planche = plancheId
      ? await prisma.planche.findFirst({
          where: { id: plancheId, userId },
          include: {
            _count: { select: { cultures: true, fertilisations: true, analyses: true } },
          },
        })
      : null

    if (!planche) {
      return NextResponse.json({ error: `Planche "${reference}" non trouvée` }, { status: 404 })
    }

    // Plus stricte que la suppression : cultures, fertilisations, analyses de
    // sol et interventions (QA cmv29i9ad) prouvent un usage maraîcher réel,
    // donc une conversion faite par erreur.
    const { cultures, fertilisations, analyses } = planche._count
    const { interventions } = (await compterTracesPlanches(prisma, [planche], userId)).get(planche.id)!
    if (cultures > 0 || fertilisations > 0 || analyses > 0 || interventions > 0) {
      return NextResponse.json(
        {
          error: `« ${planche.nom} » a un historique de culture : elle ne peut pas être reclassée en objet du plan.`,
          details: { cultures, fertilisations, analyses, interventions },
        },
        { status: 409 }
      )
    }

    const cible = typeObjet(typeDemande)
    // Le minimum ne sert qu'à une dimension absente : une planche de 0,40 m
    // devenait un mur de 0,50 m alors que l'écran promet des dimensions
    // conservées (équipe debug, D178).
    const dimension = (saisie: number | null, gabarit: number, mini: number) =>
      saisie != null && saisie > 0 ? saisie : Math.max(gabarit, mini)
    const largeur = dimension(planche.largeur, cible.gabarit.largeur, LARGEUR_MINI)
    const longueur = dimension(planche.longueur, cible.gabarit.longueur, LONGUEUR_MINI)

    // Transaction : jamais de planche supprimée sans son objet, jamais de
    // doublon si la suppression échoue.
    const objet = await prisma.$transaction(async tx => {
      const cree = await tx.objetJardin.create({
        data: {
          userId,
          nom: planche.nom,
          type: cible.value,
          largeur,
          longueur,
          posX: planche.posX ?? 0,
          posY: planche.posY ?? 0,
          rotation2D: planche.rotation2D ?? 0,
          notes: planche.notes,
          parcelleGeoId: planche.parcelleGeoId,
        },
      })
      await tx.planche.delete({ where: { id: planche.id } })
      return cree
    })

    invalidateKpi(userId)
    return NextResponse.json({
      objet,
      converti: { plancheId: planche.id, nom: planche.nom, type: cible.value, label: cible.label },
    })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/planches/[id]/convertir-en-objet error:', error)
    return NextResponse.json({ error: 'Erreur lors de la conversion de la planche' }, { status: 500 })
  }
}
