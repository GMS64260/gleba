/**
 * POST /api/cultures/[id]/annuler-recolte — décocher « récolte faite » en
 * retirant les lots encore en stock, d'un seul bloc.
 *
 * Revue du 2026-11-04 : la page Tâches supprimait elle-même, une par une, les
 * récoltes en stock de la culture, PUIS demandait `recolteFaite: false`. Si une
 * récolte vendue, consommée ou perdue subsistait, ce PATCH répondait 409 et
 * l'écran affichait « Annulation refusée » alors que les lots en stock étaient
 * déjà effacés (45 kg de tomates perdus pour un refus). Un lot lié à un bon de
 * livraison ou à la boutique faisait de même échouer une suppression au milieu.
 *
 * Ici, tout se décide avant d'écrire : la moindre récolte qui n'est plus en
 * stock, ou un lot suivi par un document commercial, refuse l'annulation
 * entière et rien n'est supprimé. Sinon les lots partent avec leur écriture
 * automatique et l'étape repasse à faire, dans la même transaction.
 */

import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { CODE_FICHE_CHANGEE, constatFicheChangee, etatVuPerime, vueCulture } from '@/lib/api/etat-vu'
import { formatNombre } from '@/lib/format-utils'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { refusSiLectureSeule } from '@/lib/exploitation/garde-session'
import { SELECT_ETAPES, ecrituresRetourANonFait, verrouillerCultures } from '@/lib/cultures/execution'
import { erreurFinRecolte } from '@/lib/cultures/fenetre-recolte'
import { verrouillerRecolteLibre } from '@/lib/commercial/verrou-lot'
import { commandeQuiAttend, messageLotReserve } from '@/lib/commandes/lot-reserve'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { deleteAutoEntry } from '@/lib/auto-compta'
import { invalidateKpi } from '@/lib/kpi'
import { messageRecoltesRetenues } from '@/lib/cultures/annulation-recolte'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type RouteParams = { params: Promise<{ id: string }> }

class Refus extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
  }
}

const SELECT_PESEE = { id: true, statut: true, quantite: true, unite: true, date: true } as const
const texteLots = (lots: ReadonlyArray<{ quantite: number | null; unite: string | null }>) =>
  lots.map((l) => `${formatNombre(l.quantite ?? 0, 3)} ${l.unite || 'kg'}`).join(', ')

/**
 * GET : les pesées que l'annulation retirerait, avec ce qu'elles valent pour réponse (`vu`). La question de
 * Tâches ne montrait aucun lot et ne disait rien de ce qu'elle avait vu : restée ouverte, elle supprimait
 * aussi la pesée qui avait remplacé, entre-temps, celle déjà retirée au bureau (fiche du 2026-12-31).
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const cultureId = Number((await params).id)
  if (!Number.isInteger(cultureId) || cultureId <= 0) return NextResponse.json({ error: 'ID de culture invalide' }, { status: 400 })
  const culture = await prisma.culture.findFirst({
    where: { id: cultureId, userId: session!.user.id },
    select: { version: true, recoltes: { select: SELECT_PESEE, orderBy: { id: 'asc' } } },
  })
  if (!culture) return NextResponse.json({ error: `Culture #${cultureId} non trouvée` }, { status: 404 })
  return NextResponse.json({ lots: culture.recoltes, vu: vueCulture(culture) })
}


/** Statuts de lot qu'une annulation de récolte efface avec la culture. */
const LIBRES_A_L_ANNULATION: readonly string[] = ['en_stock', 'ecart']
export async function POST(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const refus = refusSiLectureSeule(session)
  if (refus) return refus

  const cultureId = Number((await params).id)
  if (!Number.isInteger(cultureId) || cultureId <= 0) {
    return NextResponse.json({ error: 'ID de culture invalide' }, { status: 400 })
  }
  const userId = session!.user.id

  try {
    const supprimees = await prisma.$transaction(async (tx) => {
      // Contre-revue adverse 2 (2026-11-15) : verrou commun des étapes AVANT de
      // lire la culture (ordre global : cultures puis lots). Sans lui, l'état
      // des étapes lu ici pouvait être changé par un PUT concurrent, et une
      // modification de récolte (qui prend la culture puis le lot) interbloquait
      // avec la mise à jour finale de la culture. Mode `sansCle` : une vente qui
      // tient un lot et crée son reliquat (clé étrangère) n'attend pas ce verrou.
      await verrouillerCultures(tx, userId, [cultureId], 'sansCle')
      const culture = await tx.culture.findFirst({
        where: { id: cultureId, userId },
        select: { id: true, finRecolte: true, version: true, ...SELECT_ETAPES },
      })
      if (!culture) throw new Refus(`Culture #${cultureId} non trouvée`, 404)

      const recoltes = await tx.recolte.findMany({
        where: { cultureId, userId },
        select: SELECT_PESEE,
        orderBy: { id: 'asc' },
      })
      // La réponse vaut pour les pesées que la question montrait : retirée au bureau puis repesée au champ,
      // la récolte n'est plus celle-là, et rien n'est annulé.
      if (etatVuPerime(request, vueCulture({ version: culture.version, recoltes }))) {
        throw new Refus(
          `${constatFicheChangee('Cette récolte', 'annulé')} ${recoltes.length ? `La culture porte maintenant ${recoltes.length > 1 ? `${recoltes.length} lots` : 'un lot'} : ${texteLots(recoltes)}. La fenêtre ${recoltes.length > 1 ? 'les' : 'le'} relit.` : 'La culture ne porte plus de lot.'}`,
          409, CODE_FICHE_CHANGEE,
        )
      }
      // Un écart d'inventaire (journal d'un comptage) part avec les lots de la culture.
      const retenues = recoltes.filter((r) => r.statut != null && !LIBRES_A_L_ANNULATION.includes(r.statut))
      if (retenues.length > 0) throw new Refus(messageRecoltesRetenues(retenues.map((r) => r.statut!)), 409)

      // Lots suivis par un bon, une facture ou la boutique : le verrou refuse
      // (ErreurCommerciale), et la transaction entière est annulée.
      // Revue Codex MAR-01 (2026-11-12) : le statut lu plus haut précède le
      // verrou commun. Une vente directe qui le tenait a pu passer un lot en
      // « vendu » (ou une sortie en consommé, perdu) et créer sa recette ; on
      // effaçait ensuite la récolte vendue et sa recette. Le statut décisif est
      // celui du lot relu sous verrou, et tous les lots sont contrôlés avant la
      // première suppression.
      const relues: Awaited<ReturnType<typeof verrouillerRecolteLibre>>[] = []
      for (const r of recoltes) relues.push(await verrouillerRecolteLibre(tx, userId, r.id))
      const devenuesRetenues = relues.filter((r) => r.statut != null && !LIBRES_A_L_ANNULATION.includes(r.statut))
      if (devenuesRetenues.length > 0) throw new Refus(messageRecoltesRetenues(devenuesRetenues.map((r) => r.statut!)), 409)
      // Mise de côté pour une commande, une pesée ne s'annule pas ici non plus : relue après le verrou des
      // lots, qui attend une préparation en cours d'enregistrement. Tout est contrôlé avant la première suppression.
      const attendue = await commandeQuiAttend(tx, userId, relues.map((r) => r.id))
      if (attendue) throw new Refus(messageLotReserve('Une pesée de cette récolte', attendue.clientNom), 409)
      for (const r of relues) {
        await deleteAutoEntry('recolte', r.id, 'vente', userId, tx)
        await tx.recolte.delete({ where: { id: r.id } })
      }

      const ecritures = ecrituresRetourANonFait(culture, 'recolteFaite')
      const dateRecolte = 'dateRecolte' in ecritures ? ecritures.dateRecolte ?? null : culture.dateRecolte
      const erreurFin = erreurFinRecolte({ dateRecolte, finRecolte: culture.finRecolte })
      if (erreurFin) throw new Refus(erreurFin, 400)

      await tx.culture.update({
        where: { id: cultureId },
        data: { recolteFaite: false, ...ecritures, ...INCREMENT_VERSION },
      })
      return recoltes.length
    })

    invalidateKpi(userId)
    return NextResponse.json({ success: true, recoltesSupprimees: supprimees })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof Refus) return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status })
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('POST /api/cultures/[id]/annuler-recolte error:', err)
    return NextResponse.json({ error: "L'annulation de la récolte n'a pas été enregistrée." }, { status: 500 })
  }
}
