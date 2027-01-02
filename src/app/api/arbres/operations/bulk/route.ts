import { invalidateKpi } from '@/lib/kpi/cache'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * POST /api/arbres/operations/bulk
 *
 * Traitement en masse des opérations d'entretien verger.
 *
 * Constat de production du 2026-08-03 : un verger de 86 arbres accumulait 125
 * opérations générées en attente, chacune ne pouvant être validée que par un
 * bouton « Fait » individuel dans une liste non paginée — 125 appuis sur un
 * écran de 520 px. Aucune de ces 125 opérations n'avait jamais été validée. Un
 * mécanisme qui génère en masse doit se solder en masse.
 *
 * Trois actions, volontairement distinctes :
 *  - `fait`      : les opérations ont été réalisées (historique + auto-comptabilité) ;
 *  - `solder`    : la fenêtre est refermée sans réalisation, ou la proposition est
 *                  écartée cette saison. Ce n'est pas un « fait » et l'on ne supprime
 *                  rien : on conserve la trace de ce qui n'a pas été fait ;
 *  - `planifier` : un geste proposé par le référentiel (greffe, traitement) est
 *                  retenu. Il entre alors dans les travaux, le temps et le budget.
 *                  Sa fenêtre refermée, il ne se planifie plus.
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { createDepenseFromOperationArbre } from "@/lib/auto-compta"
import { contexteOperationTraitement } from "@/lib/tracabilite/contexte-registre"
import { effectifRealise } from "@/lib/verger/cible"
import { debutDeJour } from "@/lib/operation-arbre-statut"
import { ErreurVerger } from "@/lib/verger/erreur"
import { exigerCibleEnPlace, SELECT_ARBRE_RETIRABLE } from "@/lib/verger/lot-clos"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

const ACTIONS = ["fait", "solder", "planifier"] as const
type Action = (typeof ACTIONS)[number]

/** Garde-fou : au-delà, c'est une erreur d'appel, pas un geste utilisateur. */
const MAX_IDS = 1000

export const POST = creationRejouable(creer)

/** Jour de la ferme, dit par l'écran : à Fort-de-France, 19 h 30 le 31 décembre est déjà le lendemain à l'heure du serveur. */
function jourDuGeste(saisi: unknown, maintenant: Date): Date {
  const jour = typeof saisi === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saisi) ? new Date(`${saisi}T00:00:00.000Z`) : null
  return jour && Math.abs(jour.getTime() - maintenant.getTime()) < 2 * 86_400_000 ? jour : maintenant
}

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const body = await request.json().catch(() => null)

    const action = body?.action as Action | undefined
    if (!action || !ACTIONS.includes(action)) {
      return NextResponse.json(
        { error: `Action invalide. Attendu : ${ACTIONS.join(", ")}` },
        { status: 400 }
      )
    }

    const rawIds: unknown = body?.ids
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return NextResponse.json(
        { error: "Aucune opération sélectionnée" },
        { status: 400 }
      )
    }
    if (rawIds.length > MAX_IDS) {
      return NextResponse.json(
        { error: `Trop d'opérations en une fois (maximum ${MAX_IDS})` },
        { status: 400 }
      )
    }

    const ids = [...new Set(rawIds.map((id) => Number(id)))].filter(
      (id) => Number.isInteger(id) && id > 0
    )
    if (ids.length === 0) {
      return NextResponse.json(
        { error: "Aucun identifiant d'opération valide" },
        { status: 400 }
      )
    }

    const resultat = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, userId)
      const cibles = await tx.operationArbre.findMany({
        where: { id: { in: ids }, userId, fait: false, abandonneeLe: null, ...(action === 'planifier' ? { aConfirmer: true, OR: [{ dateLimite: null }, { dateLimite: { gte: debutDeJour() } }] } : {}) },
        select: { id: true, type: true, description: true, cout: true, arbreId: true, lotArbresId: true, effectifConcerne: true, lotArbres: { select: { nom: true, closLe: true, effectif: true } }, arbre: { select: SELECT_ARBRE_RETIRABLE } },
      })
      if (!cibles.length) return { count: 0, action, ignored: ids.length }
      // FB-0U5AW9 : un ancien coût négatif se corrige avant de devenir un coût réalisé.
      const negatives = action === 'fait' ? cibles.filter((o) => (o.cout ?? 0) < 0).length : 0
      if (negatives) {
        throw new ErreurVerger(`${negatives > 1 ? `${negatives} opérations sélectionnées portent` : 'Une opération sélectionnée porte'} un coût négatif. Corrigez ce coût dans Verger > Opérations, puis recommencez.`, 400, 'cout')
      }
      const cibleIds = cibles.map((operation) => operation.id)
      const maintenant = jourDuGeste(body?.jour, new Date())
      if (action === 'fait') for (const operation of cibles) exigerCibleEnPlace(operation, maintenant, true)
      await tx.operationArbre.updateMany({
        where: { id: { in: cibleIds }, userId },
        // « Fait » l'emporte sur la proposition : décochée, elle redevient ce qu'elle était.
        data: action === 'fait' ? { fait: true, date: maintenant }
          : action === 'planifier' ? { aConfirmer: false }
          : { abandonneeLe: maintenant },
      })
      if (action === 'fait') for (const operation of cibles) {
        // Un travail prévu sur un lot prend l'effectif du jour où il est fait.
        const effectifConcerne = operation.lotArbres ? effectifRealise(operation.effectifConcerne, operation.lotArbres.effectif) : null
        // Traitement réalisé : contexte du registre figé (CR-PHY-03).
        const contexte = await contexteOperationTraitement(tx, userId, { ...operation, effectifConcerne, fait: true, date: maintenant })
        if (contexte || operation.lotArbres) await tx.operationArbre.update({ where: { id: operation.id }, data: { ...(contexte ?? {}), effectifConcerne } })
        await createDepenseFromOperationArbre(userId, { ...operation, date: maintenant, fait: true }, tx)
      }
      return { count: cibleIds.length, action, ignored: ids.length - cibleIds.length }
    }, { timeout: 30000 })
    invalidateKpi(userId)
    return NextResponse.json(resultat)
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres/operations/bulk error:", err)
    return NextResponse.json(
      { error: "Erreur lors du traitement en masse" },
      { status: 500 }
    )
  }
}
