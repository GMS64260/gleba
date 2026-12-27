/**
 * API Routes pour une Observation de santé spécifique
 * PUT /api/arbres/observations/:id - Modifier (toggle résolu, etc.)
 * DELETE /api/arbres/observations/:id - Supprimer
 */
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { FicheModifieeAilleurs, avecVersionSiFiche, controlerVersionFiche, lireVersionLue } from "@/lib/api/version-fiche"
import { requireAuthApi } from "@/lib/auth-utils"
import { MESSAGE_AMM_INVALIDE, numAMMValide } from "@/lib/tracabilite/amm"
import { resoudreOperateurExploitation } from "@/lib/tracabilite/operateur-exploitation"
import {
  MESSAGE_CHAMPS_REGLEMENTAIRES,
  champsManquantsObservationPhyto,
  type ObservationPhyto,
} from "@/lib/tracabilite/conformite-observation-phyto"
import { champsRetires } from "@/lib/tracabilite/champs-observation"
import { MESSAGE_OBSERVATION_FUTURE, MESSAGE_TRAITEMENT_FUTUR, apresDemain } from "@/lib/interventions/date-realisee"
import { jourCivilStocke } from "@/lib/jour-civil"
import { chargerContexteRegistre, contexteEstFige } from "@/lib/tracabilite/contexte-registre"
import {
  journaliserRectificationPhyto,
  motifRectification,
  observationAuRegistre,
} from "@/lib/tracabilite/historique-phyto"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { cleCible, lireRefCible, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { chargerCibleObservee } from "@/lib/verger/cible-observee"
import { ErreurVerger } from "@/lib/verger/erreur"

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const obsId = parseInt(id)
    if (isNaN(obsId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })

    const existing = await prisma.observationSante.findFirst({
      where: { id: obsId, userId: session!.user.id },
    })
    if (!existing) {
      return NextResponse.json({ error: "Observation non trouvée" }, { status: 404 })
    }

    const data: Record<string, unknown> = {}
    // Le dialog d'édition envoie aussi date et cible : sans ces deux blocs,
    // leurs modifications étaient silencieusement perdues.
    // Renvoyés inchangés, ils ne comptent pas comme une correction : leur seule
    // présence refigeait culture et localisation sur les fiches du jour.
    if (body.date) {
      const date = new Date(body.date)
      if (Number.isNaN(date.getTime())) return NextResponse.json({ error: "Date invalide", champ: "date" }, { status: 400 })
      if (jourCivilStocke(date) !== jourCivilStocke(existing.date)) data.date = date
    }
    const cibleDemandee = lireRefCible(body)
    const nouvelleCible = cibleDemandee && cleCible(cibleDemandee) !== cleCible(existing) ? cibleDemandee : null
    if (nouvelleCible) Object.assign(data, nouvelleCible)
    if (body.type !== undefined) data.type = body.type
    // D328 — un champ de texte vidé s'enregistre NULL, comme à la création. Le
    // formulaire renvoie « "" » pour tout champ laissé vide : corriger la seule
    // gravité posait produit, AMM, méthode et traitement à « "" », et le
    // registre phyto (filtre « non nul ») prenait le diagnostic pour un traitement.
    const texteOuNull = (v: unknown) => (typeof v === "string" ? v.trim() || null : v ?? null)
    if (body.symptome !== undefined) data.symptome = texteOuNull(body.symptome)
    if (body.diagnostic !== undefined) data.diagnostic = texteOuNull(body.diagnostic)
    if (body.gravite !== undefined) data.gravite = body.gravite
    if (body.organe !== undefined) data.organe = texteOuNull(body.organe)
    if (body.traitement !== undefined) data.traitement = texteOuNull(body.traitement)
    if (body.methodeTraitement !== undefined) data.methodeTraitement = texteOuNull(body.methodeTraitement)
    if (body.produit !== undefined) data.produit = texteOuNull(body.produit)
    if (body.doseAppliquee !== undefined) data.doseAppliquee = body.doseAppliquee === "" || body.doseAppliquee == null ? null : parseFloat(body.doseAppliquee)
    if (body.uniteDose !== undefined) data.uniteDose = texteOuNull(body.uniteDose)
    if (body.dar !== undefined) data.dar = body.dar === "" || body.dar == null ? null : parseInt(body.dar)
    if (body.numAMM !== undefined) data.numAMM = texteOuNull(body.numAMM)
    if (body.notes !== undefined) data.notes = body.notes
    // PROMPT 11 LOT D — PBI
    if (body.stadeBBCH !== undefined) data.stadeBBCH = body.stadeBBCH || null
    if (body.pctOrganesTouches !== undefined) data.pctOrganesTouches = body.pctOrganesTouches == null ? null : parseInt(body.pctOrganesTouches)
    if (body.photoUrl !== undefined) data.photoUrl = body.photoUrl || null
    // DEV3 #1 — Champs réglementaires (arrêté du 4 mai 2017 modifié)
    if (body.surfaceTraiteeHa !== undefined) data.surfaceTraiteeHa = body.surfaceTraiteeHa == null ? null : parseFloat(body.surfaceTraiteeHa)
    if (body.volumeBouillieLHa !== undefined) data.volumeBouillieLHa = body.volumeBouillieLHa == null ? null : parseFloat(body.volumeBouillieLHa)
    if (body.volumeBouillieLTotal !== undefined) data.volumeBouillieLTotal = body.volumeBouillieLTotal == null ? null : parseFloat(body.volumeBouillieLTotal)
    if (body.temperatureC !== undefined) data.temperatureC = body.temperatureC == null ? null : parseFloat(body.temperatureC)
    if (body.ventKmh !== undefined) data.ventKmh = body.ventKmh == null ? null : parseFloat(body.ventKmh)
    if (body.hygrometriePct !== undefined) data.hygrometriePct = body.hygrometriePct == null ? null : parseInt(body.hygrometriePct)
    if (body.pluie24h !== undefined) data.pluie24h = body.pluie24h == null ? null : Boolean(body.pluie24h)
    if (body.pluie24hMm !== undefined) data.pluie24hMm = body.pluie24hMm == null ? null : parseFloat(body.pluie24hMm)
    if (body.epiPortes !== undefined) data.epiPortes = Array.isArray(body.epiPortes) ? body.epiPortes : []
    if (body.zntRespectee !== undefined) data.zntRespectee = body.zntRespectee == null ? null : Boolean(body.zntRespectee)
    if (body.zntDistanceM !== undefined) data.zntDistanceM = body.zntDistanceM == null ? null : parseInt(body.zntDistanceM)
    if (body.parcelleId !== undefined) {
      // Clé étrangère revalidée en appartenance (son nom sort au registre phyto).
      const parcelleId = body.parcelleId ? String(body.parcelleId) : null
      if (parcelleId) {
        const parcelle = await prisma.parcelleGeo.findFirst({
          where: { id: parcelleId, userId: session!.user.id },
          select: { id: true },
        })
        if (!parcelle) {
          return NextResponse.json({ error: "Données invalides — parcelleId : parcelle non trouvée." }, { status: 400 })
        }
      }
      if (parcelleId !== existing.parcelleId) data.parcelleId = parcelleId
    }
    if (body.operateurId !== undefined) {
      // Revue cmvgeltj1 — titulaire ou membre de l'exploitation seulement
      // (l'opérateur sort en Applicateur au registre), sinon refus nommé.
      const operateur = await resoudreOperateurExploitation(session!.user.id, body.operateurId)
      if ("refus" in operateur) {
        return NextResponse.json({ error: operateur.refus }, { status: 400 })
      }
      data.operateurId = operateur.operateurId
    }
    if (body.certiphytoNum !== undefined) data.certiphytoNum = body.certiphytoNum || null
    if (body.resolu !== undefined) {
      data.resolu = body.resolu
      if (body.resolu && !existing.dateResolution) {
        data.dateResolution = new Date()
      }
      if (!body.resolu) {
        data.dateResolution = null
      }
    }

    // Type ou méthode corrigés : les champs que la nouvelle valeur n'a pas s'en
    // vont avec elle. L'état d'avant reste dans l'historique du registre.
    const final = {
      type: (data.type ?? existing.type) as string,
      methodeTraitement: ("methodeTraitement" in data ? data.methodeTraitement : existing.methodeTraitement) as string | null,
    }
    for (const champ of champsRetires(existing, final)) data[champ] = null

    // Une date à venir déjà enregistrée se corrige sur le reste ; elle ne s'ajoute
    // pas, et l'observation ne devient pas un traitement fait à cette date.
    const traite = observationAuRegistre({ ...existing, ...data } as typeof existing)
    if (apresDemain((data.date as Date | undefined) ?? existing.date) && (data.date || (traite && !observationAuRegistre(existing)))) {
      return NextResponse.json({ error: traite ? MESSAGE_TRAITEMENT_FUTUR : MESSAGE_OBSERVATION_FUTURE, champ: "date" }, { status: 400 })
    }

    // QA cmv2962ey — même règle de forme que les interventions : sept chiffres ou vide.
    if (data.numAMM && !numAMMValide(String(data.numAMM))) {
      return NextResponse.json({ error: MESSAGE_AMM_INVALIDE }, { status: 400 })
    }
    // DEV3 audit fix, revue cmvgeltj1 (2026-10-20) — une modification ne vide
    // pas un champ réglementaire (même liste que la saisie et le registre),
    // et passer une ligne en méthode chimique exige ses champs. Un champ déjà
    // manquant ne bloque pas : la ligne non conforme reste corrigeable champ
    // par champ depuis le dialogue d'édition du registre Verger.
    const manquantsAvant = new Set(
      champsManquantsObservationPhyto(existing).map((champ) => champ.cle),
    )
    const apres: ObservationPhyto = Object.assign({}, existing, data)
    const manquants = champsManquantsObservationPhyto(apres)
      .filter((champ) => !manquantsAvant.has(champ.cle))
      .map((champ) => champ.libelle)
    if (manquants.length > 0) {
      return NextResponse.json(
        { error: MESSAGE_CHAMPS_REGLEMENTAIRES + manquants.join(", "), manquants },
        { status: 400 },
      )
    }

    const observation = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, session!.user.id)
      await controlerVersionFiche(tx, 'observations_sante', obsId, lecture.version, 'Observation')
      // Arbres du lot concernés : relus sur la nouvelle cible, sinon seulement s'ils sont saisis.
      const finale = { ...existing, ...data } as typeof existing
      if (nouvelleCible || data.date || (existing.lotArbresId && body.effectifConcerne !== undefined)) {
        const effectif = await chargerCibleObservee(tx, session!.user.id, finale, body.effectifConcerne, finale.date, nouvelleCible ? null : existing.effectifConcerne)
        if (effectif !== existing.effectifConcerne) data.effectifConcerne = effectif
      }
      // Contexte du registre figé à nouveau si la cible, la parcelle ou la date
      // change, ou s'il ne l'a jamais été (revue de conformité du 2026-11-12, C4).
      const apresFusion = { ...existing, ...data } as typeof existing
      const jamaisFige =
        !contexteEstFige(existing)
      if (observationAuRegistre(apresFusion) && (jamaisFige || ["arbreId", "effectifConcerne", "parcelleId", "date"].some((champ) => champ in data))) {
        Object.assign(
          data,
          await chargerContexteRegistre(
            tx,
            session!.user.id,
            { arbreId: apresFusion.arbreId, lotArbresId: apresFusion.lotArbresId, effectifConcerne: apresFusion.effectifConcerne, parcelleId: apresFusion.parcelleId },
            apresFusion.date,
          ),
        )
      }
      const observation = await tx.observationSante.update({
        where: { id: obsId },
        // « Résolu » est un geste de la liste, hors formulaire : il ne fait pas avancer la version.
        data: avecVersionSiFiche(data, ['resolu', 'dateResolution']),
        include: {
          arbre: { select: { id: true, nom: true, type: true } },
          lotArbres: { select: SELECT_LOT_CIBLE },
        },
      })
      // Arrêté du 24 décembre 2025, art. 3 : l'état d'avant d'un traitement
      // du registre reste retrouvable (revue de conformité, C3).
      if (observationAuRegistre(existing)) {
        await journaliserRectificationPhyto(tx, {
          userId: session!.user.id,
          source: "observation_sante",
          sourceId: existing.id,
          action: "modification",
          avant: existing,
          apres: observation,
          motif: motifRectification(body.motif),
          auteurId: session!.user.id,
        })
      }
      return observation
    })

    return NextResponse.json(observation)
  } catch (err) {
    if (err instanceof FicheModifieeAilleurs) return err.reponse()
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("PUT /api/arbres/observations error:", err)
    return NextResponse.json({ error: "Erreur lors de la modification de l'observation" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const obsId = parseInt(id)
    if (isNaN(obsId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const existing = await prisma.observationSante.findFirst({
      where: { id: obsId, userId: session!.user.id },
    })
    if (!existing) {
      return NextResponse.json({ error: "Observation non trouvée" }, { status: 404 })
    }

    await prisma.$transaction(async (tx) => {
      // Un traitement du registre ne disparaît plus sans trace (arrêté du
      // 24 décembre 2025, art. 3 ; revue de conformité du 2026-11-12, C3).
      if (observationAuRegistre(existing)) {
        await journaliserRectificationPhyto(tx, {
          userId: session!.user.id,
          source: "observation_sante",
          sourceId: existing.id,
          action: "suppression",
          avant: existing,
          motif: motifRectification(request.nextUrl.searchParams.get("motif")),
          auteurId: session!.user.id,
        })
      }
      await tx.observationSante.delete({ where: { id: obsId } })
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("DELETE /api/arbres/observations error:", err)
    return NextResponse.json({ error: "Erreur lors de la suppression" }, { status: 500 })
  }
}
