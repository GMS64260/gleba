/**
 * API Route pour le calendrier
 * GET /api/calendrier?start=&end=
 * Retourne les événements (semis, plantations, récoltes, arrosages notés) pour une période.
 *
 * Arrosage : depuis la refonte du 2026-10-10, plus aucun passage n'est planifié
 * d'avance. Le calendrier montre les arrosages NOTÉS (historique) ; le besoin
 * du jour vit dans les tâches (`src/lib/irrigation/a-arroser.ts`).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import prisma from '@/lib/prisma'
import { jourCivilLocalISO } from '@/lib/irrigation-meteo-decision'
import { whereArrosageNote } from '@/lib/irrigation/arrosages-notes'
import { lieuIntervention } from '@/lib/planches/resolution'
import { uniteQuantiteRecolte } from '@/lib/recolte/projection'
import { chargerSurchargesRendement, rendementEffectif } from '@/lib/recolte/rendement-effectif'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)

    const startStr = searchParams.get('start')
    const endStr = searchParams.get('end')

    if (!startStr || !endStr) {
      return NextResponse.json(
        { error: 'Dates start et end requises' },
        { status: 400 }
      )
    }

    const { gte: start, lte: end } = bornesPeriode(startStr, endStr)
    if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return NextResponse.json({ error: 'Dates start et end illisibles' }, { status: 400 })
    }

    // Récupérer toutes les cultures avec des dates dans la période
    const [culturesAvecSemis, culturesAvecPlantation, culturesAvecRecolte, irrigationsPlanifiees] = await Promise.all([
      // Semis
      prisma.culture.findMany({
        where: {
          userId,
          dateSemis: {
            gte: start,
            lte: end,
          },
        },
        select: {
          id: true,
          especeId: true,
          varieteId: true,
          dateSemis: true,
          semisFait: true,
          version: true,
          espece: {
            select: { couleur: true, nom: true },
          },
          variete: {
            select: { nom: true },
          },
          planche: {
            select: { nom: true, ilot: true },
          },
        },
      }),
      // Plantations
      prisma.culture.findMany({
        where: {
          userId,
          datePlantation: {
            gte: start,
            lte: end,
          },
        },
        select: {
          id: true,
          especeId: true,
          varieteId: true,
          datePlantation: true,
          plantationFaite: true,
          version: true,
          espece: {
            select: { couleur: true, nom: true },
          },
          variete: {
            select: { nom: true },
          },
          planche: {
            select: { nom: true, ilot: true },
          },
        },
      }),
      // Récoltes
      prisma.culture.findMany({
        where: {
          userId,
          dateRecolte: {
            gte: start,
            lte: end,
          },
        },
        select: {
          id: true,
          especeId: true,
          varieteId: true,
          dateRecolte: true,
          recolteFaite: true,
          version: true,
          espece: {
            select: { couleur: true, nom: true, rendement: true, uniteRendement: true },
          },
          variete: {
            select: { nom: true },
          },
          planche: {
            select: { nom: true, ilot: true },
          },
        },
      }),
      // Arrosages notés de la période (traces closes)
      prisma.irrigationPlanifiee.findMany({
        where: {
          userId,
          ...whereArrosageNote(),
          dateEffective: {
            gte: start,
            lte: end,
          },
        },
        include: {
          culture: {
            select: {
              id: true,
              especeId: true,
              varieteId: true,
              espece: {
                select: { couleur: true, nom: true, besoinEau: true },
              },
              variete: {
                select: { nom: true },
              },
              planche: {
                select: {
                  nom: true,
                  ilot: true,
                },
              },
            },
          },
        },
      }),
    ])

    // Unité de saisie d'une récolte (kg, tige, pièce, botte), surcharge de la
    // ferme comprise : la même que `POST /api/recoltes` figera sur la ligne.
    // Le dialogue du calendrier affichait « kg » en dur (2026-10-20).
    const surchargesRendement = await chargerSurchargesRendement(
      userId,
      Array.from(new Set(culturesAvecRecolte.map((c) => c.especeId))),
    )

    // D391 — un arrosage mesuré (« Noter l'arrosage » avec une quantité) est une
    // intervention réalisée, pas une trace d'irrigation : le calendrier ne lisait
    // que les traces et ne montrait pas ce passage. Mêmes sources que le moteur
    // d'arrosage (`arrosages-saisis`).
    const arrosagesMesures = await prisma.intervention.findMany({
      where: { userId, type: { equals: 'arrosage', mode: 'insensitive' }, fait: true, date: { gte: start, lte: end } },
      select: { id: true, date: true, cultureId: true, plancheId: true },
    })
    const idsCulturesArrosees = Array.from(new Set(arrosagesMesures.map((a) => a.cultureId).filter((id): id is number => id != null)))
    const refsPlanchesArrosees = Array.from(new Set(arrosagesMesures.map((a) => a.plancheId).filter((p): p is string => Boolean(p))))
    const [culturesArrosees, planchesArrosees] = await Promise.all([
      idsCulturesArrosees.length
        ? prisma.culture.findMany({
            where: { userId, id: { in: idsCulturesArrosees } },
            select: { id: true, especeId: true, espece: { select: { couleur: true, nom: true } }, planche: { select: { nom: true, ilot: true } } },
          })
        : [],
      refsPlanchesArrosees.length
        ? prisma.planche.findMany({
            // La référence stockée est l'identifiant, ou le nom pour une saisie ancienne.
            where: { userId, OR: [{ id: { in: refsPlanchesArrosees } }, { nom: { in: refsPlanchesArrosees } }] },
            select: { id: true, nom: true, ilot: true },
          })
        : [],
    ])

    type PassageArrosage = {
      id: number
      date: Date
      culture: { id: number; especeId: string; espece: { couleur: string | null; nom: string | null } | null } | null
      planche: { nom: string; ilot: string | null } | null
    }
    const passages: PassageArrosage[] = [
      ...irrigationsPlanifiees.map((irr) => ({
        id: irr.id,
        date: irr.dateEffective ?? irr.datePrevue,
        culture: { id: irr.culture.id, especeId: irr.culture.especeId, espece: irr.culture.espece },
        planche: irr.culture.planche,
      })),
      ...arrosagesMesures.flatMap((a): PassageArrosage[] => {
        const culture = a.cultureId != null ? culturesArrosees.find((c) => c.id === a.cultureId) ?? null : null
        // Le lieu enregistré, comme au registre et dans le calcul de l'eau : la culture déplacée ensuite faisait
        // croire la seconde serre arrosée (fiche du 2027-01-01). Sa planche du moment ne sert qu'à défaut.
        const enregistree = a.plancheId ? planchesArrosees.find((p) => p.id === a.plancheId) ?? planchesArrosees.find((p) => p.nom === a.plancheId) : undefined
        const planche = lieuIntervention(a.plancheId, enregistree, culture?.planche)
        if (!culture && !planche) return []
        // Identifiant négatif : il ne se confond pas avec celui d'une trace.
        return [{ id: -a.id, date: a.date, culture: culture ? { id: culture.id, especeId: culture.especeId, espece: culture.espece } : null, planche }]
      }),
    ]

    // Un passage arrose toute la planche : un événement par planche et par jour.
    const parPlancheJour = new Map<string, PassageArrosage[]>()
    for (const passage of passages) {
      const jour = jourCivilLocalISO(passage.date)
      const cle = `${passage.planche?.nom ?? `culture:${passage.culture?.id}`}:${jour}`
      parPlancheJour.set(cle, [...(parPlancheJour.get(cle) ?? []), passage])
    }
    const irrigationEvents = Array.from(parPlancheJour.values()).map((groupe) => {
      // Une trace d'abord : son identifiant et sa culture servent de référence.
      const i = groupe.find((g) => g.id > 0) ?? groupe[0]
      const cultures = groupe.flatMap((g) => (g.culture ? [g.culture] : []))
      const reference = i.culture ?? cultures[0] ?? null
      const especes = Array.from(new Set(cultures.map((c) => c.espece?.nom ?? c.especeId)))
      return {
        id: i.id,
        type: 'irrigation' as const,
        especeId: reference?.especeId ?? '',
        varieteId: null,
        plancheName: i.planche?.nom || null,
        ilot: i.planche?.ilot || null,
        date: i.date.toISOString(),
        fait: true,
        couleur: reference?.espece?.couleur || null,
        especeNom: especes.join(' + ') || 'Arrosage',
        varieteNom: null,
        cultureId: reference?.id ?? null,
        cultureIds: Array.from(new Set(cultures.map((c) => c.id))),
      }
    })

    // Formater les événements.
    const events = [
      ...culturesAvecSemis.map(c => ({
        id: c.id,
        type: 'semis' as const,
        especeId: c.especeId,
        varieteId: c.varieteId || null,
        plancheName: c.planche?.nom || null,
        ilot: c.planche?.ilot || null,
        date: c.dateSemis?.toISOString() || '',
        fait: c.semisFait,
        version: c.version,
        couleur: c.espece?.couleur || null,
        especeNom: c.espece?.nom ?? c.especeId,
        varieteNom: c.variete?.nom ?? c.varieteId ?? null,
      })),
      ...culturesAvecPlantation.map(c => ({
        id: c.id,
        type: 'plantation' as const,
        especeId: c.especeId,
        varieteId: c.varieteId || null,
        plancheName: c.planche?.nom || null,
        ilot: c.planche?.ilot || null,
        date: c.datePlantation?.toISOString() || '',
        fait: c.plantationFaite,
        version: c.version,
        couleur: c.espece?.couleur || null,
        especeNom: c.espece?.nom ?? c.especeId,
        varieteNom: c.variete?.nom ?? c.varieteId ?? null,
      })),
      ...culturesAvecRecolte.map(c => ({
        id: c.id,
        type: 'recolte' as const,
        especeId: c.especeId,
        varieteId: c.varieteId || null,
        plancheName: c.planche?.nom || null,
        ilot: c.planche?.ilot || null,
        date: c.dateRecolte?.toISOString() || '',
        fait: c.recolteFaite,
        version: c.version,
        couleur: c.espece?.couleur || null,
        especeNom: c.espece?.nom ?? c.especeId,
        varieteNom: c.variete?.nom ?? c.varieteId ?? null,
        unite: uniteQuantiteRecolte(
          rendementEffectif(c.espece, surchargesRendement.get(c.especeId)).uniteRendement,
        ),
      })),
      ...irrigationEvents,
    ]

    // Trier par date
    events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    return NextResponse.json({
      events,
      stats: {
        semis: culturesAvecSemis.length,
        plantations: culturesAvecPlantation.length,
        recoltes: culturesAvecRecolte.length,
        irrigations: irrigationEvents.length,
        total: events.length,
      },
    })
  } catch (error) {
    console.error('GET /api/calendrier error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération du calendrier', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
