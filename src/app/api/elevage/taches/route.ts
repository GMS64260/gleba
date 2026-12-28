/**
 * API Taches Elevage - Vue calendrier hebdomadaire
 * GET /api/elevage/taches?start=ISO&end=ISO
 */

import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import prisma from '@/lib/prisma'
import { oeufsAttendusJour } from '@/lib/elevage/taux-ponte'
import {
  calculerTetesNonPondeuses,
  effectifPondeuses,
  effectifsPondeursLots,
  estEspecePondeuse,
  WHERE_ESPECE_PONDEUSE,
} from '@/lib/elevage/pondeuses'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { chargerFenetresMiseBas } from '@/lib/elevage/fenetre-mise-bas'
import { remiseVente } from '@/lib/elevage/attentes'
import { sqlSoinAnimalPresent, whereSoinAnimalPresent, injectionsHorsSoinsListes } from '@/lib/elevage/soins-a-faire'
import {
  compterEcheancesSoins,
  echeanceSoinAFaire,
  jourCivil,
  trierParEcheanceSoin,
} from '@/lib/elevage/echeances-soins'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const startStr = searchParams.get('start')
    const endStr = searchParams.get('end')
    // `retards=1` (dashboard) : ajoute les soins planifiés non faits ANTÉRIEURS
    // à la fenêtre. QA 2026-09-28 : deux traitements en retard de 35 et 40 j
    // sortaient de la fenêtre de ±30 j et disparaissaient des priorités.
    const retards = searchParams.get('retards') === '1'

    const userId = session.user.id
    const now = new Date()

    // Defaut : semaine courante
    // Jours civils compris (`bornesPeriode`) : un soin du lundi, stocké à minuit
    // UTC, sortait de la semaine demandée depuis les Antilles.
    const demandees = bornesPeriode(startStr, endStr)
    const start = demandees.gte ?? new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + 1)
    const end = demandees.lte ?? new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return NextResponse.json({ error: 'Dates start et end illisibles' }, { status: 400 })
    }

    // Scoping optionnel par filière d'atelier (modes d'élevage).
    const filiere = searchParams.get('filiere')
    const animLotFiliere: Prisma.SoinAnimalWhereInput[] = filiere
      ? [{ OR: [{ animal: { especeAnimale: { filiere } } }, { lot: { especeAnimale: { filiere } } }] }]
      : []
    const lotFiliere = filiere ? { lot: { especeAnimale: { filiere } } } : {}

    const [soins, productions, consommations, lotsTous, animauxPondeurs] = await Promise.all([
      // Soins prevus ou faits dans la periode
      prisma.soinAnimal.findMany({
        where: {
          userId,
          OR: [
            // Un soin à faire appartient à la semaine de son rappel, un soin fait
            // à celle de sa réalisation : jamais aux deux (D118).
            { fait: false, datePrevue: { gte: start, lte: end } },
            { datePrevue: null, date: { gte: start, lte: end } },
            { fait: true, date: { gte: start, lte: end } },
            ...(retards
              ? [
                  { fait: false, datePrevue: { lt: start } },
                  // Soin à faire sans rappel : en retard depuis sa propre date.
                  { fait: false, datePrevue: null, date: { lt: start } },
                ]
              : []),
          ],
          AND: [
            ...animLotFiliere,
            // Ticket cmv294whk — un soin à faire d'un animal mort, vendu ou
            // abattu n'est plus une action ; un soin fait reste dans l'historique.
            { OR: [{ fait: true }, whereSoinAnimalPresent()] },
          ],
        },
        include: {
          animal: { select: { id: true, nom: true, identifiant: true } },
          lot: { select: { id: true, nom: true } },
        },
        orderBy: { date: 'asc' },
      }),

      // Productions oeufs de la periode
      prisma.productionOeuf.findMany({
        where: {
          userId,
          date: { gte: start, lte: end },
          ...lotFiliere,
        },
        include: {
          lot: { select: { id: true, nom: true } },
        },
        orderBy: { date: 'asc' },
      }),

      // Consommations aliments de la periode
      prisma.consommationAliment.findMany({
        where: {
          userId,
          date: { gte: start, lte: end },
          ...lotFiliere,
        },
        include: {
          aliment: { select: { id: true, nom: true } },
          lot: { select: { id: true, nom: true } },
        },
        orderBy: { date: 'asc' },
      }),

      // Lots avec effectif réel > 0 (estimation collecte).
      // Bug cmp8s0izb (Marc 2026-05-16) — on filtrait sur statut='actif'
      // uniquement, donc un lot "Pondeuses 2026" mal réformé (statut=termine
      // mais cheptel non transféré) sortait du calcul et le taux de ponte
      // tombait à 0/jour → "Taux collecte sem. —". On inclut tout lot dont
      // l'effectif est > 0 quel que soit le statut.
      // Revue 2026-10-20 — « effectif » = effectif reconstitué, filtré plus bas
      // après reconstitution : le compteur stocké `quantiteActuelle` dérive
      // dans les deux sens (lot à 0 dont les têtes sont des fiches nominatives
      // rattachées ; fiche morte qui ne le décrémente pas).
      prisma.lotAnimaux.findMany({
        where: { userId },
        include: {
          especeAnimale: {
            select: { ponteAnnuelle: true, production: true, type: true, nom: true, dureeElevage: true },
          },
        },
      }),

      // Review caprin 2026-07-21 — pondeuses gérées en ANIMAUX individuels (hors
      // lot), pour un flag `aPonte` fondé sur le cheptel (indépendant de la
      // semaine) : évite que le Calendrier masque les KPI œufs d'un aviculteur
      // en individuel une semaine sans collecte saisie.
      prisma.animal.count({
        where: {
          userId,
          statut: 'actif',
          especeAnimale: WHERE_ESPECE_PONDEUSE,
        },
      }),
    ])

    const effectifsLots = await reconstituerEffectifsLots(userId, lotsTous)
    const effectifLot = (lot: { id: number; quantiteActuelle: number }) =>
      effectifsLots.get(lot.id)?.effectifCalcule ?? lot.quantiteActuelle
    const lotsActifs = lotsTous.filter((lot) => effectifLot(lot) > 0)

    // QA caprin cms1vevyb — mises-bas prévues et tarissements des saillies
    // gestantes dans la fenêtre affichée : le toast « alertes activées »
    // promettait ces événements dans le calendrier, ils n'existaient nulle
    // part. Servis depuis les saillies (aucune duplication de données).
    const sailliesFenetre = await prisma.saillie.findMany({
      where: {
        userId,
        statut: 'Gestante',
        OR: [
          { dateMiseBasAttendue: { gte: start, lte: end } },
          { dateTarissementPrevue: { gte: start, lte: end } },
        ],
        ...(filiere ? { femelle: { especeAnimale: { filiere } } } : {}),
      },
      select: {
        id: true,
        dateMiseBasAttendue: true,
        dateTarissementPrevue: true,
        femelle: { select: { id: true, nom: true, identifiant: true } },
      },
    })
    // Fenêtres de mise-bas des campagnes de lutte (friction 2026-08-14) : en
    // monte naturelle de groupe, aucune saillie individuelle n'existe — le
    // calendrier marque le début et la fin de la fenêtre projetée.
    const fenetresMiseBas = await chargerFenetresMiseBas(userId, { filiere })
    const dansFenetreAffichee = (d: Date) => d >= start && d <= end
    const reproduction = [
      ...sailliesFenetre
        .filter((s) => s.dateMiseBasAttendue && s.dateMiseBasAttendue >= start && s.dateMiseBasAttendue <= end)
        .map((s) => ({
          id: `mb-${s.id}`,
          kind: 'mise_bas' as const,
          date: s.dateMiseBasAttendue,
          femelle: s.femelle,
        })),
      ...sailliesFenetre
        .filter((s) => s.dateTarissementPrevue && s.dateTarissementPrevue >= start && s.dateTarissementPrevue <= end)
        .map((s) => ({
          id: `tar-${s.id}`,
          kind: 'tarissement' as const,
          date: s.dateTarissementPrevue as Date,
          femelle: s.femelle,
        })),
      ...fenetresMiseBas
        .filter((f) => dansFenetreAffichee(f.debut))
        .map((f) => ({
          id: `fmb-debut-${f.campagneId}`,
          kind: 'fenetre_mise_bas' as const,
          date: f.debut,
          femelle: null,
          libelle: `Début estimé — ${f.nom}${f.especeNom ? ` · ${f.especeNom}` : ''}`,
        })),
      ...fenetresMiseBas
        .filter((f) => dansFenetreAffichee(f.fin) && f.fin.getTime() !== f.debut.getTime())
        .map((f) => ({
          id: `fmb-fin-${f.campagneId}`,
          kind: 'fenetre_mise_bas' as const,
          date: f.fin,
          femelle: null,
          libelle: `Fin estimée — ${f.nom}${f.especeNom ? ` · ${f.especeNom}` : ''}`,
        })),
    ]
    const injectionsLues = await prisma.$queryRaw<Array<{
      injectionId: string
      soinId: number
      numero: number
      nombreInjections: number
      soinFait: boolean
      soinDatePrevue: Date | null
      datePrevue: Date
      dateRealisee: Date | null
      statut: string
      type: string
      description: string | null
      produit: string | null
      dose: string | null
      voie: string | null
      finAttenteLait: Date | null
      finAttenteOeufs: Date | null
      finAttenteViande: Date | null
      cout: number | null
      animalId: number | null
      animalNom: string | null
      animalIdentifiant: string | null
      lotId: number | null
      lotNom: string | null
    }>>`
      SELECT i.id AS "injectionId", i.soin_id AS "soinId", i.numero,
             (
               SELECT COUNT(*) FROM injections_soins protocole
               WHERE protocole.soin_id = i.soin_id AND protocole.statut <> 'annulee'
             )::int AS "nombreInjections",
             i.date_prevue AS "datePrevue", i.date_realisee AS "dateRealisee", i.statut,
             s.fait AS "soinFait", s.date_prevue AS "soinDatePrevue",
             s.type, s.description, s.produit, s.dose, s.voie, s.cout,
             s.fin_attente_lait AS "finAttenteLait", s.fin_attente_viande AS "finAttenteViande",
             s.fin_attente_oeufs AS "finAttenteOeufs",
             s.animal_id AS "animalId", a.nom AS "animalNom", a.identifiant AS "animalIdentifiant",
             s.lot_id AS "lotId", l.nom AS "lotNom"
      FROM injections_soins i
      JOIN soins_animaux s ON s.id = i.soin_id
      LEFT JOIN animaux a ON a.id = s.animal_id
      LEFT JOIN lots_animaux l ON l.id = s.lot_id
      WHERE i.user_id = ${userId}
        AND (
          -- Une injection faite se range au jour de sa réalisation, comme un soin fait.
          (CASE WHEN i.statut = 'realisee' THEN COALESCE(i.date_realisee, i.date_prevue) ELSE i.date_prevue END
            BETWEEN ${start} AND ${end})
          OR ${retards ? Prisma.sql`(i.statut = 'a_faire' AND i.date_prevue < ${start})` : Prisma.sql`FALSE`}
        )
        AND (i.statut <> 'a_faire' OR ${sqlSoinAnimalPresent})
        AND (
          ${filiere}::text IS NULL
          OR a.espece_animale_id IN (SELECT espece_animale FROM especes_animales WHERE filiere = ${filiere})
          OR l.espece_animale_id IN (SELECT espece_animale FROM especes_animales WHERE filiere = ${filiere})
        )
      ORDER BY i.date_prevue
    `

    // L'unique injection d'un soin simple déjà listé n'est pas une ligne de
    // plus : c'est le soin lui-même (D94).
    const injections = injectionsHorsSoinsListes(injectionsLues, soins.map((s) => s.id))

    // Stats de la periode — QA caprin cms1v9e3a : compter les MÊMES objets
    // que ceux affichés (injections incluses, soins parents dédoublonnés),
    // sinon la carte « Soins à faire » contredit la liste juste en dessous.
    const soinsSansInjections = soins.filter((s) => !injections.some((i) => i.soinId === s.id))
    const injectionsActives = injections.filter((i) => i.statut !== 'annulee')
    const soinsFaits =
      soinsSansInjections.filter((s) => s.fait).length +
      injectionsActives.filter((i) => i.statut === 'realisee').length
    const soinsTotal = soinsSansInjections.length + injectionsActives.length
    // QA 2026-10-19 — retards et échéances à venir des MÊMES lignes à faire que
    // la liste « Soins à faire » du dashboard : la tuile « Soins à planifier »
    // et le bandeau les lisent ici au lieu de recompter à part (`/stats`).
    const echeancesSoins = compterEcheancesSoins(
      [
        ...soinsSansInjections.filter((s) => !s.fait).map((s) => echeanceSoinAFaire(s)),
        ...injectionsActives.filter((i) => i.statut !== 'realisee').map((i) => i.datePrevue),
      ],
      jourCivil(now) ?? '',
    )
    const totalOeufs = productions.reduce((s, p) => s + p.quantite, 0)
    const totalConsoKg = consommations.reduce((s, c) => s + c.quantite, 0)

    // Estimation production quotidienne attendue — BUG #3 (audit Julien
    // 15/05/2026) : avant on faisait simplement `ponteAnnuelle / 365 ×
    // effectif` ce qui donnait « ~14/jour » figé en hiver comme en été
    // pour 29 Marans. On utilise désormais le référentiel saisonnier
    // (lib/elevage/taux-ponte.ts) qui ajuste au mois courant et à la race
    // (Marans, Sussex, etc.).
    const refDate = end < now ? end : now
    // QA cmv5jfsol — même effectif pondeur que /stats et /lots : effectif
    // reconstitué du lot (et non plus `quantiteActuelle` brut, qui ignore les
    // fiches nominatives rattachées) moins les jeunes nés dans le lot et les
    // fiches mâles ou trop jeunes. L'effectif reconstitué est celui déjà
    // calculé pour retenir les lots vivants.
    const lotsPondeurs = lotsActifs.filter(l => estEspecePondeuse(l.especeAnimale.production, l.especeAnimale.type))
    const tetesNonPondeuses = await calculerTetesNonPondeuses(userId, lotsPondeurs, refDate)
    let estimationOeufsJour = lotsPondeurs.reduce((sum, lot) => sum + oeufsAttendusJour(
      effectifPondeuses(effectifLot(lot), tetesNonPondeuses.get(lot.id)),
      lot.especeAnimale.nom,
      refDate,
    ), 0)

    // Bug #9 — Si on dispose d'un historique significatif (>= 14 jours
    // avec ponte), on pondère 50/50 avec la moyenne observée pour ne pas
    // afficher un attendu qui contredit la réalité du terrain. Empêche le
    // ressenti "valeur figée à 23/jour alors que je collecte 10/jour".
    // Même référence que le modèle : aucune collecte ultérieure à la semaine consultée.
    const debutHistorique = new Date(refDate.getTime() - 60 * 86_400_000)
    const historiqueOeufs = await prisma.productionOeuf.findMany({
      where: { userId, date: { gte: debutHistorique, lte: refDate } },
      select: { date: true, quantite: true },
    })
    let estimationSource: 'theorique' | 'historique' | 'mixte' = 'theorique'
    if (historiqueOeufs.length > 0) {
      const datesUniques = new Set(historiqueOeufs.map(o => o.date.toISOString().split('T')[0]))
      const jours = datesUniques.size
      const moyenneObservee = historiqueOeufs.reduce((s, p) => s + p.quantite, 0) / Math.max(1, jours)
      if (jours >= 14 && estimationOeufsJour > 0) {
        estimationOeufsJour = (estimationOeufsJour + moyenneObservee) / 2
        estimationSource = 'mixte'
      } else if (estimationOeufsJour === 0 && moyenneObservee > 0) {
        estimationOeufsJour = moyenneObservee
        estimationSource = 'historique'
      }
    }

    // Bug cmp8s0izb (Marc 2026-05-16) — Fallback : si on a des collectes
    // mais aucun lot productif (effectifs à 0), on retombe sur les lots
    // qui ont produit des œufs dans la période en utilisant quantiteInitiale
    // comme proxy. Évite "Taux collecte —" alors que 76 œufs collectés.
    if (estimationOeufsJour === 0 && totalOeufs > 0) {
      const lotIdsProductifs = Array.from(
        new Set(productions.map((p) => p.lot?.id).filter((x): x is number => typeof x === 'number'))
      )
      if (lotIdsProductifs.length > 0) {
        const lotsProductifs = await prisma.lotAnimaux.findMany({
          where: { userId, id: { in: lotIdsProductifs } },
          include: { especeAnimale: { select: { ponteAnnuelle: true, production: true, type: true, nom: true, dureeElevage: true } } },
        })
        // QA cmv5jfsol — le repli retranche lui aussi les têtes non pondeuses,
        // sinon un lot de jeunes à qui des œufs ont été imputés recompterait
        // ses poussins à plein.
        const effectifsProductifs = await effectifsPondeursLots(
          userId,
          lotsProductifs.filter(l => estEspecePondeuse(l.especeAnimale.production, l.especeAnimale.type)),
          refDate,
        )
        estimationOeufsJour = lotsProductifs.reduce((sum, lot) => {
          const e = effectifsProductifs.get(lot.id)
          if (!e) return sum
          const effectif = e.effectifPondeuses > 0
            ? e.effectifPondeuses
            : Math.max(0, lot.quantiteInitiale - e.tetesNonPondeuses)
          return sum + oeufsAttendusJour(effectif, lot.especeAnimale.nom, refDate)
        }, 0)
      }
    }

    return NextResponse.json({
      reproduction: reproduction.map((r) => ({
        id: r.id,
        kind: r.kind,
        date: r.date,
        femelle: r.femelle,
        // Début ou fin de quelle campagne de mises bas : le libellé construit
        // plus haut se perdait dans cette projection (équipe debug, D299).
        ...('libelle' in r && r.libelle ? { libelle: r.libelle } : {}),
      })),
      // Revue 2026-10-19 : un seul ordre, par échéance (plus en retard d'abord),
      // soins et injections mêlés, avant toute troncature côté écran.
      soins: trierParEcheanceSoin([
        ...soinsSansInjections
          .map(s => ({
        id: s.id,
        // Un soin fait se range au jour de sa réalisation.
        date: s.fait ? s.date : (s.datePrevue || s.date),
        dateReelle: s.date,
        datePrevue: s.datePrevue,
        type: s.type,
        description: s.description,
        produit: s.produit,
        dose: s.dose,
        voie: s.voie,
        cout: s.cout,
        fait: s.fait,
        animal: s.animal,
        lot: s.lot,
        injectionId: null,
        numeroInjection: null,
        nombreInjections: null,
        remiseVenteLait: remiseVente(s.finAttenteLait),
        remiseVenteOeufs: remiseVente(s.finAttenteOeufs),
        remiseVenteViande: remiseVente(s.finAttenteViande),
      })),
        ...injections.map((i) => ({
          id: i.soinId,
          injectionId: i.injectionId,
          numeroInjection: i.numero,
          nombreInjections: i.nombreInjections,
          date: i.statut === 'realisee' ? i.dateRealisee ?? i.datePrevue : i.datePrevue,
          dateReelle: i.dateRealisee ?? i.datePrevue,
          datePrevue: i.datePrevue,
          type: i.type,
          description: i.description,
          produit: i.produit,
          dose: i.dose,
          voie: i.voie,
          cout: i.cout,
          fait: i.statut === 'realisee',
          statutInjection: i.statut,
          remiseVenteLait: remiseVente(i.finAttenteLait),
          remiseVenteOeufs: remiseVente(i.finAttenteOeufs),
          remiseVenteViande: remiseVente(i.finAttenteViande),
          animal: i.animalId ? { id: i.animalId, nom: i.animalNom, identifiant: i.animalIdentifiant } : null,
          lot: i.lotId ? { id: i.lotId, nom: i.lotNom } : null,
        })),
      ]),
      productions: productions.map(p => ({
        id: p.id,
        date: p.date,
        quantite: p.quantite,
        casses: p.casses,
        lot: p.lot,
      })),
      consommations: consommations.map(c => ({
        id: c.id,
        date: c.date,
        quantite: c.quantite,
        aliment: c.aliment,
        lot: c.lot,
      })),
      stats: {
        soinsTotal,
        soinsFaits,
        soinsRestants: soinsTotal - soinsFaits,
        echeancesSoins,
        totalOeufs,
        totalConsoKg: Math.round(totalConsoKg * 10) / 10,
        estimationOeufsJour: Math.round(estimationOeufsJour),
        // Bug #9 — origine de l'estimation pour rendre la valeur lisible.
        estimationSource,
        nbLotsPondeuses: lotsActifs.filter(l =>
          l.especeAnimale.production === 'oeufs' || l.especeAnimale.production === 'mixte'
        ).length,
        // Flag cheptel : au moins un atelier ponte (lot OU animal individuel).
        // Indépendant de la semaine → l'UI n'a pas à masquer les KPI œufs faute
        // de collecte sur la période consultée.
        aPonte:
          animauxPondeurs > 0 ||
          lotsActifs.some(l => l.especeAnimale.production === 'oeufs' || l.especeAnimale.production === 'mixte'),
      },
    })
  } catch (error) {
    console.error('GET /api/elevage/taches error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des tâches', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
