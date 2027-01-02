import prisma from "@/lib/prisma"
import type { Prisma } from "@prisma/client"
import { arrondirLitres, litresEnregistrables } from '@/lib/irrigation/quantite-versee'
import { irrigationCache } from "@/lib/irrigation-cache"
import { cultureIrrigationDemarreeWhere, cultureIrrigationEstDemarree } from "@/lib/irrigation-eligibility"
import { idsAExpirer } from "@/lib/irrigation-peremption"
import { whereArrosageNote } from "@/lib/irrigation/arrosages-notes"

/** Deux « Noter » à moins de 10 minutes d'écart sont un seul arrosage. */
export const FENETRE_DOUBLON_MS = 10 * 60_000

/** Arrosage noté depuis une liste d'avant l'annulation ou la fin de la culture (FB-BM5XD9). */
export const CODE_CULTURE_PLUS_EN_PLACE = "CULTURE_PLUS_EN_PLACE"

/**
 * Parmi ces cultures, celles qui sont encore semées ou plantées, au moment de
 * noter. La liste affichée peut dater d'avant une annulation : sans ce contrôle,
 * une laitue redevenue « planifiée » recevait un arrosage.
 */
export async function culturesEncoreEnPlace(userId: string, cultureIds: unknown[]): Promise<{ connues: number; ids: number[] }> {
  const demandees = Array.from(new Set(cultureIds.filter((id): id is number => Number.isInteger(id) && Number(id) > 0)))
  const cultures = demandees.length
    ? await prisma.culture.findMany({
        where: { userId, id: { in: demandees } },
        select: { id: true, terminee: true, semisFait: true, plantationFaite: true },
      })
    : []
  const enPlace = new Set(cultures.filter((c) => c.terminee === null && cultureIrrigationEstDemarree(c)).map((c) => c.id))
  return { connues: cultures.length, ids: demandees.filter((id) => enPlace.has(id)) }
}

/** Arrosage noté pour une planche que la culture a quittée depuis l'affichage. */
export const CODE_CULTURE_DEPLACEE = "CULTURE_DEPLACEE"

export interface CultureDeplacee {
  id: number
  nom: string
  /** Planche affichée à la saisie, puis planche du moment ; null : sans planche. */
  de: string | null
  vers: string | null
}

/**
 * L'écran dit sur quelle planche il montrait chaque culture. Le téléphone notait 35 L « sur la serre du
 * levant » pendant que le bureau déplaçait les radis au couchant : l'eau s'inscrivait au couchant sans un
 * mot (fiche du 2027-01-01). Tant qu'une culture est restée sur la planche affichée, l'arrosage de cette
 * planche se note avec elle ; si toutes l'ont quittée, rien ne se note, et `deplacees` dit où elles sont.
 * Une culture dont la planche n'est pas dite (ancien écran, assistant) est gardée telle quelle.
 */
export async function trierParPlancheVue(
  userId: string,
  cultureIds: number[],
  planchesVues: Readonly<Record<string, string | null>>,
): Promise<{ ids: number[]; deplacees: CultureDeplacee[]; planches: Record<number, string | null> }> {
  const cultures = await prisma.culture.findMany({
    where: { userId, id: { in: cultureIds } },
    select: { id: true, plancheId: true, planche: { select: { nom: true } }, especeId: true, espece: { select: { nom: true } } },
  })
  const planches = Object.fromEntries(cultures.map((c) => [c.id, c.plancheId ?? null]))
  const vueDe = (c: { id: number }) => planchesVues[String(c.id)]
  const bougees = cultures.filter((c) => vueDe(c) !== undefined && (c.plancheId ?? null) !== vueDe(c))
  if (!bougees.length) return { ids: cultureIds, deplacees: [], planches }
  const gardees = new Set(cultures.filter((c) => !bougees.includes(c)).map((c) => vueDe(c)).filter((v): v is string => typeof v === 'string'))
  const sansReste = bougees.filter((c) => { const vue = vueDe(c); return vue == null || !gardees.has(vue) })
  if (!sansReste.length) return { ids: cultureIds.filter((id) => !bougees.some((c) => c.id === id)), deplacees: [], planches }
  const vues = [...new Set(sansReste.map(vueDe).filter((v): v is string => typeof v === 'string'))]
  const noms = new Map((vues.length ? await prisma.planche.findMany({ where: { userId, id: { in: vues } }, select: { id: true, nom: true } }) : []).map((p) => [p.id, p.nom]))
  return {
    ids: [],
    deplacees: sansReste.map((c) => { const vue = vueDe(c); return { id: c.id, nom: c.espece?.nom ?? c.especeId, de: vue == null ? null : noms.get(vue) ?? 'une planche supprimée', vers: c.planche?.nom ?? null } }),
    planches,
  }
}

interface EnregistrerArrosageParams {
  userId: string
  cultureIds: number[]
  dateEffective?: Date
  /** Observation saisie avec l'arrosage (page Tâches) ; sinon libellé par défaut. */
  notes?: string | null
}

export interface EnregistrerArrosageResult {
  cultureIds: number[]
  plancheIds: string[]
  culturesMisesAJour: number
  irrigationsPlanifieesTerminees: number
  /** Passages trop anciens pour être rattrapés : abandonnés, pas clos. */
  irrigationsPerimees: number
  irrigationsTraceesCreees: number
  dateEffective: Date
  /**
   * `derniereIrrigation` de chaque culture touchée AVANT ce geste (ISO ou
   * null) : ce qu'il faut pour l'annuler exactement (`annulerArrosageCultures`).
   */
  derniereIrrigationAvant: Record<number, string | null>
  /**
   * Traces d'un geste précédent dont ce geste a complété l'observation (double
   * geste dans la fenêtre de dédoublonnage) : leur note avant et après, pour
   * que l'annulation retire aussi ce complément.
   */
  tracesCompletees: TraceCompletee[]
}

export interface TraceCompletee { id: number; avant: string | null; apres: string }

/**
 * Enregistre un arrosage physique et réconcilie toutes les vues :
 * - toutes les cultures actives de la même planche reçoivent la même date ;
 * - les irrigations planifiées encore RATTRAPABLES sont terminées ; celles
 *   manquées depuis plus d'un cycle sont abandonnées, pas antidatées ;
 * - une irrigation clôturée est créée pour les cultures qui n'en avaient
 *   aucune, afin que l'arrosage apparaisse dans le registre d'interventions ;
 * - le cache des recommandations météo est invalidé.
 */
export async function enregistrerArrosageCultures({
  userId,
  cultureIds,
  dateEffective = new Date(),
  notes,
}: EnregistrerArrosageParams): Promise<EnregistrerArrosageResult> {
  const idsDemandes = Array.from(new Set(
    cultureIds.filter((id) => Number.isInteger(id) && id > 0)
  ))

  if (idsDemandes.length === 0) {
    return {
      cultureIds: [],
      plancheIds: [],
      culturesMisesAJour: 0,
      irrigationsPlanifieesTerminees: 0,
      irrigationsPerimees: 0,
      irrigationsTraceesCreees: 0,
      dateEffective,
      derniereIrrigationAvant: {},
      tracesCompletees: [],
    }
  }

  const culturesDemandees = await prisma.culture.findMany({
    where: {
      userId,
      id: { in: idsDemandes },
    },
    select: {
      id: true,
      plancheId: true,
    },
  })

  const idsAutorises = culturesDemandees.map((culture) => culture.id)
  const plancheIds = Array.from(new Set(
    culturesDemandees
      .map((culture) => culture.plancheId)
      .filter((id): id is string => Boolean(id))
  ))

  if (idsAutorises.length === 0) {
    return {
      cultureIds: [],
      plancheIds: [],
      culturesMisesAJour: 0,
      irrigationsPlanifieesTerminees: 0,
      irrigationsPerimees: 0,
      irrigationsTraceesCreees: 0,
      dateEffective,
      derniereIrrigationAvant: {},
      tracesCompletees: [],
    }
  }

  const culturesCibles = await prisma.culture.findMany({
    where: {
      userId,
      OR: [
        { id: { in: idsAutorises } },
        ...(plancheIds.length > 0
          ? [{
              plancheId: { in: plancheIds },
              terminee: null,
              AND: [cultureIrrigationDemarreeWhere],
            }]
          : []),
      ],
    },
    select: { id: true, derniereIrrigation: true },
  })
  const idsCibles = culturesCibles.map((culture) => culture.id)
  const derniereIrrigationAvant = Object.fromEntries(
    culturesCibles.map((c) => [c.id, c.derniereIrrigation ? c.derniereIrrigation.toISOString() : null]),
  ) as Record<number, string | null>

  const finJournee = new Date(dateEffective)
  finJournee.setHours(23, 59, 59, 999)
  const debutJournee = new Date(dateEffective)
  debutJournee.setHours(0, 0, 0, 0)

  // Passages encore ouverts pour ces cultures jusqu'à la fin de la journée.
  const ouvertes = await prisma.irrigationPlanifiee.findMany({
    where: {
      userId,
      cultureId: { in: idsCibles },
      fait: false,
      perimee: false,
      datePrevue: { lte: finJournee },
    },
    select: {
      id: true,
      cultureId: true,
      datePrevue: true,
      fait: true,
      perimee: true,
      culture: { select: { espece: { select: { besoinEau: true } } } },
    },
  })

  // Un arrosage ne se rattrape pas. « Noter » ne clôt donc que les passages
  // encore dans leur cycle ; les plus anciens sont ABANDONNÉS, jamais
  // estampillés d'aujourd'hui. Sans cette coupure, un seul clic soldait six
  // jours de retard d'un coup et le registre affirmait des arrosages qui
  // n'avaient pas eu lieu (constaté le 2026-08-14 : 30 lignes prévues du 08 au
  // 13 toutes datées du 14).
  const idsPerimes = idsAExpirer(ouvertes, dateEffective)
  const perimeesSet = new Set(idsPerimes)
  const aClore = ouvertes.filter((irr) => !perimeesSet.has(irr.id))

  // QA cmsioeku5 (2026-08-07) — « Noter » ne posait qu'un horodatage sur la
  // culture (`derniereIrrigation`) : le compteur d'urgences bougeait mais aucun
  // arrosage n'apparaissait dans Interventions, qui ne dérive ses lignes
  // « arrosage » que d'IrrigationPlanifiee. Un arrosage réel devenait donc
  // intraçable. Les cultures dont aucune irrigation planifiée ne couvre la
  // journée reçoivent donc une irrigation clôturée, qui sert de trace — un
  // passage périmé ne compte pas comme trace, sinon l'arrosage réel du jour
  // disparaîtrait du registre.
  //
  // Itération du 2026-10-10 : chaque arrosage noté a sa trace, un second
  // arrosage le soir compris (il gardait sinon la seule trace du matin et
  // perdait son observation). Seul un double geste dans les
  // FENETRE_DOUBLON_MS (double tap, deux écrans) est dédoublonné.
  const closesAujourdhui = await prisma.irrigationPlanifiee.findMany({
    where: {
      userId,
      cultureId: { in: idsCibles },
      fait: true,
      dateEffective: {
        gte: new Date(Math.max(debutJournee.getTime(), dateEffective.getTime() - FENETRE_DOUBLON_MS)),
        lte: finJournee,
      },
    },
    select: { id: true, cultureId: true, notes: true },
  })
  // Double geste avec une observation : elle complète la trace existante au
  // lieu d'être perdue avec le doublon.
  const observation = notes?.trim().slice(0, 1000) || null
  const tracesACompleter = observation
    ? closesAujourdhui.filter((t) => !(t.notes ?? '').includes(observation))
    : []
  const tracesCompletees: TraceCompletee[] = observation
    ? tracesACompleter.map((t) => ({
        id: t.id,
        avant: t.notes,
        apres: !t.notes || t.notes === 'Arrosage noté' ? observation : `${t.notes} · ${observation}`.slice(0, 1000),
      }))
    : []
  const cultureIdsTracees = new Set<number>([
    ...aClore.map((irr) => irr.cultureId),
    ...closesAujourdhui.map((irr) => irr.cultureId),
  ])
  const idsSansTrace = idsCibles.filter((id) => !cultureIdsTracees.has(id))

  const [culturesUpdate, irrigationsUpdate, perimeesUpdate, tracesCreees] =
    await prisma.$transaction([
      prisma.culture.updateMany({
        where: {
          userId,
          id: { in: idsCibles },
        },
        data: {
          derniereIrrigation: dateEffective,
        },
      }),
      prisma.irrigationPlanifiee.updateMany({
        where: { id: { in: aClore.map((irr) => irr.id) } },
        data: {
          fait: true,
          dateEffective,
        },
      }),
      prisma.irrigationPlanifiee.updateMany({
        where: { id: { in: idsPerimes } },
        data: { perimee: true },
      }),
      prisma.irrigationPlanifiee.createMany({
        data: idsSansTrace.map((cultureId) => ({
          userId,
          cultureId,
          datePrevue: dateEffective,
          fait: true,
          dateEffective,
          notes: observation || 'Arrosage noté',
        })),
      }),
      ...tracesCompletees.map((t) =>
        prisma.irrigationPlanifiee.update({ where: { id: t.id }, data: { notes: t.apres } }),
      ),
    ])

  irrigationCache.invalidateUser(userId)

  return {
    cultureIds: idsCibles,
    plancheIds,
    culturesMisesAJour: culturesUpdate.count,
    irrigationsPlanifieesTerminees: irrigationsUpdate.count,
    irrigationsPerimees: perimeesUpdate.count,
    irrigationsTraceesCreees: tracesCreees.count,
    dateEffective,
    derniereIrrigationAvant,
    tracesCompletees,
  }
}

export interface AnnulerArrosageParams {
  userId: string
  /** Horodatage EXACT du geste à annuler (renvoyé par `enregistrerArrosageCultures`). */
  dateEffective: Date
  /** `derniereIrrigation` d'avant le geste, par culture (renvoyé par le même appel). */
  avant: Record<number, string | null>
  /** Observations que le geste a ajoutées à une trace antérieure (renvoyées par le même appel). */
  tracesCompletees?: TraceCompletee[]
}

/**
 * Inverse exact de « Noter » (revue du modèle d'arrosage, 2026-10-10) : sans
 * lui, un tap de trop effaçait le besoin de toute la planche pendant des
 * jours et laissait une trace définitive au registre.
 *
 * Ne supprime que les traces posées par CE geste (même horodatage exact, même
 * compte, cultures concernées) et ne restaure `derniereIrrigation` que si
 * aucun arrosage plus récent ne l'a remplacé depuis.
 */
export async function annulerArrosageCultures({ userId, dateEffective, avant, tracesCompletees = [] }: AnnulerArrosageParams) {
  const ids = Object.keys(avant)
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0)
  if (ids.length === 0 || Number.isNaN(dateEffective.getTime())) {
    return { tracesSupprimees: 0, culturesRestaurees: 0 }
  }

  const resultat = await prisma.$transaction(async (tx) => {
    const cultures = await tx.culture.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, derniereIrrigation: true },
    })
    const idsAutorises = cultures.map((c) => c.id)
    const traces = await tx.irrigationPlanifiee.deleteMany({
      where: { userId, cultureId: { in: idsAutorises }, fait: true, dateEffective },
    })
    // Double geste : le second n'a pas créé de trace, il a complété celle du
    // premier. L'annuler retire ce complément, sinon son observation restait au
    // registre (équipe debug, D205). Seulement si la note est encore celle que
    // CE geste a écrite : un geste plus récent l'emporte.
    for (const t of tracesCompletees) {
      await tx.irrigationPlanifiee.updateMany({
        where: { id: t.id, userId, cultureId: { in: idsAutorises }, fait: true, notes: t.apres },
        data: { notes: t.avant },
      })
    }
    let culturesRestaurees = 0
    for (const c of cultures) {
      // Un arrosage noté depuis l'emporte : on ne le défait pas.
      if (c.derniereIrrigation?.getTime() !== dateEffective.getTime()) continue
      const precedente = avant[c.id]
      const date = precedente ? new Date(precedente) : null
      await tx.culture.update({
        where: { id: c.id },
        data: { derniereIrrigation: date && !Number.isNaN(date.getTime()) ? date : null },
      })
      culturesRestaurees++
    }
    return { tracesSupprimees: traces.count, culturesRestaurees }
  })

  irrigationCache.invalidateUser(userId)
  return resultat
}

/**
 * Supprime un arrosage noté depuis le registre d'interventions (ticket QA
 * cmv2rfmzl : la ligne « via Irrigations » n'était ni modifiable ni
 * supprimable, seul le toast « Annuler » rattrapait une erreur).
 *
 * « Noter » arrose toute la planche : un geste laisse une trace par culture de
 * la planche, au même horodatage. On supprime donc le GESTE (toutes ses traces
 * sur cette planche), sinon les colocataires gardaient l'arrosage. Chaque
 * culture dont `derniereIrrigation` vient de ce geste (jusqu'à
 * FENETRE_DOUBLON_MS après : un double « Noter » ne laisse qu'une trace mais
 * avance l'horodatage) revient à son arrosage noté précédent, ou à rien.
 * « Modifier » passe par la même suppression après création d'une
 * intervention « arrosage » complète (volume, durée), que le bilan lit aussi.
 */
export async function supprimerArrosageNote({
  userId,
  traceId,
  db,
}: {
  userId: string
  traceId: number
  /**
   * Transaction de l'appelant : la suppression y est faite, et annulée avec
   * elle. Le cache d'irrigation reste alors à vider par l'appelant, après
   * validation.
   */
  db?: Prisma.TransactionClient
}): Promise<{ supprime: boolean; cultureIds: number[] }> {
  const lecture = db ?? prisma
  const trace = await lecture.irrigationPlanifiee.findFirst({
    where: { id: traceId, userId, AND: [whereArrosageNote()] },
    select: { id: true, cultureId: true, dateEffective: true, culture: { select: { plancheId: true } } },
  })
  if (!trace || !trace.dateEffective) return { supprime: false, cultureIds: [] }
  const geste = trace.dateEffective

  const traces = await lecture.irrigationPlanifiee.findMany({
    where: {
      userId,
      dateEffective: geste,
      AND: [whereArrosageNote()],
      ...(trace.culture?.plancheId ? { culture: { plancheId: trace.culture.plancheId } } : { id: trace.id }),
    },
    select: { id: true, cultureId: true },
  })
  const ids = traces.map((t) => t.id)
  const cultureIds = Array.from(new Set(traces.map((t) => t.cultureId)))

  const [cultures, precedentes] = await Promise.all([
    lecture.culture.findMany({
      where: { userId, id: { in: cultureIds } },
      select: { id: true, derniereIrrigation: true },
    }),
    lecture.irrigationPlanifiee.findMany({
      where: {
        userId,
        cultureId: { in: cultureIds },
        id: { notIn: ids },
        dateEffective: { lt: geste },
        AND: [whereArrosageNote()],
      },
      orderBy: { dateEffective: 'desc' },
      select: { cultureId: true, dateEffective: true },
    }),
  ])
  const precedente = new Map<number, Date | null>()
  for (const p of precedentes) if (!precedente.has(p.cultureId)) precedente.set(p.cultureId, p.dateEffective)
  const finGeste = geste.getTime() + FENETRE_DOUBLON_MS
  const aRetablir = cultures.filter(
    (c) => c.derniereIrrigation && c.derniereIrrigation.getTime() >= geste.getTime() && c.derniereIrrigation.getTime() <= finGeste,
  )

  if (db) {
    await db.irrigationPlanifiee.deleteMany({ where: { id: { in: ids }, userId } })
    for (const c of aRetablir) {
      await db.culture.update({ where: { id: c.id }, data: { derniereIrrigation: precedente.get(c.id) ?? null } })
    }
    return { supprime: true, cultureIds }
  }
  await prisma.$transaction([
    prisma.irrigationPlanifiee.deleteMany({ where: { id: { in: ids }, userId } }),
    ...aRetablir.map((c) =>
      prisma.culture.update({ where: { id: c.id }, data: { derniereIrrigation: precedente.get(c.id) ?? null } }),
    ),
  ])
  irrigationCache.invalidateUser(userId)
  return { supprime: true, cultureIds }
}

export interface EnregistrerArrosageMesureParams {
  userId: string
  cultureIds: number[]
  /** Litres versés sur la planche. */
  litres: number
  notes?: string | null
  /**
   * Horodatage du geste : le bilan le date au jour du LIEU (`jourArrosage`) et
   * l'écran au jour local. Une date de calendrier (minuit UTC) s'affichait la
   * veille aux Antilles (revue du lot cmv3japsf).
   */
  dateEffective?: Date
}

/** Plus que n'importe quel arrosage d'une planche : une faute de frappe. */
const LITRES_MAX_PAR_GESTE = 100_000

/**
 * « Noter » avec la quantité versée (ticket QA cmv3japsf : « Noter » sans
 * quantité remettait le sol plein et le conseil passait à « Rien à faire »
 * après un arrosage de quelques litres).
 *
 * L'arrosage devient une intervention « arrosage » réalisée (eau, litres) sur
 * la planche, que le bilan lit avec son volume (`chargerArrosagesSaisis`) :
 * il retranche l'eau versée au lieu de remettre la réserve pleine. Ni trace
 * `IrrigationPlanifiee` ni `derniereIrrigation`, qui valent tous deux un plein.
 * Une seule planche par geste : des litres ne se répartissent pas entre planches.
 */
export async function enregistrerArrosageMesure({
  userId,
  cultureIds,
  litres,
  notes,
  dateEffective = new Date(),
}: EnregistrerArrosageMesureParams): Promise<
  { ok: true; interventionId: number; version: number; cultureIds: number[]; plancheId: string | null } | { ok: false; erreur: string }
> {
  if (!(Number.isFinite(litres) && litres > 0)) return { ok: false, erreur: 'Quantité versée invalide' }
  // Jamais de 0 L enregistré : il se relirait comme un volume inconnu, donc
  // comme un arrosage complet (D60).
  if (!litresEnregistrables(litres)) return { ok: false, erreur: 'Quantité versée trop faible (moins de 1 mL)' }
  if (litres > LITRES_MAX_PAR_GESTE) return { ok: false, erreur: 'Quantité versée invalide (plus de 100 000 L)' }
  const ids = Array.from(new Set(cultureIds.filter((id) => Number.isInteger(id) && id > 0)))
  const cultures = ids.length
    ? await prisma.culture.findMany({ where: { userId, id: { in: ids } }, select: { id: true, plancheId: true } })
    : []
  if (cultures.length === 0) return { ok: false, erreur: 'Culture non trouvée' }
  const planches = new Set(cultures.map((c) => c.plancheId))
  if (planches.size > 1) return { ok: false, erreur: 'Une quantité se note planche par planche' }

  const pilote = cultures.find((c) => c.id === ids[0]) ?? cultures[0]
  const intervention = await prisma.intervention.create({
    data: {
      userId,
      date: dateEffective,
      type: 'arrosage',
      cultureId: pilote.id,
      plancheId: pilote.plancheId,
      fait: true,
      intrantNom: 'Eau',
      intrantQuantite: arrondirLitres(litres),
      intrantUnite: 'L',
      notes: notes?.trim().slice(0, 1000) || null,
    },
    select: { id: true, version: true },
  })
  irrigationCache.invalidateUser(userId)
  // `version` : ce que l'annulation rapide renverra, pour ne retirer que le geste resté tel que noté.
  return { ok: true, interventionId: intervention.id, version: intervention.version, cultureIds: cultures.map((c) => c.id), plancheId: pilote.plancheId }
}

/**
 * Inverse exact de `enregistrerArrosageMesure` (toast « Annuler »).
 * `versionLue` : la version de l'intervention quand l'écran l'a créée.
 * L'annulation rapide ne retire que le geste resté tel que noté : corrigé
 * ailleurs depuis (15 L au lieu de 12,5, une durée ajoutée), il reste, et
 * `corrigee` dit ce qu'il porte maintenant. Elle emportait la correction sans
 * prévenir (fiche du 2026-12-31). Sans `versionLue` (ancien écran), comme avant.
 */
export async function annulerArrosageMesure({ userId, interventionId, versionLue }: { userId: string; interventionId: number; versionLue?: number }) {
  const { count } = await prisma.intervention.deleteMany({
    where: { id: interventionId, userId, type: 'arrosage', ...(versionLue === undefined ? {} : { version: versionLue }) },
  })
  if (count === 0 && versionLue !== undefined) {
    // Sans filtre sur le type : corrigée jusqu'à devenir un autre geste, la ligne reste et l'écran doit le savoir.
    const corrigee = await prisma.intervention.findFirst({
      where: { id: interventionId, userId },
      select: { intrantQuantite: true, intrantUnite: true },
    })
    if (corrigee) return { interventionsSupprimees: 0, corrigee }
  }
  irrigationCache.invalidateUser(userId)
  return { interventionsSupprimees: count }
}
