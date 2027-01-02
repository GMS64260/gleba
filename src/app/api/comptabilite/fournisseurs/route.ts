/**
 * API Fournisseurs
 * GET/POST/PATCH/DELETE /api/comptabilite/fournisseurs
 *
 * Chaque ferme tient ses propres fiches et lit celles du catalogue partagé
 * (`userId` nul), que seule l'équipe Gleba modifie. La fiche d'une autre ferme
 * répond comme une fiche inexistante (404), jamais 403.
 */

import { typeFournisseurCanonique } from '@/lib/comptabilite/type-fournisseur'
import { champsReellementEnvoyes } from '@/lib/validations/champs-envoyes'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, ecrireFicheVersionnee, lireVersionLue, lireVersionLueAdresse } from '@/lib/api/version-fiche'
import { Prisma } from '@prisma/client'
import { createFournisseurSchema, updateFournisseurSchema } from '@/lib/validations'
import { sansChamps } from '@/lib/sans-champs'
import { comparerTexte, contientTexte } from '@/lib/recherche/texte'
import { sansCoordonneesBancaires } from '@/lib/comptabilite/fournisseur-public'
import { MESSAGE_FOURNISSEUR_INACCESSIBLE, whereFournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'
import { whereAlimentAccessible } from '@/lib/elevage/aliment-accessible'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { nomEtCleReferentiel } from '@/lib/normalize'

const FICHE_PARTAGEE = "Cette fiche du catalogue Gleba est commune à toutes les fermes : seule l'équipe Gleba la modifie. Ajoutez ce fournisseur aux vôtres pour l'adapter."

/**
 * Fiche telle que la voit l'appelant : `personnel` dit si elle est à lui. Les
 * coordonnées bancaires d'une fiche partagée restent à l'administration (audit
 * 2026-07 #42) ; les siennes lui sont rendues.
 */
function presenter<T extends { userId: string | null; nomNormalise: string }>(fiche: T, userId: string, isAdmin: boolean) {
  const personnel = fiche.userId === userId
  const visible = { ...sansChamps(fiche, 'userId', 'nomNormalise'), personnel }
  return personnel || isAdmin ? visible : sansCoordonneesBancaires(visible)
}

/** Une autre fiche du même carnet (celui de la ferme, ou le catalogue partagé) porte-t-elle ce nom ? */
async function homonyme(proprietaire: string | null, nomNormalise: string, sauf?: string) {
  return prisma.fournisseur.findFirst({
    where: { userId: proprietaire, nomNormalise, ...(sauf ? { NOT: { id: sauf } } : {}) },
    select: { id: true, nom: true, actif: true },
  })
}

function refusHomonyme(proprietaire: string | null, fiche: { id: string; nom: string; actif: boolean } | null) {
  const nom = fiche ? `« ${fiche.nom} »` : 'de ce nom'
  const ou = proprietaire ? `Vous avez déjà un fournisseur ${nom}` : `Le catalogue partagé a déjà un fournisseur ${nom}`
  return NextResponse.json(
    { error: fiche && !fiche.actif ? `${ou}, désactivé : réactivez-le depuis « Afficher les désactivés ».` : `${ou}.`, conflit: fiche?.id },
    { status: 409 },
  )
}

/** Deux créations simultanées du même nom : l'index unique de la base tranche. */
const estDoublon = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type')
    const actif = searchParams.get('actif')
    const search = searchParams.get('search')

    const userId = session.user.id
    const isAdmin = session.user.role === 'ADMIN'
    // Une fiche partagée désactivée est retirée du catalogue : l'administration
    // seule la voit encore. Une ferme retrouve ses propres fiches désactivées.
    const visibles: Prisma.FournisseurWhereInput = isAdmin
      ? whereFournisseurAccessible(userId)
      : { OR: [{ userId: null, actif: true }, { userId }] }

    const where: Prisma.FournisseurWhereInput = { AND: [visibles] }
    if (type) where.type = type
    if (actif !== null && actif !== '') where.actif = actif === 'true'

    const [fiches, stats, personnels, depenses] = await Promise.all([
      prisma.fournisseur.findMany({
        where,
        include: {
          _count: {
            select: {
              // Compteurs de ce que le compte voit : le total brut disait
              // combien de variétés privées les autres fermes y rattachaient.
              varietes: { where: visibiliteReferentiel(userId) },
              aliments: { where: whereAlimentAccessible(userId) },
            },
          },
        },
      }),
      prisma.fournisseur.groupBy({ by: ['type'], where: { AND: [visibles, { actif: true }] }, _count: true }),
      prisma.fournisseur.count({ where: { userId, actif: true } }),
      prisma.depenseManuelle.groupBy({ by: ['fournisseurId'], where: { userId, fournisseurId: { not: null } }, _count: true }),
    ])
    const depensesPar = new Map(depenses.map((d) => [d.fournisseurId, d._count]))

    // Texte comparé ici, sans accents : « pepiniere » retrouve « Pépinière ».
    // Les fiches de la ferme d'abord, puis le catalogue, par ordre alphabétique.
    const fournisseurs = fiches
      .filter((f) => !search || [f.nom, f.contact, f.ville].some((texte) => contientTexte(texte, search)))
      .map((f) => ({ ...presenter(f, userId, isAdmin), _count: { ...f._count, depenses: depensesPar.get(f.id) ?? 0 } }))
      .sort((a, b) => Number(b.personnel) - Number(a.personnel) || comparerTexte(a.nom, b.nom))

    return NextResponse.json({
      data: fournisseurs,
      stats: {
        total: fournisseurs.length,
        actifs: fournisseurs.filter(f => f.actif).length,
        personnels,
        // Une seule nomenclature : les anciens codes encore en base comptent
        // avec leur type canonique.
        parType: stats.reduce<Record<string, number>>((acc, s) => {
          const type = typeFournisseurCanonique(s.type)
          acc[type] = (acc[type] ?? 0) + s._count
          return acc
        }, {}),
      },
    })
  } catch (error) {
    console.error('GET /api/comptabilite/fournisseurs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const userId = session.user.id
  const isAdmin = session.user.role === 'ADMIN'
  let proprietaire: string | null = userId
  try {
    const body = await request.json()
    const parsed = createFournisseurSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }
    const data = parsed.data

    // `partage` : fiche du catalogue commun, montrée à toutes les fermes. Jamais
    // par défaut, même pour un administrateur, qui tient aussi sa propre ferme.
    if (body.partage === true) {
      if (!isAdmin) return NextResponse.json({ error: "Seule l'équipe Gleba ajoute une fiche au catalogue partagé." }, { status: 403 })
      proprietaire = null
    }

    const { nom, nomNormalise } = nomEtCleReferentiel(data.nom)
    if (!nomNormalise) return NextResponse.json({ error: 'Nom requis' }, { status: 400 })
    const existing = await homonyme(proprietaire, nomNormalise)
    if (existing) return refusHomonyme(proprietaire, existing)

    // DEV2 #5 — Auto-dérivation SIREN depuis SIRET
    const sirenDerived =
      !data.siren && data.siret ? data.siret.replace(/\s+/g, '').substring(0, 9) : data.siren

    const fournisseur = await prisma.fournisseur.create({
      data: {
        nom,
        nomNormalise,
        userId: proprietaire,
        contact: data.contact ?? null,
        adresse: data.adresse ?? null,
        ville: data.ville ?? null,
        codePostal: data.codePostal ?? null,
        pays: data.pays || 'France',
        email: data.email ?? null,
        telephone: data.telephone ?? null,
        siteWeb: data.siteWeb ?? null,
        siret: data.siret || null,
        siren: sirenDerived || null,
        tvaIntra: data.tvaIntra || null,
        type: typeFournisseurCanonique(data.type),
        // Bloc bancaire (DEV2 #5)
        iban: data.iban || null,
        bic: data.bic || null,
        ribCle: data.ribCle || null,
        banqueNom: data.banqueNom ?? null,
        conditionsPaiement: data.conditionsPaiement,
        notes: data.notes ?? null,
        actif: data.actif,
      },
    })

    return NextResponse.json({ data: presenter(fournisseur, userId, isAdmin) }, { status: 201 })
  } catch (error) {
    if (estDoublon(error)) return refusHomonyme(proprietaire, null)
    console.error('POST /api/comptabilite/fournisseurs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const userId = session.user.id
  const isAdmin = session.user.role === 'ADMIN'
  try {
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const parsed = updateFournisseurSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }
    // Les défauts du schéma de création ne sont pas des modifications demandées.
    const { id, ...updateData } = champsReellementEnvoyes(parsed.data, body)

    const existing = await ficheVisee(userId, id)
    if (!existing) return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 404 })
    if (existing.userId === null && !isAdmin) return NextResponse.json({ error: FICHE_PARTAGEE }, { status: 403 })

    // Le nom n'est plus la clé : une fiche se renomme sans perdre ses liens. Les
    // dépenses déjà saisies gardent le nom écrit sur leur pièce.
    let renommage: { nom: string; nomNormalise: string } | null = null
    if (updateData.nom !== undefined && updateData.nom !== existing.nom) {
      renommage = nomEtCleReferentiel(updateData.nom)
      if (!renommage.nomNormalise) return NextResponse.json({ error: 'Nom requis' }, { status: 400 })
      const autre = await homonyme(existing.userId, renommage.nomNormalise, id)
      if (autre) return refusHomonyme(existing.userId, autre)
    }

    const fournisseur = await ecrireFicheVersionnee(prisma, 'fournisseurs', id, lecture.version, 'Fournisseur', (db) => db.fournisseur.update({
      where: { id },
      data: {
        ...INCREMENT_VERSION,
        ...(renommage ?? {}),
        ...(updateData.contact !== undefined && { contact: updateData.contact }),
        ...(updateData.adresse !== undefined && { adresse: updateData.adresse }),
        ...(updateData.ville !== undefined && { ville: updateData.ville }),
        ...(updateData.codePostal !== undefined && { codePostal: updateData.codePostal }),
        ...(updateData.pays !== undefined && { pays: updateData.pays }),
        ...(updateData.email !== undefined && { email: updateData.email }),
        ...(updateData.telephone !== undefined && { telephone: updateData.telephone }),
        ...(updateData.siteWeb !== undefined && { siteWeb: updateData.siteWeb }),
        ...(updateData.siret !== undefined && {
          siret: updateData.siret || null,
          // DEV2 #5 — auto-dérive SIREN si nouvelle valeur SIRET
          ...(updateData.siren === undefined && updateData.siret
            ? { siren: updateData.siret.replace(/\s+/g, '').substring(0, 9) }
            : {}),
        }),
        ...(updateData.siren !== undefined && { siren: updateData.siren || null }),
        ...(updateData.tvaIntra !== undefined && { tvaIntra: updateData.tvaIntra || null }),
        ...(updateData.type !== undefined && { type: typeFournisseurCanonique(updateData.type) }),
        ...(updateData.iban !== undefined && { iban: updateData.iban || null }),
        ...(updateData.bic !== undefined && { bic: updateData.bic || null }),
        ...(updateData.ribCle !== undefined && { ribCle: updateData.ribCle || null }),
        ...(updateData.banqueNom !== undefined && { banqueNom: updateData.banqueNom }),
        ...(updateData.conditionsPaiement !== undefined && { conditionsPaiement: updateData.conditionsPaiement }),
        ...(updateData.notes !== undefined && { notes: updateData.notes }),
        ...(updateData.actif !== undefined && { actif: updateData.actif }),
      },
    }))

    return NextResponse.json({ data: presenter(fournisseur, userId, isAdmin) })
  } catch (error) {
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (estDoublon(error)) return refusHomonyme(userId, null)
    console.error('PATCH /api/comptabilite/fournisseurs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la modification', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/**
 * Retire une fiche. Citée par une dépense, une variété ou un aliment, elle est
 * désactivée et garde ses liens ; sinon elle est effacée. `supprime` dit ce qui
 * a été fait.
 */
export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await ficheVisee(session.user.id, id)
    if (!existing) return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 404 })
    if (existing.userId === null && session.user.role !== 'ADMIN') return NextResponse.json({ error: FICHE_PARTAGEE }, { status: 403 })

    const lecture = lireVersionLueAdresse(searchParams)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })

    const supprime = await prisma.$transaction(async (tx) => {
      // La question de l'écran nommait une fiche : corrigée depuis sur un autre poste, elle n'est ni effacée
      // ni désactivée sous son ancien nom (fiche du 2026-12-31). Contrôle sous verrou, avant toute écriture.
      await controlerVersionFiche(tx, 'fournisseurs', id, lecture.version, 'Fournisseur')
      // Une dépense n'a pas de clé étrangère vers la fiche : comptée à part, tous
      // comptes confondus (une fiche partagée peut être citée par n'importe qui).
      if (await tx.depenseManuelle.count({ where: { fournisseurId: id } }) === 0) {
        const { count } = await tx.fournisseur.deleteMany({ where: { id, varietes: { none: {} }, aliments: { none: {} } } })
        if (count > 0) return true
      }
      await tx.fournisseur.update({ where: { id }, data: { actif: false, ...INCREMENT_VERSION } })
      return false
    })

    return NextResponse.json({ success: true, supprime })
  } catch (error) {
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    console.error('DELETE /api/comptabilite/fournisseurs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/** Fiche visée par une écriture, si le compte la voit. */
function ficheVisee(userId: string, id: string) {
  return prisma.fournisseur.findFirst({
    where: { id, ...whereFournisseurAccessible(userId) },
    select: { id: true, nom: true, userId: true },
  })
}
