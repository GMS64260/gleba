/**
 * API Route pour les cultures à irriguer — intégration météo complète
 * GET  /api/cultures/irriguer - Liste avec urgence météo-aware
 * PATCH /api/cultures/irriguer - Marquer arrosage (avec ou sans litres versés), l'annuler / toggle aIrriguer
 * POST /api/cultures/irriguer - Le même corps, pour un arrosage avec ses litres : il crée une intervention, un second envoi ne la compte pas deux fois
 *
 * Le calcul (bilan hydrique, urgences, consommations) vit dans
 * src/lib/irrigation-conseil.ts, partagé avec l'assistant IA pour que les
 * deux affichent les mêmes chiffres.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId, refusSiLectureSeule } from '@/lib/exploitation/garde-session'
import prisma from '@/lib/prisma'
import {
  annulerArrosageCultures,
  annulerArrosageMesure,
  CODE_CULTURE_DEPLACEE,
  CODE_CULTURE_PLUS_EN_PLACE,
  culturesEncoreEnPlace,
  enregistrerArrosageCultures,
  enregistrerArrosageMesure,
  supprimerArrosageNote,
  trierParPlancheVue,
} from '@/lib/irrigation-recording'
import { computeConseilIrrigation } from '@/lib/irrigation-conseil'
import { tourneeDuJour } from '@/lib/irrigation/a-arroser'
import { AccesServiceRefuse } from '@/lib/abonnement/serveur'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { getActeurId } from '@/lib/exploitation/garde-session'
import { clePlancheArrosee, porteeArrosage } from '@/lib/irrigation/portee-arrosage'
import { lireVersionLue } from '@/lib/api/version-fiche'

// ── GET ─────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)
    // Une année illisible donnait NaN, puis une erreur Prisma et un 500.
    const anneeDemandee = searchParams.get('annee')
    if (anneeDemandee !== null && !/^\d{4}$/.test(anneeDemandee)) {
      return NextResponse.json({ error: 'Année invalide' }, { status: 400 })
    }
    const annee = anneeDemandee === null ? new Date().getFullYear() : Number(anneeDemandee)

    const conseil = await computeConseilIrrigation(userId, annee)
    // Les regroupements `parIlot` et `parTypeIrrigation` du conseil répètent
    // chaque culture : la page regroupe elle-même `data`, ils ne partent donc
    // pas sur le réseau.
    // Portée opaque sous laquelle l'écran garde la clé d'un arrosage envoyé (`portee-arrosage.ts`).
    const acteurId = getActeurId(session)
    return NextResponse.json({
      data: conseil.data.map((culture) => ({
        ...culture,
        porteeArrosage: porteeArrosage(acteurId, userId, clePlancheArrosee(culture.planche?.id, culture.id)),
      })),
      stats: conseil.stats,
      annee: conseil.annee,
      meteo: conseil.meteo,
      zonesIndisponibles: conseil.zonesIndisponibles,
      culturesSansMeteo: conseil.culturesSansMeteo,
      indisponible: conseil.indisponible,
      // QA cmvge3o5z — « À arroser aujourd'hui » comptait toutes les urgences,
      // cultures non cochées « à irriguer » comprises, quand la page Tâches n'en
      // retient que les cochées : même tournée ici, avec ce qu'elle écarte.
      tournee: tourneeDuJour(conseil.data, annee),
    })
  } catch (error) {
    // Le conseil exige la capacité « météo » alors que la route est classée
    // « maraîchage » : un carnet sans météo recevait 500. Même réponse que
    // `refusAbonnementApi`.
    if (error instanceof AccesServiceRefuse) {
      return NextResponse.json(
        { error: error.message, code: error.code, abonnementUrl: '/parametres?section=abonnement' },
        { status: error.status }
      )
    }
    console.error('GET /api/cultures/irriguer error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des cultures à irriguer', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/** Planche montrée par l'écran pour chaque culture (« planchesVues ») : `undefined` si rien n'est dit, `null` si illisible. */
function lirePlanchesVues(brut: unknown): Record<string, string | null> | null | undefined {
  if (brut === undefined) return undefined
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null
  const lues = Object.entries(brut)
  return lues.length <= 1000 && lues.every(([id, planche]) => /^\d{1,9}$/.test(id) && (planche === null || (typeof planche === 'string' && planche.length <= 100)))
    ? Object.fromEntries(lues) as Record<string, string | null>
    : null
}

// ── PATCH ───────────────────────────────────────────────────

export async function PATCH(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const refus = refusSiLectureSeule(session)
  if (refus) return refus

  try {
    const userId = getUserId(session)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Corps de requête invalide' }, { status: 400 })
    }
    const { cultureId, cultureIds, aIrriguer, marquerArrosage } = body
    const notes = typeof body.notes === 'string' ? body.notes : null

    // Annuler un arrosage noté avec sa quantité : l'intervention créée.
    if (body.annulerArrosage === true && body.interventionId !== undefined) {
      const interventionId = Number(body.interventionId)
      if (!Number.isInteger(interventionId) || interventionId <= 0) {
        return NextResponse.json({ error: 'interventionId invalide' }, { status: 400 })
      }
      // Lue comme sur les autres fiches : absente (écran d'avant la mise à jour), vide ou nulle, rien n'est comparé.
      const lecture = lireVersionLue(body)
      if (!lecture.ok || lecture.version === 'aucune') return NextResponse.json({ error: 'versionLue invalide' }, { status: 400 })
      const versionLue = lecture.version
      const result = await annulerArrosageMesure({ userId, interventionId, versionLue })
      if ('corrigee' in result && result.corrigee) {
        const { intrantQuantite, intrantUnite } = result.corrigee
        const note = intrantQuantite != null ? ` (${String(intrantQuantite).replace('.', ',')} ${intrantUnite ?? 'L'} notés)` : ''
        return NextResponse.json({
          error: `Cet arrosage a été corrigé depuis${note} : il n’est pas annulé. Relisez-le dans Interventions, d’où il se corrige ou se supprime.`,
          code: 'ARROSAGE_CORRIGE',
        }, { status: 409 })
      }
      return NextResponse.json({ success: true, interventionsSupprimees: result.interventionsSupprimees })
    }

    // Annuler un arrosage noté (inverse exact, revue du 2026-10-10).
    if (body.annulerArrosage === true) {
      const dateEffective = new Date(body.dateEffective)
      const avant = body.avant && typeof body.avant === 'object' ? (body.avant as Record<number, string | null>) : null
      if (Number.isNaN(dateEffective.getTime()) || !avant) {
        return NextResponse.json({ error: 'dateEffective et avant requis' }, { status: 400 })
      }
      const tracesCompletees = (Array.isArray(body.tracesCompletees) ? body.tracesCompletees : [])
        .filter((t: unknown): t is { id: number; avant: string | null; apres: string } => {
          const trace = t as { id?: unknown; avant?: unknown; apres?: unknown } | null
          return !!trace && Number.isInteger(trace.id) && typeof trace.apres === 'string' && trace.apres.length <= 1000
            && (trace.avant === null || (typeof trace.avant === 'string' && trace.avant.length <= 1000))
        })
        .slice(0, 500)
      const result = await annulerArrosageCultures({ userId, dateEffective, avant, tracesCompletees })
      return NextResponse.json({ success: true, ...result })
    }

    // La liste affichée peut dater d'avant l'annulation d'une plantation (FB-BM5XD9).
    const demandees = Array.isArray(cultureIds) ? cultureIds : [cultureId]
    const enPlace = marquerArrosage ? await culturesEncoreEnPlace(userId, demandees) : null
    if (enPlace && enPlace.connues > 0 && enPlace.ids.length === 0) {
      return NextResponse.json({
        error: `${enPlace.connues > 1 ? 'Ces cultures ne sont plus en place' : 'Cette culture n’est plus en place'} : l’arrosage n’a pas été noté. La liste a changé depuis son affichage.`,
        code: CODE_CULTURE_PLUS_EN_PLACE,
      }, { status: 409 })
    }

    // Une culture peut aussi avoir changé de planche depuis l'affichage : l'eau ne se note pas ailleurs sans le dire.
    const planchesVues = enPlace ? lirePlanchesVues(body.planchesVues) : undefined
    if (planchesVues === null) return NextResponse.json({ error: 'planchesVues invalide' }, { status: 400 })
    if (enPlace && planchesVues) {
      const tri = await trierParPlancheVue(userId, enPlace.ids, planchesVues)
      if (tri.deplacees.length > 0) {
        const nommees = tri.deplacees.slice(0, 5).map((c) => `« ${c.nom} » ${c.de ? `n’est plus sur ${c.de}${c.vers ? ` mais sur ${c.vers}` : ', ni sur aucune autre planche'}` : `est maintenant sur ${c.vers}`}`)
        return NextResponse.json({
          error: `${nommees.join(' ; ')}${tri.deplacees.length > 5 ? ' ; et d’autres cultures' : ''} : la culture a été déplacée depuis l’affichage. L’arrosage n’a pas été noté.`,
          code: CODE_CULTURE_DEPLACEE,
          deplacees: tri.deplacees,
          planchesActuelles: tri.planches,
        }, { status: 409 })
      }
      enPlace.ids = tri.ids
    }

    // Arrosage multiple (groupe par îlot). Chaque culture demandée étend la
    // mise à jour à ses colocataires actifs sur la même planche.
    if (enPlace && Array.isArray(cultureIds)) {
      // Quantité versée connue (ticket QA cmv3japsf) : le bilan retranche ces
      // litres au lieu de remettre la réserve pleine.
      if (body.litres !== undefined && body.litres !== null) {
        const mesure = await enregistrerArrosageMesure({ userId, cultureIds: enPlace.ids, litres: Number(body.litres), notes })
        if (!mesure.ok) {
          return NextResponse.json({ error: mesure.erreur }, { status: mesure.erreur === 'Culture non trouvée' ? 404 : 400 })
        }
        return NextResponse.json({ success: true, ...mesure })
      }
      const result = await enregistrerArrosageCultures({
        userId,
        cultureIds: enPlace.ids,
        notes,
      })
      // Aucune culture du compte parmi celles demandées (page périmée,
      // exploitation changée dans un autre onglet) : rien n'a été noté, la
      // réponse ne dit plus « succès ». Comme les deux autres voies.
      if (result.cultureIds.length === 0) {
        return NextResponse.json({ error: 'Culture non trouvée' }, { status: 404 })
      }
      return NextResponse.json({
        success: true,
        ...result,
        date: result.dateEffective,
      })
    }

    // Arrosage simple ou toggle aIrriguer
    if (typeof cultureId !== 'number') {
      return NextResponse.json(
        { error: 'ID de culture requis' },
        { status: 400 }
      )
    }

    // Noter l'arrosage
    if (marquerArrosage) {
      const result = await enregistrerArrosageCultures({
        userId,
        cultureIds: [cultureId],
      })
      if (result.culturesMisesAJour === 0) {
        return NextResponse.json(
          { error: 'Culture non trouvée' },
          { status: 404 }
        )
      }
      return NextResponse.json({
        success: true,
        ...result,
        date: result.dateEffective,
      })
    }

    // Toggle aIrriguer : la coche est une valeur explicite. Absente, la mise à
    // jour était vide et rendait « succès » ; autre chose, Prisma levait (500).
    if (typeof aIrriguer !== 'boolean') {
      return NextResponse.json({ error: 'Valeur « à irriguer » requise (vrai ou faux)' }, { status: 400 })
    }
    const culture = await prisma.culture.findFirst({
      where: { id: cultureId, userId },
      select: { id: true },
    })
    if (!culture) {
      return NextResponse.json(
        { error: 'Culture non trouvée' },
        { status: 404 }
      )
    }

    const updated = await prisma.culture.update({
      where: { id: culture.id },
      // Hors formulaire de fiche : la version n'avance pas (pas de faux refus).
      data: { aIrriguer },
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('PATCH /api/cultures/irriguer error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// ── POST ────────────────────────────────────────────────────
// Arrosage avec ses litres : il crée une intervention, un second envoi la rend.

// La réponse gardée d'un arrosage ne vaut que si son intervention existe encore : supprimée
// depuis (Interventions, annulation rapide), le même envoi le dit au lieu de l'annoncer noté.
export const POST = creationRejouable(PATCH, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.interventionId : null
    return typeof id !== 'number' || (await prisma.intervention.count({ where: { id, userId } })) > 0
  },
})

// ── DELETE ──────────────────────────────────────────────────
// Supprime un arrosage noté (ligne « via Irrigations » du registre).

export async function DELETE(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const refus = refusSiLectureSeule(session)
  if (refus) return refus

  try {
    const userId = getUserId(session)
    const traceId = Number(new URL(request.url).searchParams.get('traceId'))
    if (!Number.isInteger(traceId) || traceId <= 0) {
      return NextResponse.json({ error: 'traceId requis' }, { status: 400 })
    }
    const result = await supprimerArrosageNote({ userId, traceId })
    if (!result.supprime) {
      return NextResponse.json({ error: 'Arrosage noté introuvable' }, { status: 404 })
    }
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error('DELETE /api/cultures/irriguer error:', error)
    return NextResponse.json({ error: "Impossible de supprimer l'arrosage" }, { status: 500 })
  }
}
