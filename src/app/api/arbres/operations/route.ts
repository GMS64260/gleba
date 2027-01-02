import { filtreCiblesVivantes, filtreOperationsArbresVisibles } from "@/lib/verger/arbres-vivants"
import { invalidateKpi } from '@/lib/kpi/cache'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Opérations Arbres
 * GET /api/arbres/operations - Liste des opérations
 * POST /api/arbres/operations - Créer une opération
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { contexteOperationTraitement } from "@/lib/tracabilite/contexte-registre"
import { createDepenseFromOperationArbre } from "@/lib/auto-compta"
import { lireAnnee } from "@/lib/api/annee"
import { whereOperationsArbreAnnee } from "@/lib/verger/annee-operation"
import { resoudreOperateurExploitation } from "@/lib/tracabilite/operateur-exploitation"
import { lireDelaiEtNatureDeclares } from "@/lib/phyto/delai-avant-recolte"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { lireEffectifConcerne, lireRefCible, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { ErreurVerger } from "@/lib/verger/erreur"
import { lireTypeOperation } from "@/lib/verger/operation-label"
import { lireMesures, MESURES_OPERATION } from "@/lib/verger/mesures"
import { exigerCibleEnPlace, SELECT_ARBRE_RETIRABLE } from "@/lib/verger/lot-clos"
import { MESSAGE_REALISEE_FUTURE, apresDemain } from "@/lib/interventions/date-realisee"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

// Types d'opérations
export const TYPES_OPERATIONS = [
  { value: "taille", label: "Taille" },
  { value: "greffe", label: "Greffe" },
  { value: "traitement", label: "Traitement" },
  { value: "fertilisation", label: "Fertilisation" },
  { value: "autre", label: "Autre" },
]

// GET /api/arbres/operations?annee=AAAA|all (alias historique : ?year=AAAA)
// Sans paramètre d'année : toutes les années (Calendrier « à faire », registre
// phyto, bandeau premiers pas).
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const searchParams = request.nextUrl.searchParams

    // Filtres
    const arbreId = searchParams.get("arbreId")
    const lotArbresId = searchParams.get("lotArbresId")
    const type = searchParams.get("type")
    const fait = searchParams.get("fait")
    const parametreAnnee = searchParams.has("annee") ? "annee" : searchParams.has("year") ? "year" : null

    const where: Record<string, unknown> = { userId, AND: [filtreOperationsArbresVisibles(userId)] }

    if (arbreId) {
      where.arbreId = parseInt(arbreId)
    }
    if (lotArbresId) where.lotArbresId = parseInt(lotArbresId)

    if (type) {
      where.type = type
    }

    if (fait !== null && fait !== undefined) {
      where.fait = fait === "true"
      if (fait !== "true") (where.AND as unknown[]).push(filtreCiblesVivantes(userId))
    }

    if (parametreAnnee) {
      // QA 2026-10-19 — une opération appartient à l'année de sa date de
      // réalisation (faite) ou de sa date prévue (à faire), comme dans la
      // colonne Date de l'onglet et le calendrier mensuel. Règle unique :
      // src/lib/verger/annee-operation.ts. L'ancien filtre (date OU date
      // prévue dans l'année) rangeait une même opération sous deux années.
      const { annee, toutesAnnees } = lireAnnee(searchParams, parametreAnnee)
      if (!toutesAnnees) (where.AND as unknown[]).push(whereOperationsArbreAnnee(annee))
    }

    const operations = await prisma.operationArbre.findMany({
      where,
      include: {
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
            espece: true,
            variete: true,
            rang: true,
            place: true,
            parcelleGeo: { select: { nom: true } },
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
        // Quantités pesées pendant ce travail, et intervenant de la ligne.
        recoltes: { select: { id: true, quantite: true } },
        operateur: { select: { id: true, name: true } },
      },
      orderBy: [
        { fait: "asc" }, // Non faites en premier
        { datePrevue: "asc" },
        { date: "desc" },
      ],
    })

    return NextResponse.json(operations)
  } catch (err) {
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("GET /api/arbres/operations error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des opérations" },
      { status: 500 }
    )
  }
}

// POST /api/arbres/operations
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const body = await request.json()

    // Validation : un arbre suivi un par un, ou un lot d'arbres.
    const cible = lireRefCible(body)
    if (!cible) {
      return NextResponse.json(
        { error: "Choisissez l'arbre ou le lot d'arbres concerné", champ: "arbreId" },
        { status: 400 }
      )
    }

    // Type normalisé et validé une fois : toute la suite (contexte du registre,
    // délai avant récolte, écriture) lit cette valeur, jamais le corps brut.
    const typeLu = lireTypeOperation(body.type)
    if ("refus" in typeLu) {
      return NextResponse.json({ error: typeLu.refus, champ: typeLu.champ }, { status: 400 })
    }
    const type = typeLu.type

    // Revue cmvgeltj1 — l'opérateur désigné sort en Applicateur au registre
    // phyto : titulaire ou membre de l'exploitation seulement.
    const operateur = await resoudreOperateurExploitation(userId, body.operateurId)
    if ("refus" in operateur) {
      return NextResponse.json({ error: operateur.refus }, { status: 400 })
    }

    // Lot dar-cadre-legal-blocage : délai de l'étiquette et nature du produit
    // d'un traitement, lus par le contrôle du délai avant récolte.
    const delai = lireDelaiEtNatureDeclares(body)
    if ("refus" in delai) {
      return NextResponse.json({ error: delai.refus, champ: delai.champ }, { status: 400 })
    }

    const lectureCout = lireCoutOperation(body.cout)
    if ("refus" in lectureCout) {
      return NextResponse.json({ error: lectureCout.refus, champ: lectureCout.champ }, { status: 400 })
    }

    const mesures = lireMesures(body, MESURES_OPERATION)
    const fait = body.fait !== undefined ? Boolean(body.fait) : true
    const datePrevue = body.datePrevue ? new Date(body.datePrevue) : null
    if (datePrevue && Number.isNaN(datePrevue.getTime())) {
      return NextResponse.json({ error: "Date prévue invalide" }, { status: 400 })
    }
    if (!fait && !datePrevue) {
      return NextResponse.json(
        { error: "La date prévue est requise pour une opération à faire" },
        { status: 400 }
      )
    }
    const date = !fait && datePrevue
      ? datePrevue
      : body.date
        ? new Date(body.date)
        : new Date()
    if (Number.isNaN(date.getTime())) {
      return NextResponse.json({ error: "Date de réalisation invalide" }, { status: 400 })
    }
    // Réalisée, elle porte une dépense et, pour un traitement, une ligne du registre.
    if (fait && apresDemain(date)) {
      return NextResponse.json({ error: MESSAGE_REALISEE_FUTURE, champ: "date" }, { status: 400 })
    }

    const operation = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, userId)
    // L'arbre, ou le lot, du compte. Lu SOUS le verrou que prennent aussi la
    // baisse d'effectif et la suppression d'un lot : l'opération ne porte jamais
    // plus d'arbres que le lot n'en a.
    const lot = cible.lotArbresId != null
      ? await tx.lotArbres.findFirst({ where: { id: cible.lotArbresId, userId }, select: { nom: true, closLe: true, effectif: true } })
      : null
    const arbre = cible.arbreId != null
      ? await tx.arbre.findFirst({ where: { id: cible.arbreId, userId }, select: SELECT_ARBRE_RETIRABLE })
      : null
    if (!arbre && !lot) throw new ErreurVerger(cible.lotArbresId != null ? "Lot d'arbres introuvable" : "Arbre non trouvé", 404)
    exigerCibleEnPlace({ arbre, lotArbres: lot }, date, !fait)
    const effectifSaisi = lot ? lireEffectifConcerne(body.effectifConcerne, lot.effectif) : null
    // Prévue sur tout le lot : l'effectif se fixe à la réalisation, pas à la planification.
    const effectifConcerne = !fait && effectifSaisi === lot?.effectif ? null : effectifSaisi
    // Traitement réalisé : contexte du registre figé à la saisie (CR-PHY-03).
    const contexte = await contexteOperationTraitement(tx, userId, { type, fait, ...cible, effectifConcerne, date })
    const operation = await tx.operationArbre.create({
      data: {
        userId,
        ...cible,
        effectifConcerne,
        date,
        type,
        description: body.description || null,
        produit: body.produit || null,
        dar: type === "traitement" ? delai.dar ?? null : null,
        natureProduit: type === "traitement" ? delai.natureProduit ?? null : null,
        quantite: mesures.quantite ?? null,
        unite: body.unite || null,
        cout: lectureCout.cout ?? null,
        datePrevue,
        fait,
        notes: body.notes || null,
        dureeMinutes: mesures.dureeMinutes ?? null,
        nbPersonnes: mesures.nbPersonnes ?? undefined,
        recurrence: body.recurrence || null,
        saisonRecommandee: body.saisonRecommandee || null,
        // DEV3 #6 — opérateur, temps, météo, matériel
        operateurId: operateur.operateurId,
        tempsHeures: mesures.tempsHeures ?? null,
        temperatureC: mesures.temperatureC ?? null,
        ventKmh: mesures.ventKmh ?? null,
        hygrometriePct: mesures.hygrometriePct ?? null,
        pluie24h: body.pluie24h != null ? Boolean(body.pluie24h) : null,
        pluie24hMm: mesures.pluie24hMm ?? null,
        materiel: Array.isArray(body.materiel) ? body.materiel : [],
        ...(contexte ?? {}),
      },
      include: {
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
    })

      await createDepenseFromOperationArbre(userId, operation, tx)
      return operation
    })

    invalidateKpi(session!.user.id)
    return NextResponse.json(operation, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres/operations error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la création de l'opération" },
      { status: 500 }
    )
  }
}
