/**
 * API Observations d'une campagne (suivi taux de reprise)
 * GET - Liste
 * POST - Ajouter une observation (et MAJ tauxReprise sur la campagne)
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { lireNombreObservation, NombreObservationInvalide } from "@/lib/verger/nombre-observation"
import { enregistrerObservationReprise } from "@/lib/verger/chronologie-reprise"
import { ErreurVerger } from "@/lib/verger/erreur"
import { lireJourFait } from "@/lib/verger/dates-verger"
import { jourLocalISO } from "@/lib/jour-civil"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

export async function GET(_request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { id } = await params
  const campagneId = parseInt(id, 10)
  if (isNaN(campagneId)) {
    return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  }

  const campagne = await prisma.campagnePlantation.findFirst({
    where: { id: campagneId, userId: session!.user.id },
    select: { id: true },
  })
  if (!campagne) {
    return NextResponse.json({ error: "Campagne non trouvée" }, { status: 404 })
  }

  const observations = await prisma.observationCampagne.findMany({
    where: { campagneId, userId: session!.user.id },
    orderBy: { date: "desc" },
  })
  return NextResponse.json(observations)
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { id } = await params
  const campagneId = parseInt(id, 10)
  if (isNaN(campagneId)) {
    return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  }

  const campagne = await prisma.campagnePlantation.findFirst({
    where: { id: campagneId, userId: session!.user.id },
    select: { id: true, nombrePlants: true, statut: true, datePlantationReelle: true },
  })
  if (!campagne) {
    return NextResponse.json({ error: "Campagne non trouvée" }, { status: 404 })
  }

  // Ticket cmsog61e5 — une observation de reprise n'a pas de sens avant la
  // plantation (obs saisie le 11/08 sur une campagne planifiée au 20/11) :
  // datePlantationReelle est renseignée en cochant l'étape Plantation.
  if (!campagne.datePlantationReelle) {
    return NextResponse.json(
      { error: "La plantation n'a pas encore été réalisée : enregistrez d'abord l'étape Plantation" },
      { status: 400 }
    )
  }

  const body = await request.json()
  // Un comptage fait vendredi et saisi lundi porte vendredi ; jamais avant la plantation, ni dans l'avenir.
  let date: Date
  try {
    date = lireJourFait(body.date || jourLocalISO(new Date()), "date", { date: campagne.datePlantationReelle, refus: (jour) => `La plantation est du ${jour} : le contrôle vient après.` })
  } catch (error) {
    if (error instanceof ErreurVerger) return NextResponse.json({ error: error.message, champ: error.champ }, { status: error.status })
    throw error
  }

  // Valider toutes les saisies avant d'enregistrer ; zéro est une valeur présente.
  let tauxReprise: number | null
  let nbVivants: number | null
  let nbMorts: number | null
  let nbManquants: number | null
  let hauteurMoyenneCm: number | null
  try {
    tauxReprise = lireNombreObservation(body.tauxReprise, "tauxReprise")
    nbVivants = lireNombreObservation(body.nbVivants, "nbVivants")
    nbMorts = lireNombreObservation(body.nbMorts, "nbMorts")
    nbManquants = lireNombreObservation(body.nbManquants, "nbManquants")
    hauteurMoyenneCm = lireNombreObservation(body.hauteurMoyenneCm, "hauteurMoyenneCm")
  } catch (error) {
    if (error instanceof NombreObservationInvalide) {
      return NextResponse.json({ error: error.message, champ: error.champ }, { status: 400 })
    }
    throw error
  }

  const plants = campagne.nombrePlants
  const compte = (nbVivants ?? 0) + (nbMorts ?? 0) + (nbManquants ?? 0)
  // Zéro plant est un effectif, pas un effectif inconnu : 30 morts sur une
  // campagne de 0 plant donnaient 0 % et divisaient la moyenne du verger
  // (fiche du 2026-12-27). Seul un effectif vide laisse compter librement.
  if (plants === 0 && compte > 0) {
    return NextResponse.json(
      { error: "Cette campagne compte 0 plant : corrigez d’abord son nombre de plants, puis saisissez le comptage.", champ: nbVivants ? "nbVivants" : nbMorts ? "nbMorts" : "nbManquants" },
      { status: 400 },
    )
  }
  // D44 (2026-11-24) : 50 vivants sur 40 plants passaient et donnaient 125 % de
  // reprise, recopiés sur la campagne et dans la moyenne du verger.
  if (nbVivants !== null && plants !== null && nbVivants > plants) {
    return NextResponse.json(
      {
        error: `Plus de plants vivants (${nbVivants}) que de plants plantés (${campagne.nombrePlants}) : corrigez le nombre de plants de la campagne ou le comptage.`,
        champ: "nbVivants",
      },
      { status: 400 },
    )
  }
  // Le comptage entier ne dépasse pas la plantation : 4 vivants et 1 mort sur
  // 4 plants donnaient 100 % de reprise (équipe debug, D126). Un regarnissage
  // est une campagne distincte, il n'est pas borné par celle-ci.
  if (plants !== null && compte > plants) {
    return NextResponse.json(
      {
        error: `Le comptage (${nbVivants ?? 0} vivants, ${nbMorts ?? 0} morts, ${nbManquants ?? 0} manquants, soit ${compte}) dépasse les ${campagne.nombrePlants} plants de la campagne.`,
        champ: "nbMorts",
      },
      { status: 400 },
    )
  }

  // Calcul du taux de reprise si possible
  if (tauxReprise === null && nbVivants !== null) {
    // Audit #12 : le dénominateur du taux de reprise est le nombre de plants
    // PLANTÉS de la campagne (source de vérité). L'ancienne branche
    // vivants/(vivants+morts+manquants) surestimait le taux dès que des plants
    // disparus n'étaient pas comptés. On ne retombe sur la somme observée que
    // si la campagne n'a pas de nombre de plants renseigné.
    if (plants !== null) {
      if (plants > 0) tauxReprise = Math.round((nbVivants / plants) * 1000) / 10
    } else {
      const total = nbVivants + (nbMorts || 0) + (nbManquants || 0)
      if (total > 0) {
        tauxReprise = Math.round((nbVivants / total) * 1000) / 10
      }
    }
  }

  try {
    const observation = await enregistrerObservationReprise(prisma, {
      userId: session!.user.id,
      campagneId,
      date,
      nbVivants,
      nbMorts,
      nbManquants,
      tauxReprise,
      hauteurMoyenneCm,
      vigueur: body.vigueur || null,
      problemes: body.problemes || null,
      notes: body.notes || null,
    })
    return NextResponse.json(observation, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurVerger) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
