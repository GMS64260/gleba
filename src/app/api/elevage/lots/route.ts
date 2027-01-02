import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { vueFicheElevage } from '@/lib/api/etat-vu'
import { FicheChangee, exigerVue } from '@/lib/api/suppression-vue'
import { surveillerSolde, verrouillerLots } from '@/lib/elevage/effectif-au-jour.server'
import { refuserEntreeApresProductions } from '@/lib/elevage/avant-entree.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Lots d'animaux
 * GET /api/elevage/lots - Liste des lots
 * POST /api/elevage/lots - Créer un lot
 * PATCH /api/elevage/lots - Modifier un lot
 * DELETE /api/elevage/lots - Supprimer un lot
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, avecVersionSiFiche, controlerVersionFiche, lireVersionLue } from '@/lib/api/version-fiche'
import { Prisma } from '@prisma/client'
import { lotSchema } from '@/lib/validations/elevage-lot'
import { deleteAutoEntry, createDepenseFromLotAnimaux } from '@/lib/auto-compta'
import { isPlausibleAnimalDate } from '@/lib/validations/elevage-animal'
import { animauxSelonPrixDuLot, animauxSortisInclusDansLot, enregistrerChangementLot, isOwnedParcelle } from '@/lib/elevage/animal-lot'
import { jourChange } from '@/lib/elevage/chronologie'
import { especeBaseId } from '@/lib/elevage/espece-base'
import { apresDemain, MESSAGE_ARRIVEE_LOT_FUTURE, MESSAGE_ARRIVEE_VIDEE } from '@/lib/interventions/date-realisee'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { LIBELLES_NATURE } from '@/lib/elevage/effectif-au-jour'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { calculerTetesNonPondeuses, effectifPondeuses, estEspecePondeuse } from '@/lib/elevage/pondeuses'
import { createDepenseFromAchatAnimal } from '@/lib/auto-compta'
import { invalidateKpi } from '@/lib/kpi'
import { especeAnimaleAccessible } from '@/lib/elevage/espece-accessible'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { MOTIF_MISE_EN_PLACE_LOT, MOTIF_MODIFICATION_FICHE_LOT, MOTIFS_MOUVEMENTS_AUTOMATIQUES_LOT, messageRefusSuppressionLot } from '@/lib/elevage/traces-lot'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const especeAnimaleId = searchParams.get('especeAnimaleId')
    const statut = searchParams.get('statut')

    const where: Prisma.LotAnimauxWhereInput = { userId: session.user.id }
    if (especeAnimaleId) where.especeAnimaleId = especeAnimaleId
    if (statut) where.statut = statut

    const lots = await prisma.lotAnimaux.findMany({
      where,
      orderBy: [{ statut: 'asc' }, { dateArrivee: 'desc' }],
      include: {
        especeAnimale: {
          select: {
            id: true,
            nom: true,
            type: true,
            filiere: true,
            production: true,
            productions: true,
            couleur: true,
            dureeElevage: true,
          },
        },
        parcelleGeo: {
          select: { id: true, nom: true },
        },
        _count: {
          select: {
            animaux: true,
            productionsOeufs: true,
            soins: true,
          },
        },
      },
    })

    // Bug #18 / bug cmpmr3837 — le compteur stocké `quantiteActuelle` dérive
    // (abattages/mortalités non décrémentés : lot Lapins affiché 14 au lieu de
    // 2). On reconstitue un effectif prudent (initial + naissances explicites −
    // abattages, plafonné par le compteur stocké) via le helper partagé avec
    // GET /stats, pour que les deux surfaces ne divergent plus.
    const effectifs = await reconstituerEffectifsLots(session.user.id, lots)
    // QA cmv5jfsol — effectif pondeur (sans les jeunes nés dans le lot ni les
    // fiches mâles) pour la saisie de ponte ; null hors espèces pondeuses.
    const lotsPondeurs = lots.filter((l) => estEspecePondeuse(l.especeAnimale.production, l.especeAnimale.type))
    const tetesNonPondeuses = await calculerTetesNonPondeuses(session.user.id, lotsPondeurs)
    const idsPondeurs = new Set(lotsPondeurs.map((l) => l.id))

    const enriched = lots.map(l => {
      const e = effectifs.get(l.id)
      return {
        ...l,
        effectifPondeuses: idsPondeurs.has(l.id)
          ? effectifPondeuses(e?.effectifCalcule ?? l.quantiteActuelle, tetesNonPondeuses.get(l.id))
          : null,
        naissancesVivantes: e?.naissancesVivantes ?? 0,
        abattagesTotal: e?.abattagesTotal ?? 0,
        // Effectif reconstitué pour corriger les compteurs historiques dérivés.
        effectifCalcule: e?.effectifCalcule ?? l.quantiteActuelle,
        // Revue 2026-10-20 — fiches actives rattachées et part collective
        // (têtes anonymes, plafond d'un abattage de lot) : l'écran les lit ici
        // au lieu de recalculer.
        nominatifsActifs: e?.nominatifsActifs ?? 0,
        effectifCollectif: e?.effectifCollectif ?? l.quantiteActuelle,
        mouvementsEffectif: e?.mouvementsEffectif ?? 0,
      }
    })

    return NextResponse.json({ data: enriched })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/lots error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des lots', details: "Erreur interne du serveur" },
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
    const parsed = lotSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { especeAnimaleId, nom, dateArrivee, quantiteInitiale, provenance, prixAchatTotal, notes, parcelleGeoId } = parsed.data

    if (dateArrivee && apresDemain(dateArrivee)) {
      return NextResponse.json({ error: MESSAGE_ARRIVEE_LOT_FUTURE, champ: 'dateArrivee' }, { status: 422 })
    }

    // L'espèce doit exister ET être visible du compte (catalogue, communauté
    // ou fiche perso) : même règle que les animaux.
    if (!await especeAnimaleAccessible(session.user.id, especeAnimaleId)) {
      return NextResponse.json(
        { error: `Espèce animale "${especeAnimaleId}" introuvable`, champ: 'especeAnimaleId' },
        { status: 400 }
      )
    }
    // La parcelle aussi, comme au PATCH : le POST l'écrivait sans contrôle.
    if (parcelleGeoId && !await isOwnedParcelle(session.user.id, parcelleGeoId)) {
      return NextResponse.json({ error: 'Parcelle invalide', champ: 'parcelleGeoId' }, { status: 400 })
    }

    const lot = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      const created = await tx.lotAnimaux.create({
        data: {
          userId: session.user.id,
          especeAnimaleId,
          nom,
          dateArrivee: dateArrivee ?? new Date(),
          quantiteInitiale,
          quantiteActuelle: quantiteInitiale,
          provenance,
          prixAchatTotal,
          statut: 'actif',
          notes,
          parcelleGeoId: parcelleGeoId || null,
        },
        include: { especeAnimale: true },
      })
      // Ticket cms1v9ymn — un lot créé directement sur une parcelle n'avait
      // aucun MouvementCheptel d'entrée : le module pâturage affichait la
      // parcelle « Libre » faute de date d'entrée. On trace la mise en place
      // initiale (symétrique du mouvement créé par le PATCH au changement de
      // parcelle).
      if (created.parcelleGeoId) {
        await tx.mouvementCheptel.create({
          data: {
            userId: session.user.id,
            lotId: created.id,
            parcelleAvantId: null,
            parcelleApresId: created.parcelleGeoId,
            date: created.dateArrivee ?? new Date(),
            motif: MOTIF_MISE_EN_PLACE_LOT,
          },
        })
      }
      await createDepenseFromLotAnimaux(session.user.id, created, tx)
      return created
    })
    invalidateKpi(session.user.id)

    return NextResponse.json({ data: masquerReferentielsEmbarques(lot, session!.user.id) }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('POST /api/elevage/lots error:', error)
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
    const { id, nom, especeAnimaleId, dateArrivee, quantiteInitiale, quantiteActuelle, statut, dateReforme, provenance, prixAchatTotal, notes, parcelleGeoId, nExploitationDestination } = body

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })

    const existing = await prisma.lotAnimaux.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Lot non trouvé' }, { status: 404 })
    }
    let corrigeQuantiteInitiale = false

    // Les quantités sont relues pour la garde de clôture : des nombres, pas des
    // opérations Prisma (`increment`…).
    const updateData: Prisma.LotAnimauxUncheckedUpdateInput & {
      quantiteInitiale?: number
      quantiteActuelle?: number
    } = {}
    // Revue élevage 2026-07-21 — le PATCH n'appliquait qu'un sous-ensemble de
    // champs : nom / espèce / dateArrivée / quantité initiale / provenance /
    // prixAchatTotal étaient ignorés en silence (200 trompeur), et la dépense
    // d'achat auto n'était jamais resynchronisée. On applique tout + resync.
    if (nom !== undefined) updateData.nom = nom || null
    if (especeAnimaleId !== undefined && especeAnimaleId) {
      if (
        especeAnimaleId !== existing.especeAnimaleId &&
        (typeof especeAnimaleId !== 'string' || !await especeAnimaleAccessible(session.user.id, especeAnimaleId))
      ) {
        return NextResponse.json(
          { error: `Espèce animale "${especeAnimaleId}" introuvable`, champ: 'especeAnimaleId' },
          { status: 400 }
        )
      }
      // Un lot de brebis où vivent des chèvres : la composition ne les montrait plus.
      if (especeBaseId(especeAnimaleId) !== especeBaseId(existing.especeAnimaleId)) {
        const membres = await prisma.animal.findMany({
          where: { userId: session.user.id, lotId: existing.id, statut: 'actif' },
          select: { id: true, nom: true, identifiant: true, especeAnimaleId: true },
          orderBy: { id: 'asc' },
        })
        const autres = membres.filter((a) => especeBaseId(a.especeAnimaleId) !== especeBaseId(especeAnimaleId))
        if (autres.length > 0) {
          const noms = autres.slice(0, 5).map((a) => a.nom || a.identifiant || `n° ${a.id}`).join(', ')
          return NextResponse.json({
            error: `Ce lot compte ${autres.length} ${autres.length > 1 ? 'animaux' : 'animal'} d’une autre espèce que le profil choisi (${noms}${autres.length > 5 ? '…' : ''}). Retirez-${autres.length > 1 ? 'les' : 'le'} d’abord du lot, avec « Composer le lot ».`,
            champ: 'especeAnimaleId',
            code: 'LOT_AUTRE_ESPECE',
          }, { status: 409 })
        }
      }
      updateData.especeAnimaleId = especeAnimaleId
    }
    if (dateArrivee !== undefined) {
      if (!dateArrivee) {
        if (existing.dateArrivee) return NextResponse.json({ error: MESSAGE_ARRIVEE_VIDEE('ce lot'), champ: 'dateArrivee' }, { status: 422 })
        updateData.dateArrivee = null
      } else {
        const d = new Date(dateArrivee)
        if (!isPlausibleAnimalDate(d)) {
          return NextResponse.json({ error: `Date d'arrivée invalide (année attendue entre 1990 et ${new Date().getFullYear() + 1})` }, { status: 400 })
        }
        if (apresDemain(d) && jourChange(d, existing.dateArrivee)) {
          return NextResponse.json({ error: MESSAGE_ARRIVEE_LOT_FUTURE, champ: 'dateArrivee' }, { status: 422 })
        }
        // On ne compte pas un lot, on n'y note pas une mort, avant qu'il arrive.
        const dejaNote = !jourChange(d, existing.dateArrivee) ? null : await prisma.mouvementEffectifLot.findFirst({
          where: { userId: session.user.id, lotId: existing.id, annuleLe: null, date: { lt: new Date(jourCivilStocke(d)!) } }, orderBy: { date: 'asc' }, select: { date: true, nature: true },
        })
        if (dejaNote) {
          return NextResponse.json({ error: `« ${LIBELLES_NATURE[dejaNote.nature]} » est noté sur ce lot le ${jourAffiche(dejaNote.date)} : il était déjà arrivé. Choisissez une arrivée plus ancienne, ou annulez ce mouvement sur la fiche du lot.`, champ: 'dateArrivee' }, { status: 422 })
        }
        updateData.dateArrivee = d
      }
    }
    if (quantiteInitiale !== undefined) {
      const q = parseInt(quantiteInitiale)
      if (Number.isNaN(q) || q < 0) {
        return NextResponse.json({ error: 'Quantité initiale invalide' }, { status: 400 })
      }
      updateData.quantiteInitiale = q
      // Corriger la quantité à l'arrivée (30 saisi pour 50) doit déplacer le
      // compteur des têtes présentes du même écart : sinon l'effectif reconstitué,
      // borné par `quantiteActuelle`, reste à 30 et l'écran invente « 20 sorties
      // non détaillées ». Valeur provisoire pour la garde de clôture ; l'écart
      // est recalculé sous verrou dans la transaction.
      if (quantiteActuelle === undefined && q !== existing.quantiteInitiale) {
        corrigeQuantiteInitiale = true
        updateData.quantiteActuelle = Math.max(0, existing.quantiteActuelle + (q - existing.quantiteInitiale))
      }
    }
    if (quantiteActuelle !== undefined) {
      const q = parseInt(quantiteActuelle)
      if (Number.isNaN(q) || q < 0) {
        return NextResponse.json({ error: 'Quantité actuelle invalide' }, { status: 400 })
      }
      updateData.quantiteActuelle = q
    }
    const cloture = statut === 'termine' || statut === 'reforme'
    if (statut !== undefined) updateData.statut = statut
    if (dateReforme !== undefined) updateData.dateReforme = dateReforme ? new Date(dateReforme) : null
    if (provenance !== undefined) updateData.provenance = provenance || null
    // Signalement 2026-09-25 — n° de l'exploitation ou de l'établissement qui
    // reçoit les têtes à la sortie du lot (exigé par la déclaration de sortie).
    if (nExploitationDestination !== undefined) {
      updateData.nExploitationDestination =
        typeof nExploitationDestination === 'string' ? nExploitationDestination.trim() || null : null
    }
    if (prixAchatTotal !== undefined) {
      const p = prixAchatTotal === null || prixAchatTotal === '' ? null : Number(prixAchatTotal)
      if (p != null && (!Number.isFinite(p) || p < 0)) {
        return NextResponse.json({ error: "Prix d'achat total invalide" }, { status: 400 })
      }
      updateData.prixAchatTotal = p
    }
    if (notes !== undefined) updateData.notes = notes
    if (
      parcelleGeoId !== undefined && parcelleGeoId !== null && parcelleGeoId !== '' &&
      parcelleGeoId !== existing.parcelleGeoId &&
      !await isOwnedParcelle(session.user.id, parcelleGeoId)
    ) return NextResponse.json({ error: 'Parcelle invalide' }, { status: 400 })
    if (parcelleGeoId !== undefined) updateData.parcelleGeoId = parcelleGeoId || null

    const lot = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      await controlerVersionFiche(tx, 'lots_animaux', existing.id, lecture.version, 'Lot')
      // Relu sous verrou : un abattage, une naissance ou une collecte validés entre-temps comptent.
      const arrivee = updateData.dateArrivee instanceof Date ? updateData.dateArrivee : null
      const courant = cloture || corrigeQuantiteInitiale || arrivee
        ? (await verrouillerLots(tx, session.user.id, [existing.id]), await tx.lotAnimaux.findUniqueOrThrow({
            where: { id: existing.id },
            select: { quantiteInitiale: true, quantiteActuelle: true, statut: true, dateArrivee: true },
          }))
        : existing
      // Œufs, lait, miel, aliments et abattages déjà notés : le lot était arrivé.
      if (arrivee) await refuserEntreeApresProductions(tx, session.user.id, { lotId: existing.id }, courant, { dateArrivee: arrivee })
      // Douze têtes ramenées à six après huit pertes : le lot en aurait perdu plus qu'il n'en a reçu.
      const exigerSolde = updateData.quantiteInitiale !== undefined && updateData.quantiteInitiale !== existing.quantiteInitiale
        ? await surveillerSolde(tx, session.user.id, [existing.id], { champ: 'quantiteInitiale', compteurFourni: !corrigeQuantiteInitiale })
        : null
      if (corrigeQuantiteInitiale && updateData.quantiteInitiale !== undefined) {
        // Un abattage ou une naissance validés entre-temps ont déjà déplacé le
        // compteur : l'écart s'applique à sa valeur courante.
        updateData.quantiteActuelle = Math.max(
          0,
          courant.quantiteActuelle + (updateData.quantiteInitiale - courant.quantiteInitiale),
        )
      }
      // Ticket cms1vdxcj — clôturer un lot (terminé/réformé) sans avoir tracé la
      // sortie des animaux (vente, abattage, mortalité, transfert) laisse un
      // registre incohérent : les têtes « disparaissent » sans mouvement. On
      // refuse (409) tant que l'effectif reconstitué est > 0. `forcerCloture: true`
      // passe outre (lot dont les sorties ne seront jamais saisies), pour les têtes
      // que la personne a lues : `effectifConfirme`. Un accord donné pour douze en
      // sortait dix-sept, le lot ayant été corrigé entre-temps (fiche du 2027-01-02).
      const confirme: unknown = body.effectifConfirme
      if (cloture && statut !== courant.statut && (body.forcerCloture !== true || typeof confirme === 'number')) {
        const effectif = (await reconstituerEffectifsLots(session.user.id, [{
          id: existing.id,
          // Si le même PATCH remet les quantités à jour, on clôture sur ces
          // valeurs finales plutôt que sur l'état stocké.
          quantiteInitiale: updateData.quantiteInitiale ?? courant.quantiteInitiale,
          quantiteActuelle: updateData.quantiteActuelle ?? courant.quantiteActuelle,
        }], tx)).get(existing.id)
        const effectifRestant = effectif?.effectifCalcule ?? courant.quantiteActuelle, nominatifsActifs = effectif?.nominatifsActifs ?? 0
        // Un animal encore présent sous sa fiche a sa sortie à lui : l'accord ne l'emporte pas.
        if (effectifRestant > 0 && (body.forcerCloture !== true || confirme !== effectifRestant || nominatifsActifs > 0)) {
          throw new ErreurElevage(
            `Le lot compte encore ${effectifRestant} tête${effectifRestant > 1 ? 's' : ''} : enregistrez d'abord leurs sorties (vente, abattage, mortalité ou transfert) pour un registre cohérent.`,
            409, 'LOT_NON_SOLDE', { effectifRestant, nominatifsActifs },
          )
        }
      }
      const updated = await tx.lotAnimaux.update({
        where: { id: parseInt(id) },
        // Réformer, réactiver, clôturer : gestes de la liste, hors formulaire.
        data: avecVersionSiFiche(updateData, ['statut', 'dateReforme']),
        include: { especeAnimale: true },
      })
      await exigerSolde?.()
      if (updateData.parcelleGeoId !== undefined && updated.parcelleGeoId !== existing.parcelleGeoId) {
        await tx.mouvementCheptel.create({
          data: {
            userId: session.user.id, lotId: existing.id,
            parcelleAvantId: existing.parcelleGeoId, parcelleApresId: updated.parcelleGeoId,
            date: new Date(), motif: MOTIF_MODIFICATION_FICHE_LOT,
          },
        })
      }
      await createDepenseFromLotAnimaux(session.user.id, updated, tx)

      // Le prix du lot est la source comptable unique. Les prix individuels
      // restent des ventilations informatives et retrouvent leur miroir si le
      // prix total du lot est ensuite supprimé.
      if (updateData.prixAchatTotal !== undefined) {
        const inclus = Number(updated.prixAchatTotal || 0) > 0
        const animaux = await animauxSelonPrixDuLot(tx, session.user.id, updated, inclus)
        if (animaux.length > 0) {
          await tx.animal.updateMany({
            where: { id: { in: animaux.map((a) => a.id) }, userId: session.user.id },
            data: { prixAchatInclusDansLot: inclus },
          })
          for (const animal of animaux) {
            await createDepenseFromAchatAnimal(session.user.id, {
              id: animal.id,
              nom: animal.nom,
              identifiant: animal.identifiant,
              prixAchat: animal.prixAchat,
              dateArrivee: animal.dateArrivee,
              prixAchatInclusDansLot: inclus,
            }, tx)
          }
        }
      }
      return updated
    })
    invalidateKpi(session.user.id)

    return NextResponse.json({ data: masquerReferentielsEmbarques(lot, session!.user.id) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    console.error('PATCH /api/elevage/lots error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const lotIdNum = parseInt(id)
    const userId = session.user.id
    await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, userId)
      // Tout se relit sous le verrou du lot, qui fait attendre ce qu'on y rattacherait : la question, puis les
      // gardes. « Supprimer » répondait pour le lot sans prix resté affiché au téléphone et emportait les 164,25 €
      // d'achat que le bureau venait d'y saisir (fiche du 2027-01-02).
      await tx.$queryRaw`SELECT id FROM lots_animaux WHERE id = ${lotIdNum} AND user_id = ${userId} FOR UPDATE`
      const existing = await tx.lotAnimaux.findFirst({
        where: { id: lotIdNum, userId },
        include: {
          _count: {
            select: {
              animaux: true,
              // Annulé, un abattage n'est plus ni dans la liste ni au registre.
              abattages: { where: { annule: false } },
              productionsOeufs: true,
              productionsRuche: true,
              collectesLait: true,
              soins: true,
              consommations: true,
              naissances: true,
              statutsSanitairesStructures: true,
            },
          },
        },
      })
      if (!existing) throw new ErreurElevage('Lot non trouvé', 404)
      exigerVue(request, vueFicheElevage(existing), 'Ce lot')
      const refuser = (message: string, details?: object): never => { throw new ErreurElevage(message, 409, undefined, details) }

      // Empêcher la suppression si le lot a des dépendances actives.
      //
      // Signalement 2026-09-25 : un lot terminé dont les 12 animaux étaient tous
      // vendus ou abattus restait insupprimable (« lié à 12 animaux »), sans
      // piste pour s'en sortir. Les animaux SORTIS ne bloquent plus : ils gardent
      // leur fiche et leur historique, seul le rattachement au lot disparaît.
      // Les animaux présents, eux, se retirent d'abord du lot.
      //
      // 2026-10-23 (motif « suppressions », ouvert depuis le 2026-10-08) : la
      // garde des soins, naissances et consommations ne valait que pour un lot
      // qui avait eu des fiches nominatives. Un lot collectif (volailles, cas
      // courant) se supprimait en EFFAÇANT ses soins et consommations, en
      // détruisant en cascade ses mouvements de pâturage et statuts sanitaires,
      // et en détachant ses collectes de lait et productions de ruche : le
      // registre d'élevage perdait l'historique. Même règle que l'animal
      // (`compterTracesAnimal`) : un lot se supprime seulement s'il ne porte
      // AUCUNE saisie ; un lot réel qui s'arrête se clôture. Ne comptent pas les
      // mouvements que la fiche du lot écrit d'elle-même (création, correction
      // de parcelle : `MOTIFS_MOUVEMENTS_AUTOMATIQUES_LOT`).
      const deps = existing._count
      const [animauxPresents, mouvementsTous, mouvementsAuto, mouvementsEffectif] = await Promise.all([
        deps.animaux > 0
          ? tx.animal.count({ where: { userId, lotId: lotIdNum, statut: 'actif' } })
          : Promise.resolve(0),
        tx.mouvementCheptel.count({ where: { userId, lotId: lotIdNum } }),
        tx.mouvementCheptel.count({
          where: { userId, lotId: lotIdNum, motif: { in: MOTIFS_MOUVEMENTS_AUTOMATIQUES_LOT } },
        }),
        tx.mouvementEffectifLot.count({ where: { userId, lotId: lotIdNum, annuleLe: null } }),
      ])
      const animauxSortis = deps.animaux - animauxPresents
      const mouvements = Math.max(0, mouvementsTous - mouvementsAuto) + mouvementsEffectif
      if (animauxPresents > 0) {
        refuser(`Ce lot contient encore ${animauxPresents > 1 ? `${animauxPresents} animaux présents : retirez-les` : '1 animal présent : retirez-le'} du lot (« Ajouter / retirer des animaux ») ou clôturez le lot.`, { ...deps, animauxPresents })
      }
      const productions = deps.productionsOeufs + deps.productionsRuche + deps.collectesLait
      if (deps.abattages > 0 || productions > 0) {
        const compte = (n: number, mot: string) => (n > 0 ? [`${n} ${mot}${n > 1 ? 's' : ''}`] : [])
        refuser(`Ce lot porte ${[...compte(deps.abattages, 'abattage'), ...compte(productions, 'production')].join(' et ')} : il reste au registre. Clôturez-le plutôt que de le supprimer.`, deps)
      }
      const refusRegistre = messageRefusSuppressionLot({ ...deps, mouvements })
      if (refusRegistre) refuser(refusRegistre, { ...deps, mouvements })
      if (animauxSortis > 0 && Number(existing.prixAchatTotal || 0) > 0) {
        refuser("Ce lot porte un prix d'achat : son écriture reste en comptabilité. Clôturez le lot plutôt que de le supprimer.", deps)
      }

      const inclusAilleurs = Number(existing.prixAchatTotal || 0) > 0
        ? await animauxSortisInclusDansLot(tx, userId, lotIdNum) : []
      if (inclusAilleurs.length > 0) {
        refuser(`L’achat de ce lot compte encore ${inclusAilleurs.length > 1 ? `${inclusAilleurs.length} animaux qui en sont sortis` : 'un animal qui en est sorti'} : son écriture reste en comptabilité. Clôturez le lot plutôt que de le supprimer.`)
      }

      if (animauxSortis > 0) {
        const dateEffet = new Date()
        const sortis = await tx.animal.findMany({
          where: { userId, lotId: lotIdNum },
          select: { id: true },
        })
        await tx.animal.updateMany({
          where: { userId, lotId: lotIdNum },
          data: { lotId: null },
        })
        for (const animal of sortis) {
          await enregistrerChangementLot(tx, userId, animal.id, lotIdNum, null, dateEffet, 'Suppression du lot')
        }
      }
      // Soins et consommations : la garde ci-dessus refuse tout lot qui en
      // porte. Plus de suppression en masse ici (2026-10-23).
      // Bug R28 : supprimer l'écriture comptable auto de l'achat du lot.
      await deleteAutoEntry('achat_animal', existing.id, 'depense', userId, tx)
      await tx.lotAnimaux.delete({ where: { id: existing.id } })
    })
    invalidateKpi(userId)

    return NextResponse.json({ success: true, deleted: lotIdNum })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof FicheChangee) return error.reponse()
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, ...(error.details ? { details: error.details } : {}) }, { status: error.status })
    console.error('DELETE /api/elevage/lots error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
