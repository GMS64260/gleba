/**
 * Échéance administrative de l'élevage (PAC, identification, assurance…), de la
 * saisie à la clôture : faite, reportée ou annulée, avec sa date effective, son
 * motif et sa pièce. Une démarche annuelle propose la suivante (évolution du
 * 2026-12-27). Module pur, partagé par le serveur et les écrans.
 */
import { z } from 'zod'
import { URL_FICHIER_JUSTIFICATIF } from './fichier-justificatif'

export const CATEGORIES_ECHEANCE = ['PAC', 'IDENTIFICATION', 'SANITAIRE', 'ASSURANCE', 'AUTRE'] as const
export const LIBELLES_CATEGORIE: Record<string, string> = { PAC: 'PAC', IDENTIFICATION: 'Identification', SANITAIRE: 'Sanitaire', ASSURANCE: 'Assurance', AUTRE: 'Autre' }
export const GESTES_ECHEANCE = ['faite', 'reportee', 'annulee', 'rouverte', 'piece'] as const
export type GesteEcheance = (typeof GESTES_ECHEANCE)[number]
export const LIBELLES_GESTE: Record<GesteEcheance, string> = { faite: 'Faite', reportee: 'Reportée', annulee: 'Annulée', rouverte: 'Rouverte', piece: 'Justificatif ajouté' }

export interface EcheanceATraiter { id: string; libelle: string; /** AAAA-MM-JJ */ dateEcheance: string; annuelle: boolean; version: number; /** Prochaine échéance déjà notée, AAAA-MM-JJ. */ suivante?: string | null }
export const hrefEcheanceAdministrative = (id: string) => `/elevage/economie#echeance-${id}`

/** Même jour, `ans` années après ; le 29 février devient le 28 une année ordinaire. */
export function anneeSuivante(jour: string, ans = 1): string {
  const [a, m, j] = jour.split('-').map(Number)
  const d = new Date(Date.UTC(a + ans, m - 1, j))
  return (d.getUTCMonth() === m - 1 ? d : new Date(Date.UTC(a + ans, m, 0))).toISOString().slice(0, 10)
}

/** Prochaine échéance d'une démarche annuelle : close avec deux ans de retard, elle ne se propose pas dans le passé. */
export function prochaineEcheance(jour: string, aujourdhui: string): string {
  let ans = Math.max(1, Number(aujourdhui.slice(0, 4)) - Number(jour.slice(0, 4)))
  while (anneeSuivante(jour, ans) <= aujourdhui) ans += 1
  return anneeSuivante(jour, ans)
}

const jour = (nom: string) => z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, `${nom} : choisissez une date.`)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), `${nom} : cette date n’existe pas.`)
const motif = z.string().trim().max(500, 'Motif : 500 caractères au maximum.')
const piece = {
  fichierUrl: z.string().regex(URL_FICHIER_JUSTIFICATIF, 'Justificatif invalide.').nullish(),
  nomFichier: z.string().trim().max(255).nullish(),
}
const suivante = jour('Prochaine échéance').nullish()

export const champsEcheance = {
  libelle: z.string().trim().min(1, 'Libellé : champ obligatoire.').max(200, 'Libellé : 200 caractères au maximum.'),
  categorie: z.enum(CATEGORIES_ECHEANCE),
  montant: z.number().nonnegative().nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  responsable: z.string().trim().max(100, 'Responsable : 100 caractères au maximum.').transform((v) => v || null).nullable().optional(),
  annuelle: z.boolean().optional(),
}
export const gesteEcheanceSchema = z.discriminatedUnion('geste', [
  z.object({ geste: z.literal('faite'), date: jour('Date'), motif: motif.nullish(), suivante, ...piece }),
  z.object({ geste: z.literal('reportee'), date: jour('Date'), nouvelleDate: jour('Nouvelle date'), motif: motif.min(1, 'Indiquez pourquoi l’échéance est reportée.'), ...piece }),
  z.object({ geste: z.literal('annulee'), date: jour('Date'), motif: motif.min(1, 'Indiquez pourquoi la démarche est annulée.'), suivante, ...piece }),
  z.object({ geste: z.literal('rouverte'), date: jour('Date'), motif: motif.min(1, 'Indiquez pourquoi l’échéance est rouverte.') }),
  // La pièce arrive souvent après : elle s'ajoute sans rouvrir la démarche.
  z.object({ geste: z.literal('piece'), date: jour('Date'), motif: motif.nullish(), fichierUrl: z.string('Choisissez le justificatif.').regex(URL_FICHIER_JUSTIFICATIF, 'Justificatif invalide.'), nomFichier: piece.nomFichier }),
  z.object({ geste: z.literal('modifier'), ...champsEcheance }),
])
export type GesteDemande = z.infer<typeof gesteEcheanceSchema>
