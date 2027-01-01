import { accepteChampsFruitiers, champsFruitiers } from "@/lib/verger/champs-fruitiers"
import { invalidateKpi } from '@/lib/kpi/cache'
import { verifierReferencesCampagne, masquerReferencesCampagnes } from "@/lib/verger/references-campagne"
import { ErreurVerger } from "@/lib/verger/erreur"
import { recalerReprise } from "@/lib/verger/chronologie-reprise"
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueCampagne } from "@/lib/api/etat-vu"
import { SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { accorderFichesALaPlantation, corrigerPlantsDesRangs } from "@/lib/verger/inventaire-campagne"
import { lireJour } from "@/lib/verger/dates-verger"
import { controlerDatePlantation } from "@/lib/verger/plantation-etape"
import { jourCivilStocke } from "@/lib/jour-civil"
import { plantsCorriges } from "@/lib/verger/lignes-campagne"
import { lireNombresCampagne, valeursSuivantLesPlants } from "@/lib/verger/saisie-campagne"
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Campagne individuelle
 * GET - Détail (avec etapes et observations)
 * PUT - Mise à jour
 * DELETE - Suppression
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { createDepenseFromCampagnePlantation, deleteAutoEntry } from "@/lib/auto-compta"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

// GET /api/arbres/campagnes/[id]
export async function GET(_request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const campagneId = parseInt(id, 10)
    if (isNaN(campagneId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const campagne = await prisma.campagnePlantation.findFirst({
      where: { id: campagneId, userId: session!.user.id },
      include: {
        parcelleGeo: { select: { id: true, nom: true, surface: true } },
        zoneVerger: { select: { id: true, nom: true } },
        espece: { select: { id: true, nom: true, nomLatin: true } },
        // QA cmsqn6gds — porte-greffe saisi dans l'assistant mais jamais restitué.
        porteGreffe: { select: { id: true, nom: true, vigueur: true } },
        productionBois: { include: { arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } },
        etapes: { orderBy: [{ ordre: "asc" }, { datePrevue: "asc" }] },
        observations: { orderBy: { date: "desc" } },
        lignes: { include: { porteGreffeRef: { select: { nom: true } } }, orderBy: [{ ordre: "asc" }, { id: "asc" }] },
      },
    })

    if (!campagne) {
      return NextResponse.json({ error: "Campagne non trouvée" }, { status: 404 })
    }

    return NextResponse.json((await masquerReferencesCampagnes(prisma, session!.user.id, [campagne]))[0])
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("GET /api/arbres/campagnes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération" },
      { status: 500 }
    )
  }
}

// PUT /api/arbres/campagnes/[id]
export async function PUT(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const campagneId = parseInt(id, 10)
    if (isNaN(campagneId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const existing = await prisma.campagnePlantation.findFirst({
      where: { id: campagneId, userId: session!.user.id },
    })
    if (!existing) {
      return NextResponse.json({ error: "Campagne non trouvée" }, { status: 404 })
    }

    const body = await request.json()
    // Date réelle corrigée ici plutôt que par l'étape : même contrôle, et l'étape,
    // les fiches liées, la reprise et la dépense suivent (revue du 2026-12-31).
    // Renvoyée au même jour, elle ne change rien.
    const dateReelle = lireJour(body.datePlantationReelle, "datePlantationReelle")
    if (dateReelle !== undefined && jourCivilStocke(dateReelle) !== jourCivilStocke(existing.datePlantationReelle)) controlerDatePlantation(dateReelle, new Date(), "datePlantationReelle")
    const lus = lireNombresCampagne(body, existing)
    const rangs = lus.nombrePlants === undefined && body.lignes === undefined ? []
      : await prisma.ligneCampagne.findMany({ where: { userId: session!.user.id, campagneId }, select: { id: true, nombrePlants: true } })
    const plants = plantsCorriges(rangs, body, lus.nombrePlants, existing.nombrePlants)
    lus.nombrePlants = plants.total
    const nombres = { ...lus, ...valeursSuivantLesPlants(existing, lus) }

    await verifierReferencesCampagne(prisma, session!.user.id, body)

    // Une campagne qui quitte le verger perd ses champs fruitiers, même non renvoyés.
    const formation = body.typeFormation !== undefined ? body.typeFormation : existing.typeFormation
    const quitteLeVerger = body.typeFormation !== undefined && !accepteChampsFruitiers(formation)
    const fruitiers = champsFruitiers(formation, body)

    const campagne = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Plants et plantation se jugent sur la campagne relue sous le verrou : un
      // autre poste a pu rouvrir l'étape depuis la première lecture, et la date
      // encore affichée ici répondait alors 200 sans rien écrire.
      let relue: { datePlantationReelle: Date | null; nombrePlants: number | null; statut: string } | null = null
      if (plants.voulus.size || nombres.nombrePlants !== undefined || dateReelle !== undefined) {
        await tx.$queryRaw`SELECT id FROM campagnes_plantation WHERE id = ${campagneId} AND user_id = ${session!.user.id} FOR UPDATE`
        relue = await tx.campagnePlantation.findFirst({ where: { id: campagneId, userId: session!.user.id }, select: { datePlantationReelle: true, nombrePlants: true, statut: true } })
      }
      const enPlace = relue ?? existing
      const plantsChanges = nombres.nombrePlants !== undefined && nombres.nombrePlants !== enPlace.nombrePlants
      const changeDeJour = dateReelle !== undefined && jourCivilStocke(dateReelle) !== jourCivilStocke(enPlace.datePlantationReelle)
      if (changeDeJour) controlerDatePlantation(dateReelle, new Date(), "datePlantationReelle")
      if (plants.voulus.size) await corrigerPlantsDesRangs(tx, session!.user.id, campagneId, plants.voulus)
      let reprise = {}
      // Le statut suit la plantation comme par l'étape, sauf s'il est donné.
      let statutSuivi: string | undefined
      if (plantsChanges || changeDeJour) {
        if (changeDeJour) {
          await accorderFichesALaPlantation(tx, session!.user.id, campagneId, dateReelle, body.fichesLiees, enPlace.datePlantationReelle)
          if (dateReelle) { if (["planifiee", "prep_sol"].includes(enPlace.statut)) statutSuivi = "plantation" }
          else if (!["terminee", "echec"].includes(enPlace.statut)) statutSuivi = "planifiee"
          // L'étape de plantation suit : celle qui portait la date de la campagne, sinon la première.
          const etapes = await tx.etapeCampagne.findMany({ where: { campagneId, userId: session!.user.id, type: "plantation" }, select: { id: true, dateRealisation: true }, orderBy: [{ ordre: "asc" }, { id: "asc" }] })
          const ancienne = enPlace.datePlantationReelle?.getTime()
          const liee = etapes.find((e) => ancienne !== undefined && e.dateRealisation?.getTime() === ancienne) ?? (dateReelle ? etapes[0] : undefined)
          if (liee) await tx.etapeCampagne.update({ where: { id: liee.id, userId: session!.user.id }, data: dateReelle ? { fait: true, dateRealisation: dateReelle } : { fait: false, dateRealisation: null } })
        }
        reprise = await recalerReprise(
          tx, session!.user.id, campagneId,
          nombres.nombrePlants !== undefined ? nombres.nombrePlants : enPlace.nombrePlants,
          changeDeJour ? dateReelle ?? null : enPlace.datePlantationReelle ?? null,
          { plancher: plantsChanges },
        )
      }
      const campagne = await tx.campagnePlantation.update({
      where: { id: campagneId },
      data: {
        ...reprise,
        nom: body.nom !== undefined ? body.nom : undefined,
        typeFormation: body.typeFormation !== undefined ? body.typeFormation : undefined,
        nature: body.nature !== undefined ? body.nature : undefined,
        cause: body.cause !== undefined ? (body.cause || null) : undefined,
        peuplementPrecedent: body.peuplementPrecedent !== undefined ? (body.peuplementPrecedent || null) : undefined,
        essencePrecedente: body.essencePrecedente !== undefined ? (body.essencePrecedente || null) : undefined,
        ageAvantCoupe: nombres.ageAvantCoupe,
        surfacePrecedenteHa: nombres.surfacePrecedenteHa,
        productionBoisId: body.productionBoisId !== undefined ? (body.productionBoisId ? parseInt(body.productionBoisId) : null) : undefined,
        parcelleGeoId: body.parcelleGeoId !== undefined ? (body.parcelleGeoId || null) : undefined,
        zoneVergerId: body.zoneVergerId !== undefined ? (body.zoneVergerId ? parseInt(body.zoneVergerId) : null) : undefined,
        surfaceHa: nombres.surfaceHa,
        especeId: body.especeId !== undefined ? (body.especeId || null) : undefined,
        essenceLibre: body.essenceLibre !== undefined ? (body.essenceLibre || null) : undefined,
        varieteOuProvenance: body.varieteOuProvenance !== undefined ? (body.varieteOuProvenance || null) : undefined,
        porteGreffeId: body.porteGreffeId !== undefined || quitteLeVerger ? fruitiers.porteGreffeId : undefined,
        typePlant: body.typePlant !== undefined || quitteLeVerger ? fruitiers.typePlant : undefined,
        conduite: body.conduite !== undefined || quitteLeVerger ? fruitiers.conduite : undefined,
        labelProvenance: body.labelProvenance !== undefined ? (body.labelProvenance || null) : undefined,
        nombrePlants: nombres.nombrePlants,
        densitePlantsParHa: nombres.densitePlantsParHa,
        ecartementRang: nombres.ecartementRang,
        ecartementPlant: nombres.ecartementPlant,
        pepiniere: body.pepiniere !== undefined ? (body.pepiniere || null) : undefined,
        prixUnitaire: nombres.prixUnitaire,
        budgetPrevu: nombres.budgetPrevu,
        coutReel: nombres.coutReel,
        aidesObtenues: body.aidesObtenues !== undefined ? (body.aidesObtenues || null) : undefined,
        montantAides: nombres.montantAides,
        statut: body.statut !== undefined ? body.statut : statutSuivi,
        datePlantationPrevue: body.datePlantationPrevue !== undefined ? (body.datePlantationPrevue ? new Date(body.datePlantationPrevue) : null) : undefined,
        datePlantationReelle: changeDeJour ? dateReelle : undefined,
        protectionType: body.protectionType !== undefined ? (body.protectionType || null) : undefined,
        objectifs: body.objectifs !== undefined ? (body.objectifs || null) : undefined,
        notes: body.notes !== undefined ? (body.notes || null) : undefined,
      },
      include: {
        parcelleGeo: { select: { id: true, nom: true } },
        zoneVerger: { select: { id: true, nom: true } },
        espece: { select: { id: true, nom: true, nomLatin: true } },
        // QA cmsqn6gds — porte-greffe saisi dans l'assistant mais jamais restitué.
        porteGreffe: { select: { id: true, nom: true, vigueur: true } },
        etapes: { orderBy: { ordre: "asc" } },
        observations: { orderBy: { date: "desc" } },
      },
    })

      await createDepenseFromCampagnePlantation(session!.user.id, {
        id: campagne.id,
        nom: campagne.nom,
        coutReel: campagne.coutReel,
        datePlantationReelle: campagne.datePlantationReelle,
        datePlantationPrevue: campagne.datePlantationPrevue,
      }, tx)
      return campagne
    })

    invalidateKpi(session!.user.id)
    return NextResponse.json((await masquerReferencesCampagnes(prisma, session!.user.id, [campagne]))[0])
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("PUT /api/arbres/campagnes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour" },
      { status: 500 }
    )
  }
}

// DELETE /api/arbres/campagnes/[id]
export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const campagneId = parseInt(id, 10)
    if (isNaN(campagneId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const existing = await prisma.campagnePlantation.findFirst({
      where: { id: campagneId, userId: session!.user.id },
    })
    if (!existing) {
      return NextResponse.json({ error: "Campagne non trouvée" }, { status: 404 })
    }

    await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // La question annonce les étapes et observations perdues : elles se
      // recomptent sous le verrou, une observation ajoutée depuis n'est pas emportée.
      const courante = await tx.campagnePlantation.findFirst({
        where: { id: campagneId, userId: session!.user.id },
        select: { updatedAt: true, _count: { select: { etapes: true, observations: true } } },
      })
      if (!courante) throw new ErreurVerger("Campagne non trouvée", 404)
      if (etatVuPerime(request, vueCampagne(courante))) throw new ErreurVerger(messageFicheChangee('Cette campagne'), 409, undefined, CODE_FICHE_CHANGEE)
      await deleteAutoEntry('campagne_plantation', campagneId, 'depense', session!.user.id, tx)
      await tx.campagnePlantation.delete({ where: { id: campagneId, userId: session!.user.id } })
    })

    invalidateKpi(session!.user.id)
    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("DELETE /api/arbres/campagnes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la suppression" },
      { status: 500 }
    )
  }
}
