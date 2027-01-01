/**
 * API Etape individuelle d'une campagne
 * PUT - Marquer fait, modifier
 * DELETE - Supprimer
 */

import { jourCivilStocke } from "@/lib/jour-civil"
import { recalerReprise } from "@/lib/verger/chronologie-reprise"
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { createDepenseFromCampagnePlantation } from "@/lib/auto-compta"
import { invalidateKpi } from "@/lib/kpi/cache"
import { verrouillerReglements } from "@/lib/comptabilite/verrou-reglements"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { controlerDatePlantation, exigerAutreEtapePlantation, resoudrePlantationEtape } from "@/lib/verger/plantation-etape"
import { ErreurVerger } from "@/lib/verger/erreur"
import { MESSAGE_COUT_NEGATIF, lireCoutOperation } from "@/lib/verger/cout-operation"
import { MESURES_OPERATION, lireMesures } from "@/lib/verger/mesures"
import { accorderFichesALaPlantation } from "@/lib/verger/inventaire-campagne"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string; etapeId: string }>
}

/** Nombres d'une étape, lus comme ceux d'une opération : zéro reste zéro, la virgule se lit, le négatif se refuse. */
const MESURES_ETAPE = { quantite: MESURES_OPERATION.quantite, dureeMinutes: MESURES_OPERATION.dureeMinutes, nbPersonnes: MESURES_OPERATION.nbPersonnes }
const COUT_ETAPE_NEGATIF = "Le coût d’une étape ne peut pas être négatif. Saisissez 0 ou un montant positif."

export async function PUT(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { id, etapeId } = await params
  const campagneId = parseInt(id, 10)
  const eId = parseInt(etapeId, 10)
  if (isNaN(campagneId) || isNaN(eId)) {
    return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  }

  const existing = await prisma.etapeCampagne.findFirst({
    where: { id: eId, campagneId, userId: session!.user.id },
  })
  if (!existing) {
    return NextResponse.json({ error: "Étape non trouvée" }, { status: 404 })
  }

  const body = await request.json()
  const userId = session!.user.id
  try {
    const { etape, miroirRegenere } = await prisma.$transaction(async (tx) => {
      // COM-05 : même ordre que les règlements et le PUT campagne. Relire
      // après verrouillage : la première lecture ne prouve que l'existence.
      await verrouillerReglements(tx, userId)
      await tx.$queryRaw`SELECT id FROM campagnes_plantation WHERE id = ${campagneId} AND user_id = ${userId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM etapes_campagne WHERE id = ${eId} AND campagne_id = ${campagneId} AND user_id = ${userId} FOR UPDATE`
      const courante = await tx.etapeCampagne.findFirst({ where: { id: eId, campagneId, userId } })
      const campagne = await tx.campagnePlantation.findFirst({
        where: { id: campagneId, userId },
        select: { statut: true, datePlantationReelle: true, nombrePlants: true },
      })
      if (!courante || !campagne) return { etape: null, miroirRegenere: false }
      if (body.type !== undefined && body.type !== "plantation") await exigerAutreEtapePlantation(tx, courante)
      const dateRealisation = body.dateRealisation !== undefined ? (body.dateRealisation ? new Date(body.dateRealisation) : null) : undefined
      // Une date vidée seule sur une plantation réalisée ne dit pas quoi faire :
      // elle était lue comme « réalisée » et l'ancienne date restait, sans message.
      if ((body.type ?? courante.type) === "plantation" && courante.fait && body.fait === undefined && dateRealisation === null) {
        throw new ErreurVerger("Une plantation réalisée garde une date : décochez l’étape pour la rouvrir, ou indiquez un autre jour.", 400, "dateRealisation")
      }
      const plantation = resoudrePlantationEtape(courante, campagne, {
        type: body.type,
        fait: body.fait,
        dateRealisation,
      })
      // La date RETENUE, après fusion avec celle déjà enregistrée : une date
      // future saisie seule, puis validée sans la répéter, déplaçait la dépense
      // sur un autre exercice. Rouvrir l'étape (date vidée) reste permis.
      if ((body.type ?? courante.type) === "plantation") controlerDatePlantation(plantation.dateRealisation)
      // Un ancien montant fautif renvoyé tel quel reste corrigeable sur le reste.
      const coutInchange = body.cout !== undefined && body.cout !== null && body.cout !== "" && Number(body.cout) === courante.cout
      const lectureCout = coutInchange ? { cout: undefined } : lireCoutOperation(body.cout)
      if ("refus" in lectureCout) throw new ErreurVerger(lectureCout.refus === MESSAGE_COUT_NEGATIF ? COUT_ETAPE_NEGATIF : lectureCout.refus, 400, "cout")
      const mesures = lireMesures(body, MESURES_ETAPE, courante)
      // Les fiches créées depuis la campagne portent leur propre date : rien
      // ne bouge sans réponse, et jamais après une de leurs récoltes.
      if (plantation.campagne) await accorderFichesALaPlantation(tx, userId, campagneId, plantation.campagne.datePlantationReelle, body.fichesLiees, campagne.datePlantationReelle)
      const etape = await tx.etapeCampagne.update({
        where: { id: eId, campagneId, userId },
        data: {
          type: body.type !== undefined ? body.type : undefined,
          ordre: body.ordre !== undefined ? body.ordre : undefined,
          description: body.description !== undefined ? (body.description || null) : undefined,
          datePrevue: body.datePrevue !== undefined ? (body.datePrevue ? new Date(body.datePrevue) : null) : undefined,
          dateRealisation: plantation.dateRealisation,
          fait: body.fait !== undefined ? body.fait : undefined,
          cout: lectureCout.cout,
          dureeMinutes: mesures.dureeMinutes,
          nbPersonnes: mesures.nbPersonnes,
          produit: body.produit !== undefined ? (body.produit || null) : undefined,
          quantite: mesures.quantite,
          unite: body.unite !== undefined ? (body.unite || null) : undefined,
          notes: body.notes !== undefined ? (body.notes || null) : undefined,
        },
      })

      if (!plantation.campagne) return { etape, miroirRegenere: false }
      // La reprise suit la plantation : rouverte, la campagne n'affiche plus
      // un taux de reprise (elle gardait « 100 % » alors que la fiche la disait
      // non réalisée, équipe debug, D289) ; recochée, elle retrouve le résumé
      // de ses observations, qui restent à l'historique.
      // Depuis cette plantation seulement : une observation antérieure à une
      // plantation refaite ne dit rien de sa reprise. La comparaison se fait au
      // JOUR civil : la plantation recochée porte l'heure du clic, et
      // l'observation saisie plus tôt le même jour était écartée, laissant le
      // taux de reprise vide (D359). La requête prend un jour de marge, le
      // filtre tranche au jour.
      // Les taux sont recalculés sur le nombre de plants en place : corrigé
      // pendant que ces relevés étaient hors champ, il laissait un ancien taux
      // revenir tel quel (revue du 2026-12-31). Sans plancher : seule la date bouge.
      const reprise = plantation.campagne.datePlantationReelle === null || jourCivilStocke(plantation.campagne.datePlantationReelle) === null
        ? { tauxReprise: null, dateDernObservation: null }
        : await recalerReprise(tx, userId, campagneId, campagne.nombrePlants, plantation.campagne.datePlantationReelle, { plancher: false })
      const source = await tx.campagnePlantation.update({
        where: { id: campagneId, userId },
        data: { ...plantation.campagne, ...reprise },
      })
      // COM-05 : la dépense miroir du coût de la campagne est datée par la
      // plantation réelle, sinon prévue, sinon la création. Sans cette
      // régénération, le FEC et les indicateurs gardaient l'ancienne date,
      // parfois sur un autre exercice. Règle de TVA inchangée.
      await createDepenseFromCampagnePlantation(userId, {
        id: source.id,
        nom: source.nom,
        coutReel: source.coutReel,
        datePlantationReelle: source.datePlantationReelle,
        datePlantationPrevue: source.datePlantationPrevue,
        createdAt: source.createdAt,
      }, tx)
      return { etape, miroirRegenere: true }
    }, { isolationLevel: "ReadCommitted" })
    if (!etape) return NextResponse.json({ error: "Étape non trouvée" }, { status: 404 })
    if (miroirRegenere) invalidateKpi(userId)
    return NextResponse.json(etape)
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { id, etapeId } = await params
  const campagneId = parseInt(id, 10)
  const eId = parseInt(etapeId, 10)
  if (isNaN(campagneId) || isNaN(eId)) {
    return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  }

  const existing = await prisma.etapeCampagne.findFirst({
    where: { id: eId, campagneId, userId: session!.user.id },
  })
  if (!existing) {
    return NextResponse.json({ error: "Étape non trouvée" }, { status: 404 })
  }

  const userId = session!.user.id
  try {
    await prisma.$transaction(async (tx) => {
      // Même verrou que le PUT : deux suppressions simultanées ne retirent pas
      // les deux dernières étapes de plantation.
      await tx.$queryRaw`SELECT id FROM campagnes_plantation WHERE id = ${campagneId} AND user_id = ${userId} FOR UPDATE`
      await exigerAutreEtapePlantation(tx, existing)
      await tx.etapeCampagne.deleteMany({ where: { id: eId, campagneId, userId } })
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}
