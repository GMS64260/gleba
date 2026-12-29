/**
 * API Routes pour une Variété spécifique (referentiel global)
 * PUT /api/varietes/[id] - Modifier une variete
 * DELETE /api/varietes/[id] - Supprimer une variete
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, lireVersionLue } from '@/lib/api/version-fiche'
import { nomEtCleReferentiel } from '@/lib/normalize'
import { updateVarieteSchema } from '@/lib/validations'
import { requireAuthApi } from '@/lib/auth-utils'
import {
  masquerEntree,
  peutEditerReferentiel,
  visibiliteReferentiel,
  whereReferentielCible,
} from '@/lib/referentiel-communaute'
import { enregistrerStockVariete, separerStockVariete, serialiserVariete } from '@/lib/stocks/stock-variete'
import { SELECT_FOURNISSEUR_SANS_BANQUE, masquerFournisseurPrive } from '@/lib/comptabilite/fournisseur-public'
import { MESSAGE_FOURNISSEUR_INACCESSIBLE, fournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'

type RouteParams = { params: Promise<{ id: string }> }

// PUT /api/varietes/[id]
export async function PUT(
  request: NextRequest,
  { params }: RouteParams
) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === 'ADMIN'

  try {
    const { id } = await params
    const body = await request.json()

    // Version de fiche : l'écran renvoie celle qu'il a lue.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })

    // Validation
    const validationResult = updateVarieteSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    // Vérifier existence : la variété privée d'un autre compte répond comme
    // une variété inexistante (404), jamais 403.
    const existing = await prisma.variete.findFirst({
      where: whereReferentielCible(id, session!.user.id, isAdmin),
    })

    if (!existing) {
      return NextResponse.json(
        { error: `Variété "${id}" non trouvée` },
        { status: 404 }
      )
    }

    // Seul l'auteur d'une variété perso (ou un admin) peut la modifier.
    if (!peutEditerReferentiel(existing, session!.user.id, isAdmin)) {
      return NextResponse.json(
        { error: 'Vous ne pouvez modifier que vos propres variétés.' },
        { status: 403 }
      )
    }

    // Un administrateur qui corrige la variété d'un membre n'en voit pas le
    // fournisseur privé (rendu vide) : sa correction ne le détache pas.
    const fournisseurCache = existing.userId !== null && existing.userId !== session!.user.id
      && existing.fournisseurId !== null && !await fournisseurAccessible(session!.user.id, existing.fournisseurId)
    if (fournisseurCache && !validationResult.data.fournisseurId) delete validationResult.data.fournisseurId

    // Un fournisseur de la ferme ou du catalogue ; la variété officielle, ou celle
    // d'un autre membre, ne cite que le catalogue. Le lien déjà en place se garde.
    if (validationResult.data.fournisseurId && validationResult.data.fournisseurId !== existing.fournisseurId
      && !await fournisseurAccessible(session!.user.id, validationResult.data.fournisseurId, { partageSeul: existing.userId !== session!.user.id })) {
      return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 400 })
    }

    // Sécurité (parité avec le POST) : si on change l'espèce parente, elle doit
    // être VISIBLE par l'appelant — sinon un membre rattacherait (et la réponse
    // include:{espece} divulguerait) l'espèce privée d'autrui.
    if (validationResult.data.especeId) {
      const espece = await prisma.espece.findFirst({
        where: { AND: [{ id: validationResult.data.especeId }, visibiliteReferentiel(session!.user.id)] },
        select: { id: true },
      })
      if (!espece) {
        return NextResponse.json(
          { error: `L'espèce "${validationResult.data.especeId}" n'existe pas` },
          { status: 400 }
        )
      }
    }

    // Renommage, borné aux variétés PERSO (sur une variété du catalogue,
    // l'identifiant est le nom lisible). L'unicité est revérifiée dans le
    // périmètre de l'index partiel : (user_id, espece, nom_normalise).
    // Le stock envoyé avec la variété est celui de l'appelant, jamais une
    // colonne de la variété partagée (ticket cmv29j6q7).
    const { nom: nomDemande, ...donneesSaisies } = validationResult.data
    const { catalogue: donnees, stock } = separerStockVariete(donneesSaisies)
    let renommage: { nom: string; nomNormalise: string } | null = null
    if (nomDemande !== undefined) {
      if (!existing.userId) {
        return NextResponse.json(
          {
            error:
              "Une variété du catalogue Gleba ne peut pas être renommée : son identifiant est son nom. Créez une variété personnelle pour utiliser une autre appellation.",
          },
          { status: 409 }
        )
      }
      const propose = nomEtCleReferentiel(nomDemande)
      if (!propose.nom) {
        return NextResponse.json(
          { error: 'Le nom de la variété ne peut pas être vide.' },
          { status: 400 }
        )
      }
      if (propose.nomNormalise !== (existing.nomNormalise ?? '')) {
        const conflit = await prisma.variete.findFirst({
          where: {
            userId: existing.userId,
            especeId: donnees.especeId ?? existing.especeId,
            nomNormalise: propose.nomNormalise,
            NOT: { id },
          },
          select: { id: true, nom: true },
        })
        if (conflit) {
          return NextResponse.json(
            {
              error: `Vous avez déjà une variété « ${conflit.nom ?? conflit.id} » sur cette espèce.`,
              conflit: conflit.id,
            },
            { status: 409 }
          )
        }
      }
      renommage = propose
    }

    // Mise à jour (l'auteur d'un perso peut basculer « proposer à la communauté »).
    const variete = await prisma.$transaction(async (tx) => {
      await controlerVersionFiche(tx, 'varietes', id, lecture.version, 'Variété')
      const maj = await tx.variete.update({
        where: { id },
        data: {
          ...donnees,
          ...(renommage ?? {}),
          ...(existing.userId && body.partageCommunaute !== undefined
            ? { partageCommunaute: body.partageCommunaute === true }
            : {}),
          // Le partage à la communauté n'est pas un champ du formulaire : seul, il n'avance pas la version.
          ...(Object.keys({ ...donnees, ...(renommage ?? {}) }).length > 0 ? INCREMENT_VERSION : {}),
        },
        include: {
          espece: true,
          fournisseur: { select: SELECT_FOURNISSEUR_SANS_BANQUE },
        },
      })
      // Rend le stock de l'appelant tel qu'il est après l'appel, écrit ou non.
      const userStock = await enregistrerStockVariete(tx, session!.user.id, id, stock)
      return serialiserVariete(
        // L'espèce a pu être retirée du partage depuis : sa fiche ne sort plus entière.
        masquerReferentielsEmbarques(masquerFournisseurPrive(masquerEntree(maj, session!.user.id), session!.user.id), session!.user.id),
        userStock,
      )
    })

    return NextResponse.json(variete)
  } catch (error) {
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    console.error('PUT /api/varietes/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour de la variété' },
      { status: 500 }
    )
  }
}

// DELETE /api/varietes/[id]
export async function DELETE(
  request: NextRequest,
  { params }: RouteParams
) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === 'ADMIN'

  try {
    const { id } = await params

    // Vérifier existence et dépendances (variété privée d'un autre compte = 404)
    const variete = await prisma.variete.findFirst({
      where: whereReferentielCible(id, session!.user.id, isAdmin),
      include: {
        _count: {
          select: {
            cultures: true,
            // Stocks de graines et de plants déclarés par D'AUTRES comptes :
            // `UserStockVariete` part en cascade, la suppression d'une variété
            // partagée (ou officielle, par un admin) effaçait leurs stocks et
            // leurs coûts sans qu'ils le sachent (revue du 2026-11-04).
            userStocks: { where: { userId: { not: session!.user.id } } },
          },
        },
      },
    })

    if (!variete) {
      return NextResponse.json(
        { error: `Variété "${id}" non trouvée` },
        { status: 404 }
      )
    }

    // Seul l'auteur d'une variété perso (ou un admin) peut la supprimer.
    if (!peutEditerReferentiel(variete, session!.user.id, isAdmin)) {
      return NextResponse.json(
        { error: 'Vous ne pouvez supprimer que vos propres variétés.' },
        { status: 403 }
      )
    }

    // Vérifier si des cultures sont liées
    if (variete._count.cultures > 0) {
      return NextResponse.json(
        {
          error: `Impossible de supprimer la variété "${id}" car elle est utilisée par ${variete._count.cultures} culture(s)`,
          details: { cultures: variete._count.cultures },
        },
        { status: 409 }
      )
    }

    if (variete._count.userStocks > 0) {
      const n = variete._count.userStocks
      return NextResponse.json(
        {
          error: `Impossible de supprimer la variété « ${variete.nom ?? id} » : ${n} autre${n > 1 ? 's' : ''} exploitation${n > 1 ? 's' : ''} y ${n > 1 ? 'ont' : 'a'} déclaré un stock de graines ou de plants. Repassez-la en privé pour ne plus la partager.`,
          details: { stocksAutresComptes: n },
        },
        { status: 409 }
      )
    }

    await prisma.variete.delete({
      where: { id },
    })

    return NextResponse.json({ success: true, deleted: id })
  } catch (error) {
    console.error('DELETE /api/varietes/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression de la variété' },
      { status: 500 }
    )
  }
}
