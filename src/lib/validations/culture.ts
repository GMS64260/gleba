/**
 * Schémas de validation Zod pour les Cultures
 */

import { z } from 'zod'
import { etapeDejaRealisable } from '@/lib/cultures/deja-fait'
import { dateJourSeul, jourCivilStocke, jourLocalISO } from '@/lib/jour-civil'
import { normaliserDateApi } from './date-api'
import { jourCivilInexistant } from './jour-reel'
import { erreurFinRecolte } from '@/lib/cultures/fenetre-recolte'

// QA cmsbtr0e4 — un Select piloté peut émettre '' pour une référence
// facultative ; '' inséré tel quel violait la FK (P2003 ⇒ 500). '' vaut
// « aucune référence » (⇒ null), même sémantique que l'effacement des dates.
// `.transform` (et non `.preprocess`) : l'input reste string|null|undefined
// pour l'inférence des formulaires react-hook-form.
const refFacultative = z
  .string()
  .nullable()
  .transform((v) => (typeof v === 'string' && v.trim() === '' ? null : v))
  .optional()

export const cultureSchema = z.object({
  especeId: z.string().min(1, "L'espèce est requise"),
  // varieteId reste nullable côté validation : si absent à la création,
  // le backend assigne automatiquement le placeholder "Non spécifiée" de l'espèce
  // (Variete.isPlaceholder=true) — l'UI affiche un bandeau "À renseigner".
  // Aucune Culture ne reste sans variete en BDD.
  varieteId: refFacultative,
  itpId: refFacultative,
  plancheId: refFacultative,
  annee: z.number().int().min(2000).max(2100).nullable().optional(),
  dateSemis: z.union([z.string(), z.date()]).nullable().optional(),
  datePlantation: z.union([z.string(), z.date()]).nullable().optional(),
  dateRecolte: z.union([z.string(), z.date()]).nullable().optional(),
  // Fin de la FENÊTRE de récolte (2026-08-26). `dateRecolte` en est le début ;
  // une récolte dure des semaines, et sans cette borne toute culture passait
  // « en retard » le lendemain de son premier jour. Facultative : elle est
  // dérivée de l'ITP à la création quand le client ne la fournit pas.
  finRecolte: z.union([z.string(), z.date()]).nullable().optional(),
  semisFait: z.boolean(),
  plantationFaite: z.boolean(),
  recolteFaite: z.boolean(),
  terminee: z.string().nullable().optional(), // 'x', 'v', 'NS' ou null
  quantite: z.number().min(0, "La quantité ne peut pas être négative").nullable().optional(),
  nbRangs: z.number().int("Le nombre de rangs doit être un nombre entier").min(1, "Le nombre de rangs doit être d'au moins 1").nullable().optional(),
  longueur: z.number().min(0, "La longueur ne peut pas être négative").nullable().optional(),
  espacement: z.number().int("L'espacement doit être un nombre entier de centimètres").min(1, "L'espacement doit être d'au moins 1 cm").nullable().optional(),
  aIrriguer: z.boolean().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})

export const createCultureSchema = cultureSchema
export const MESSAGE_CLOTURE_FUTURE = 'La date de clôture ne peut pas être dans le futur.'
export const MESSAGE_CLOTURE_ILLISIBLE = 'Date de clôture illisible : choisissez un jour du calendrier.'
/** Jours de pesée (AAAA-MM-JJ, triés) notés après la clôture demandée. */
export const messageClotureAvantRecolte = (jours: readonly string[]): string => {
  const fr = (j: string) => j.split('-').reverse().join('/'), derniere = jours[jours.length - 1]
  const notees = jours.length > 3 ? `${jours.length} jours de récolte sont notés` : jours.length > 1 ? `Des récoltes sont notées` : 'Une récolte est notée'
  return `${notees} après ce jour (${jours.length > 3 ? `la dernière le ${fr(derniere)}` : jours.map(fr).join(', ')}) : la culture était encore sur sa planche. Choisissez le ${fr(derniere)} ou un jour suivant, ou corrigez d’abord la date de ces récoltes.`
}
export const MESSAGE_CLOTURE_AVANT_DEBUT = 'La date de clôture ne peut pas précéder le semis ou la plantation. Pour une culture jamais mise en place, choisissez « Non significative ».'
/**
 * Modification : s'y ajoute le jour de clôture (`Culture.termineeLe`). La base
 * le pose seule à la clôture ; on ne l'envoie que pour le corriger (une fiche
 * close bien après l'arrachage, ou rouverte puis refermée).
 */
const cultureModifiable = cultureSchema.partial().extend({
  termineeLe: z.union([z.string(), z.date()]).nullable().optional(),
})
export const updateCultureSchema = cultureModifiable

// QA cmsfxvbab — l'API refuse déjà récolte < semis (400 explicite), mais côté
// formulaire ce refus n'apparaissait que dans un toast éphémère : l'utilisateur
// voyait un échec silencieux. Schéma réservé aux formulaires react-hook-form
// (l'API garde createCultureSchema : ses messages d'erreur dédiés priment sur
// un flatten Zod générique). Mêmes règles que validateCultureDates côté serveur.
function champDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function refineChronologie(
  data: Pick<CultureInput, 'dateSemis' | 'datePlantation' | 'dateRecolte'>,
  ctx: z.RefinementCtx,
) {
  const semis = champDate(data.dateSemis)
  const plantation = champDate(data.datePlantation)
  const recolte = champDate(data.dateRecolte)
  if (semis && plantation && semis > plantation) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['datePlantation'],
      message: 'La plantation doit être postérieure au semis',
    })
  }
  const debutCycle = plantation ?? semis
  if (debutCycle && recolte && debutCycle > recolte) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dateRecolte'],
      message: 'La récolte doit être postérieure au semis et à la plantation',
    })
  }
}

// Friction 2026-08-23 — les formulaires de création proposent « déjà fait »
// quand la date saisie est passée (cf. lib/cultures/deja-fait.ts). Filet
// symétrique : une étape déclarée faite ne peut pas être datée dans le futur,
// même invariant que le SSOT d'exécution (execution.ts). Réservé au schéma de
// CRÉATION : le formulaire d'édition peut recharger une culture antérieure au
// SSOT et ne doit pas bloquer une correction sans rapport.
function refineFaitsPasses(
  data: Pick<
    CultureInput,
    'dateSemis' | 'datePlantation' | 'dateRecolte' | 'semisFait' | 'plantationFaite' | 'recolteFaite'
  >,
  ctx: z.RefinementCtx,
) {
  const etapes = [
    { fait: data.semisFait, date: champDate(data.dateSemis), champ: 'dateSemis', libelle: 'Un semis marqué fait' },
    { fait: data.plantationFaite, date: champDate(data.datePlantation), champ: 'datePlantation', libelle: 'Une plantation marquée faite' },
    { fait: data.recolteFaite, date: champDate(data.dateRecolte), champ: 'dateRecolte', libelle: 'Une récolte marquée faite' },
  ]
  for (const { fait, date, champ, libelle } of etapes) {
    if (fait && date && !etapeDejaRealisable(date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [champ],
        message: `${libelle} ne peut pas être daté(e) dans le futur.`,
      })
    }
  }
}

export const cultureFormSchema = cultureSchema
  .superRefine(refineChronologie)
  .superRefine(refineFaitsPasses)
  .superRefine(refineFenetre)

function refineFenetre(data: Pick<CultureInput, 'dateRecolte' | 'finRecolte'>, ctx: z.RefinementCtx) {
  const erreur = erreurFinRecolte(data)
  if (erreur) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['finRecolte'], message: erreur })
}

/** Même règle que l'API : une ancienne fenêtre ne bloque pas une simple note. */
export function cultureUpdateFormSchemaPour(
  avant?: Pick<CultureInput, 'dateRecolte' | 'finRecolte'> | null,
) {
  return cultureModifiable.superRefine(refineChronologie).superRefine((data, ctx) => {
    // Seulement pour une fiche terminée : le champ est masqué sinon, et son refus resterait invisible.
    const cloture = data.terminee === 'x' ? jourCivilStocke(data.termineeLe) : null
    if (cloture && cloture > jourLocalISO(new Date())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['termineeLe'], message: MESSAGE_CLOTURE_FUTURE })
    }
    const finale = {
      dateRecolte: data.dateRecolte !== undefined ? data.dateRecolte : avant?.dateRecolte,
      finRecolte: data.finRecolte !== undefined ? data.finRecolte : avant?.finRecolte,
    }
    if (!avant || (['dateRecolte', 'finRecolte'] as const).some(champ =>
      jourCivilStocke(finale[champ]) !== jourCivilStocke(avant[champ]),
    )) refineFenetre(finale, ctx)
  })
}

export const cultureUpdateFormSchema = cultureUpdateFormSchemaPour()

export type CultureInput = z.infer<typeof cultureSchema>
export type CreateCultureInput = z.infer<typeof createCultureSchema>
export type UpdateCultureInput = z.infer<typeof updateCultureSchema>

/**
 * Normalise en place les champs date d'un payload culture validé par zod.
 *
 * Bug utilisateur 2026-08-02 — le schéma accepte toute chaîne, mais Prisma
 * exige un DateTime ISO complet : un champ édité via un input type=date
 * (« YYYY-MM-DD ») faisait échouer le PUT en 500 et l'édition était perdue.
 * '' vaut effacement (⇒ null). Retourne le nom du premier champ dont la
 * chaîne n'est pas une date lisible, ou null si tout est normalisé.
 */
export function normalizeCultureDateFields(
  data: Partial<
    Record<'dateSemis' | 'datePlantation' | 'dateRecolte' | 'finRecolte' | 'termineeLe', string | Date | null>
  >,
): string | null {
  for (const field of ['dateSemis', 'datePlantation', 'dateRecolte', 'finRecolte', 'termineeLe'] as const) {
    const value = data[field]
    if (typeof value !== 'string') continue
    if (value.trim() === '') {
      data[field] = null
      continue
    }
    // Un jour qui n'existe pas (29 février 2026) n'est pas reporté au lendemain : le PUT de la fiche
    // l'inscrivait au 1er mars (contre-relecture du 2026-12-31).
    if (jourCivilInexistant(value)) return field
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return field
    data[field] = parsed
  }
  return null
}

/**
 * Création d'une culture : chaque date (semis, plantation, récolte, fin de
 * récolte) est un JOUR, écrit à minuit UTC comme une saisie « AAAA-MM-JJ ».
 *
 * Ticket QA cmvnulry1 (2026-10-25) : un client qui envoie un instant (assistant
 * « Semer », `toISOString()` d'un minuit local : « 2027-04-11T22:00:00.000Z »
 * pour le 12 avril à Paris) faisait stocker la veille au soir, que tout lecteur
 * du jour UTC (Registre de culture) affichait au 11. Un instant reçu est
 * ramené à son jour civil par la règle de lecture (`dateJourSeul` : minuit
 * UTC pile = ce jour, sinon jour local du serveur, Europe/Paris), un
 * « AAAA-MM-JJ » est contrôlé strictement (`normaliserDateApi` : pas de
 * 31 février, année sur quatre chiffres).
 *
 * Création seulement : en modification, une date non touchée garde son
 * instant stocké (`retenirDatesCulture`).
 *
 * Normalise en place ; rend le nom du premier champ illisible, sinon null.
 */
export function normaliserDatesCreationCulture(
  data: Partial<
    Record<'dateSemis' | 'datePlantation' | 'dateRecolte' | 'finRecolte', string | Date | null>
  >,
): string | null {
  for (const field of ['dateSemis', 'datePlantation', 'dateRecolte', 'finRecolte'] as const) {
    const value = data[field]
    if (value === undefined || value === null) continue
    const lue = value instanceof Date
      ? (Number.isNaN(value.getTime()) ? { ok: false as const } : { ok: true as const, value })
      : normaliserDateApi(value.trim())
    if (!lue.ok) return field
    data[field] = lue.value ? dateJourSeul(lue.value) : null
  }
  return null
}

/**
 * Modification d'une culture (PUT) : règle par JOUR, celle de
 * `dateSoinRetenue` en élevage. À appeler après `normalizeCultureDateFields`,
 * avec la ligne stockée ; modifie en place.
 *  - Même jour civil que la date stockée : l'instant stocké est gardé. Le
 *    formulaire d'édition renvoie une date non touchée telle quelle (instant
 *    horodaté d'une étape faite, ou minuit Paris d'une culture ancienne) ou
 *    en « AAAA-MM-JJ » : ni réécrite, ni prise pour une nouvelle date de plan.
 *  - Jour différent : minuit UTC du jour soumis (`dateJourSeul`). Un ITP
 *    resynchronisé à l'écran renvoie « 2027-04-11T22:00:00.000Z » (minuit
 *    local) : stocké au 12 avril, minuit UTC (ticket cmvnulry1, 2026-10-25).
 */
export function retenirDatesCulture(
  data: Partial<
    Record<'dateSemis' | 'datePlantation' | 'dateRecolte' | 'finRecolte', string | Date | null>
  >,
  stockee: Partial<Record<'dateSemis' | 'datePlantation' | 'dateRecolte' | 'finRecolte', Date | null>>,
): void {
  for (const field of ['dateSemis', 'datePlantation', 'dateRecolte', 'finRecolte'] as const) {
    const soumise = data[field]
    if (!(soumise instanceof Date)) continue
    const avant = stockee[field] ?? null
    data[field] = avant && jourCivilStocke(avant) === jourCivilStocke(soumise) ? avant : dateJourSeul(soumise)
  }
}
