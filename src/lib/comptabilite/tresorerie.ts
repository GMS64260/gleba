/**
 * Trésorerie prévisionnelle (évolution E61) : partir d'un solde vérifiable,
 * poser chaque entrée et sortie à son jour, trouver le premier découvert et ce
 * qu'il faudra financer au plus fort.
 *
 * Prudent par construction : le même jour, l'argent sort avant d'entrer ; une
 * sortie en retard se paie aujourd'hui ; une entrée en retard n'est comptée que
 * lorsqu'on lui donne un nouveau jour.
 *
 * Module pur, lu par le serveur et par l'écran (la simulation y recalcule sans
 * rien enregistrer) : centimes entiers et signés, jours en `AAAA-MM-JJ`.
 */
import { z } from 'zod'
import { empreinteVue } from '@/lib/api/etat-vu'
import { jourAffiche } from '@/lib/jour-civil'
import { plusMois } from './emprunts'
import { MODULES_COMPTA, type ModuleCompta } from './modules'

export const NATURES_PREVISION = {
  recolte: { libelle: 'Vente d’une récolte', sens: 'entree' },
  vente: { libelle: 'Autre vente', sens: 'entree' },
  aide: { libelle: 'Aide, subvention', sens: 'entree' },
  apport: { libelle: 'Apport personnel, prêt', sens: 'entree' },
  plants: { libelle: 'Semences et plants', sens: 'sortie' },
  aliments: { libelle: 'Aliments des animaux', sens: 'sortie' },
  charges: { libelle: 'Charges courantes', sens: 'sortie' },
  salaires: { libelle: 'Salaires, main d’œuvre', sens: 'sortie' },
  cotisations: { libelle: 'Cotisations sociales', sens: 'sortie' },
  tva: { libelle: 'TVA, impôts', sens: 'sortie' },
  investissement: { libelle: 'Investissement', sens: 'sortie' },
  prelevement: { libelle: 'Prélèvement personnel', sens: 'sortie' },
  autre_entree: { libelle: 'Autre entrée', sens: 'entree' },
  autre_sortie: { libelle: 'Autre sortie', sens: 'sortie' },
} as const satisfies Record<string, { libelle: string; sens: 'entree' | 'sortie' }>
export type NaturePrevision = keyof typeof NATURES_PREVISION
export const RYTHMES = { unique: 'Une seule fois', semaine: 'Chaque semaine', mois: 'Chaque mois', trimestre: 'Chaque trimestre', semestre: 'Chaque semestre', an: 'Chaque année' } as const
export type Rythme = keyof typeof RYTHMES
const MOIS_RYTHME: Partial<Record<Rythme, number>> = { mois: 1, trimestre: 3, semestre: 6, an: 12 }

/** `prevu` : une intention. `engage` : commandé, facturé ou signé. Ce qui est payé est déjà dans le solde. */
export const STATUTS_FLUX = { prevu: 'Prévu', engage: 'Engagé' } as const
export type StatutFlux = keyof typeof STATUTS_FLUX

export interface Flux {
  cle: string
  jour: string
  /** Positif : entrée. Négatif : sortie. */
  montant: number
  statut: StatutFlux
  libelle: string
  /** Clé de `NATURES_PREVISION`, ou `piece` et `emprunt` pour ce que Gleba connaît déjà. */
  nature: NaturePrevision | 'piece' | 'emprunt'
  atelier: ModuleCompta
  /** Jour d'origine quand il est passé et que la sortie attend toujours. */
  enRetardDepuis: string | null
  /** Page où corriger ce flux. */
  lien: string | null
  /** `vu` : traitement de l'échéance tel que servi, à renvoyer avec le geste qui la traite. */
  prevision: { id: string; occurrence: string; vu: string } | null
  /** Pièce impayée dont on peut déplacer le jour attendu. */
  /** `attendueLe` : le jour donné à la main, s'il y en a un. */
  piece: { type: TypePieceTresorerie; id: number; attendueLe: string | null } | null
}

export const plusJours = (jour: string, n: number) => new Date(Date.parse(jour) + n * 86_400_000).toISOString().slice(0, 10)

/** Solde relevé d'un compte ou de la caisse, puis ce qui a bougé depuis. */
export interface Poche {
  id: string | null
  nom: string
  type: 'banque' | 'stripe' | 'caisse'
  /** En fin de journée. `null` : aucun solde relevé, la poche n'est pas comptée. */
  solde: { id: string | null; jour: string; montant: number } | null
  mouvements: number
  actuel: number | null
  /** Dernière ligne de relevé connue. */
  releveAu: string | null
}
export interface MouvementRealise { id: string; jour: string; libelle: string; montant: number; poche: string }
export interface PrevisionLue {
  id: string; sens: 'entree' | 'sortie'; libelle: string; nature: NaturePrevision; montant: number; jour: string; rythme: Rythme; jusquAu: string | null
  engagee: boolean; atelier: ModuleCompta; notes: string | null; version: number
  /** Échéances déjà traitées : reliées à une pièce, déplacées ou abandonnées. */
  occurrences: OccurrenceTraitee[]
}
export interface OccurrenceTraitee { jour: string; etat: 'reliee' | 'deplacee' | 'abandonnee'; nouveauJour: string | null; montant: number | null; piece: string | null }
/**
 * Ce que l'écran montrait du traitement d'une échéance quand il a ouvert sa fenêtre. Un report resté ouvert
 * remplaçait « reliée à la facture » par « déplacée » : la prévision, détachée de sa pièce, comptait de
 * nouveau à côté d'elle, et la sortie attendue doublait (fiche du 2026-12-31). Le geste renvoie cette
 * empreinte, comparée sous verrou à l'échéance du moment. `null` : échéance encore prévue à son jour.
 */
export const vueOccurrence = (o: Pick<OccurrenceTraitee, 'etat' | 'nouveauJour' | 'montant' | 'piece'> | null | undefined): string =>
  empreinteVue(o ? { etat: o.etat, jour: o.nouveauJour, montant: o.montant, piece: o.piece } : { etat: 'prevue' })
/** « reliée à une pièce », « déplacée au 3 janvier 2027 » : le traitement du moment, dit dans un refus. */
export const ditOccurrence = (o: Pick<OccurrenceTraitee, 'etat' | 'nouveauJour'> | null | undefined): string =>
  !o ? 'de nouveau prévue à son jour d’origine' : o.etat === 'reliee' ? 'reliée à une pièce' : o.etat === 'abandonnee' ? 'abandonnée' : `déplacée${o.nouveauJour ? ` au ${jourAffiche(o.nouveauJour)}` : ''}`
/** Ce que la projection ne sait pas, dit à côté du résultat. */
export interface Manque { cle: string; texte: string; montant: number | null; lien: string | null }
export interface Tresorerie {
  jour: string; devise: string
  depart: { total: number | null; poches: Poche[]; horsReleve: number }
  flux: Flux[]
  /** Entrées en retard et échéances passées : à dater, à relier ou à abandonner. */
  aTraiter: Flux[]
  realises: MouvementRealise[]
  previsions: PrevisionLue[]
  manques: Manque[]
}

/** Jours d'une prévision, de `du` à `au` compris. L'occurrence garde son jour d'origine, même déplacée. */
export function joursPrevus(p: { jour: string; rythme: Rythme; jusquAu: string | null }, du: string, au: string): string[] {
  const fin = p.jusquAu && p.jusquAu < au ? p.jusquAu : au, jours: string[] = []
  if (p.rythme === 'unique') return p.jour >= du && p.jour <= au ? [p.jour] : []
  for (let i = 0; i < 2000; i++) {
    const jour = p.rythme === 'semaine' ? plusJours(p.jour, 7 * i) : plusMois(p.jour, MOIS_RYTHME[p.rythme]! * i)
    if (jour > fin) break
    if (jour >= du) jours.push(jour)
  }
  return jours
}

/** Demi-écart toléré, en jours, entre l'ancien jour d'une échéance et le nouveau. */
const TOLERANCE: Record<Rythme, number> = { unique: Infinity, semaine: 3, mois: 15, trimestre: 45, semestre: 91, an: 183 }
/**
 * Une prévision change de date ou de rythme : chaque échéance déjà traitée passe au
 * jour qui la remplace, celui du même mois d'abord, sinon le plus proche. Sans jour
 * voisin, elle n'a plus d'objet (`null`).
 */
export function reporterOccurrences(traitees: readonly string[], p: { jour: string; rythme: Rythme; jusquAu: string | null }): Map<string, string | null> {
  const anciens = [...traitees].sort(), reportes = new Map<string, string | null>(anciens.map((j) => [j, null]))
  if (!anciens.length) return reportes
  const jours = p.rythme === 'unique' ? [p.jour] : joursPrevus(p, '1900-01-01', plusJours(anciens.at(-1)!, 400)), libres = new Set(jours)
  const ecart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
  const placer = (convient: (ancien: string, jour: string) => boolean) => {
    for (const ancien of anciens) if (reportes.get(ancien) === null) {
      const choisi = [...libres].filter((j) => convient(ancien, j)).sort((a, b) => ecart(a, ancien) - ecart(b, ancien))[0]
      if (choisi) { reportes.set(ancien, choisi); libres.delete(choisi) }
    }
  }
  placer((a, j) => a === j)
  if (p.rythme !== 'semaine') placer((a, j) => a.slice(0, 7) === j.slice(0, 7))
  placer((a, j) => ecart(a, j) <= TOLERANCE[p.rythme])
  return reportes
}

export interface PeriodeTresorerie { du: string; au: string; entrees: number; sorties: number; solde: number; /** Solde le plus bas de la période, jour par jour. */ plusBas: number }
export interface Projection {
  periodes: PeriodeTresorerie[]
  /** Premier jour où le compte passe sous zéro ; ce qui manque ce jour-là. */
  premierDecouvert: { jour: string; manque: number } | null
  /** Le plus à financer sur tout l'horizon. */
  besoinMaximal: { jour: string; montant: number } | null
  soldeFinal: number
}

/** Bornes des treize semaines : la première commence aujourd'hui. */
export const semaines = (depart: string, nombre = 13) => Array.from({ length: nombre }, (_, i) => ({ du: plusJours(depart, 7 * i), au: plusJours(depart, 7 * i + 6) }))
/** Bornes des douze mois civils : le premier commence aujourd'hui et finit avec le mois. */
export function mois(depart: string, nombre = 12): { du: string; au: string }[] {
  const premier = `${depart.slice(0, 7)}-01`
  return Array.from({ length: nombre }, (_, i) => ({ du: i === 0 ? depart : plusMois(premier, i), au: plusJours(plusMois(premier, i + 1), -1) }))
}

/** Déroule le solde jour par jour sur ces périodes. Les flux d'avant le départ sont déjà dans le solde. */
export function projeter(solde: number, flux: readonly Pick<Flux, 'jour' | 'montant'>[], periodes: readonly { du: string; au: string }[]): Projection {
  const fin = periodes.at(-1)?.au ?? '', depart = periodes[0]?.du ?? ''
  const jours = new Map<string, { entrees: number; sorties: number }>()
  for (const f of flux) {
    if (f.jour < depart || f.jour > fin) continue
    const j = jours.get(f.jour) ?? { entrees: 0, sorties: 0 }
    if (f.montant >= 0) j.entrees += f.montant
    else j.sorties -= f.montant
    jours.set(f.jour, j)
  }
  const ordre = [...jours].sort((a, b) => a[0].localeCompare(b[0]))
  let courant = solde, premier: Projection['premierDecouvert'] = solde < 0 ? { jour: depart, manque: -solde } : null, pire: Projection['besoinMaximal'] = solde < 0 ? { jour: depart, montant: -solde } : null
  const lignes = periodes.map(({ du, au }): PeriodeTresorerie => {
    let entrees = 0, sorties = 0, plusBas = courant
    for (const [jour, j] of ordre) {
      if (jour < du || jour > au) continue
      const creux = courant - j.sorties
      if (creux < plusBas) plusBas = creux
      if (creux < 0) {
        premier ??= { jour, manque: -creux }
        if (!pire || -creux > pire.montant) pire = { jour, montant: -creux }
      }
      courant = creux + j.entrees
      entrees += j.entrees
      sorties += j.sorties
    }
    return { du, au, entrees, sorties, solde: courant, plusBas }
  })
  return { periodes: lignes, premierDecouvert: premier, besoinMaximal: pire, soldeFinal: courant }
}

/** Essai sans rien enregistrer : les récoltes vendues plus tard (ou plus tôt), ou une part de leurs ventes perdue. */
export interface Hypothese { decalageJours: number; ventesRecolte: number }
export const SANS_HYPOTHESE: Hypothese = { decalageJours: 0, ventesRecolte: 100 }
export function appliquerHypothese(flux: readonly Flux[], h: Hypothese, depart: string): Flux[] {
  return flux.map((f) => {
    if (f.nature !== 'recolte') return f
    const jour = plusJours(f.jour, h.decalageJours)
    return { ...f, jour: jour < depart ? depart : jour, montant: Math.round((f.montant * h.ventesRecolte) / 100) }
  })
}

export const jourSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').refine((j) => !Number.isNaN(Date.parse(j)) && new Date(j).toISOString().slice(0, 10) === j && j >= '2000-01-01' && j <= '2100-12-31', 'Date invalide.')
const montant = z.number({ error: 'Montant invalide.' }).finite().max(100_000_000, 'Montant trop grand.')
export const soldeSchema = z.object({
  /** `caisse` : les espèces. `nouveau` : un compte que Gleba ne connaît pas encore, sous ce nom. */
  poche: z.discriminatedUnion('type', [
    z.object({ type: z.literal('caisse') }),
    z.object({ type: z.literal('banque'), id: z.string().min(1).max(100) }),
    z.object({ type: z.literal('nouveau'), nom: z.string().trim().min(1, 'Donnez un nom à ce compte.').max(100) }),
  ]),
  jour: jourSchema, montant: montant.min(-100_000_000, 'Montant trop grand.'),
  /** Le relevé que l'écran montrait pour cette poche et ce soir-là ; `null` : aucun. Absent : l'appelant n'en dit rien. */
  vu: z.string().max(100).nullable().optional(),
})
export type SoldeDemande = z.infer<typeof soldeSchema>
export const previsionSchema = z.object({
  libelle: z.string().trim().min(1, 'Donnez un nom à cette prévision.').max(200),
  nature: z.enum(Object.keys(NATURES_PREVISION) as [NaturePrevision, ...NaturePrevision[]]),
  montant: montant.positive('Le montant doit dépasser zéro.'),
  jour: jourSchema,
  rythme: z.enum(Object.keys(RYTHMES) as [Rythme, ...Rythme[]]),
  jusquAu: jourSchema.nullable(),
  engagee: z.boolean(),
  atelier: z.enum(MODULES_COMPTA),
  notes: z.string().trim().max(2000).nullable(),
}).superRefine((p, ctx) => {
  if (p.jusquAu && p.jusquAu < p.jour) ctx.addIssue({ code: 'custom', path: ['jusquAu'], message: 'La fin vient avant la première date.' })
  if (p.rythme === 'unique' && p.jusquAu) ctx.addIssue({ code: 'custom', path: ['jusquAu'], message: 'Une prévision unique n’a pas de fin.' })
})
export type PrevisionDemandee = z.infer<typeof previsionSchema>
/** Ce qu'on fait d'une échéance prévue, désignée par son jour d'origine. */
/** Traitement de l'échéance que l'écran montrait (`vueOccurrence`) ; absent, rien n'est comparé. */
const vuSchema = z.string().max(300).optional()
export const occurrenceSchema = z.discriminatedUnion('geste', [
  z.object({ geste: z.literal('deplacer'), previsionId: z.string().min(1).max(100), occurrence: jourSchema, vu: vuSchema, jour: jourSchema, montant: montant.positive('Le montant doit dépasser zéro.') }),
  z.object({ geste: z.literal('relier'), previsionId: z.string().min(1).max(100), occurrence: jourSchema, vu: vuSchema, type: z.enum(['VenteManuelle', 'VenteProduit', 'Facture', 'DepenseManuelle', 'OperationBancaire']), reference: z.string().min(1).max(100) }),
  z.object({ geste: z.literal('abandonner'), previsionId: z.string().min(1).max(100), occurrence: jourSchema, vu: vuSchema }),
  z.object({ geste: z.literal('retablir'), previsionId: z.string().min(1).max(100), occurrence: jourSchema, vu: vuSchema }),
])
export type GesteOccurrence = z.infer<typeof occurrenceSchema>
export type TypePieceTresorerie = 'VenteManuelle' | 'VenteProduit' | 'Facture' | 'DepenseManuelle'
export const dateAttendueSchema = z.object({ type: z.enum(['VenteManuelle', 'VenteProduit', 'Facture', 'DepenseManuelle']), id: z.number().int().positive(), jour: jourSchema.nullable(),
  /** Le jour donné à la main que l'écran montrait ; `null` : aucun. */
  attendueLe: jourSchema.nullable().optional() })
