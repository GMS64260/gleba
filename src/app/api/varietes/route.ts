/**
 * API Routes pour les Variétés
 * GET /api/varietes - Liste des varietes (referentiel global)
 * POST /api/varietes - Créer une variete
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { createVarieteSchema } from '@/lib/validations'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { displayReferentielName, normalizeVarieteName } from '@/lib/normalize'
import { sansChamps } from '@/lib/sans-champs'
import { statsAvisPourRefs } from '@/lib/avis/stats-liste'
import { visibiliteReferentiel, attributionCreation, masquerEntree } from '@/lib/referentiel-communaute'
import { enregistrerStockVariete, separerStockVariete, serialiserVariete } from '@/lib/stocks/stock-variete'
import { SELECT_FOURNISSEUR_SANS_BANQUE, masquerFournisseurPrive } from '@/lib/comptabilite/fournisseur-public'
import { MESSAGE_FOURNISSEUR_INACCESSIBLE, fournisseurAccessible, whereFournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'

// GET /api/varietes - Référentiel global (lecture)
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)

    // Pagination
    const page = parseInt(searchParams.get('page') || '1')
    const pageSize = parseInt(searchParams.get('pageSize') || '50')
    const skip = (page - 1) * pageSize

    // Tri
    const sortBy = searchParams.get('sortBy') || 'id'
    const sortOrder = searchParams.get('sortOrder') || 'asc'
    // avis=1 : enrichir chaque variété des stats communautaires (opt-in — coûteux,
    // ne pas l'imposer aux appelants qui n'affichent pas les avis : jardin, verger…).
    const includeAvis = searchParams.get('avis') === '1'

    // Filtres
    const search = searchParams.get('search') || ''
    const id = searchParams.get('id')
    const especeId = searchParams.get('especeId')
    const fournisseurId = searchParams.get('fournisseurId')
    const bio = searchParams.get('bio')

    // Construction du where
    const where: Prisma.VarieteWhereInput = {}

    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        // Une variété perso porte son libellé dans `nom` (id = cuid) : sans cette
        // clause, un membre ne retrouvait pas ses propres variétés.
        { nom: { contains: search, mode: 'insensitive' } },
        // QA cmswxyuoi — insensible à la ponctuation, aux accents et à la casse.
        { nomNormalise: { contains: normalizeVarieteName(search) } },
        { description: { contains: search, mode: 'insensitive' } },
        { espece: { id: { contains: search, mode: 'insensitive' } } },
      ]
    }

    if (id) {
      where.id = id
    }

    if (especeId) {
      where.especeId = especeId
    }

    if (fournisseurId) {
      where.fournisseurId = fournisseurId
      // Une fiche privée d'une autre ferme ne se devine pas par ses variétés partagées.
      where.fournisseur = whereFournisseurAccessible(session!.user.id)
    }

    if (bio === 'true') {
      where.bio = true
    } else if (bio === 'false') {
      where.bio = false
    }

    // Requête avec comptage
    const userId = session!.user.id
    // Visibilité : catalogue Gleba officiel (userId null) + communauté (partagé) + mes perso.
    //
    // La règle doit CASCADER sur l'espèce parente. La variété « Non spécifiée »
    // d'une espèce privée était créée en catalogue officiel (userId null), donc
    // visible de tous — et la réponse embarque `espece` en entier : le libellé
    // nommait l'espèce privée d'un autre membre et le payload portait sa fiche
    // complète. 13 entrées étaient dans ce cas. Une variété dont l'espèce ne
    // m'est pas visible ne m'est pas visible.
    const whereVisible: Prisma.VarieteWhereInput = {
      AND: [
        where,
        visibiliteReferentiel(userId),
        { espece: visibiliteReferentiel(userId) },
      ],
    }
    const [varietes, total] = await Promise.all([
      prisma.variete.findMany({
        where: whereVisible,
        include: {
          espece: {
            include: {
              famille: true,
            },
          },
          fournisseur: { select: SELECT_FOURNISSEUR_SANS_BANQUE },
          _count: {
            select: {
              cultures: true,
            },
          },
          userStocks: {
            where: { userId },
            select: {
              stockGraines: true,
              stockNbGraines: true,
              stockPlants: true,
              dateStock: true,
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: pageSize,
      }),
      prisma.variete.count({ where: whereVisible }),
    ])

    // Avis communautaires (opt-in via ?avis=1) : stats agrégées via le moteur générique.
    const statsMap = includeAvis
      ? await statsAvisPourRefs(prisma, 'VARIETE', varietes.map((v) => v.id))
      : null

    // Enrichir les varietes avec le stock per-user (+ stats communautaires si demandé).
    // Les colonnes historiques `stockGraines`/`stockPlants`/`dateStock` de la
    // variété (communes à tous les comptes) ne sont plus exposées : la fiche
    // d'espèce les affichait comme « le » stock (ticket cmv29j6q7).
    const enriched = varietes.map(v => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- la relation ne sort pas de l'API
      const { userStocks, ...rest } = v
      // Ni la variété ni son espèce ne portent l'id d'un autre compte.
      const base = serialiserVariete(
        { ...masquerFournisseurPrive(masquerEntree(rest, userId), userId), espece: masquerEntree(rest.espece, userId) },
        userStocks[0],
      )
      if (!statsMap) return base
      return { ...base, avisStats: statsMap.get(v.id) }
    })

    return NextResponse.json({
      data: enriched,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    })
  } catch (error) {
    console.error('GET /api/varietes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des variétés', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// POST /api/varietes
// - Admin : variété du catalogue Gleba officiel (userId null).
// - Utilisateur : variété perso (userId = lui), proposée à la communauté ou privée.
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === 'ADMIN'

  try {
    const body = await request.json()

    // Validation
    const validationResult = createVarieteSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    const data = validationResult.data

    // `data.id` porte le NOM saisi. Le nom affiché vit dans `nom` ; l'id technique
    // dépend de l'origine (officiel = nom lisible, perso = cuid).
    // QA cmswxyuoi — le libellé est conservé TEL QUE SAISI (tirets compris) ;
    // seule la clé de dédup normalise la ponctuation. Avant, un nom
    // « TEST-Marc-Phacelie-v7 » était stocké « TEST Marc Phacelie v7 » et
    // devenait introuvable par le nom tapé.
    const nomSaisi = displayReferentielName(data.id)
    const nomNormalise = normalizeVarieteName(nomSaisi)
    const attrib = attributionCreation(isAdmin, session!.user.id, body.partageCommunaute === true)
    const estOfficiel = attrib.userId === null

    // L'espèce parente doit être VISIBLE par l'utilisateur (sinon on rattacherait
    // — et divulguerait — l'espèce privée d'autrui).
    const espece = await prisma.espece.findFirst({
      where: { AND: [{ id: data.especeId }, visibiliteReferentiel(session!.user.id)] },
      select: { id: true },
    })
    if (!espece) {
      return NextResponse.json(
        { error: `L'espèce "${data.especeId}" n'existe pas` },
        { status: 400 }
      )
    }

    // Un fournisseur de la ferme ou du catalogue ; une variété officielle, vue de
    // tous, ne cite que le catalogue.
    if (data.fournisseurId && !await fournisseurAccessible(session!.user.id, data.fournisseurId, { partageSeul: estOfficiel })) {
      return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 400 })
    }

    // Dédup scoped par origine (cf. index uniques partiels) : l'officiel est unique
    // par espèce ; le perso, unique par (membre, espèce) — aucune fuite inter-membres.
    const conflit = await prisma.variete.findFirst({
      where: estOfficiel
        ? { especeId: data.especeId, nomNormalise, userId: null }
        : { especeId: data.especeId, nomNormalise, userId: attrib.userId },
      select: { id: true, nom: true },
    })
    if (conflit) {
      return NextResponse.json(
        {
          error: estOfficiel
            ? `Une variété similaire existe déjà pour cette espèce : "${conflit.id}". Si c'est la même, utilisez-la ; sinon, choisissez un nom plus distinctif.`
            : `Vous avez déjà une variété « ${conflit.nom ?? conflit.id} » pour cette espèce dans votre catalogue.`,
          canonique: conflit.id,
        },
        { status: 409 }
      )
    }

    // Création : officiel → id = nom lisible ; perso → id omis → cuid (@default).
    // Le stock saisi avec la variété est celui de l'appelant (ticket cmv29j6q7).
    const donneesSaisies = sansChamps(data, 'id')
    const { catalogue: rest, stock } = separerStockVariete(donneesSaisies)
    const variete = await prisma.$transaction(async (tx) => {
      const creee = await tx.variete.create({
        data: {
          ...rest,
          ...(estOfficiel ? { id: nomSaisi } : {}),
          nom: nomSaisi,
          nomNormalise,
          ...attrib,
        },
        include: {
          espece: true,
          fournisseur: { select: SELECT_FOURNISSEUR_SANS_BANQUE },
        },
      })
      const userStock = await enregistrerStockVariete(tx, session!.user.id, creee.id, stock)
      return serialiserVariete(
        { ...creee, espece: masquerEntree(creee.espece, session!.user.id) },
        userStock,
      )
    })

    return NextResponse.json(variete, { status: 201 })
  } catch (error) {
    console.error('POST /api/varietes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création de la variété' },
      { status: 500 }
    )
  }
}
