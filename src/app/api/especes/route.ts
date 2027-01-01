/**
 * API Routes pour les Espèces
 * GET /api/especes - Liste des especes (referentiel global, lecture pour tous les users)
 * POST /api/especes - Créer une espece
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { ESPECE_TYPES_VERGER } from '@/lib/validations/espece'
import prisma from '@/lib/prisma'
import { createEspeceSchema } from '@/lib/validations'
import { visibiliteReferentiel, attributionCreation, masquerEntree, originePourBadge } from '@/lib/referentiel-communaute'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { avecPortees } from '@/lib/api/portee-creation'
import { displayReferentielName, normalizeReferentielKey } from '@/lib/normalize'
import { sansChamps } from '@/lib/sans-champs'
import { statsAvisPourRefs } from '@/lib/avis/stats-liste'
import { appliquerSurcharges, chargerSurchargesRendement } from '@/lib/recolte/rendement-effectif'
import { isAvisFiltre, retenuParAvis, whereZoneCultivable } from '@/lib/especes/filtres'
import { ZONES_CLIMAT, type ZoneClimat } from '@/lib/terroir'
import { debutDeMotLitteral } from '@/lib/recherche/like'

// GET /api/especes - Référentiel global (lecture)
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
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

    // Filtres
    const search = searchParams.get('search') || ''
    const familleId = searchParams.get('familleId')
    const vivace = searchParams.get('vivace')
    const aPlanifier = searchParams.get('aPlanifier')
    const type = searchParams.get('type')
    const origine = searchParams.get('origine') // 'perso' | 'gleba' | 'communaute' | null
    // Zone climatique visée (valeur de ZONES_CLIMAT) et filtre avis.
    const zone = searchParams.get('zone')
    // Noms des variétés, pour les listes où l'on cherche par variété (`?varietes=1`).
    const avecVarietes = searchParams.get('varietes') === '1'
    const avisFiltre = searchParams.get('avisFiltre')

    // Audit Marc Bug #6 — Compteur "Cultures" : par défaut "saison active"
    // = cultures de l'année en cours non terminées. Mode "historique"
    // restitue le cumul depuis le début (ancien comportement).
    const cultureCount = searchParams.get('cultureCount') || 'saison'
    const saisonAnnee = parseInt(searchParams.get('annee') || new Date().getFullYear().toString())

    // Construction du where
    const where: Prisma.EspeceWhereInput = {}

    if (type) {
      // Support special 'all_arbres' type which filters for tree types
      if (type === 'all_arbres') {
        where.type = { in: [...ESPECE_TYPES_VERGER] }
      } else {
        where.type = type
      }
    }

    if (search) {
      const cleRecherche = normalizeReferentielKey(search)
      // `nom` est indispensable : une espèce perso a un id technique (cuid) et
      // ne porte son libellé que dans `nom`. Sans cette clause, un membre ne
      // retrouvait aucune de ses propres espèces par leur nom (friction
      // constatée le 2026-07-30).
      //
      // QA cmsqn2b36 — la recherche exigeait les accents : « Mache » ou
      // « Epinard » tapés au champ (sans circonflexe ni accent aigu, cas
      // normal sur mobile) rendaient 0 résultat et faisaient conclure que
      // l'espèce n'existe pas. On pré-résout les ids par `unaccent` (même
      // extension que l'index nom_normalise des variétés) et on les ajoute
      // aux clauses exactes existantes. Combobox client déjà tolérant
      // (scoreEspece) : c'est le chemin serveur qui manquait.
      const idsSansAccents = await prisma.$queryRaw<Array<{ espece: string }>>`
        SELECT espece FROM especes
        WHERE unaccent(lower(espece)) LIKE '%' || unaccent(lower(${search})) || '%'
           OR unaccent(lower(coalesce(nom, ''))) LIKE '%' || unaccent(lower(${search})) || '%'
        LIMIT 200
      `
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { nom: { contains: search, mode: 'insensitive' } },
        { nomLatin: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        // QA cmswxyuoi — insensible aussi à la ponctuation : un libellé est
        // désormais conservé tel que saisi (tirets compris), donc « Chou-fleur »
        // et « Chou fleur » doivent se retrouver l'un l'autre.
        { nomNormalise: { contains: normalizeReferentielKey(search) } },
        ...(idsSansAccents.length > 0
          ? [{ id: { in: idsSansAccents.map((r) => r.espece) } }]
          : []),
        // « Marmande » retrouve la tomate : une variété visible dont le nom (ou
        // l'id, pour une variété officielle sans nom) a un mot qui commence par
        // la saisie. « marma » oui, « mande » non : une sous-chaîne au milieu d'un
        // mot rattachait Poireau à « automne » (« tom »). Même règle que le filtre
        // client (`recherche-varietes`) ; la clé normalisée a déjà des espaces
        // pour les tirets.
        { varietes: { some: { AND: [
          visibiliteReferentiel(session!.user.id),
          { OR: [
            ...debutDeMotLitteral(search).flatMap((m) => [{ id: m }, { nom: m }]),
            ...(cleRecherche
              ? debutDeMotLitteral(cleRecherche, [' ', "'"]).map((m) => ({ nomNormalise: m }))
              : []),
          ] },
        ] } } },
      ]
    }

    if (familleId) {
      where.familleId = familleId
    }

    if (vivace !== null && vivace !== undefined) {
      where.vivace = vivace === 'true'
    }

    if (aPlanifier !== null && aPlanifier !== undefined) {
      where.aPlanifier = aPlanifier === 'true'
    }

    // Audit Marc Bug #6 + BUG #18 (audit 2026-05-15) — _count.cultures
    // filtré sur année + non-terminée pour le mode "saison". Sinon
    // cumul historique. CRUCIAL : on filtre TOUJOURS par `userId` du
    // tenant courant — sans ça, Marc voyait « Tomate 31 cultures »
    // car le compteur agrégeait toutes les cultures de tous les
    // utilisateurs (admin + démo + autres) pour cette espèce.
    const cultureCountWhere =
      cultureCount === 'saison'
        ? { userId: session!.user.id, annee: saisonAnnee, terminee: null }
        : { userId: session!.user.id }

    // Visibilité catalogue : Gleba officiel (userId null) + communauté (partagé
    // par un membre) + mes propres espèces perso. Jamais le perso privé d'un autre.
    // Filtre optionnel par origine (badge) : perso / gleba / communauté — appliqué
    // CÔTÉ SERVEUR pour rester cohérent avec la pagination.
    // requireAuthApi résout le propriétaire de l'exploitation dans user.id ;
    // l'acteur (éventuellement membre) est conservé séparément dans acteurId.
    const me = session!.user.id
    const origineFilter: Prisma.EspeceWhereInput =
      origine === 'perso'
        ? { userId: me }
        : origine === 'gleba'
        ? { userId: null }
        : origine === 'communaute'
        ? { userId: { not: null }, partageCommunaute: true }
        : {}
    // Filtre zone climatique : mêmes règles que le badge d'adéquation, mais
    // appliqué avant la pagination.
    const zoneFilter: Prisma.EspeceWhereInput =
      zone && (ZONES_CLIMAT as readonly string[]).includes(zone)
        ? whereZoneCultivable(zone as ZoneClimat)
        : {}

    // Filtre avis : les stats sont agrégées depuis la table `avis`, donc
    // impossibles à exprimer en SQL Prisma. On résout d'abord la liste des
    // espèces retenues — bornée aux espèces effectivement notées — puis on
    // l'injecte dans le `where` pour que la pagination reste juste.
    let avisFilter: Prisma.EspeceWhereInput = {}
    if (isAvisFiltre(avisFiltre)) {
      const notees = await prisma.avis.findMany({
        where: { refType: 'ESPECE' },
        select: { refId: true },
        distinct: ['refId'],
      })
      const refIds = notees.map((a) => a.refId)
      const stats = await statsAvisPourRefs(prisma, 'ESPECE', refIds)
      avisFilter = { id: { in: refIds.filter((id) => retenuParAvis(stats.get(id), avisFiltre)) } }
    }

    const whereVisible: Prisma.EspeceWhereInput = {
      AND: [where, visibiliteReferentiel(me), origineFilter, zoneFilter, avisFilter],
    }

    // Requête avec comptage
    const [especes, total] = await Promise.all([
      prisma.espece.findMany({
        where: whereVisible,
        include: {
          famille: true,
          // Noms seuls, mêmes règles de visibilité que GET /api/varietes : sert à
          // retrouver une espèce par une de ses variétés.
          varietes: avecVarietes
            ? { where: visibiliteReferentiel(me), select: { id: true, nom: true }, orderBy: { id: 'asc' } }
            : false,
          _count: {
            select: {
              // Variétés que le compte voit : le total brut comptait aussi les
              // variétés privées des autres comptes.
              varietes: { where: visibiliteReferentiel(me) },
              cultures: { where: cultureCountWhere },
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: pageSize,
      }),
      prisma.espece.count({ where: whereVisible }),
    ])

    // Avis communautaires (opt-in via ?avis=1)
    const includeAvis = searchParams.get('avis') === '1'
    const statsMap = includeAvis
      ? await statsAvisPourRefs(prisma, 'ESPECE', especes.map((e) => e.id))
      : null
    const avecAvis = statsMap
      ? especes.map((e) => ({ ...e, avisStats: statsMap.get(e.id) }))
      : especes

    // Rendement EFFECTIF : celui que la ferme a déclaré, sinon le catalogue.
    // La substitution est faite ici, une fois, plutôt que dans chaque écran :
    // tout client qui lit `espece.rendement` obtient la vérité de cette ferme
    // sans connaître l'existence de la surcharge, et les valeurs de référence
    // restent lisibles sous `rendementCatalogue` / `uniteRendementCatalogue`.
    const data = appliquerSurcharges(
      avecAvis,
      await chargerSurchargesRendement(me, avecAvis.map((e) => e.id)),
    ).map(({ varietes, ...e }) => ({
      ...masquerEntree(e, me),
      ...(varietes ? { varietesVisibles: varietes } : {}),
      origine: originePourBadge(e, me),
    }))

    // La fenêtre « Nouvelle culture » du plan ne lit que les espèces : la portée de la création d'une culture
    // part aussi avec cette lecture (voir `GET /api/planches`).
    return avecPortees(NextResponse.json({
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      cultureCount,
      annee: saisonAnnee,
    }), session!, { '/api/cultures': 'culture' })
  } catch (error) {
    console.error('GET /api/especes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des espèces', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// POST /api/especes
// - Admin : crée une espèce du catalogue Gleba officiel (userId null).
// - Utilisateur : crée une espèce perso (userId = lui), proposée à la communauté
//   (partageCommunaute=true) ou gardée privée (false).
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === 'ADMIN'

  try {
    const body = await request.json()

    // Validation
    const validationResult = createEspeceSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    const data = validationResult.data

    // `data.id` porte le NOM saisi (contrat client inchangé). Le nom affiché vit
    // désormais dans `nom` ; l'id technique dépend de l'origine (cf. plus bas).
    // QA cmswxyuoi — le libellé est conservé TEL QUE SAISI (tirets compris) ;
    // seule la clé de dédup normalise la ponctuation. Avant, un nom
    // « TEST-Marc-Phacelie-v7 » était stocké « TEST Marc Phacelie v7 » et
    // devenait introuvable par le nom tapé.
    const nomSaisi = displayReferentielName(data.id)
    const nomNormalise = normalizeReferentielKey(nomSaisi)
    const attrib = attributionCreation(isAdmin, session!.user.id, body.partageCommunaute === true)
    const estOfficiel = attrib.userId === null

    if (estOfficiel) {
      // Catalogue Gleba : l'id reste le nom lisible (rétro-compat des FK cultures).
      // Unicité globale sur le nom (exact + "mou").
      const existing = await prisma.espece.findUnique({ where: { id: nomSaisi } })
      if (existing) {
        return NextResponse.json({ error: `L'espèce "${nomSaisi}" existe déjà` }, { status: 409 })
      }
      const officiels = await prisma.espece.findMany({
        where: { userId: null },
        select: { id: true, nomNormalise: true },
      })
      const conflit = officiels.find((e) => (e.nomNormalise ?? normalizeReferentielKey(e.id)) === nomNormalise)
      if (conflit) {
        return NextResponse.json(
          {
            error: `Une espèce similaire existe déjà : "${conflit.id}". Si c'est la même espèce, utilisez-la ; sinon, choisissez un nom plus distinctif.`,
            conflit: conflit.id,
          },
          { status: 409 }
        )
      }
    } else {
      // Perso : dédup bornée à MES espèces (aucune fuite d'existence inter-membres,
      // et garantie par l'index unique partiel (user_id, nom_normalise)).
      const conflit = await prisma.espece.findFirst({
        where: { userId: attrib.userId, nomNormalise },
        select: { id: true, nom: true },
      })
      if (conflit) {
        return NextResponse.json(
          {
            error: `Vous avez déjà une espèce « ${conflit.nom ?? conflit.id} » dans votre catalogue.`,
            conflit: conflit.id,
          },
          { status: 409 }
        )
      }
    }

    // Création : officiel → id = nom lisible ; perso → id omis → cuid (@default).
    const rest = sansChamps(data, 'id')
    const espece = await prisma.espece.create({
      data: {
        ...rest,
        ...(estOfficiel ? { id: nomSaisi } : {}),
        nom: nomSaisi,
        nomNormalise,
        ...attrib,
      },
      include: {
        famille: true,
      },
    })

    return NextResponse.json(espece, { status: 201 })
  } catch (error) {
    console.error('POST /api/especes error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création de l\'espèce' },
      { status: 500 }
    )
  }
}
