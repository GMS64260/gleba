/**
 * API Registre de Culture (Cahier de culture)
 * GET /api/tracabilite/registre-culture?annee=2026&cultureId=123
 * Compile le registre complet de chaque culture de l'année : planifiée,
 * semée, plantée ou récoltée dans l'année, ou portant une intervention
 * réalisée de l'année. Les sorties hors vente d'un lot y figurent, qu'elles
 * changent son statut (lot libre) ou passent par le journal des sorties (lot
 * lié à un document, clôture de caisse).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import type { UniteQuantite } from '@/lib/recolte/projection'
import {
  ajouterQuantite,
  arrondirQuantites,
  formatQuantite,
  formatQuantiteParUnite,
  fusionnerQuantites,
  partKg,
  type QuantiteParUnite,
} from '@/lib/recolte/quantites'
import { formatNombre } from '@/lib/format-utils'
import { libelleTypeIntervention, libelleUniteIntrant } from '@/lib/interventions/types'
import { jourCivilStocke } from '@/lib/jour-civil'
import { NOTE_SCISSION } from '@/lib/recolte/lignee'
import { surfaceCultureM2 } from '@/lib/culture-surface'
import { debutOccupation, estVivaceEnPlace, finDeCycle } from '@/lib/cultures/fenetre-recolte'
import { POSTE_PAR_NATURE } from '@/lib/comptabilite/conciliation-recoltes'
import { culturesDuJour } from '@/lib/comptabilite/occupation-du-jour'
import { chargerOccupantsPlanches } from '@/lib/recolte/prevision-culture'
import { texteElements, texteTeneurs } from '@/lib/fertilisation/affichage'
import {
  apportDIntervention,
  apportImporte,
  estFertilisation,
  SELECT_FERTILISANT_LU,
  TYPE_FERTILISATION,
  uniteImportee,
  type Apport,
  type FertilisantLu,
} from '@/lib/fertilisation/apports'

/**
 * Dates du registre rendues en JOUR CIVIL « AAAA-MM-JJ », que l'écran affiche
 * sans conversion de fuseau. Ticket QA cmvnulry1 (2026-10-25) : l'ISO brut d'un
 * semis stocké à minuit Paris (22:00 UTC la veille), formaté en UTC par
 * l'écran, affichait « 11 avr. » pour un semis du 12 avril.
 */
function jour(date: Date): string {
  return jourCivilStocke(date) ?? ''
}

/** Sorties de stock hors vente d'un lot de récolte, telles que le cahier les nomme. */
const LIBELLES_SORTIE: Record<string, string> = {
  perte: 'Perte',
  consomme: 'Consommation personnelle',
  don: 'Don',
  ecart: 'Écart d’inventaire',
  transformé: 'Transformation',
}

/** Une ligne héritée sans unité compte des kilos (défaut du schéma). */
function uniteRecolte(unite: string | null | undefined): UniteQuantite {
  return (unite ?? 'kg') as UniteQuantite
}

/**
 * « N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg » quand le poids de l'apport et les
 * teneurs de son fertilisant sont connus ; rien sinon, plutôt qu'un zéro.
 */
function elementsApportes(apport: Apport): string | undefined {
  if (apport.nonCalcule !== null) return undefined
  if (apport.n === null && apport.p2o5 === null && apport.k2o === null) return undefined
  return texteElements(apport)
}

/**
 * « Compost forestier, 4,5 kg, lot LOT-12 ». Le cahier ne montrait que la date
 * et la description d'un apport : ni le produit, ni la quantité, ni le lot, que
 * Gleba connaissait (FB-ZXSYC3). Une fertilisation reliée au catalogue ajoute
 * ce qu'elle apporte : « …, 20 kg, soit N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg ».
 */
function intrantLisible(i: {
  id: number
  date: Date
  type: string
  intrantNom: string | null
  intrantQuantite: number | null
  intrantUnite: string | null
  intrantNumLot: string | null
  fertilisant: FertilisantLu | null
}): string | undefined {
  const elements = i.fertilisant && estFertilisation(i.type)
    ? elementsApportes(apportDIntervention({ ...i, cultureId: null }, null))
    : undefined
  return [
    i.intrantNom,
    i.intrantQuantite != null ? `${formatNombre(i.intrantQuantite, 6)} ${libelleUniteIntrant(i.intrantUnite)}`.trim() : null,
    elements ? `soit ${elements}` : null,
    i.intrantNumLot ? `lot ${i.intrantNumLot}` : null,
  ].filter(Boolean).join(', ') || undefined
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const annee = parseInt(searchParams.get('annee') || new Date().getFullYear().toString())
    const cultureIdParam = searchParams.get('cultureId')

    const userId = session!.user.id
    const startOfYear = new Date(annee, 0, 1)
    const endOfYear = new Date(annee, 11, 31, 23, 59, 59)

    // Filtres de base
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cultureWhere: any = {
      userId,
      OR: [
        { annee },
        { dateSemis: { gte: startOfYear, lte: endOfYear } },
        { datePlantation: { gte: startOfYear, lte: endOfYear } },
        { dateRecolte: { gte: startOfYear, lte: endOfYear } },
        // Une culture récoltée dans l'année figure au cahier de l'année : une
        // vivace plantée en 2025 et récoltée en 2026, ou des poireaux de 2026
        // récoltés en 2027, en disparaissaient (revue du 2026-11-04).
        { recoltes: { some: { date: { gte: startOfYear, lte: endOfYear } } } },
      ],
    }

    if (cultureIdParam) {
      cultureWhere.id = parseInt(cultureIdParam)
    }

    // Revue du 2026-12-19 : une vivace binée dans l'année sans jalon ni pesée
    // de l'année sortait du cahier avec ses interventions, même filtrée par
    // son identifiant. Une culture qui porte une intervention réalisée de
    // l'année figure au cahier de l'année. `Intervention.cultureId` n'a pas
    // de relation Prisma : lecture préalable.
    const avecIntervention = await prisma.intervention.findMany({
      where: { userId, fait: true, date: { gte: startOfYear, lte: endOfYear }, cultureId: cultureWhere.id ?? { not: null } },
      select: { cultureId: true },
      distinct: ['cultureId'],
    })
    const idsAvecIntervention = [...new Set(avecIntervention.flatMap((i) => (i.cultureId != null ? [i.cultureId] : [])))]
    if (idsAvecIntervention.length > 0) cultureWhere.OR.push({ id: { in: idsAvecIntervention } })

    // Recuperer toutes les cultures de l'annee avec leurs relations
    const cultures = await prisma.culture.findMany({
      where: cultureWhere,
      include: {
        espece: { select: { id: true, nom: true, familleId: true, type: true, vivace: true } },
        variete: { select: { id: true, nom: true, bio: true } },
        itp: { select: { id: true, nbRangs: true, espacement: true } },
        planche: {
          select: {
            nom: true,
            surface: true,
            largeur: true,
            longueur: true,
            ilot: true,
            type: true,
          },
        },
        recoltes: {
          // Les seules récoltes de l'année, comme les interventions plus bas :
          // le cahier 2026 totalisait aussi celles de 2027.
          where: { date: { gte: startOfYear, lte: endOfYear } },
          orderBy: { date: 'asc' },
          select: {
            id: true,
            date: true,
            quantite: true,
            unite: true,
            statut: true,
            dateSortie: true,
            recolteOrigineId: true,
            createdAt: true,
            prixKg: true,
            prixTotal: true,
            notes: true,
          },
        },
      },
      orderBy: [{ especeId: 'asc' }, { dateSemis: 'asc' }],
    })

    // Sorties hors vente inscrites au journal : un lot lié à un bon, une
    // facture ou une publication garde son statut quand on en perd, donne ou
    // consomme une part (L4.1), et la clôture de caisse sort ainsi tout lot
    // emporté au marché. Le cahier ne lisait que le statut des lots.
    const idsLots = cultures.flatMap((c) => c.recoltes.map((r) => r.id))
    const mouvements = idsLots.length > 0
      ? await prisma.mouvementStockCommercial.findMany({
          where: { userId, recolteId: { in: idsLots }, nature: { in: Object.keys(POSTE_PAR_NATURE) }, quantite: { gt: 0 } },
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          select: { recolteId: true, nature: true, quantite: true, date: true },
        })
      : []
    const sortiesParLot = new Map<number, typeof mouvements>()
    for (const m of mouvements) {
      if (m.recolteId == null) continue
      sortiesParLot.set(m.recolteId, [...(sortiesParLot.get(m.recolteId) ?? []), m])
    }

    // Toutes les cultures des planches du registre, pour savoir laquelle tenait
    // la planche le jour d'un apport noté sans culture.
    const occupants = await chargerOccupantsPlanches(prisma, userId, cultures.flatMap((c) => (c.plancheId ? [c.plancheId] : [])))

    // Pour chaque culture, compiler l'historique complet
    const registre = await Promise.all(
      cultures.map(async (culture) => {
        // Recuperer interventions liees a cette culture.
        // Audit #71 : la branche `plancheId` captait AUSSI les traitements des
        // autres cultures de la même planche sur l'année (successions). On ne
        // rattache que : (a) les interventions explicitement liées à CETTE
        // culture, (b) les interventions au niveau planche SANS culture précise,
        // dans la fenêtre active de cette culture (semis/plantation → récolte).
        const cultureStart = culture.dateSemis || culture.datePlantation || startOfYear
        // La culture tient la planche jusqu'à sa dernière récolte saisie, même
        // passée la date prévue ; une vivace en place ne la quitte pas.
        const finPrevue = estVivaceEnPlace(culture) ? endOfYear : finDeCycle(culture) ?? endOfYear
        const derniereRecolte = culture.recoltes[culture.recoltes.length - 1]?.date
        const cultureEnd = derniereRecolte && derniereRecolte > finPrevue ? derniereRecolte : finPrevue
        // Dernier jour compris, quelle que soit l'heure enregistrée.
        const finPresence = cultureEnd < endOfYear
          ? new Date(Date.parse(`${jour(cultureEnd)}T23:59:59.999Z`))
          : endOfYear
        const finApports = cultureEnd >= startOfYear ? finPresence : endOfYear
        // Un apport noté sur la planche, sans culture nommée, revient à la
        // culture en place ce jour-là ; sur planche nue, à la suivante, qu'il
        // prépare (même règle que les coûts de production). Sans cela, le
        // compost épandu au pied des radis en mars s'inscrivait aussi au cahier
        // des tomates plantées en juin (contre-revue du 2026-12-31).
        const enPlaceDes = debutOccupation(culture) ?? cultureStart
        const occupantsDeLaPlanche = occupants.get(culture.plancheId ?? '') ?? []
        const apportDeLaCulture = (date: Date) =>
          (date >= enPlaceDes && date <= finPresence) || culturesDuJour(occupantsDeLaPlanche, date).includes(culture.id)
        const interventionsLues = await prisma.intervention.findMany({
          where: {
            userId,
            // Une intervention planifiée n'a pas eu lieu : le cahier ne retient
            // que le réalisé (revue du 2026-11-04).
            fait: true,
            date: { gte: startOfYear, lte: endOfYear },
            OR: [
              { cultureId: culture.id },
              ...(culture.plancheId
                ? [{
                    plancheId: culture.plancheId,
                    cultureId: null,
                    date: { gte: cultureStart, lte: finPresence },
                    // Un traitement fait avant la plantation a visé la culture
                    // précédente, pas un plant encore en pépinière.
                    NOT: { type: 'traitement_phyto', date: { lt: debutOccupation(culture) ?? startOfYear } },
                  }, {
                    // Fumure de fond : une fertilisation notée au journal avant
                    // le semis reste sur la culture, comme une fertilisation
                    // importée (même fenêtre, plus bas ; `apportDeLaCulture`
                    // écarte ensuite celles qui visaient une autre culture).
                    // D'anciennes lignes désignent la planche par son nom.
                    plancheId: { in: [culture.plancheId, ...(culture.planche?.nom ? [culture.planche.nom] : [])] },
                    cultureId: null,
                    type: { equals: TYPE_FERTILISATION, mode: 'insensitive' as const },
                    date: { gte: startOfYear, lte: finApports },
                  }]
                : []),
            ],
          },
          orderBy: { date: 'asc' },
          select: {
            id: true,
            date: true,
            type: true,
            cultureId: true,
            description: true,
            produitPhyto: true,
            numAMM: true,
            doseAppliquee: true,
            uniteDose: true,
            surfaceTraitee: true,
            dar: true,
            cibleTraitement: true,
            conditionsMeteo: true,
            intrantNom: true,
            intrantQuantite: true,
            intrantUnite: true,
            intrantNumLot: true,
            dureeMinutes: true,
            notes: true,
            fertilisant: { select: SELECT_FERTILISANT_LU },
          },
        })
        const interventions = interventionsLues.filter((i) =>
          i.cultureId !== null || !estFertilisation(i.type) || apportDeLaCulture(i.date))

        // Recuperer fertilisations sur la planche
        let fertilisations: {
          id: number
          date: Date
          quantite: number
          notes: string | null
          fertilisant: FertilisantLu
        }[] = []
        if (culture.plancheId) {
          fertilisations = (await prisma.fertilisation.findMany({
            where: {
              userId,
              plancheId: culture.plancheId,
              // Revue du 2026-12-19 : un apport de juin était attribué aussi
              // à la culture finie en mars. Borne haute à la fin du jour de la
              // fin de culture quand elle tombe dans l'année ; une vivace dont
              // la récolte a fini une année antérieure garde ses apports de
              // l'année, et un apport de fond antérieur au semis reste sur la
              // culture, si aucune autre ne tenait la planche ce jour-là.
              date: { gte: startOfYear, lte: finApports },
            },
            orderBy: { date: 'asc' },
            select: {
              id: true,
              date: true,
              quantite: true,
              notes: true,
              fertilisant: { select: SELECT_FERTILISANT_LU },
            },
          })).filter((f) => apportDeLaCulture(f.date))
        }

        // Separer traitements phyto des autres interventions
        const traitementsPhyto = interventions.filter(
          (i) => i.type === 'traitement_phyto'
        )
        const autresInterventions = interventions.filter(
          (i) => i.type !== 'traitement_phyto'
        )

        // Construire la chronologie
        const chronologie: {
          date: string
          type: string
          description: string
          /** Produit, quantité et lot employés, tels que l'écran les montre sous la description. */
          precision?: string
          details?: Record<string, unknown>
        }[] = []

        // Semis
        if (culture.dateSemis) {
          chronologie.push({
            date: jour(culture.dateSemis),
            type: 'semis',
            description: `Semis ${culture.semisFait ? '(réalisé)' : '(prévu)'}`,
            details: {
              quantite: culture.quantite,
              nbRangs: culture.nbRangs,
              longueur: culture.longueur,
            },
          })
        }

        // Plantation
        if (culture.datePlantation) {
          chronologie.push({
            date: jour(culture.datePlantation),
            type: 'plantation',
            description: `Plantation ${culture.plantationFaite ? '(réalisée)' : '(prévue)'}`,
            details: {
              espacement: culture.espacement,
              nbRangs: culture.nbRangs,
            },
          })
        }

        // Interventions
        autresInterventions.forEach((i) => {
          chronologie.push({
            date: jour(i.date),
            type: i.type,
            description: i.description || libelleTypeIntervention(i.type),
            precision: intrantLisible(i),
            details: {
              dureeMinutes: i.dureeMinutes,
              notes: i.notes,
            },
          })
        })

        // Fertilisations
        fertilisations.forEach((f) => {
          chronologie.push({
            date: jour(f.date),
            type: 'fertilisation',
            description: `${f.fertilisant.nom} - ${formatNombre(f.quantite, 3)} ${uniteImportee(f.fertilisant.type)}`,
            precision: elementsApportes(apportImporte({ ...f, plancheId: culture.plancheId ?? '' })),
            details: {
              fertilisant: f.fertilisant.nom,
              type: f.fertilisant.type,
              quantite: f.quantite,
              npk: texteTeneurs(f.fertilisant),
              notes: f.notes,
            },
          })
        })

        // Traitements phyto
        traitementsPhyto.forEach((t) => {
          chronologie.push({
            date: jour(t.date),
            type: 'traitement_phyto',
            description: [t.produitPhyto || 'Traitement', t.cibleTraitement].filter(Boolean).join(' - '),
            precision: [
              t.numAMM ? `AMM ${t.numAMM}` : null,
              t.doseAppliquee != null ? `${formatNombre(t.doseAppliquee, 6)} ${t.uniteDose ?? ''}`.trim() : null,
              intrantLisible(t),
            ].filter(Boolean).join(', ') || undefined,
            details: {
              produit: t.produitPhyto,
              numAMM: t.numAMM,
              dose: t.doseAppliquee,
              uniteDose: t.uniteDose,
              surface: t.surfaceTraitee,
              dar: t.dar,
              cible: t.cibleTraitement,
              meteo: t.conditionsMeteo,
            },
          })
        })

        // Récoltes : un événement par récolte SAISIE, pas par ligne. Une vente
        // ou une sortie partielle scinde le lot en plusieurs lignes : listées une
        // à une, une récolte de 10 kg dont 1 kg est perdu se lisait « 1 kg » puis
        // « 9 kg » (défaut D51 de l'équipe debug, 2026-11-25). Une part suit sa
        // lignée (`recolteOrigineId`). Une part d'avant la lignée se reconnaît à
        // la note qui cite son lot, même jour, ou à ce qu'elle garde le jour et
        // l'instant de saisie de son lot (depuis le 2026-11-24). Deux récoltes
        // saisies le même jour restent deux événements.
        const ligneParId = new Map(culture.recoltes.map((r) => [r.id, r]))
        const saisieDe = (r: (typeof culture.recoltes)[number]): number => {
          if (r.recolteOrigineId != null) return r.recolteOrigineId
          const citee = ligneParId.get(Number(NOTE_SCISSION.exec(r.notes ?? '')?.[1]))
          // La ligne citée est plus ancienne : la remontée se termine toujours.
          return citee && citee.id < r.id && jour(citee.date) === jour(r.date) ? saisieDe(citee) : r.id
        }
        const saisies = new Map<number, { date: string; dateSaisie: string | null; quantites: QuantiteParUnite }>()
        const saisieParInstant = new Map<string, number>()
        for (const r of culture.recoltes) {
          const date = jour(r.date)
          const instant = `${date}|${r.createdAt.getTime()}`
          const propre = saisieDe(r)
          const cle = propre !== r.id || saisies.has(propre) ? propre : saisieParInstant.get(instant) ?? propre
          if (!saisieParInstant.has(instant)) saisieParInstant.set(instant, cle)
          const saisie = saisies.get(cle) ?? { date, dateSaisie: null, quantites: {} }
          // Date de la récolte saisie quand elle est lue ; sinon le jour le plus ancien de ses parts.
          if (r.id === cle) saisie.dateSaisie = date
          if (date < saisie.date) saisie.date = date
          ajouterQuantite(saisie.quantites, uniteRecolte(r.unite), r.quantite)
          saisies.set(cle, saisie)
        }
        for (const { date, dateSaisie, quantites } of saisies.values()) {
          const arrondies = arrondirQuantites(quantites)
          chronologie.push({
            date: dateSaisie ?? date,
            type: 'recolte',
            description: `Récolte : ${formatQuantiteParUnite(arrondies)}`,
            details: { quantites: arrondies },
          })
        }
        // Ce qui est sorti du stock sans être vendu, à son jour de sortie (connu
        // depuis le 2026-11-24 ; une sortie plus ancienne n'a pas de date). La
        // sortie suit sa récolte : celle d'un lot récolté en décembre et perdu
        // en janvier se lit dans le cahier de l'année de récolte.
        for (const r of culture.recoltes) {
          const libelle = LIBELLES_SORTIE[r.statut]
          if (!libelle || !r.dateSortie) continue
          chronologie.push({
            date: jour(r.dateSortie),
            type: 'sortie',
            description: `${libelle} : ${formatQuantite(r.quantite, uniteRecolte(r.unite))}`,
            details: { quantite: r.quantite, unite: uniteRecolte(r.unite), statut: r.statut },
          })
        }
        // Puis celles du journal, à leur jour, dans l'unité du lot.
        for (const r of culture.recoltes) {
          const unite = uniteRecolte(r.unite)
          for (const m of sortiesParLot.get(r.id) ?? []) {
            const statut = POSTE_PAR_NATURE[m.nature]
            chronologie.push({
              date: jour(m.date),
              type: 'sortie',
              description: `${LIBELLES_SORTIE[statut] ?? 'Sortie'} : ${formatQuantite(m.quantite, unite)}`,
              details: { quantite: m.quantite, unite, statut },
            })
          }
        }

        // Trier la chronologie par jour (« AAAA-MM-JJ » : l'ordre du texte est
        // celui des dates ; tri stable, l'ordre d'insertion départage un même jour).
        chronologie.sort((a, b) => a.date.localeCompare(b.date))

        // Total récolte VENTILÉ par unité : une culture de dahlias se lit en
        // tiges, et un registre réglementaire ne peut pas écrire « 360 kg » sur
        // des tiges. `totalRecolte` (nombre) ne garde que la part pondérale.
        const totalRecolteParUnite = arrondirQuantites(
          culture.recoltes.reduce<QuantiteParUnite>(
            (acc, r) => ajouterQuantite(acc, uniteRecolte(r.unite), r.quantite),
            {},
          ),
        )
        const totalRecolte = partKg(totalRecolteParUnite)

        return {
          id: culture.id,
          identification: {
            espece: culture.espece.nom ?? culture.espece.id,
            famille: culture.espece.familleId,
            variete: culture.variete?.nom ?? culture.variete?.id ?? null,
            bio: culture.variete?.bio || false,
            planche: culture.planche?.nom || null,
            surface: surfaceCultureM2(culture) || null,
            ilot: culture.planche?.ilot || null,
            typePlanche: culture.planche?.type || null,
          },
          dates: {
            semis: jourCivilStocke(culture.dateSemis),
            plantation: jourCivilStocke(culture.datePlantation),
            premiereRecolte: culture.recoltes.length > 0 ? jour(culture.recoltes[0].date) : null,
            derniereRecolte: culture.recoltes.length > 0 ? jour(culture.recoltes[culture.recoltes.length - 1].date) : null,
          },
          avancement: {
            semisFait: culture.semisFait,
            plantationFaite: culture.plantationFaite,
            recolteFaite: culture.recolteFaite,
            terminee: culture.terminee,
          },
          quantites: {
            quantite: culture.quantite,
            nbRangs: culture.nbRangs,
            longueur: culture.longueur,
            espacement: culture.espacement,
          },
          recoltes: culture.recoltes.map((r) => ({
            id: r.id,
            date: jour(r.date),
            quantite: r.quantite,
            unite: uniteRecolte(r.unite),
            statut: r.statut,
            prixKg: r.prixKg,
            prixTotal: r.prixTotal,
            notes: r.notes,
          })),
          totalRecolte,
          totalRecolteParUnite,
          totalRecolteTexte: formatQuantiteParUnite(totalRecolteParUnite),
          interventions: autresInterventions.map((i) => ({
            id: i.id,
            date: jour(i.date),
            type: i.type,
            description: i.description,
            dureeMinutes: i.dureeMinutes,
            notes: i.notes,
          })),
          fertilisations: fertilisations.map((f) => ({
            id: f.id,
            date: jour(f.date),
            fertilisant: f.fertilisant.nom,
            type: f.fertilisant.type,
            quantite: f.quantite,
            npk: texteTeneurs(f.fertilisant),
            notes: f.notes,
          })),
          traitementsPhyto: traitementsPhyto.map((t) => ({
            id: t.id,
            date: jour(t.date),
            produit: t.produitPhyto,
            numAMM: t.numAMM,
            dose: t.doseAppliquee,
            uniteDose: t.uniteDose,
            surface: t.surfaceTraitee,
            dar: t.dar,
            cible: t.cibleTraitement,
            meteo: t.conditionsMeteo,
          })),
          chronologie,
          notes: culture.notes,
        }
      })
    )

    // Grouper par espece
    const parEspece: Record<string, typeof registre> = {}
    registre.forEach((entry) => {
      const esp = entry.identification.espece
      if (!parEspece[esp]) parEspece[esp] = []
      parEspece[esp].push(entry)
    })

    // Stats
    const totalRecoltesParUnite = fusionnerQuantites(...registre.map((c) => c.totalRecolteParUnite))
    const totalRecoltes = partKg(totalRecoltesParUnite)
    const totalInterventions = registre.reduce(
      (sum, c) => sum + c.interventions.length + c.traitementsPhyto.length + c.fertilisations.length,
      0
    )

    return NextResponse.json({
      registre,
      parEspece,
      stats: {
        totalCultures: registre.length,
        nbEspeces: Object.keys(parEspece).length,
        totalRecoltes,
        totalRecoltesParUnite,
        totalRecoltesTexte: formatQuantiteParUnite(totalRecoltesParUnite),
        totalInterventions,
        periodeDebut: registre.length > 0 && registre[0].chronologie.length > 0
          ? registre[0].chronologie[0].date
          : null,
        periodeFin: registre.length > 0
          ? registre[registre.length - 1].chronologie.length > 0
            ? registre[registre.length - 1].chronologie[registre[registre.length - 1].chronologie.length - 1].date
            : null
          : null,
      },
      meta: {
        annee,
        cultureId: cultureIdParam ? parseInt(cultureIdParam) : null,
        generatedAt: new Date().toISOString(),
        type: 'registre_culture',
      },
    })
  } catch (err) {
    console.error('GET /api/tracabilite/registre-culture error:', err)
    return NextResponse.json(
      { error: 'Erreur lors de la génération du registre de culture' },
      { status: 500 }
    )
  }
}
