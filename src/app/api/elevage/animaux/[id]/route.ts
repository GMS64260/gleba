import { jourChange, refusDatesFiche, refuserSortieAvantEntree } from '@/lib/elevage/chronologie'
import { motifNaissanceContredite } from '@/lib/elevage/naissance-contredite.server'
import { refusSortieAnimalFuture } from '@/lib/interventions/date-realisee'
import { INCREMENT_VERSION, avecVersionSiFiche } from '@/lib/api/version-fiche'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Animal individuel
 * GET /api/elevage/animaux/[id] - Détails d'un animal
 * PUT /api/elevage/animaux/[id] - Modifier un animal
 * DELETE /api/elevage/animaux/[id] - Supprimer un animal sans aucune saisie
 *   (sinon 409 : déclarer sa sortie, cf. `src/lib/elevage/traces-animal.ts`)
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { createDepenseFromAchatAnimal, deleteAutoEntry } from '@/lib/auto-compta'
import { isPlausibleAnimalDate } from '@/lib/validations/elevage-animal'
import { ecarterTraitesApresChangementLot } from '@/lib/elevage/attente-lait'
import { champFromagesEcartes, fromagesTouchesParEcartement, type SignalementFromages } from '@/lib/elevage/fromages-lait-ecarte'
import { enregistrerChangementLot, isAssignableAnimalLot, isOwnedParcelle, redaterAffectationInitiale, regleAchatInclusLot } from '@/lib/elevage/animal-lot'
import { verifierLienParenteSansCycle } from '@/lib/elevage/genealogie-validation'
import { effacementSortieSiActif, erreurMereSortieAvantNaissance } from '@/lib/elevage/sortie-animal'
import { normaliserSexe, SEXES_ANIMAL } from '@/lib/elevage/sexe'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { especeAnimaleAccessible } from '@/lib/elevage/espece-accessible'
import { aDesTracesAnimal, compterTracesAnimal, messageSuppressionAnimalRefusee } from '@/lib/elevage/traces-animal'
import { invalidateKpi } from '@/lib/kpi'
import { corpsRefusElevage, garantirAttenteViandeFiche, garantirRemiseActifPossible, lireFicheSousVerrou, refusRemiseActif } from '@/lib/elevage/sortie-animal.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { refuserEntreeApresProductions } from '@/lib/elevage/avant-entree.server'
import { vueFicheElevage } from '@/lib/api/etat-vu'
import { FicheChangee, exigerVue } from '@/lib/api/suppression-vue'
import { garderSansDate, placerFiches } from '@/lib/elevage/effectif-au-jour.server'
import { reponseEnPlus } from '@/lib/elevage/effectif-au-jour'
import { creerMouvementCheptel, ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const animal = await prisma.animal.findFirst({
      where: {
        id: parseInt(id),
        userId: session.user.id,
      },
      include: {
        especeAnimale: true,
        lot: true,
        mere: {
          select: { id: true, nom: true, identifiant: true, sexe: true, especeAnimaleId: true,
            mere: { select: { id: true, nom: true, identifiant: true, sexe: true } },
            pere: { select: { id: true, nom: true, identifiant: true, sexe: true } },
          },
        },
        pere: {
          select: {
            id: true,
            nom: true,
            identifiant: true,
            sexe: true,
            especeAnimaleId: true,
            mere: { select: { id: true, nom: true, identifiant: true, sexe: true } },
            pere: { select: { id: true, nom: true, identifiant: true, sexe: true } },
          },
        },
        enfants: {
          // `ficheNaissance` : la portée dont la fiche est issue (compte de la descendance).
          select: { id: true, nom: true, identifiant: true, sexe: true, dateNaissance: true, statut: true, ficheNaissance: { select: { naissanceId: true } } },
        },
        naissancesMere: {
          orderBy: { date: 'desc' },
          take: 50,
        },
        // QA caprin cms1vhs9l — la fiche doit restituer la reproduction :
        // gestation en cours, mise-bas prévue, tarissement, historique.
        sailliesFemelle: {
          orderBy: { date: 'desc' },
          take: 30,
          select: {
            id: true,
            date: true,
            type: true,
            statut: true,
            dateMiseBasAttendue: true,
            dateTarissementPrevue: true,
            male: { select: { id: true, nom: true, identifiant: true } },
            pereExterneRef: true,
          },
        },
        productionsOeufs: {
          orderBy: { date: 'desc' },
          take: 20,
        },
        // Tous les soins, sans borne : la fiche n'en montrait que les 20 plus
        // récents, sans « voir tout », et l'alerte de délai d'attente était
        // calculée sur cette seule tranche (défaut de Gleba-motifs-bugs,
        // 2026-10-10). C'est un carnet sanitaire ; la frise défile.
        soins: {
          orderBy: { date: 'desc' },
        },
        // Un abattage annulé garde sa ligne, mais il n'a pas eu lieu : l'historique ne le montre pas.
        abattages: { where: { annule: false } },
      },
    })

    if (!animal) {
      return NextResponse.json({ error: 'Animal non trouvé' }, { status: 404 })
    }

    // Ticket cmsoglwee — les soins appliqués au LOT de l'animal n'apparaissaient
    // pas sur sa fiche (l'include ne remonte que animal_id) : ni la timeline ni
    // l'alerte de délai d'attente ne voyaient un traitement de lot (ex. Dectomax
    // sur le lot 58, fin_attente_lait 2026-09-08, concernant Clochette). On
    // fusionne les soins du lot, marqués `viaLot`, dans data.soins (tri par date
    // décroissante, sans borne comme l'include).
    let soins: Array<(typeof animal.soins)[number] & { viaLot?: boolean }> = animal.soins
    if (animal.lotId != null) {
      // QA cmsqmpqzx — un animal rattaché à un lot héritait de TOUT l'historique
      // du lot, y compris des soins antérieurs à son arrivée sur l'exploitation :
      // le carnet sanitaire (document réglementaire) affirmait des traitements
      // jamais reçus, et les délais d'attente auraient été calculés dessus. Un
      // soin de lot ne concerne l'animal que s'il était présent : on borne par
      // sa date d'arrivée (à défaut sa date de naissance — né sur place).
      const presenceDepuis = animal.dateArrivee ?? animal.dateNaissance
      const soinsLot = await prisma.soinAnimal.findMany({
        where: {
          userId: session.user.id,
          lotId: animal.lotId,
          ...(presenceDepuis ? { date: { gte: presenceDepuis } } : {}),
        },
        orderBy: { date: 'desc' },
      })
      const dejaPresents = new Set(animal.soins.map((soin) => soin.id))
      soins = [
        ...animal.soins,
        ...soinsLot
          .filter((soin) => !dejaPresents.has(soin.id))
          .map((soin) => ({ ...soin, viaLot: true })),
      ]
        .sort((a, b) => b.date.getTime() - a.date.getTime())
    }

    // Espèce animale embarquée : jamais l'id de l'auteur d'un profil partagé
    // par un autre compte (revue 2026-10-20).
    return NextResponse.json({
      data: masquerReferentielsEmbarques({ ...animal, soins }, session.user.id),
    })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/animaux/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const body = await request.json()

    const existing = await prisma.animal.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })
    if (!existing) {
      return NextResponse.json({ error: 'Animal non trouvé' }, { status: 404 })
    }

    // Une fiche sortie par une vente ou un abattage toujours actif ne se réactive
    // pas à la main (recette en place, revente possible) : on annule la sortie.
    if (body.statut === 'actif' && existing.statut !== 'actif') {
      const refus = await refusRemiseActif(prisma, session.user.id, existing.id)
      if (refus) return NextResponse.json({ error: refus, code: 'SORTIE_ACTIVE' }, { status: 409 })
    }

    const data: Record<string, unknown> = {}
    if (body.statut !== undefined) data.statut = body.statut
    if (body.dateSortie !== undefined) data.dateSortie = body.dateSortie ? new Date(body.dateSortie) : null
    if (body.causeSortie !== undefined) data.causeSortie = body.causeSortie
    // Signalement 2026-09-25 — le n° de l'exploitation qui reçoit l'animal
    // (acheteur, abattoir) est exigé pour déclarer la sortie : la fenêtre de
    // vente le transmet désormais.
    if (body.nExploitationDestination !== undefined) {
      data.nExploitationDestination = typeof body.nExploitationDestination === 'string'
        ? body.nExploitationDestination.trim() || null
        : null
    }
    // Ticket cmud1e386 — un animal remis « actif » ne garde aucune sortie.
    Object.assign(data, effacementSortieSiActif(body.statut))
    if (body.poidsActuel !== undefined) data.poidsActuel = body.poidsActuel
    // PROMPT 24 — bascule lactation longue (trait sans tarir)
    if (body.lactationLongue !== undefined) data.lactationLongue = Boolean(body.lactationLongue)

    const animal = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      // État de référence relu sous verrou : `existing`, lu avant la
      // transaction, peut dater d'avant une requête concurrente.
      const avant = await lireFicheSousVerrou(tx, session.user.id, existing.id)
      await garantirRemiseActifPossible(tx, session.user.id, avant, body.statut, { dateSortie: data.dateSortie as Date | null | undefined, statutLu: body.statutLu })
      // Un décès (ou toute sortie) ne se date pas avant l'arrivée de l'animal :
      // le registre l'inscrivait mort avant son entrée (équipe debug, D278).
      // Seulement quand le jour change, pour qu'une fiche ancienne reste modifiable.
      if (data.dateSortie instanceof Date && jourChange(data.dateSortie, avant.dateSortie)) {
        const refusFutur = refusSortieAnimalFuture(body.statut, data.dateSortie)
        if (refusFutur) throw new ErreurElevage(refusFutur, 422)
        refuserSortieAvantEntree(data.dateSortie, avant, {
          evenement: body.statut === 'mort' ? 'Décès' : 'Sortie',
          sujet: "de l'animal",
        })
      }
      // Note de la sortie : ajoutée ICI à la note relue sous verrou. L'écran
      // envoyait un champ `notes` que cette route n'a jamais lu : la note saisie
      // en déclarant un décès était perdue (équipe debug, D279).
      const noteSortie = typeof body.noteSortie === 'string' ? body.noteSortie.trim().slice(0, 2000) : ''
      // Une déclaration renvoyée (liste restée ouverte) n'ajoute pas la note deux fois.
      if (noteSortie && !(avant.notes ?? '').includes(noteSortie)) data.notes = [avant.notes, noteSortie].filter(Boolean).join('\n')
      // Ces champs figurent dans le formulaire de la fiche : la version avance,
      // pour qu'un formulaire ouvert avant le décès soit refusé au lieu de
      // réécrire la note et le statut qu'il avait lus.
      const toucheLaFiche = ['notes', 'statut', 'dateSortie', 'causeSortie'].some((champ) => champ in data)
      const animal = await tx.animal.update({
        where: { id: parseInt(id) },
        data: toucheLaFiche ? { ...data, ...INCREMENT_VERSION } : data,
        include: { especeAnimale: true, lot: true },
      })
      // « Abattu » posé à la main, ou jour de sortie corrigé : garde du délai
      // d'attente viande sur l'état final, dans la transaction.
      await garantirAttenteViandeFiche(tx, session.user.id, avant)
      return animal
    })

    return NextResponse.json({ data: masquerReferentielsEmbarques(animal, session.user.id) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(error), { status: error.status })
    console.error('PATCH /api/elevage/animaux/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const body = await request.json()

    // Vérifier que l'animal appartient à l'utilisateur
    const existing = await prisma.animal.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Animal non trouvé' }, { status: 404 })
    }

    // Une fiche sortie par une vente ou un abattage toujours actif ne se réactive
    // pas à la main (recette en place, revente possible) : on annule la sortie.
    if (body.statut === 'actif' && existing.statut !== 'actif') {
      const refus = await refusRemiseActif(prisma, session.user.id, existing.id)
      if (refus) return NextResponse.json({ error: refus, code: 'SORTIE_ACTIVE' }, { status: 409 })
    }

    // Audit élevage 2026-06-11 — garde parents : pas de self-parent, et la
    // mère référencée doit appartenir au user.
    if (body.mereId) {
      const mid = parseInt(body.mereId)
      if (mid === existing.id) {
        return NextResponse.json({ error: 'Un animal ne peut pas être sa propre mère' }, { status: 400 })
      }
      const mere = await prisma.animal.findFirst({
        where: { id: mid, userId: session.user.id },
        select: { id: true, statut: true, dateSortie: true },
      })
      if (!mere) {
        return NextResponse.json({ error: 'Animal mère introuvable' }, { status: 400 })
      }
      // Ticket cmud1e386 — une mère sortie avant la naissance est impossible.
      const erreurSortie = erreurMereSortieAvantNaissance(
        mere,
        body.dateNaissance ? new Date(body.dateNaissance) : existing.dateNaissance,
      )
      if (erreurSortie) {
        return NextResponse.json({ error: erreurSortie }, { status: 400 })
      }
      const lienValide = await verifierLienParenteSansCycle({
        animalId: existing.id,
        parentId: mid,
        chargerParents: (ids) => prisma.animal.findMany({
          where: { userId: session.user.id, id: { in: ids } },
          select: { id: true, mereId: true, pereId: true },
        }),
      })
      if (!lienValide) {
        return NextResponse.json(
          { error: 'Parenté circulaire impossible : la mère proposée descend déjà de cet animal' },
          { status: 400 },
        )
      }
      if (existing.pereId && mid === existing.pereId) {
        return NextResponse.json(
          { error: 'La mère et le père doivent être deux animaux distincts' },
          { status: 400 },
        )
      }
    }

    const {
      especeAnimaleId,
      lotId,
      identifiant,
      nom,
      race,
      raceAnimaleId,
      orientationProduction,
      sexe,
      dateNaissance,
      dateArrivee,
      provenance,
      prixAchat,
      prixAchatInclusDansLot,
      statut,
      dateSortie,
      causeSortie,
      posX,
      posY,
      mereId,
      pereIdentifiant,
      mereIdentifiant,
      poidsActuel,
      couleur,
      notes,
      parcelleGeoId,
    } = body
    // Mêmes règles que le PATCH de la collection, que ce PUT (sans écran, mais
    // ouvert à l'API) ne suivait pas : le sexe est normalisé et une valeur
    // inconnue refusée (un `'f'` brut excluait la femelle des mères possibles),
    // et un père passé par `pereId`, que ce PUT n'écrit pas, n'est plus ignoré
    // en silence.
    let sexeNormalise: string | null | undefined
    if (sexe !== undefined) {
      if (sexe === null || sexe === '') sexeNormalise = null
      else {
        sexeNormalise = normaliserSexe(String(sexe))
        if (sexeNormalise === undefined) {
          return NextResponse.json(
            { error: `Sexe « ${sexe} » non reconnu (attendu : ${SEXES_ANIMAL.join(', ')})`, champ: 'sexe' },
            { status: 400 },
          )
        }
      }
    }
    if (body.pereId !== undefined) {
      return NextResponse.json(
        { error: 'Le père se modifie par PATCH /api/elevage/animaux (contrôle de parenté) : ce PUT ne l’écrit pas.', champ: 'pereId' },
        { status: 400 },
      )
    }

    const prixFinal = prixAchat === undefined
      ? existing.prixAchat
      : prixAchat === null || prixAchat === ''
        ? null
        : Number(prixAchat)
    if (prixFinal != null && (!Number.isFinite(prixFinal) || prixFinal < 0)) {
      return NextResponse.json({ error: "Prix d'achat invalide" }, { status: 400 })
    }
    const lotCible = lotId === undefined ? existing.lotId : (lotId ? Number(lotId) : null)
    // Même règle que le PATCH de la collection et la composition d'un lot.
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
    if (erreurAchat) return NextResponse.json({ error: erreurAchat }, { status: 400 })

    // Même contrôle que le PATCH de la collection : le PUT écrivait l'espèce
    // reçue sans vérifier qu'elle est visible du compte (audit 2026-10-19).
    if (especeAnimaleId !== undefined && especeAnimaleId !== existing.especeAnimaleId
      && (typeof especeAnimaleId !== 'string' || !await especeAnimaleAccessible(session.user.id, especeAnimaleId))) {
      return NextResponse.json({ error: 'Espèce animale invalide', champ: 'especeAnimaleId' }, { status: 400 })
    }
    const especeCible = especeAnimaleId ?? existing.especeAnimaleId
    if (orientationProduction !== undefined && orientationProduction !== null && !['lait', 'viande', 'laine', 'mixte'].includes(orientationProduction)) {
      return NextResponse.json({ error: 'Orientation de production invalide' }, { status: 400 })
    }
    const raceRef = raceAnimaleId ? await prisma.raceAnimale.findFirst({
      where: { id: raceAnimaleId, especeAnimaleId: especeCible, AND: [visibiliteReferentiel(session.user.id)] },
      select: { id: true, nom: true },
    }) : null
    if (raceAnimaleId && !raceRef) return NextResponse.json({ error: 'Race incompatible ou inaccessible' }, { status: 400 })

    // Un changement d'espèce remet aussi en jeu la compatibilité du lot.
    // Les autres corrections gardent le lot inchangé, même devenu inactif ;
    // un lot conservé n'a pas à être actif, seulement compatible.
    if (
      lotCible != null &&
      (lotCible !== existing.lotId || especeCible !== existing.especeAnimaleId) &&
      !await isAssignableAnimalLot(
        session.user.id,
        lotCible,
        especeCible,
        { lotConserve: lotCible === existing.lotId },
      )
    ) {
      return NextResponse.json({ error: 'Lot invalide' }, { status: 400 })
    }

    // Cartographie élevage — parcelle validée propriétaire (null/'' ⇒ détache).
    if (
      parcelleGeoId !== undefined && parcelleGeoId !== null && parcelleGeoId !== '' &&
      parcelleGeoId !== existing.parcelleGeoId &&
      !await isOwnedParcelle(session.user.id, parcelleGeoId)
    ) {
      return NextResponse.json({ error: 'Parcelle invalide' }, { status: 400 })
    }

    // Bug éleveur 2026-07-21 — borne d'année sur les dates (évite "0204").
    for (const [raw, label] of [
      [dateNaissance, 'de naissance'],
      [dateArrivee, "d'arrivée"],
    ] as const) {
      if (raw && !isPlausibleAnimalDate(new Date(raw))) {
        return NextResponse.json(
          { error: `Date ${label} invalide (année attendue entre 1990 et ${new Date().getFullYear() + 1})` },
          { status: 400 }
        )
      }
    }

    const refusDates = refusDatesFiche(existing, {
      dateNaissance: dateNaissance ? new Date(dateNaissance) : existing.dateNaissance,
      dateArrivee: dateArrivee ? new Date(dateArrivee) : existing.dateArrivee,
      dateSortie: statut === 'actif' ? null : dateSortie ? new Date(dateSortie) : existing.dateSortie,
    })
    if (refusDates) return NextResponse.json(refusDates, { status: 400 })

    let fromagesEcartes: SignalementFromages | null = null
    const animal = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // État de référence relu sous verrou : `existing`, lu avant la
      // transaction, peut dater d'avant une requête concurrente. Le redatage,
      // le changement de lot, le déplacement et la garde partent de `avant`.
      const avant = await lireFicheSousVerrou(tx, session.user.id, existing.id)
      await garantirRemiseActifPossible(tx, session.user.id, avant, statut, { dateSortie: dateSortie ? new Date(dateSortie) : undefined })
      // Sous le verrou de la fiche : un soin enregistré au même moment attend, puis se juge sur la nouvelle date.
      if (dateNaissance && jourChange(dateNaissance, avant.dateNaissance)) {
        const contredite = await motifNaissanceContredite(tx, session.user.id, avant.id, new Date(dateNaissance))
        if (contredite) throw new ErreurElevage(contredite, 422, undefined, { champ: 'dateNaissance' })
      }
      await refuserEntreeApresProductions(tx, session.user.id, { animalId: avant.id }, avant, {
        dateNaissance: dateNaissance ? new Date(dateNaissance) : avant.dateNaissance,
        dateArrivee: dateArrivee ? new Date(dateArrivee) : avant.dateArrivee,
      })
      const updated = await tx.animal.update({
        where: { id: parseInt(id) },
        // Comme la correction depuis la liste : la version avance, pour qu'un formulaire ou une suppression
        // ouverts avant soient prévenus.
        data: avecVersionSiFiche({
        especeAnimaleId,
        // La valeur VALIDÉE ci-dessus (`Number`), jamais une seconde conversion :
        // `parseInt("1e3")` vaut 1 quand `Number("1e3")` vaut 1000, et l'écart
        // rattachait l'animal au lot d'un autre compte sans contrôle (2026-10-19).
        lotId: lotId !== undefined ? lotCible : undefined,
        identifiant,
        nom,
        race: raceAnimaleId !== undefined ? (raceRef?.nom ?? null) : race,
        raceAnimaleId: raceAnimaleId !== undefined ? (raceRef?.id ?? null) : undefined,
        orientationProduction: orientationProduction !== undefined ? (orientationProduction || null) : undefined,
        sexe: sexeNormalise,
        dateNaissance: dateNaissance ? new Date(dateNaissance) : undefined,
        dateArrivee: dateArrivee ? new Date(dateArrivee) : undefined,
        provenance,
        prixAchat: prixAchat !== undefined ? prixFinal : undefined,
        prixAchatInclusDansLot:
          prixAchatInclusDansLot !== undefined || lotId !== undefined ? inclusFinal : undefined,
        statut,
        dateSortie: dateSortie ? new Date(dateSortie) : undefined,
        causeSortie,
        posX,
        posY,
        mereId: mereId !== undefined ? (mereId ? parseInt(mereId) : null) : undefined,
        pereIdentifiant,
        mereIdentifiant,
        poidsActuel,
        couleur,
        notes,
        // Ticket cmud1e386 — un animal remis « actif » ne garde aucune sortie.
        ...effacementSortieSiActif(statut),
      }, ['posX', 'posY']),
        include: {
          especeAnimale: true,
          lot: true,
        },
      })
      // L'entrée dans le premier lot suit la date d'arrivée corrigée, comme dans
      // la route de la liste : sinon l'historique commence au jour de la saisie
      // et la garde d'abattage ignore un soin de lot antérieur (délai d'attente
      // viande contourné, revue du 2026-11-11). Avant le changement de lot de
      // cette même requête, qui clôt cette ligne.
      const traitesEcartees: string[] = []
      if (updated.dateArrivee && dateArrivee && updated.dateArrivee.getTime() !== avant.dateArrivee?.getTime()) {
        traitesEcartees.push(...(await redaterAffectationInitiale(tx, session.user.id, avant.id, updated.dateArrivee)).ecartees)
      }
      if (lotId !== undefined) {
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

    return NextResponse.json({ data: masquerReferentielsEmbarques(animal, session.user.id), ...champFromagesEcartes(fromagesEcartes) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(error), { status: error.status })
    if (error instanceof ErreurMouvementCheptel) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('PUT /api/elevage/animaux/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params

    await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // La réponse vaut pour la fiche affichée : un prix d'achat saisi depuis sur un autre poste partait
      // avec l'animal, sans avoir été vu (fiche du 2027-01-02, comme pour un lot).
      const existing = await lireFicheSousVerrou(tx, session.user.id, parseInt(id))
      exigerVue(request, vueFicheElevage(existing), 'Cet animal')
      // Audit 2026-10-08 — soins, mouvements, productions, naissances… retiennent
      // l'animal : les supprimer avec lui (ou les détacher) abîmait le registre
      // d'élevage. Un animal réel se déclare sorti ; seule une fiche sans aucune
      // saisie se supprime.
      const traces = await compterTracesAnimal(tx, existing.id, session.user.id)
      if (aDesTracesAnimal(traces)) throw new ErreurElevage(messageSuppressionAnimalRefusee(existing, traces), 409, undefined, traces)
      await deleteAutoEntry(
        'achat_animal_individuel',
        existing.id,
        'depense',
        session.user.id,
        tx,
      )
      // La tête qu'elle nommait retourne parmi les têtes sans fiche de ses lots ;
      // celle qu'elle avait ajoutée s'en va avec elle.
      const passages = await tx.historiqueLotAnimal.findMany({ where: { userId: session.user.id, animalId: existing.id }, select: { lotId: true } })
      await garderSansDate(tx, session.user.id, [existing.lotId, ...passages.map((p) => p.lotId)], () => tx.animal.delete({ where: { id: existing.id } }))
    })
    invalidateKpi(session.user.id)

    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof FicheChangee) return error.reponse()
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, ...(error.details ? { details: error.details } : {}) }, { status: error.status })
    console.error('DELETE /api/elevage/animaux/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
