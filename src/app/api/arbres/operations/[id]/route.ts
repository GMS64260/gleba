import { invalidateKpi } from '@/lib/kpi/cache'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Opération Arbre individuelle
 * GET - Détail d'une opération
 * PUT - Mise à jour
 * DELETE - Suppression
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { contexteEstFige, contexteOperationTraitement } from "@/lib/tracabilite/contexte-registre"
import { lireDelaiEtNatureDeclares } from "@/lib/phyto/delai-avant-recolte"
import { MESSAGE_COUT_NEGATIF, lireCoutOperation } from "@/lib/verger/cout-operation"
import { effectifRealise, lireEffectifConcerne, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { ErreurVerger } from "@/lib/verger/erreur"
import { lireTypeOperation } from "@/lib/verger/operation-label"
import { lireMesures, MESURES_OPERATION } from "@/lib/verger/mesures"
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueTravail } from "@/lib/api/etat-vu"
import { exigerCibleEnPlace, SELECT_ARBRE_RETIRABLE } from "@/lib/verger/lot-clos"
import { correctionConcurrente } from "@/lib/verger/travail-corrige"
import { exigerTravailSansPesee } from "@/lib/verger/recolte-operation"
import { resoudreOperateurExploitation } from "@/lib/tracabilite/operateur-exploitation"
import { MESSAGE_REALISEE_FUTURE, apresDemain } from "@/lib/interventions/date-realisee"
import {
  journaliserRectificationPhyto,
  motifRectification,
  operationAuRegistre,
} from "@/lib/tracabilite/historique-phyto"
import { createDepenseFromOperationArbre, deleteAutoEntry } from "@/lib/auto-compta"
import { jourCivilStocke } from "@/lib/jour-civil"
import { reporteApresLaFenetre } from "@/lib/operation-arbre-statut"
import { porteUneSaisie } from "@/lib/verger/recalcul-calendrier"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

// GET /api/arbres/operations/[id]
export async function GET(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const operationId = parseInt(id, 10)
    if (isNaN(operationId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const operation = await prisma.operationArbre.findUnique({
      where: {
        id: operationId,
        userId: session!.user.id,
      },
      include: {
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
            espece: true,
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
    })

    if (!operation) {
      return NextResponse.json({ error: "Opération non trouvée" }, { status: 404 })
    }

    return NextResponse.json(operation)
  } catch (err) {
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("GET /api/arbres/operations/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération de l'opération" },
      { status: 500 }
    )
  }
}

// PUT /api/arbres/operations/[id]
export async function PUT(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const operationId = parseInt(id, 10)
    if (isNaN(operationId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    // Première lecture hors transaction : elle sert à répondre 404 sans
    // prendre le verrou. Aucune décision ne s'appuie sur elle.
    const apercu = await prisma.operationArbre.findUnique({
      where: {
        id: operationId,
        userId: session!.user.id,
      },
    })

    if (!apercu) {
      return NextResponse.json({ error: "Opération non trouvée" }, { status: 404 })
    }

    const body = await request.json()
    // Un champ corrigé ici l'a aussi été ailleurs depuis l'ouverture : la personne choisit. Dit avant les
    // refus de saisie (une date prévue devenue date de réalisation), puis revérifié sous le verrou.
    const exigerDerniereLecture = (travail: NonNullable<typeof apercu>) => {
      const concurrente = correctionConcurrente(body.vu, body, travail)
      if (concurrente) throw new ErreurVerger(concurrente.message, 409, undefined, CODE_FICHE_CHANGEE, { actuel: concurrente.actuel })
    }
    exigerDerniereLecture(apercu)

    // Lot dar-cadre-legal-blocage : délai de l'étiquette et nature du produit
    // d'un traitement (clé absente = inchangée), lus par le contrôle du délai
    // avant récolte.
    const delai = lireDelaiEtNatureDeclares(body)
    if ("refus" in delai) {
      return NextResponse.json({ error: delai.refus, champ: delai.champ }, { status: 400 })
    }

    // Intervenant corrigé : titulaire ou membre de l'exploitation, comme à la création.
    const operateur = body.operateurId === undefined ? null : await resoudreOperateurExploitation(session!.user.id, body.operateurId)
    if (operateur && "refus" in operateur) {
      return NextResponse.json({ error: operateur.refus, champ: "operateurId" }, { status: 400 })
    }

    // FB-0U5AW9 : un ancien coût négatif renvoyé tel quel reste corrigeable sur
    // le reste, mais une tâche ne devient pas « réalisée » avec un tel coût.
    const coutInchange = body.cout !== undefined && body.cout !== null && Number(body.cout) === apercu.cout
    const lectureCout = coutInchange ? { cout: undefined } : lireCoutOperation(body.cout)
    if ("refus" in lectureCout) {
      return NextResponse.json({ error: lectureCout.refus, champ: lectureCout.champ }, { status: 400 })
    }
    const coutFinal = lectureCout.cout === undefined ? apercu.cout : lectureCout.cout
    if (body.fait === true && !apercu.fait && (coutFinal ?? 0) < 0) {
      return NextResponse.json({ error: MESSAGE_COUT_NEGATIF, champ: "cout" }, { status: 400 })
    }

    // Une ancienne opération réalisée déjà datée après aujourd'hui se corrige
    // sur le reste ; elle ne le devient pas.
    const nouvelleDate = body.date ? new Date(body.date) : null
    if (nouvelleDate && Number.isNaN(nouvelleDate.getTime())) {
      return NextResponse.json({ error: "Date de réalisation invalide", champ: "date" }, { status: 400 })
    }
    const realisee = body.fait ?? apercu.fait
    if (realisee && (nouvelleDate || !apercu.fait) && apresDemain(nouvelleDate ?? apercu.date)
      && !(apercu.fait && nouvelleDate?.getTime() === apercu.date.getTime())) {
      return NextResponse.json({ error: MESSAGE_REALISEE_FUTURE, champ: "date" }, { status: 400 })
    }

    const operation = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Relue SOUS le verrou (contre-revue CR-PHY-03, tour 2) : deux
      // réalisations concurrentes lisaient toutes deux la tâche encore
      // planifiée ; la seconde refigeait le contexte sur la fiche du moment et
      // ne journalisait rien. Le contexte et le journal se décident sur l'état
      // que cette transaction modifie réellement.
      const lue = await tx.operationArbre.findFirst({
        where: { id: operationId, userId: session!.user.id },
        include: { lotArbres: { select: { nom: true, closLe: true, effectif: true } }, arbre: { select: SELECT_ARBRE_RETIRABLE } },
      })
      if (!lue) return null
      // L'arbre ne sert qu'au contrôle de son retrait : il reste hors du journal du registre.
      const { arbre, ...existing } = lue
      exigerDerniereLecture(existing)
      // « Marquer fait » depuis un calendrier resté ouvert : le travail, déjà noté fait un autre jour sur
      // un autre poste, n'est pas redaté à aujourd'hui (même défaut que les interventions du maraîchage,
      // fiche du 2026-12-31). Une date corrigée exprès passe par la fiche, qui envoie ses autres champs.
      const jourFait = existing.fait ? jourCivilStocke(existing.date) : null
      if (jourFait && body.fait === true && typeof body.date === 'string' && Object.keys(body).every((c) => c === 'fait' || c === 'date')
        && body.date.slice(0, 10) !== jourFait) {
        throw new ErreurVerger(`Ce travail est déjà noté fait le ${jourFait.split('-').reverse().join('/')} : il n’a pas été redaté. Rechargez le calendrier pour le voir à jour.`, 409)
      }
      // Type normalisé et validé : absent = inchangé ; un ancien type hors
      // liste renvoyé tel quel reste accepté.
      const typeLu = body.type === undefined ? null : lireTypeOperation(body.type, existing.type)
      if (typeLu && "refus" in typeLu) throw new ErreurVerger(typeLu.refus, 400, typeLu.champ)
      const type = typeLu?.type
      if (type !== undefined && type !== 'recolte' && existing.type === 'recolte') await exigerTravailSansPesee(tx, session!.user.id, existing.id)
      const mesures = lireMesures(body, MESURES_OPERATION, existing)
      // Fait ou redaté après l'arrachage : refusé. Solder, annoter ou décocher reste permis.
      const decochee = body.fait === false && existing.fait
      const cochee = body.fait === true && !existing.fait
      if (!decochee && (cochee || body.date)) exigerCibleEnPlace({ arbre, lotArbres: existing.lotArbres }, nouvelleDate ?? existing.date, cochee)
      // Un travail prévu sur un lot prend l'effectif du jour où il est fait.
      const effectifConcerne = existing.lotArbres && body.effectifConcerne != null
        // Décoché, il reprend le nombre prévu, même si le lot a perdu des arbres depuis.
        && !(decochee && Number.isInteger(body.effectifConcerne) && body.effectifConcerne > 0)
        ? lireEffectifConcerne(body.effectifConcerne, existing.lotArbres.effectif, existing.effectifConcerne)
        : body.fait === true && !existing.fait && existing.lotArbres
        ? effectifRealise(existing.effectifConcerne, existing.lotArbres.effectif)
        // Décoché, le travail redevient prévu pour tout le lot.
        : decochee && existing.lotArbres && body.effectifConcerne !== undefined ? body.effectifConcerne
        : existing.effectifConcerne
      // Traitement réalisé : contexte du registre figé quand il le DEVIENT
      // (tâche cochée, type changé en traitement), ou s'il ne l'a jamais été
      // (CR-PHY-03). Un traitement déjà figé le reste : renvoyer « fait », la
      // date ou le type avec une simple correction relisait la fiche actuelle
      // de l'arbre et réécrivait culture, localisation et conduite bio.
      const jamaisFige =
        !contexteEstFige(existing)
      const etaitTraitementRealise = existing.type === 'traitement' && existing.fait
      const contexte =
        // Le nombre d'arbres traités fait partie de la localisation figée.
        jamaisFige || !etaitTraitementRealise || effectifConcerne !== existing.effectifConcerne
          ? await contexteOperationTraitement(tx, session!.user.id, {
              type: type ?? existing.type,
              fait: body.fait ?? existing.fait,
              arbreId: existing.arbreId,
              lotArbresId: existing.lotArbresId,
              effectifConcerne,
              date: body.date ? new Date(body.date) : existing.date,
            })
          : null
      const datePrevue = body.datePrevue !== undefined ? (body.datePrevue ? new Date(body.datePrevue) : null) : undefined
      const redatee = !!datePrevue && jourCivilStocke(datePrevue) !== jourCivilStocke(existing.datePrevue)
      // Une proposition datée, chiffrée, dosée ou confiée à quelqu'un est retenue.
      // Faite, « fait » l'emporte : décochée, elle redevient ce qu'elle était.
      const apres = { ...existing, ...Object.fromEntries(Object.entries({ ...body, type, ...mesures, cout: lectureCout.cout, dar: delai.dar, natureProduit: delai.natureProduit }).filter(([, v]) => v !== undefined)) }
      const retenue = existing.aConfirmer && !apres.fait && (redatee || porteUneSaisie(apres))
      const operation = await tx.operationArbre.update({
      where: { id: operationId },
      data: {
        ...(contexte ?? {}),
        effectifConcerne,
        date: body.date ? new Date(body.date) : undefined,
        type,
        description: body.description,
        produit: body.produit,
        dar: delai.dar,
        natureProduit: delai.natureProduit,
        quantite: mesures.quantite,
        unite: body.unite,
        cout: lectureCout.cout,
        datePrevue,
        dateLimite: redatee && !apres.fait && reporteApresLaFenetre(datePrevue, existing.dateLimite) ? null : undefined,
        // Solde d'une fenêtre fermée sans réalisation, ou réouverture (null).
        // Valider une opération la déssolde : « fait » l'emporte sur « pas fait ».
        abandonneeLe:
          body.fait === true
            ? null
            : body.abandonneeLe !== undefined
              ? (body.abandonneeLe ? new Date(body.abandonneeLe) : null)
              : undefined,
        fait: body.fait,
        // « Planifier » lève la proposition.
        aConfirmer: typeof body.aConfirmer === 'boolean' ? body.aConfirmer : retenue ? false : undefined,
        operateurId: operateur ? operateur.operateurId : undefined,
        notes: body.notes,
        dureeMinutes: mesures.dureeMinutes,
        nbPersonnes: mesures.nbPersonnes,
        recurrence: body.recurrence !== undefined ? (body.recurrence || null) : undefined,
        saisonRecommandee: body.saisonRecommandee !== undefined ? (body.saisonRecommandee || null) : undefined,
        // DEV3 #6 — champs acceptés par le POST mais absents du PUT jusqu'ici
        tempsHeures: mesures.tempsHeures,
        temperatureC: mesures.temperatureC,
        ventKmh: mesures.ventKmh,
        hygrometriePct: mesures.hygrometriePct,
        pluie24h: body.pluie24h !== undefined ? (body.pluie24h != null ? Boolean(body.pluie24h) : null) : undefined,
        pluie24hMm: mesures.pluie24hMm,
        materiel: Array.isArray(body.materiel) ? body.materiel : undefined,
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

      // Arrêté du 24 décembre 2025, art. 3 : l'état d'avant d'un traitement
      // du registre reste retrouvable (revue de conformité du 2026-11-12, C3).
      if (operationAuRegistre(existing)) {
        await journaliserRectificationPhyto(tx, {
          userId: session!.user.id,
          source: "operation_arbre",
          sourceId: existing.id,
          action: "modification",
          avant: existing,
          apres: operation,
          motif: motifRectification(body.motif),
          auteurId: session!.user.id,
        })
      }
      await createDepenseFromOperationArbre(session!.user.id, {
        id: operation.id,
        type: operation.type,
        description: operation.description,
        cout: operation.cout,
        date: operation.date,
        fait: operation.fait,
      }, tx)
      return operation
    })

    if (!operation) {
      return NextResponse.json({ error: "Opération non trouvée" }, { status: 404 })
    }

    invalidateKpi(session!.user.id)
    return NextResponse.json(operation)
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("PUT /api/arbres/operations/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour" },
      { status: 500 }
    )
  }
}

// DELETE /api/arbres/operations/[id]
export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const operationId = parseInt(id, 10)
    if (isNaN(operationId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const apercu = await prisma.operationArbre.findUnique({
      where: {
        id: operationId,
        userId: session!.user.id,
      },
      select: { id: true },
    })

    if (!apercu) {
      return NextResponse.json({ error: "Opération non trouvée" }, { status: 404 })
    }

    const supprimee = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Relue sous le verrou, comme au PUT : une tâche lue planifiée puis
      // réalisée entre-temps est un traitement du registre, à journaliser.
      const existing = await tx.operationArbre.findFirst({ where: { id: operationId, userId: session!.user.id } })
      if (!existing) return false
      // La question portait sur ce que l'écran montrait : faite, datée ou
      // chiffrée depuis, elle emporterait un travail et une dépense jamais vus.
      if (etatVuPerime(request, vueTravail(existing))) throw new ErreurVerger(messageFicheChangee('Cette opération'), 409, undefined, CODE_FICHE_CHANGEE)
      if (operationAuRegistre(existing)) {
        await journaliserRectificationPhyto(tx, {
          userId: session!.user.id,
          source: "operation_arbre",
          sourceId: existing.id,
          action: "suppression",
          avant: existing,
          motif: motifRectification(request.nextUrl.searchParams.get("motif")),
          auteurId: session!.user.id,
        })
      }
      await deleteAutoEntry('operation_arbre', operationId, 'depense', session!.user.id, tx)
      await tx.operationArbre.delete({ where: { id: operationId, userId: session!.user.id } })
      return true
    })

    if (!supprimee) {
      return NextResponse.json({ error: "Opération non trouvée" }, { status: 404 })
    }

    invalidateKpi(session!.user.id)
    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("DELETE /api/arbres/operations/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la suppression" },
      { status: 500 }
    )
  }
}
