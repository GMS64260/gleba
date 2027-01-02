import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import prisma from '@/lib/prisma'
import { apresDemain, MESSAGE_RECOLTE_FUTURE } from '@/lib/interventions/date-realisee'
import { createRecolteSchema } from '@/lib/validations/recolte'
import { snapshotStatutBio } from '@/lib/statut-bio'
import { ecrituresPassageAFait, verrouillerCultures } from '@/lib/cultures/execution'
import { invalidateKpi } from '@/lib/kpi'
import { refusPeremptionAvantRecolte, refusRecolteApresFin, refusRecolteAvantDebut } from './date-coherente'
import { MESSAGE_PRECISION_LOT } from './sortie-lot'
import { estAuMillieme } from '@/lib/stocks/milliemes'
import { chargerSurchargesRendement, rendementEffectif } from './rendement-effectif'
import { uniteQuantiteRecolte } from './projection'
import { chargerAvertissementsDarLegumes } from './dar'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { avertissementSaisieComptee, chargerDatesComptage } from '@/lib/stocks/avertissement-comptage'

const schema = createRecolteSchema.extend({
  unite: z.enum(['kg', 'g', 'piece', 'tige', 'botte']).optional(),
})

export const MAX_RECOLTES_PAR_SAISIE = 20

/** La culture a changé entre la préparation et l'écriture : rien n'est enregistré. */
export class RecolteRefusee extends Error {}

/** Prépare tout le lot avant la première écriture. Les unités appartiennent
 * à la ferme ; seul le passage g → kg est une conversion certaine. */
export async function preparerRecoltes(userId: string, entrees: unknown[], uniteRequise = false) {
  if (entrees.length === 0 || entrees.length > MAX_RECOLTES_PAR_SAISIE) {
    return { ok: false as const, error: `Indiquez de 1 à ${MAX_RECOLTES_PAR_SAISIE} récoltes par saisie.` }
  }
  const donnees: z.infer<typeof schema>[] = []
  for (const [i, entree] of entrees.entries()) {
    const validation = schema.safeParse(entree)
    if (!validation.success) return { ok: false as const, error: `Récolte ${i + 1} : ${validation.error.issues[0].message}` }
    if (uniteRequise && !validation.data.unite) {
      return { ok: false as const, error: `Quelle unité pour la récolte ${i + 1} : kilos, pièces, bottes ou tiges ?` }
    }
    if (validation.data.quantite <= 0) return { ok: false as const, error: `Récolte ${i + 1} : indiquez une quantité strictement positive.` }
    if (validation.data.date.getFullYear() < 1000 || validation.data.date.getFullYear() > 9999) {
      return { ok: false as const, error: `Récolte ${i + 1} : date invalide.` }
    }
    // Une récolte datée dans le futur entrait au stock et marquait l'étape
    // « récolte » comme faite : même borne que les interventions réalisées.
    if (apresDemain(validation.data.date)) {
      return { ok: false as const, error: `Récolte ${i + 1} : ${MESSAGE_RECOLTE_FUTURE}` }
    }
    donnees.push(validation.data)
  }
  const cultures = await prisma.culture.findMany({
    where: { userId, id: { in: [...new Set(donnees.map(d => d.cultureId))] } },
    include: { espece: true, variete: { select: { nom: true, id: true } }, planche: { select: { nom: true, statutBio: true, dateDebutConversion: true, parcelleGeoId: true } } },
  })
  const surcharges = await chargerSurchargesRendement(userId, [...new Set(donnees.map(d => d.especeId))])
  const preparees = []
  for (const [i, donnee] of donnees.entries()) {
    const culture = cultures.find(c => c.id === donnee.cultureId)
    if (!culture) return { ok: false as const, error: `Récolte ${i + 1} : culture introuvable dans cette exploitation.` }
    if (culture.especeId !== donnee.especeId) return { ok: false as const, error: `Récolte ${i + 1} : l'espèce ne correspond pas à la culture choisie.` }
    const unite = uniteQuantiteRecolte(rendementEffectif(culture.espece, surcharges.get(culture.especeId)).uniteRendement)
    const uniteSaisie = donnee.unite ?? unite
    if (uniteSaisie !== unite && !(uniteSaisie === 'g' && unite === 'kg')) {
      const laquelle = donnees.length > 1 ? `Récolte ${i + 1}, ${culture.espece.nom || culture.especeId} : cette` : 'Cette'
      return { ok: false as const, error: `${laquelle} culture se récolte en ${unite}. Quelle quantité dans cette unité ? Je ne peux pas convertir des pièces, bottes ou tiges en poids.`, unite }
    }
    const quantite = uniteSaisie === 'g' ? donnee.quantite / 1000 : donnee.quantite
    if (quantite <= 0) return { ok: false as const, error: `Récolte ${i + 1} : la quantité est trop petite pour être enregistrée.` }
    if (unite !== 'kg' && !Number.isInteger(quantite)) return { ok: false as const, error: `Récolte ${i + 1} : indiquez un nombre entier de ${unite}.` }
    if (!estAuMillieme(quantite)) return { ok: false as const, error: uniteSaisie === 'g' ? `Récolte ${i + 1} : indiquez un nombre entier de grammes.` : `Récolte ${i + 1} : ${MESSAGE_PRECISION_LOT}`, champ: 'quantite' }
    const refus = refusRecolteAvantDebut(culture, donnee.date) ?? refusRecolteApresFin(culture, donnee.date)
    if (refus) return { ok: false as const, error: refus, champ: 'date' }
    const refusPeremption = refusPeremptionAvantRecolte(donnee.date, donnee.datePeremption)
    if (refusPeremption) return { ok: false as const, error: refusPeremption, champ: 'datePeremption' }
    preparees.push({
      culture,
      data: { ...donnee, quantite, unite, userId, statutBioSnapshot: culture.planche ? snapshotStatutBio(culture.planche.statutBio, culture.planche.dateDebutConversion, donnee.date) : null },
    })
  }
  return { ok: true as const, recoltes: preparees }
}

/** Même écriture atomique pour le formulaire et l'assistant. Le stock est
 * calculé depuis les récoltes : aucun incrément parallèle de l'inventaire. */
export async function ecrireRecoltesPreparees(tx: Prisma.TransactionClient, preparees: Extract<Awaited<ReturnType<typeof preparerRecoltes>>, { ok: true }>['recoltes']) {
    const resultats = []
    const planches = new Map<number, { plancheId: string | null; parcelleId: string | null }>()
    // Contre-revue adverse (2026-11-15) : verrou commun des étapes de culture
    // (`verrouillerCultures`, celui du PUT, du PATCH et de `update_culture`),
    // puis relecture de l'état des étapes SOUS le verrou. La culture lue par
    // `preparerRecoltes` peut avoir été redatée entre-temps : recaler depuis
    // cette copie laissait une récolte faite datée après la récolte saisie.
    // Même raison pour le semis et la plantation : le contrôle de `preparerRecoltes`
    // est refait ici, sinon une plantation repoussée au même moment laissait
    // entrer une récolte antérieure à elle (revue du 2026-12-24).
    const cultureIds = [...new Set(preparees.map(r => r.culture.id))]
    await verrouillerCultures(tx, preparees[0].data.userId, cultureIds)
    const fraiches = await tx.culture.findMany({
      where: { id: { in: cultureIds }, userId: preparees[0].data.userId },
      select: { id: true, recolteFaite: true, dateRecolte: true, dateRecoltePlan: true, dateSemis: true, datePlantation: true, semisFait: true, plantationFaite: true, terminee: true, termineeLe: true },
    })
    for (const { data } of preparees) {
      const culture = fraiches.find(c => c.id === data.cultureId)
      const refus = culture && (refusRecolteAvantDebut(culture, data.date) ?? refusRecolteApresFin(culture, data.date))
      if (refus) throw new RecolteRefusee(refus)
    }
    // Une même culture peut être citée plusieurs fois : sa date initiale est
    // recalée sur la première récolte chronologique, puis conservée.
    const etats = new Map(preparees.map(r => [r.culture.id, { ...r.culture, ...fraiches.find(c => c.id === r.culture.id) }]))
    for (const { culture, data } of [...preparees].sort((a, b) => a.data.date.getTime() - b.data.date.getTime())) {
      const recolte = await tx.recolte.create({ data, include: { espece: true, culture: true } })
      const etat = etats.get(culture.id)!
      const dates = ecrituresPassageAFait(etat, 'recolteFaite', data.date)
      if (!etat.recolteFaite || Object.keys(dates).length > 0) {
        await tx.culture.update({ where: { id: culture.id }, data: { recolteFaite: true, ...dates, ...INCREMENT_VERSION } })
        etats.set(culture.id, { ...etat, recolteFaite: true, ...dates })
      }
      resultats.push(recolte)
      planches.set(recolte.id, { plancheId: culture.plancheId ?? null, parcelleId: culture.planche?.parcelleGeoId ?? null })
    }
    // Délai avant récolte : la récolte est enregistrée (le fait a eu lieu),
    // mais un traitement encore sous délai est signalé, comme pour les fruits.
    const dar = await chargerAvertissementsDarLegumes(tx, preparees[0].data.userId, resultats.map(r => ({
      id: r.id, cultureId: r.cultureId, ...planches.get(r.id)!, date: r.date,
    })))
    return resultats.map(r => {
      const warnings = dar.get(r.id) ?? []
      return warnings.length ? { ...r, warnings } : r
    })
}

export async function creerRecoltes(userId: string, entrees: unknown[], uniteRequise = false) {
  const preparation = await preparerRecoltes(userId, entrees, uniteRequise)
  if (!preparation.ok) return preparation
  let ecrites: Awaited<ReturnType<typeof ecrireRecoltesPreparees>>
  try {
    ecrites = await prisma.$transaction(tx => ecrireRecoltesPreparees(tx, preparation.recoltes))
  } catch (e) {
    if (e instanceof RecolteRefusee) return { ok: false as const, error: e.message, champ: 'date' }
    throw e
  }
  invalidateKpi(userId)
  // Récolte datée du jour du dernier comptage de l'espèce ou d'avant : le
  // comptage l'a peut-être déjà comptée (décision B du 2026-11-25). Signalé,
  // jamais refusé : `avertissementComptage`, à part des délais avant récolte.
  // Lecture ratée : la récolte est déjà enregistrée, on tait l'avertissement au
  // lieu d'annoncer un échec qui la ferait saisir deux fois.
  const comptages = await chargerDatesComptage(prisma, userId, ecrites.map(r => r.especeId)).catch(() => new Map<string, Date>())
  const recoltes = ecrites.map(r => {
    const avertissementComptage = avertissementSaisieComptee('recolte', { date: r.date, nomEspece: r.espece?.nom ?? r.especeId }, comptages.get(r.especeId))
    return avertissementComptage ? { ...r, avertissementComptage } : r
  })
  return { ok: true as const, recoltes }
}
