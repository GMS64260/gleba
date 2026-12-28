/**
 * Emprunt et échéancier (évolution E66). Une échéance mêle du capital, qui
 * réduit la dette, des intérêts et de l'assurance, qui sont des charges. La
 * banque prélève la somme des trois.
 *
 * Le tableau de la banque fait foi : Gleba en propose un, la personne le corrige
 * ou colle le sien. Module pur : centimes entiers, jours en `AAAA-MM-JJ`.
 */
import { z } from 'zod'
import { lireNombreSaisi } from '@/lib/saisie/nombre'
import { partsAteliersSchema } from './amortissements'

export interface Echeance { date: string; capital: number; interets: number; assurance: number }
export const totalEcheance = (e: Pick<Echeance, 'capital' | 'interets' | 'assurance'>) => e.capital + e.interets + e.assurance

export const PERIODICITES = { 1: 'Tous les mois', 3: 'Tous les trimestres', 6: 'Tous les semestres', 12: 'Tous les ans' } as const
export type Periodicite = keyof typeof PERIODICITES

/** Même jour, `n` mois plus tard ; le 31 devient le dernier jour du mois. */
export function plusMois(jour: string, n: number): string {
  const [a, m, j] = jour.split('-').map(Number), cible = new Date(Date.UTC(a, m - 1 + n, 1))
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate()
  return new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), Math.min(j, dernier))).toISOString().slice(0, 10)
}

export interface DemandeEcheancier {
  capital: number
  /** Taux annuel en %, hors assurance. */
  taux: number
  nombre: number
  premiere: string
  periodicite: Periodicite
  /** `constante` : même somme à chaque fois. `capital` : même capital, somme qui baisse. */
  mode: 'constante' | 'capital'
  /** Assurance de chaque échéance. */
  assurance: number
}

/** Échéancier proposé. La dernière échéance rend le capital exact : aucune dette de quelques centimes ne reste. */
export function proposerEcheancier(d: DemandeEcheancier): Echeance[] {
  const t = (d.taux / 100) * (d.periodicite / 12)
  const constante = t === 0 ? d.capital / d.nombre : (d.capital * t) / (1 - (1 + t) ** -d.nombre)
  let reste = d.capital
  return Array.from({ length: d.nombre }, (_, i) => {
    const interets = Math.round(reste * t)
    const capital = i === d.nombre - 1 ? reste : Math.min(reste, d.mode === 'capital' ? Math.round((d.capital * (i + 1)) / d.nombre) - (d.capital - reste) : Math.max(0, Math.round(constante) - interets))
    reste -= capital
    return { date: plusMois(d.premiere, i * d.periodicite), capital, interets, assurance: d.assurance }
  })
}

const NOMBRE_COLONNES = 'Chaque ligne attend une date, le capital, les intérêts et, s’il y en a, l’assurance.'
/** Tableau collé depuis un tableur ou l'espace de la banque : date, capital, intérêts, assurance. */
export function lireEcheancierColle(texte: string): { echeances: Echeance[]; erreur: string | null } {
  const echeances: Echeance[] = []
  for (const [i, brute] of texte.split(/\r?\n/).entries()) {
    const ligne = brute.trim()
    if (!ligne) continue
    const champs = ligne.split(ligne.includes('\t') ? '\t' : ';').map((c) => c.trim())
    const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(champs[0]), date = fr ? `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}` : champs[0]
    const valide = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
    // Première ligne sans date : les titres du tableau.
    if (!valide && echeances.length === 0 && i === 0) continue
    const montants = champs.slice(1, 4).map((c) => (c === '' ? 0 : lireNombreSaisi(c.replace(/[€\s\u00a0\u202f]/g, ''))))
    if (!valide || champs.length < 3 || montants.some((m) => m === null || !Number.isFinite(m) || m < 0)) return { echeances: [], erreur: `Ligne ${i + 1} illisible. ${NOMBRE_COLONNES}` }
    const [capital, interets, assurance = 0] = montants.map((m) => Math.round(m! * 100))
    echeances.push({ date, capital, interets, assurance })
  }
  return echeances.length ? { echeances: echeances.sort((a, b) => a.date.localeCompare(b.date)), erreur: null } : { echeances: [], erreur: `Aucune échéance lue. ${NOMBRE_COLONNES}` }
}

/** Ce qui reste dû à la fin de ce jour : le capital reçu ou repris, moins le capital des échéances payées à cette date. */
export function capitalRestant(pret: { capital: number; debloqueLe: string; reprise: { au: string; restant: number } | null }, payees: readonly { capital: number; payeLe: string }[], jour: string): number {
  if (jour < (pret.reprise?.au ?? pret.debloqueLe)) return 0
  return (pret.reprise?.restant ?? pret.capital) - payees.filter((e) => e.payeLe <= jour).reduce((s, e) => s + e.capital, 0)
}

const jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').refine((j) => !Number.isNaN(Date.parse(j)) && new Date(j).toISOString().slice(0, 10) === j && j >= '1950-01-01' && j <= '2200-12-31', 'Date invalide.')
const montant = z.number({ error: 'Montant invalide.' }).finite().min(0, 'Un montant ne peut pas être négatif.').max(100_000_000, 'Montant trop grand.')
const cents = (n: number) => Math.round(n * 100)
export const empruntSchema = z.object({
  libelle: z.string().trim().min(1, 'Nommez cet emprunt.').max(200),
  preteur: z.string().trim().max(200).nullable(),
  capital: montant.positive('Le capital doit dépasser zéro.'),
  dateDeblocage: jour,
  tauxAnnuel: z.number().finite().min(0).max(100, 'Taux trop élevé.').nullable(),
  reprise: z.object({ au: jour, restant: montant.positive('Le capital restant doit dépasser zéro.') }).nullable(),
  immobilisationId: z.number().int().positive().nullable(),
  ateliers: partsAteliersSchema,
  notes: z.string().trim().max(2000).nullable(),
  echeances: z.array(z.object({ id: z.number().int().positive().nullable(), date: jour, capital: montant, interets: montant, assurance: montant })).min(1, 'Ajoutez au moins une échéance.').max(600, 'Trop d’échéances.'),
}).superRefine((p, ctx) => {
  const refuser = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message })
  const debut = p.reprise?.au ?? p.dateDeblocage, du = cents(p.reprise?.restant ?? p.capital), prevu = p.echeances.reduce((s, e) => s + cents(e.capital), 0)
  if (p.reprise && p.reprise.au < p.dateDeblocage) refuser(['reprise'], 'La reprise ne peut pas précéder le versement du prêt.')
  if (p.reprise && p.reprise.restant > p.capital) refuser(['reprise'], 'Le capital restant dépasse le capital emprunté.')
  if (prevu !== du) refuser(['echeances'], `Le capital des échéances fait ${(prevu / 100).toFixed(2).replace('.', ',')}, il doit faire ${(du / 100).toFixed(2).replace('.', ',')}.`)
  p.echeances.forEach((e, i) => {
    if (cents(e.capital) + cents(e.interets) + cents(e.assurance) === 0) refuser(['echeances', i], `L’échéance ${i + 1} est vide.`)
    if (e.date < debut) refuser(['echeances', i], p.reprise ? `L’échéance ${i + 1} précède la reprise.` : `L’échéance ${i + 1} précède le versement du prêt.`)
  })
})
export type EmpruntDemande = z.infer<typeof empruntSchema>
