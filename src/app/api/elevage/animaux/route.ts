import { jourChange, motifArriveeAvantNaissance, motifSortieAvantEntree } from '@/lib/elevage/chronologie'
import { motifNaissanceContredite } from '@/lib/elevage/naissance-contredite.server'
import { MESSAGE_ARRIVEE_VIDEE, refusSortieAnimalFuture } from '@/lib/interventions/date-realisee'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Animaux
 * GET /api/elevage/animaux - Liste des animaux
 * POST /api/elevage/animaux - Créer un animal
 * PATCH /api/elevage/animaux - Modifier un animal
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import type { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, avecVersionSiFiche, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { createDepenseFromAchatAnimal } from '@/lib/auto-compta'
import { animalSchema, isPlausibleAnimalDate } from '@/lib/validations/elevage-animal'
import { ecarterTraitesApresChangementLot } from '@/lib/elevage/attente-lait'
import { champFromagesEcartes, fromagesTouchesParEcartement, type SignalementFromages } from '@/lib/elevage/fromages-lait-ecarte'
import { enregistrerChangementLot, isAssignableAnimalLot, isOwnedParcelle, redaterAffectationInitiale, regleAchatInclusLot } from '@/lib/elevage/animal-lot'
import { resoudreRaceTexte } from '@/lib/elevage/race-referentiel'
import { normaliserSexe, SEXES_ANIMAL } from '@/lib/elevage/sexe'
import { verifierLienParenteSansCycle } from '@/lib/elevage/genealogie-validation'
import { effacementSortieSiActif, erreurMereSortieAvantNaissance } from '@/lib/elevage/sortie-animal'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { especeAnimaleAccessible } from '@/lib/elevage/espece-accessible'
// Motif partagé avec la garde de suppression, qui ne compte pas ce mouvement automatique.
import { MOTIF_AFFECTATION_INITIALE } from '@/lib/elevage/traces-animal'
import { invalidateKpi } from '@/lib/kpi'
import { corpsRefusElevage, garantirAttenteViandeFiche, garantirRemiseActifPossible, lireFicheSousVerrou, refusRemiseActif } from '@/lib/elevage/sortie-animal.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { placerFiches } from '@/lib/elevage/effectif-au-jour.server'
import { reponseEnPlus } from '@/lib/elevage/effectif-au-jour'
import { creerMouvementCheptel, ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** JJ/MM/AAAA déterministe (sans dépendre de l'ICU du runtime). */
const formatDateFr = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/')

/**
 * Ticket cmsoevxrj — vraisemblance de filiation : un parent né APRÈS l'enfant
 * est refusé, uniquement si les deux dates de naissance sont connues.
 * Retourne le message d'erreur, ou null si le lien est plausible.
 */
function erreurParentNeApresEnfant(
  label: 'mère' | 'père',
  parentNaissance: Date | null,
  enfantNaissance: Date | null,
): string | null {
  if (!parentNaissance || !enfantNaissance) return null
  if (parentNaissance <= enfantNaissance) return null
  const detail = `né${label === 'mère' ? 'e' : ''} le ${formatDateFr(parentNaissance)}, après la naissance de cet animal (${formatDateFr(enfantNaissance)})`
  return label === 'mère'
    ? `Filiation impossible : la mère proposée est ${detail}`
    : `Filiation impossible : le père proposé est ${detail}`
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const especeAnimaleId = searchParams.get('especeAnimaleId')
    const statut = searchParams.get('statut')
    const lotId = searchParams.get('lotId')
    const sexe = searchParams.get('sexe')

    const where: Prisma.AnimalWhereInput = { userId: session.user.id }
    if (especeAnimaleId) where.especeAnimaleId = especeAnimaleId
    if (statut) where.statut = statut
    if (lotId) {
      const parsedLotId = parseInt(lotId, 10)
      if (isNaN(parsedLotId)) {
        return NextResponse.json({ error: 'lotId invalide' }, { status: 400 })
      }
      where.lotId = parsedLotId
    }
    if (sexe) where.sexe = sexe

    const animaux = await prisma.animal.findMany({
      where,
      orderBy: [{ statut: 'asc' }, { nom: 'asc' }],
      include: {
        especeAnimale: {
          // Bug cmp8sf92p — on remonte poidsAdulte pour permettre à la liste
          // d'afficher un poids estimatif si poidsActuel n'est pas saisi.
          // QA caprin cms1va1q7 — dureeGestation sert au filtre d'âge minimal
          // des mères dans le formulaire de naissance.
          select: {
            id: true,
            nom: true,
            type: true,
            filiere: true,
            production: true,
            productions: true,
            couleur: true,
            poidsAdulte: true,
            dureeGestation: true,
          },
        },
        raceAnimale: { select: { id: true, nom: true } },
        lot: {
          select: { id: true, nom: true },
        },
        mere: {
          select: { id: true, nom: true, identifiant: true },
        },
        pere: {
          select: { id: true, nom: true, identifiant: true },
        },
        statutsSanitairesStructures: {
          orderBy: { updatedAt: 'desc' },
          select: {
            id: true,
            statut: true,
            maladie: { select: { id: true, nom: true } },
          },
        },
        _count: {
          select: {
            productionsOeufs: true,
            soins: true,
            enfants: true,
          },
        },
      },
    })

    // Remis dans un lot qu'il a quitté, un animal lui rend la tête que son départ avait retirée.
    const departs = await prisma.historiqueLotAnimal.findMany({ where: { userId: session.user.id, dateFin: { not: null } }, select: { animalId: true, lotId: true } })
    const lotsQuittes = new Map<number, number[]>()
    for (const d of departs) lotsQuittes.set(d.animalId, [...(lotsQuittes.get(d.animalId) ?? []), d.lotId])

    // `porteeVente` : un animal se vend depuis sa fiche (`POST /api/elevage/ventes`) ; sous elle, la clé d'une vente envoyée est gardée jusqu'à sa réponse.
    return NextResponse.json({ data: animaux.map((a) => ({ ...a, lotsQuittes: lotsQuittes.get(a.id) ?? [] })), porteeVente: porteeDeCreation('vente-elevage', session) })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/animaux error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des animaux', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = animalSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const {
      especeAnimaleId,
      lotId,
      identifiant,
      typeIdentifiant,
      nom,
      race,
      raceAnimaleId,
      orientationProduction,
      sexe,
      dateNaissance,
      dateArrivee,
      provenance,
      nExploitationOrigine,
      nExploitationDestination,
      motifSortie,
      statutSanitaire,
      prixAchat,
      prixAchatInclusDansLot,
      statut,
      posX,
      posY,
      mereId,
      pereId,
      pereIdentifiant,
      mereIdentifiant,
      poidsActuel,
      couleur,
      notes,
      parcelleGeoId,
    } = parsed.data

    // Seule une arrivée saisie est comparée : sans elle, l'arrivée vaut le jour
    // de la saisie.
    const refusChronologie = dateArrivee ? motifArriveeAvantNaissance({ dateNaissance, dateArrivee }) : null
    if (refusChronologie) {
      return NextResponse.json({ error: refusChronologie, champ: 'dateArrivee' }, { status: 400 })
    }

    // L'espèce doit exister ET être visible du compte (catalogue, communauté
    // ou fiche perso), comme au PATCH.
    if (!await especeAnimaleAccessible(session.user.id, especeAnimaleId)) {
      return NextResponse.json(
        { error: `Espèce animale "${especeAnimaleId}" introuvable`, champ: 'especeAnimaleId' },
        { status: 400 }
      )
    }

    let raceRef = raceAnimaleId ? await prisma.raceAnimale.findFirst({
      where: { id: raceAnimaleId, especeAnimaleId, AND: [visibiliteReferentiel(session.user.id)] },
      select: { id: true, nom: true },
    }) : null
    if (raceAnimaleId && !raceRef) return NextResponse.json({ error: 'Race incompatible ou inaccessible' }, { status: 400 })
    // Race en texte libre (import CSV notamment) : rattacher au référentiel
    // quand la correspondance est univoque pour l'espèce.
    if (!raceRef && race) raceRef = await resoudreRaceTexte(prisma, session.user.id, especeAnimaleId, race)

    if (lotId != null && !await isAssignableAnimalLot(session.user.id, lotId, especeAnimaleId)) {
      return NextResponse.json({ error: 'Lot invalide' }, { status: 400 })
    }
    // Un identifiant officiel (boucle, puce, tatouage) désigne UN animal. Rien
    // ne refusait d'en créer un second : double saisie, ou import relancé, et
    // deux fiches portaient la même boucle au registre et dans les
    // déclarations. Refus 409, levé par `confirmerDoublonIdentifiant`.
    const identifiantSaisi = identifiant?.trim()
    if (identifiantSaisi && body?.confirmerDoublonIdentifiant !== true) {
      const homonyme = await prisma.animal.findFirst({
        where: { userId: session.user.id, identifiant: { equals: identifiantSaisi, mode: 'insensitive' } },
        select: { id: true, nom: true, statut: true },
      })
      if (homonyme) {
        return NextResponse.json(
          {
            error: `Une fiche porte déjà l'identifiant ${identifiantSaisi}${homonyme.nom ? ` (${homonyme.nom})` : ''}${homonyme.statut !== 'actif' ? `, animal ${homonyme.statut}` : ''}.`,
            code: 'IDENTIFIANT_DEJA_UTILISE',
            champ: 'identifiant',
            animalId: homonyme.id,
          },
          { status: 409 },
        )
      }
    }
    const lotAchat = lotId != null && (Number(prixAchat || 0) > 0 || prixAchatInclusDansLot)
      ? await prisma.lotAnimaux.findFirst({
          where: { id: lotId, userId: session.user.id },
          select: { prixAchatTotal: true },
        })
      : null
    const lotPorteAchat = Number(lotAchat?.prixAchatTotal || 0) > 0
    if (prixAchatInclusDansLot && (!(Number(prixAchat || 0) > 0) || !lotPorteAchat)) {
      return NextResponse.json(
        { error: "Le prix ne peut être inclus dans le lot que si l'animal et le lot ont tous deux un prix d'achat." },
        { status: 400 },
      )
    }
    // QA cmsw8xwgi (2026-08-16) — à la CRÉATION, prix animal + lot déjà
    // porteur d'un prix : on force la ventilation informative (prix inclus
    // dans le lot) au lieu de renvoyer 400. La case du formulaire était
    // invisible (rendue seulement si prix ET lot déjà saisis, au-dessus du
    // point de saisie) et le refus faisait perdre la fiche. L'invariant
    // anti-double-comptage de l'achat est préservé : le prix individuel
    // marqué inclus n'est jamais additionné au prix du lot.
    let prixAchatInclusDansLotEffectif = prixAchatInclusDansLot
    if (Number(prixAchat || 0) > 0 && lotPorteAchat && !prixAchatInclusDansLot) {
      prixAchatInclusDansLotEffectif = true
    }

    if (parcelleGeoId != null && !await isOwnedParcelle(session.user.id, parcelleGeoId)) {
      return NextResponse.json({ error: 'Parcelle invalide' }, { status: 400 })
    }

    // Audit élevage 2026-06-11 — validation tenant des parents (avant : un
    // mereId/pereId arbitraire reliait l'animal au cheptel d'un autre compte).
    for (const [label, parentId] of [['mère', mereId], ['père', pereId]] as const) {
      if (parentId) {
        const parent = await prisma.animal.findFirst({
          where: { id: parentId, userId: session.user.id },
          select: { id: true, dateNaissance: true, statut: true, dateSortie: true },
        })
        if (!parent) {
          return NextResponse.json({ error: `Animal ${label} introuvable` }, { status: 400 })
        }
        // Ticket cmsoevxrj — durcissement généalogie : dates invraisemblables.
        const erreurDates = erreurParentNeApresEnfant(label, parent.dateNaissance, dateNaissance ?? null)
          // Ticket cmud1e386 — une mère sortie reste possible pour une naissance
          // antérieure à sa sortie, jamais postérieure.
          ?? (label === 'mère' ? erreurMereSortieAvantNaissance(parent, dateNaissance ?? null) : null)
        if (erreurDates) {
          return NextResponse.json({ error: erreurDates }, { status: 400 })
        }
      }
    }
    if (mereId && pereId && mereId === pereId) {
      return NextResponse.json({ error: 'La mère et le père doivent être deux animaux distincts' }, { status: 400 })
    }

    const animal = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      const created = await tx.animal.create({
        data: {
        userId: session.user.id,
        especeAnimaleId,
        lotId: lotId ?? null,
        identifiant,
        typeIdentifiant: typeIdentifiant ?? null,
        nom,
        race: raceRef?.nom ?? race,
        raceAnimaleId: raceRef?.id ?? null,
        orientationProduction: orientationProduction ?? null,
        sexe,
        dateNaissance: dateNaissance ?? null,
        dateArrivee: dateArrivee ?? new Date(),
        provenance,
        nExploitationOrigine: nExploitationOrigine ?? null,
        nExploitationDestination: nExploitationDestination ?? null,
        motifSortie: motifSortie ?? null,
        statutSanitaire: statutSanitaire ?? [],
        prixAchat,
        prixAchatInclusDansLot: prixAchatInclusDansLotEffectif,
        statut,
        posX,
        posY,
        mereId: mereId ?? null,
        pereId: pereId ?? null,
        pereIdentifiant,
        mereIdentifiant: mereIdentifiant ?? null,
        poidsActuel,
        couleur,
        notes,
        parcelleGeoId: parcelleGeoId ?? null,
      },
        include: {
          especeAnimale: true,
          lot: true,
        },
      })
      await enregistrerChangementLot(
        tx, session.user.id, created.id, null, created.lotId,
        created.dateArrivee ?? created.createdAt, 'Affectation à la création de l’animal'
      )
      if (created.lotId) await placerFiches(tx, session.user.id, created.lotId, [created.id], reponseEnPlus(body))
      if (created.parcelleGeoId) await tx.mouvementCheptel.create({
        data: {
          userId: session.user.id, animalId: created.id,
          parcelleAvantId: null, parcelleApresId: created.parcelleGeoId,
          date: created.dateArrivee ?? created.createdAt, motif: MOTIF_AFFECTATION_INITIALE,
        },
      })
      await createDepenseFromAchatAnimal(session.user.id, {
        id: created.id,
        nom: created.nom,
        identifiant: created.identifiant,
        prixAchat: created.prixAchat,
        dateArrivee: created.dateArrivee,
        prixAchatInclusDansLot: created.prixAchatInclusDansLot,
      }, tx)
      return created
    })
    invalidateKpi(session.user.id)

    const exploitation = await prisma.exploitation.findUnique({
      where: { userId: session.user.id },
      select: { numeroEde: true },
    })

    const avertissements = [
      exploitation?.numeroEde
        ? null
        : 'Numéro EDE non renseigné : complétez-le dans Alimentation > Registre & pharmacie avant toute déclaration réglementaire.',
      (animal.dateArrivee && animal.statutSanitaire.length === 0)
        ? 'Statut sanitaire inconnu à l’introduction : ajoutez les qualifications et le dernier contrôle depuis la fiche de l’animal.'
        : null,
    ].filter((message): message is string => Boolean(message))

    // Espèce animale embarquée : jamais l'id de l'auteur d'un profil partagé
    // par un autre compte (revue 2026-10-20).
    return NextResponse.json(
      {
        data: masquerReferentielsEmbarques(animal, session.user.id),
        warning: avertissements.length ? avertissements.join(' ') : null,
      },
      { status: 201 },
    )
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('POST /api/elevage/animaux error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const { id, especeAnimaleId, nom, race, raceAnimaleId, orientationProduction, sexe, statut, lotId, posX, posY, poidsActuel, couleur, notes, dateSortie, causeSortie, mereId, pereId, pereIdentifiant, mereIdentifiant, identifiant, typeIdentifiant, nExploitationOrigine, nExploitationDestination, motifSortie, statutSanitaire, prixAchat, prixAchatInclusDansLot, provenance, dateNaissance, dateArrivee, parcelleGeoId } = body

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })

    const existing = await prisma.animal.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Animal non trouvé' }, { status: 404 })
    }

    // Une fiche sortie par une vente ou un abattage toujours actif ne se réactive
    // pas à la main (recette en place, revente possible) : on annule la sortie.
    if (statut === 'actif' && existing.statut !== 'actif') {
      const refus = await refusRemiseActif(prisma, session.user.id, existing.id)
      if (refus) return NextResponse.json({ error: refus, code: 'SORTIE_ACTIVE' }, { status: 409 })
    }

    // Ticket utilisateur 2026-07-22 — le formulaire envoyait bien la nouvelle
    // espèce/type de production, mais PATCH l'ignorait silencieusement.
    // Vérifier aussi que la nouvelle référence est visible avant de l'appliquer.
    // L'accès au référentiel ne se contrôle que si la référence CHANGE (comme le
    // PUT de la fiche) : le formulaire renvoie toujours l'espèce et la race, et
    // quand l'auteur d'un profil partagé retirait son partage, plus aucune fiche
    // des autres comptes ne s'enregistrait (« Espèce animale invalide »).
    const especeChange = especeAnimaleId !== undefined && especeAnimaleId !== existing.especeAnimaleId
    if (especeChange && !await especeAnimaleAccessible(session.user.id, especeAnimaleId)) {
      return NextResponse.json({ error: 'Espèce animale invalide', champ: 'especeAnimaleId' }, { status: 400 })
    }

    const especeCible = especeAnimaleId ?? existing.especeAnimaleId
    const orientations = new Set(['lait', 'viande', 'laine', 'mixte'])
    if (orientationProduction !== undefined && orientationProduction !== null && !orientations.has(orientationProduction)) {
      return NextResponse.json({ error: 'Orientation de production invalide' }, { status: 400 })
    }
    const raceConservee = !especeChange && raceAnimaleId != null && raceAnimaleId === existing.raceAnimaleId
    const raceRef = raceAnimaleId ? await prisma.raceAnimale.findFirst({
      where: { id: raceAnimaleId, especeAnimaleId: especeCible, ...(raceConservee ? {} : { AND: [visibiliteReferentiel(session.user.id)] }) },
      select: { id: true, nom: true },
    }) : null
    if (raceAnimaleId && !raceRef) return NextResponse.json({ error: 'Race incompatible ou inaccessible' }, { status: 400 })

    // On ne (re)valide le lot que s'il CHANGE : un animal déjà rattaché à un lot
    // devenu inactif (terminé/réformé) doit rester éditable (poids, notes…) sans
    // renvoyer « Lot invalide » alors que l'utilisateur n'y a pas touché.
    const lotCible = lotId === undefined ? existing.lotId : (lotId ? Number(lotId) : null)
    if (
      lotCible !== null &&
      (lotCible !== existing.lotId || especeCible !== existing.especeAnimaleId) &&
      // Lot conservé : compatible suffit, même réformé ou terminé (PR #47).
      !await isAssignableAnimalLot(session.user.id, lotCible, especeCible, { lotConserve: lotCible === existing.lotId })
    ) {
      return NextResponse.json({ error: 'Lot invalide' }, { status: 400 })
    }
    const prixFinal = prixAchat === undefined
      ? existing.prixAchat
      : prixAchat === null || prixAchat === ''
        ? null
        : Number(prixAchat)
    if (prixFinal != null && (!Number.isFinite(prixFinal) || prixFinal < 0)) {
      return NextResponse.json({ error: "Prix d'achat invalide" }, { status: 400 })
    }
    const inclusDemande = prixAchatInclusDansLot === undefined
      ? existing.prixAchatInclusDansLot
      : Boolean(prixAchatInclusDansLot)
    const lotAchatCible = lotCible != null && (Number(prixFinal || 0) > 0 || inclusDemande)
      ? await prisma.lotAnimaux.findFirst({
          where: { id: lotCible, userId: session.user.id },
          select: { prixAchatTotal: true },
        })
      : null
    const { inclus: inclusFinal, erreur: erreurAchat } = regleAchatInclusLot({
      prixAchat: prixFinal,
      inclusDemande,
      lotCible,
      lotPorteAchat: Number(lotAchatCible?.prixAchatTotal || 0) > 0,
      dejaInclus: existing.prixAchatInclusDansLot,
    })
    if (erreurAchat) {
      return NextResponse.json({ error: erreurAchat }, { status: 400 })
    }

    // Cartographie élevage — parcelle validée propriétaire (null/'' ⇒ détache).
    if (
      parcelleGeoId !== undefined && parcelleGeoId !== null && parcelleGeoId !== '' &&
      parcelleGeoId !== existing.parcelleGeoId &&
      !await isOwnedParcelle(session.user.id, parcelleGeoId)
    ) {
      return NextResponse.json({ error: 'Parcelle invalide' }, { status: 400 })
    }

    const updateData: Prisma.AnimalUncheckedUpdateInput = {}
    if (especeAnimaleId !== undefined) updateData.especeAnimaleId = especeAnimaleId
    if (orientationProduction !== undefined) updateData.orientationProduction = orientationProduction || null
    if (raceAnimaleId !== undefined) {
      updateData.raceAnimaleId = raceRef?.id ?? null
      updateData.race = raceRef?.nom ?? null
    }
    if (nom !== undefined) updateData.nom = nom
    if (race !== undefined) {
      updateData.race = race
      // Race en texte libre sans raceAnimaleId explicite (mode « mise à jour »
      // de l'import CSV) : rattacher au référentiel si univoque.
      if (race && raceAnimaleId === undefined) {
        const ref = await resoudreRaceTexte(prisma, session.user.id, especeCible, race)
        if (ref) { updateData.raceAnimaleId = ref.id; updateData.race = ref.nom }
      }
    }
    // Ce PATCH écrit le corps brut, sans passer par `animalSchema` : c'est par
    // ici qu'un `'f'` hérité repassait en base à chaque enregistrement de la
    // fiche, invisible dans le formulaire et excluant l'animal de la liste des
    // mères. Le sexe est normalisé comme à la création, et une valeur non
    // reconnue est refusée plutôt que persistée.
    if (sexe !== undefined) {
      if (sexe === null || sexe === '') {
        updateData.sexe = null
      } else {
        const normalise = normaliserSexe(String(sexe))
        if (normalise === undefined) {
          return NextResponse.json(
            { error: `Sexe « ${sexe} » non reconnu (attendu : ${SEXES_ANIMAL.join(', ')})` },
            { status: 400 }
          )
        }
        updateData.sexe = normalise
      }
    }
    if (statut !== undefined) updateData.statut = statut
    // La valeur VALIDÉE (`lotCible`), jamais une seconde conversion : `parseInt`
    // et `Number` divergent sur « 1e3 », et l'écart contournait le contrôle
    // d'appartenance du lot (2026-10-19).
    if (lotId !== undefined) updateData.lotId = lotCible
    if (prixAchatInclusDansLot !== undefined || lotId !== undefined) {
      updateData.prixAchatInclusDansLot = inclusFinal
    }
    if (posX !== undefined) updateData.posX = posX !== null ? parseFloat(posX) : null
    if (posY !== undefined) updateData.posY = posY !== null ? parseFloat(posY) : null
    if (poidsActuel !== undefined) updateData.poidsActuel = poidsActuel ? parseFloat(poidsActuel) : null
    if (couleur !== undefined) updateData.couleur = couleur
    if (notes !== undefined) updateData.notes = notes
    if (dateSortie !== undefined) {
      const sortie = dateSortie ? new Date(dateSortie) : null
      // Même refus que sur la fiche de l'animal, seulement si le jour change.
      const refusFutur = sortie && jourChange(sortie, existing.dateSortie) ? refusSortieAnimalFuture(statut ?? existing.statut, sortie) : null
      if (refusFutur) return NextResponse.json({ error: refusFutur, champ: 'dateSortie' }, { status: 422 })
      updateData.dateSortie = sortie
    }
    if (causeSortie !== undefined) updateData.causeSortie = causeSortie
    const mereIdModifie = mereId === undefined ? undefined : (mereId ? Number(mereId) : null)
    const pereIdModifie = pereId === undefined ? undefined : (pereId ? Number(pereId) : null)
    for (const [label, parentId] of [['mère', mereIdModifie], ['père', pereIdModifie]] as const) {
      if (parentId !== undefined && parentId !== null && (!Number.isInteger(parentId) || parentId <= 0)) {
        return NextResponse.json({ error: `Identifiant de ${label} invalide` }, { status: 400 })
      }
    }
    if (mereIdModifie !== undefined) updateData.mereId = mereIdModifie
    if (pereIdModifie !== undefined) updateData.pereId = pereIdModifie

    // Ticket cmsoevxrj — date de naissance cible de l'enfant pour la
    // vraisemblance de filiation : celle envoyée dans ce même PATCH si
    // exploitable (elle est parsée et bornée plus bas pour l'écriture),
    // sinon celle déjà en base.
    const dateNaissanceEnfant = (() => {
      if (dateNaissance === undefined) return existing.dateNaissance
      if (dateNaissance === null || dateNaissance === '') return null
      const d = new Date(dateNaissance)
      return Number.isNaN(d.getTime()) ? null : d
    })()

    // Audit élevage 2026-06-11 — un animal ne peut pas être son propre
    // parent (générait un arbre généalogique absurde) et les parents
    // doivent appartenir au user.
    for (const [label, parentId] of [['mère', mereIdModifie], ['père', pereIdModifie]] as const) {
      if (parentId) {
        if (parentId === existing.id) {
          return NextResponse.json({ error: `Un animal ne peut pas être sa propre ${label}` }, { status: 400 })
        }
        const parent = await prisma.animal.findFirst({
          where: { id: parentId, userId: session.user.id },
          select: { id: true, dateNaissance: true, statut: true, dateSortie: true },
        })
        if (!parent) {
          return NextResponse.json({ error: `Animal ${label} introuvable` }, { status: 400 })
        }
        // Ticket cmsoevxrj — durcissement généalogie : un parent nouvellement
        // affecté né après l'enfant est refusé (dates connues uniquement).
        // Ticket cmud1e386 — ni une mère sortie avant la naissance de l'enfant.
        const erreurDates = erreurParentNeApresEnfant(label, parent.dateNaissance, dateNaissanceEnfant)
          ?? (label === 'mère' ? erreurMereSortieAvantNaissance(parent, dateNaissanceEnfant) : null)
        if (erreurDates) {
          return NextResponse.json({ error: erreurDates }, { status: 400 })
        }
        const lienValide = await verifierLienParenteSansCycle({
          animalId: existing.id,
          parentId,
          chargerParents: (ids) => prisma.animal.findMany({
            where: { userId: session.user.id, id: { in: ids } },
            select: { id: true, mereId: true, pereId: true },
          }),
        })
        if (!lienValide) {
          return NextResponse.json(
            { error: `Parenté circulaire impossible : le parent proposé (${label}) descend déjà de cet animal` },
            { status: 400 },
          )
        }
      }
    }
    const mereCible = mereIdModifie !== undefined ? mereIdModifie : existing.mereId
    const pereCible = pereIdModifie !== undefined ? pereIdModifie : existing.pereId
    if (mereCible && pereCible && mereCible === pereCible) {
      return NextResponse.json({ error: 'La mère et le père doivent être deux animaux distincts' }, { status: 400 })
    }
    if (provenance !== undefined) updateData.provenance = provenance ?? null
    // Bug éleveur 2026-07-21 — prixAchat était absent du PATCH : toute
    // modification du prix d'achat (notamment la remise à 0 d'un achat saisi par
    // erreur) était silencieusement ignorée, sans erreur. On l'applique désormais,
    // 0 compris (0/null ⇒ la resync auto-compta ci-dessous supprime la dépense).
    if (prixAchat !== undefined) {
      updateData.prixAchat = prixFinal
    }
    // Bug éleveur 2026-07-21 — dates de naissance/arrivée aussi ignorées par le
    // PATCH, et sans borne d'année (faute de frappe "0204" au lieu de "2024").
    for (const [field, raw, label] of [
      ['dateNaissance', dateNaissance, 'de naissance'],
      ['dateArrivee', dateArrivee, "d'arrivée"],
    ] as const) {
      if (raw === undefined) continue
      if (raw === null || raw === '') {
        // Né ici, un animal n'a pas d'arrivée : sa naissance le fait entrer au registre.
        const naissanceConnue = dateNaissance !== undefined ? dateNaissance : existing.dateNaissance
        if (field === 'dateArrivee' && existing.dateArrivee && !naissanceConnue) {
          return NextResponse.json({ error: MESSAGE_ARRIVEE_VIDEE('cet animal'), champ: 'dateArrivee' }, { status: 422 })
        }
        updateData[field] = null
        continue
      }
      const d = new Date(raw)
      if (!isPlausibleAnimalDate(d)) {
        return NextResponse.json(
          { error: `Date ${label} invalide (année attendue entre 1990 et ${new Date().getFullYear() + 1})` },
          { status: 400 }
        )
      }
      updateData[field] = d
    }
    // La comparaison ne joue que si l'une des deux dates CHANGE : l'écran les
    // renvoie toujours, et une fiche ancienne déjà incohérente doit rester
    // modifiable sur ses autres champs.
    if (
      ('dateNaissance' in updateData && jourChange(updateData.dateNaissance as Date | null, existing.dateNaissance))
      || ('dateArrivee' in updateData && jourChange(updateData.dateArrivee as Date | null, existing.dateArrivee))
    ) {
      const refusChronologie = motifArriveeAvantNaissance({
        dateNaissance: 'dateNaissance' in updateData ? (updateData.dateNaissance as Date | null) : existing.dateNaissance,
        dateArrivee: 'dateArrivee' in updateData ? (updateData.dateArrivee as Date | null) : existing.dateArrivee,
      })
      if (refusChronologie) {
        return NextResponse.json({ error: refusChronologie, champ: 'dateArrivee' }, { status: 400 })
      }
      // Même règle que la déclaration de décès : une arrivée corrigée ne passe
      // pas après la sortie déjà enregistrée (équipe debug, D278).
      const sortieFinale = 'dateSortie' in updateData ? (updateData.dateSortie as Date | null) : existing.dateSortie
      const refusSortie = sortieFinale ? motifSortieAvantEntree(sortieFinale, {
        dateNaissance: 'dateNaissance' in updateData ? (updateData.dateNaissance as Date | null) : existing.dateNaissance,
        dateArrivee: 'dateArrivee' in updateData ? (updateData.dateArrivee as Date | null) : existing.dateArrivee,
      }, { evenement: 'Sortie', sujet: "de l'animal" }) : null
      if (refusSortie) return NextResponse.json({ error: refusSortie, champ: 'dateArrivee' }, { status: 400 })
    }
    // Ses petits, ses mises bas, ses saillies et ses pesées gardent leurs dates.
    const naissanceCorrigee = 'dateNaissance' in updateData ? (updateData.dateNaissance as Date | null) : null
    if (naissanceCorrigee && jourChange(naissanceCorrigee, existing.dateNaissance)) {
      const contredite = await motifNaissanceContredite(prisma, session.user.id, existing.id, naissanceCorrigee)
      if (contredite) return NextResponse.json({ error: contredite, champ: 'dateNaissance' }, { status: 422 })
    }
    if (pereIdentifiant !== undefined) updateData.pereIdentifiant = pereIdentifiant ?? null
    if (mereIdentifiant !== undefined) updateData.mereIdentifiant = mereIdentifiant ?? null
    if (identifiant !== undefined) updateData.identifiant = identifiant ?? null
    if (typeIdentifiant !== undefined) updateData.typeIdentifiant = typeIdentifiant ?? null
    if (nExploitationOrigine !== undefined) updateData.nExploitationOrigine = nExploitationOrigine ?? null
    if (nExploitationDestination !== undefined) updateData.nExploitationDestination = nExploitationDestination ?? null
    if (motifSortie !== undefined) updateData.motifSortie = motifSortie ?? null
    if (statutSanitaire !== undefined) updateData.statutSanitaire = Array.isArray(statutSanitaire) ? statutSanitaire : []
    // Ticket cmud1e386 — un animal remis « actif » ne garde aucune sortie
    // (avant : actif avec une date de mort au 15/03).
    Object.assign(updateData, effacementSortieSiActif(statut))

    let fromagesEcartes: SignalementFromages | null = null
    const animal = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // État de référence relu sous verrou : `existing`, lu avant la
      // transaction, peut dater d'avant une requête concurrente. Le redatage,
      // le changement de lot, le déplacement et la garde partent de `avant`.
      const avant = await lireFicheSousVerrou(tx, session.user.id, existing.id)
      if (versionFichePerimee(lecture.version, avant)) throw new FicheModifieeAilleurs('Animal', avant.version)
      await garantirRemiseActifPossible(tx, session.user.id, avant, statut)
      const updated = await tx.animal.update({
        where: { id: parseInt(id) },
        // La position sur le plan n'est pas un champ de la fiche : la déplacer
        // ne fait pas avancer la version.
        data: avecVersionSiFiche(updateData, ['posX', 'posY']),
        include: {
          especeAnimale: { select: { id: true, nom: true, type: true, couleur: true } },
          lot: { select: { id: true, nom: true } },
        },
      })
      // L'entrée dans le premier lot suit la date d'arrivée corrigée (avant
      // l'éventuel changement de lot de ce même PATCH, qui clôt cette ligne).
      const traitesEcartees: string[] = []
      if (updateData.dateArrivee instanceof Date && updateData.dateArrivee.getTime() !== avant.dateArrivee?.getTime()) {
        traitesEcartees.push(...(await redaterAffectationInitiale(tx, session.user.id, avant.id, updateData.dateArrivee)).ecartees)
      }
      if (updateData.lotId !== undefined) {
        const dateChangement = new Date()
        await enregistrerChangementLot(tx, session.user.id, avant.id, avant.lotId, updated.lotId, dateChangement)
        // Revue du 2026-12-19 : traites déjà saisies du lot d'arrivée d'une
        // femelle en temps d'attente lait, écartées (jamais réintégrées).
        traitesEcartees.push(...(await ecarterTraitesApresChangementLot(tx, session.user.id, [{ animalId: avant.id, ancienLotId: avant.lotId, nouveauLotId: updated.lotId }], dateChangement)).ecartees)
        if (updated.lotId && updated.lotId !== avant.lotId) await placerFiches(tx, session.user.id, updated.lotId, [avant.id], reponseEnPlus(body))
      }
      // Fromages déjà faits avec le lait que ces deux corrections écartent.
      fromagesEcartes = await fromagesTouchesParEcartement(tx, session.user.id, traitesEcartees)
      // Garde du délai d'attente viande sur l'état FINAL : après le redatage
      // de l'historique, que la garde lit (elle passait avant, et une arrivée
      // reculée avec « abattu » dans la même requête la contournait).
      await garantirAttenteViandeFiche(tx, session.user.id, avant)
      // Le déplacement passe par le journal, qui fait foi : cible verrouillée,
      // position recalée sur le mouvement le plus récent (ELEV-05). La fiche
      // n'écrit plus `parcelleGeoId` elle-même.
      const parcelleCible = parcelleGeoId === undefined ? avant.parcelleGeoId : (parcelleGeoId || null)
      if (parcelleCible !== avant.parcelleGeoId) {
        await creerMouvementCheptel(tx, session.user.id, {
          animalId: avant.id,
          parcelleAvantId: avant.parcelleGeoId, parcelleApresId: parcelleCible,
          date: new Date(), motif: 'Modification de la fiche animal',
        })
        const position = await tx.animal.findFirst({ where: { id: avant.id, userId: session.user.id }, select: { parcelleGeoId: true } })
        updated.parcelleGeoId = position?.parcelleGeoId ?? null
      }
      await createDepenseFromAchatAnimal(session.user.id, {
        id: updated.id,
        nom: updated.nom,
        identifiant: updated.identifiant,
        prixAchat: updated.prixAchat,
        dateArrivee: updated.dateArrivee,
        prixAchatInclusDansLot: updated.prixAchatInclusDansLot,
      }, tx)
      return updated
    })
    invalidateKpi(session.user.id)

    return NextResponse.json({ data: animal, ...champFromagesEcartes(fromagesEcartes) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(error), { status: error.status })
    if (error instanceof ErreurMouvementCheptel) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    console.error('PATCH /api/elevage/animaux error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
