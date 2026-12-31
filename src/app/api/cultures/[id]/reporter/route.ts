/**
 * POST /api/cultures/[id]/reporter — reporter une étape non faite à une
 * nouvelle date, en décalant le reste du cycle du même nombre de jours.
 *
 * Friction 2026-08-23 : sans action de report là où le retard s'affiche, un
 * maraîcher a supprimé ses cultures en retard puis recréé les mêmes variétés à
 * dates fraîches. Le calcul vit dans lib/cultures/report.ts (testé) ; cette
 * route ne fait que l'appliquer sous les gardes habituelles, dont le contrôle
 * d'occupation de la planche (400 si le cycle reporté la fait déborder).
 */

import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { refusSiLectureSeule } from '@/lib/exploitation/garde-session'
import { CHAMP_DATE_ETAPE, OPTIONS_TRANSACTION_CULTURE, SELECT_ETAPES, jourCivilLocal, verrouillerCultures } from '@/lib/cultures/execution'
import { CHAMP_PAR_ETAPE, ecrituresReport } from '@/lib/cultures/report'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { MESSAGE_JOUR_INEXISTANT, jourCivilInexistant } from '@/lib/validations/jour-reel'
import { invalidateKpi } from '@/lib/kpi'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import {
  SELECT_ETAT_OCCUPATION,
  controlerOccupationModification,
  verrouillerOccupationExploitation,
} from '@/lib/cultures/occupation-modification'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type RouteParams = { params: Promise<{ id: string }> }

const reportSchema = z.object({
  etape: z.enum(['semis', 'plantation', 'recolte']),
  date: z.union([z.string(), z.date()]),
  // Jour de cette étape quand l'écran a ouvert le report (`null` : aucune date affichée).
  // Absent (écran d'avant la mise à jour, application) : rien n'est comparé, comme avant.
  dateVue: z.union([z.string(), z.date()]).nullable().optional(),
})

const LIBELLE_ETAPE = { semis: 'Le semis', plantation: 'La plantation', recolte: 'La récolte' } as const
const jourFr = (date: Date) => new Date(jourCivilLocal(date)).toISOString().slice(0, 10).split('-').reverse().join('/')

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const refus = refusSiLectureSeule(session)
  if (refus) return refus

  try {
    const { id } = await params
    const cultureId = parseInt(id)
    if (isNaN(cultureId)) {
      return NextResponse.json({ error: 'ID de culture invalide' }, { status: 400 })
    }

    const parse = reportSchema.safeParse(await request.json())
    if (!parse.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parse.error.flatten() },
        { status: 400 }
      )
    }
    const nouvelleDate = new Date(parse.data.date)
    if (Number.isNaN(nouvelleDate.getTime()) || jourCivilInexistant(parse.data.date)) {
      return NextResponse.json({ error: jourCivilInexistant(parse.data.date) ? MESSAGE_JOUR_INEXISTANT : 'Date invalide' }, { status: 400 })
    }
    const dateVue = parse.data.dateVue == null ? parse.data.dateVue : new Date(parse.data.dateVue)
    if (dateVue && Number.isNaN(dateVue.getTime())) {
      return NextResponse.json({ error: 'Date affichée illisible' }, { status: 400 })
    }

    // Contre-revue PR #73 (revue-adv-97) : le report déplace tout le cycle et
    // pouvait poser la culture sur une planche pleine que le PATCH refuse.
    // Relecture, calcul, contrôle de l'état final et écriture se font dans une
    // transaction, sous le verrou d'exploitation commun aux mutations
    // d'occupation (POST, PUT, PATCH, bulk-fait).
    // Contre-revue adverse 2 (2026-11-15) : « l'étape n'est pas faite » était
    // lu hors du verrou commun des étapes ; un PUT qui la cochait pendant ce
    // temps voyait ensuite son étape faite redatée dans le futur par le report.
    // Ordre global : exploitation PUIS culture, tous deux AVANT la lecture.
    const userId = session!.user.id
    const issue = await prisma.$transaction(async (tx) => {
      await verrouillerOccupationExploitation(tx, userId)
      await verrouillerCultures(tx, userId, [cultureId])
      const culture = await tx.culture.findUnique({
        where: { id: cultureId, userId },
        select: {
          ...SELECT_ETAT_OCCUPATION,
          aIrriguer: true,
          ...SELECT_ETAPES,
        },
      })
      if (!culture) {
        return { reponse: NextResponse.json({ error: `Culture #${id} non trouvée` }, { status: 404 }) }
      }

      // Fiche du 2026-12-31 : le report demandé sur le téléphone à partir du semis du 31 décembre
      // arrivait après celui du bureau (9 janvier) et ramenait tout le cycle une semaine plus tôt.
      // Le report déplace l'échéance que l'écran montrait : déplacée depuis, il ne s'applique pas,
      // et la réponse dit où elle est maintenant. Les autres champs de la fiche ne comptent pas.
      if (dateVue !== undefined) {
        const actuelle = culture[CHAMP_DATE_ETAPE[CHAMP_PAR_ETAPE[parse.data.etape]]] ?? null
        const inchangee = dateVue && actuelle ? jourCivilLocal(dateVue) === jourCivilLocal(actuelle) : dateVue === actuelle
        // Réponse perdue, même report redemandé : l'échéance est déjà au jour voulu, rien n'est décalé une seconde fois.
        // Seulement si ce report resterait permis : une étape cochée faite ou une culture terminée entre-temps
        // n'est pas « déjà reportée », l'écran doit la relire (contre-relecture du 2026-12-31).
        if (!inchangee && actuelle && jourCivilLocal(actuelle) === jourCivilLocal(nouvelleDate) && ecrituresReport(culture, parse.data.etape, nouvelleDate).ok) {
          const maj = await tx.culture.findUniqueOrThrow({ where: { id: cultureId, userId }, include: { espece: true, variete: true, planche: true } })
          return { maj, decalages: [], dejaReportee: true }
        }
        if (!inchangee) {
          return { reponse: NextResponse.json({
            error: `${LIBELLE_ETAPE[parse.data.etape]} a été déplacé${parse.data.etape === 'semis' ? '' : 'e'} depuis l’ouverture du report${actuelle ? ` : ${parse.data.etape === 'semis' ? 'il' : 'elle'} est maintenant au ${jourFr(actuelle)}` : ''}. Rien n’est reporté. Vérifiez le calendrier, puis reportez de nouveau si besoin.`,
            code: CODE_FICHE_CHANGEE, dateActuelle: actuelle,
          }, { status: 409 }) }
        }
      }

      const resultat = ecrituresReport(culture, parse.data.etape, nouvelleDate)
      if (!resultat.ok) {
        return { reponse: NextResponse.json({ error: resultat.erreur }, { status: 400 }) }
      }

      const { refus } = await controlerOccupationModification(tx, userId, culture,
        { ...culture, ...resultat.ecritures })
      if (refus) return { reponse: NextResponse.json(refus, { status: 400 }) }

      const maj = await tx.culture.update({
        where: { id: cultureId, userId },
        data: { ...resultat.ecritures, ...INCREMENT_VERSION },
        include: { espece: true, variete: true, planche: true },
      })
      return { maj, decalages: resultat.decalages }
    }, OPTIONS_TRANSACTION_CULTURE)
    if (issue.reponse) return issue.reponse

    invalidateKpi(userId)

    return NextResponse.json({
      culture: masquerReferentielsEmbarques(issue.maj, userId),
      decalages: issue.decalages,
      ...('dejaReportee' in issue ? { dejaReportee: true } : {}),
    })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/cultures/[id]/reporter error:', error)
    return NextResponse.json(
      { error: "Erreur lors du report de l'étape" },
      { status: 500 }
    )
  }
}
