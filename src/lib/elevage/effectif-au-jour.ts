/**
 * Effectif d'un lot à une date, avec le détail du calcul (évolution du 2026-12-27).
 *
 * L'inventaire daté reprenait l'effectif du jour : vingt têtes au 31 décembre en
 * devenaient dix-neuf après une sortie en janvier. Ici, chaque entrée et chaque
 * sortie datée se rejoue jusqu'au jour demandé. Une fiche rattachée désigne une
 * tête du lot ; elle s'y ajoute seulement si on l'a dit en l'y mettant, ou si elle
 * y revient (`estAjoutee`).
 *
 * Ce que Gleba n'a jamais daté ne s'invente pas : les têtes disparues du compteur
 * sans date donnent une fourchette, jusqu'au dernier comptage. Un comptage, lui,
 * fait foi : le journal repart du nombre compté. Son écart n'est donc jamais
 * stocké ; il se relit d'après ce qui est noté avant lui, et ce qu'on ajoute plus
 * tard à une date d'avant ne change plus l'effectif d'après. Module pur.
 */
import { z } from 'zod'
import { jourAffiche } from '@/lib/jour-civil'

export const NATURES_ENTREE = ['achat', 'don_recu', 'autre_entree'] as const
export const NATURES_SORTIE = ['vente', 'mort', 'perte', 'don', 'autre_sortie'] as const
export type NatureMouvement = (typeof NATURES_ENTREE)[number] | (typeof NATURES_SORTIE)[number] | 'comptage'
/** Avec une autre exploitation : ces mouvements se déclarent. */
export const NATURES_DECLAREES: readonly string[] = ['achat', 'don_recu', 'vente', 'don']
export const LIBELLES_NATURE: Record<string, string> = {
  achat: 'Achat', don_recu: 'Don reçu', autre_entree: 'Autre entrée',
  vente: 'Vente', mort: 'Mort', perte: 'Prédation ou disparition', don: 'Don', autre_sortie: 'Autre sortie', comptage: 'Comptage',
}
export const estEntree = (nature: string) => (NATURES_ENTREE as readonly string[]).includes(nature)

/**
 * Le passage d'une fiche dans un lot lui ajoute-t-il une tête ? `rang` : 0 pour son
 * premier passage dans ce lot. Sans réponse enregistrée (avant décembre 2026), un
 * premier passage nommait une tête déjà comptée, et un retour rendait celle que le
 * départ avait retirée.
 */
export const estAjoutee = (passage: { enPlus: boolean | null }, rang: number) => passage.enPlus ?? rang > 0

/** Réponse de la fiche animal à « en fait-il déjà partie ? » : vide quand elle ne l'a pas demandé. */
export const reponseEnPlus = (corps: { enPlusDansLot?: unknown }) => (typeof corps.enPlusDansLot === 'boolean' ? corps.enPlusDansLot : undefined)

/** Jours civils « AAAA-MM-JJ ». */
export type FaitsLot = {
  arrivee: string
  arriveeConnue: boolean
  /** Réforme ou fin du lot : il n'est plus là ce jour. */
  fermeture: string | null
  /** Clos sans que Gleba sache quand. */
  clotureInconnue?: boolean
  initiale: number
  /** Têtes d'aujourd'hui d'après le compteur du lot, sans regarder ses comptages. */
  presentes: number
  /** `avantComptage` (ici, sur les fiches et les mouvements) : même jour qu'un comptage, mais déjà compris dedans. */
  naissances: { jour: string; tetes: number; avantComptage?: boolean }[]
  abattages: { jour: string; tetes: number; avantComptage?: boolean }[]
  /**
   * Un élément par passage dans le lot. `ajoutee` : son entrée ajoute une tête.
   * `comptee` : sa sortie en retire une (une fiche abattue l'est déjà par l'abattage).
   */
  fiches: { animalId?: number; passageId?: string; nom: string; entree: string; ajoutee?: boolean; entreeAvantComptage?: boolean; sortie: string | null; sortieAvantComptage?: boolean; presente: boolean; comptee: boolean; raison: string }[]
  mouvements: {
    id?: string; jour: string; nature: string; quantite: number; motif: string | null
    /** Sortie que le compteur avait déjà perdue : elle date une tête, sans en retirer. */
    dejaRetiree?: boolean
    /** Comptage : le nombre compté, et les sorties sans date qu'il reste possible d'avoir eues après lui. */
    compte?: number | null; sansDate?: number | null
    avantComptage?: boolean
  }[]
}
/** `mouvement` : la ligne vient d'une saisie en nombre, qui se précise et s'annule. */
export type LigneEffectif = { jour: string; libelle: string; tetes: number; mouvement?: { id: string; nature: string; motif: string | null } }
export type EffectifAuJour = {
  /** Retenu : la borne basse, celle que les écrans continuent aujourd'hui. */
  effectif: number
  maximum: number
  /** Têtes suivies par leur fiche, comprises dans l'effectif. */
  nominatifs: number
  collectif: number
  /** Têtes sorties sans date, toutes époques confondues. */
  sansDate: number
  lignes: LigneEffectif[]
  avertissements: string[]
}

const tetes = (n: number) => `${n} tête${n > 1 ? 's' : ''}`
const somme = (lignes: { tetes: number }[]) => lignes.reduce((s, l) => s + l.tetes, 0)
type Evenement = LigneEffectif & Pick<FaitsLot['mouvements'][number], 'compte' | 'avantComptage'>

/** Animaux qui avaient leur fiche dans le lot au moment d'un comptage : il y avait au moins autant de têtes. */
const fichesAuComptage = (f: FaitsLot, jour: string) => f.fiches.filter((x) =>
  (x.entree < jour || (x.entree === jour && (!x.ajoutee || x.entreeAvantComptage)))
  && (x.presente || (x.sortie !== null && (x.sortie > jour || (x.sortie === jour && !x.sortieAvantComptage))))).length

/** Tout ce qui a fait bouger le lot, du plus ancien au plus récent. Un comptage repart du nombre compté : sa ligne est l'écart avec ce qui le précède. */
export function journalEffectif(f: FaitsLot): LigneEffectif[] {
  const evenements: Evenement[] = [
    ...f.naissances.map((n) => ({ jour: n.jour, libelle: 'Naissance', tetes: n.tetes, avantComptage: n.avantComptage })),
    ...f.abattages.map((a) => ({ jour: a.jour, libelle: 'Abattage', tetes: -a.tetes, avantComptage: a.avantComptage })),
    ...f.fiches.flatMap((x) => [
      ...(x.ajoutee ? [{ jour: x.entree, libelle: `${x.nom} : entrée dans le lot`, tetes: 1, avantComptage: x.entreeAvantComptage }] : []),
      ...(!x.presente && x.comptee && x.sortie ? [{ jour: x.sortie, libelle: `${x.nom} : ${x.raison}`, tetes: -1, avantComptage: x.sortieAvantComptage }] : []),
    ]),
    ...f.mouvements.map((m) => ({
      jour: m.jour, tetes: m.quantite, compte: m.compte, avantComptage: m.avantComptage,
      libelle: [m.compte != null ? `Comptage, ${tetes(m.compte)}` : LIBELLES_NATURE[m.nature] ?? m.nature, m.motif].filter(Boolean).join(' : '),
      ...(m.id && { mouvement: { id: m.id, nature: m.nature, motif: m.motif } }),
    })),
  ]
  // Le jour d'un comptage : d'abord ce qui se dit compris dedans, puis lui, puis le reste.
  const rang = (e: Evenement) => (e.compte != null ? 1 : e.avantComptage ? 0 : 2)
  evenements.sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : rang(a) - rang(b)))
  let total = f.initiale
  // L'arrivée ouvre toujours le journal, même mal datée.
  return [{ jour: f.arrivee, libelle: 'Arrivée du lot', tetes: f.initiale }, ...evenements.map(({ compte, jour, libelle, tetes: notees, mouvement }) => {
    const ligne = { jour, libelle, tetes: compte != null ? Math.max(compte, fichesAuComptage(f, jour)) - total : notees, ...(mouvement && { mouvement }) }
    total += ligne.tetes
    return ligne
  })]
}

/**
 * Premier soir où il est sorti plus de têtes qu'il n'en était entré, avec la sortie
 * qui fait passer le lot sous zéro ; `null` si le journal tient. `minimum` : le plus
 * bas solde de tout le journal. Dans une même journée, l'ordre ne se juge pas.
 */
export function soldeImpossible(f: FaitsLot): { jour: string; sortie: LigneEffectif; minimum: number } | null {
  const journal = journalEffectif(f)
  let total = 0, minimum = 0, sortie: LigneEffectif | undefined
  for (const [i, l] of journal.entries()) {
    total += l.tetes
    if (journal[i + 1]?.jour === l.jour) continue
    minimum = Math.min(minimum, total)
    if (total < 0) sortie ??= journal.slice(0, i + 1).findLast((x) => x.tetes < 0)
  }
  return sortie ? { jour: sortie.jour, sortie, minimum } : null
}

const dernierComptage = (f: FaitsLot) => f.mouvements.reduce<FaitsLot['mouvements'][number] | null>((d, m) => (m.compte != null && (!d || m.jour > d.jour) ? m : d), null)

/** Têtes présentes aujourd'hui : depuis le dernier comptage s'il y en a un, sinon d'après le compteur. */
export function tetesPresentes(f: FaitsLot): number {
  const comptage = dernierComptage(f)
  if (!comptage) return f.presentes
  // Ce qui se date après lui parmi les sorties sans date n'est plus en doute.
  const datees = f.mouvements.reduce((s, m) => s + (m.dejaRetiree && m.jour > comptage.jour ? -m.quantite : 0), 0)
  return Math.max(f.fiches.filter((x) => x.presente).length, somme(journalEffectif(f)) - Math.max(0, (comptage.sansDate ?? 0) - datees), 0)
}

/**
 * `null` : le lot n'était pas encore arrivé, ou était déjà clos. Au jour même
 * (`aujourdhui`), l'effectif est connu : une sortie sans date a déjà eu lieu.
 */
export function effectifAuJour(f: FaitsLot, jour: string, aujourdhui: string): EffectifAuJour | null {
  if (f.arrivee > jour || (f.fermeture !== null && f.fermeture <= jour)) return null
  const toutes = journalEffectif(f), presentes = f.clotureInconnue ? 0 : tetesPresentes(f)
  // Vendu pour demain, l'animal ne compte déjà plus dans l'effectif du jour des écrans.
  const borne = jour >= aujourdhui ? '9999' : jour
  const lignes = toutes.filter((l) => l.jour <= borne)
  const nominatifs = f.fiches.filter((x) => x.entree <= jour && (x.presente || (x.sortie !== null && x.sortie > borne))).length
  const sansDate = Math.max(0, somme(toutes) - presentes)
  // Un comptage tranche : ce qui manque sans date est parti après lui.
  const compte = dernierComptage(f)?.jour
  const depasse = f.mouvements.findLast((m) => m.compte != null && m.jour <= jour && fichesAuComptage(f, m.jour) > m.compte)
  const doute = compte !== undefined && jour <= compte ? 0 : sansDate
  const trace = somme(lignes)
  const effectif = Math.max(nominatifs, trace - doute, 0), maximum = jour >= aujourdhui ? effectif : Math.max(nominatifs, trace, 0)
  return {
    effectif, maximum, nominatifs, collectif: effectif - nominatifs, sansDate: doute, lignes,
    avertissements: [
      !f.arriveeConnue && 'Date d’arrivée non notée : Gleba prend le jour où le lot a été créé.',
      f.clotureInconnue && maximum > effectif && 'Lot clos sans date : indiquez-la sur sa fiche pour savoir s’il était encore là.',
      maximum > effectif && `${tetes(sansDate)} ${sansDate > 1 ? 'sont sorties' : 'est sortie'} sans date notée : l’effectif était compris entre ${effectif} et ${maximum}.`,
      maximum === effectif && doute > 0 && effectif === trace - doute && `${tetes(doute)} ${doute > 1 ? 'sont sorties' : 'est sortie'} sans date notée, ${doute > 1 ? 'déjà retirées' : 'déjà retirée'} de l’effectif.`,
      depasse && `Comptage du ${jourAffiche(depasse.jour)} : ${tetes(depasse.compte!)} pour ${fichesAuComptage(f, depasse.jour)} animaux qui avaient leur fiche dans ce lot. Gleba retient les fiches.`,
      nominatifs > trace && `Ce lot a plus de fiches (${nominatifs}) que de têtes notées (${Math.max(0, trace)}).`,
    ].filter((a): a is string => !!a),
  }
}

/**
 * Têtes que l'on peut encore retirer ce jour-là sans que le journal passe sous
 * zéro, ou sous les fiches présentes, un jour d'après. Un comptage arrête la
 * recherche : ce qui le précède ne le change pas. `avantComptage` : le jour même
 * d'un comptage, mais avant lui ; seules comptent alors les têtes de ce moment-là.
 */
export function tetesRetirables(f: FaitsLot, jour: string, aujourdhui: string, avantComptage = false): number {
  const journal = journalEffectif(f)
  const duJour = avantComptage && f.mouvements.find((m) => m.compte != null && m.jour === jour)
  // Ce comptage annulé depuis, le mouvement se lit comme n'importe quel autre.
  if (duJour) {
    const rang = journal.findIndex((l) => l.mouvement?.id === duJour.id), avant = somme(journal.slice(0, rang))
    return Math.max(0, avant - (effectifAuJour(f, jour, aujourdhui)?.nominatifs ?? 0))
  }
  const apres = journal.map((l) => l.jour).filter((j) => j > jour && j < aujourdhui)
  const comptage = f.mouvements.filter((m) => m.compte != null && m.jour > jour).map((m) => m.jour).sort()[0]
  const jours = [jour, ...apres, ...(jour < aujourdhui ? [aujourdhui] : [])].filter((j) => comptage === undefined || j < comptage)
  return Math.min(...jours.map((j) => effectifAuJour(f, j, aujourdhui)?.collectif ?? 0))
}

/** Écart d'un comptage avec Gleba : nul à l'intérieur d'une fourchette, sinon depuis la borne dépassée. */
export const ecartComptage = (e: Pick<EffectifAuJour, 'effectif' | 'maximum'>, compte: number) => (compte > e.maximum ? compte - e.maximum : Math.min(0, compte - e.effectif))

/**
 * Sorties sans date qui ont pu avoir lieu après un comptage : ce qui manquait déjà
 * ce jour-là est réglé par lui. Compté aujourd'hui, il ne reste aucun doute.
 */
export function sansDateApresComptage(e: Pick<EffectifAuJour, 'sansDate' | 'lignes'>, compte: number, passe: boolean): number {
  return passe ? Math.min(e.sansDate, Math.max(0, compte - (somme(e.lignes) - e.sansDate))) : 0
}

const jourSchema = z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}$/, 'Choisissez une date.')
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Cette date n’existe pas.')
const entier = (message: string) => z.number(message).int(message).max(1_000_000, 'Ce nombre est trop grand.')
const motif = z.string().trim().max(300, 'Motif : 300 caractères au maximum.')
export const mouvementEffectifSchema = z.union([
  z.object({ nature: z.literal('comptage'), date: jourSchema, compte: entier('Indiquez le nombre de têtes comptées.').min(0, 'Indiquez le nombre de têtes comptées.'), motif: motif.min(1, 'Indiquez d’où vient l’écart, ou « conforme ».') }),
  z.object({
    nature: z.enum([...NATURES_ENTREE, ...NATURES_SORTIE]), date: jourSchema, quantite: entier('Indiquez un nombre de têtes.').min(1, 'Indiquez un nombre de têtes.'), motif: motif.nullish(),
    /** Sortie que le compteur avait déjà perdue sans date : on la date, sans la retirer deux fois. */
    dejaRetiree: z.boolean().optional(),
    /** Même jour qu'un comptage, et déjà compris dedans. */
    avantComptage: z.boolean().optional(),
  }),
])
export type MouvementDemande = z.infer<typeof mouvementEffectifSchema>
/** Une saisie se précise (avec qui, pourquoi) ou s'annule avec son motif ; sa date et son nombre se ressaisissent. */
export const correctionMouvementSchema = z.discriminatedUnion('geste', [
  z.object({ geste: z.literal('preciser'), mouvementId: z.string().min(1).max(60), motif }),
  z.object({ geste: z.literal('annuler'), mouvementId: z.string().min(1).max(60), motif: motif.min(1, 'Indiquez pourquoi ce mouvement est annulé.'), confirmerDeclare: z.boolean().optional() }),
])
export type CorrectionMouvement = z.infer<typeof correctionMouvementSchema>

export const inventaireSchema = z.object({
  date: jourSchema,
  remarque: z.string().trim().max(1000, 'Remarque : 1 000 caractères au maximum.').nullish(),
  comptages: z.array(z.object({
    lotId: z.number().int().positive(),
    compte: entier('Indiquez le nombre de têtes comptées.').min(0, 'Indiquez le nombre de têtes comptées.'),
    motif: motif.nullish(),
    /** Aligner l'effectif de Gleba sur le comptage. */
    corriger: z.boolean().optional(),
  })).max(500),
})
export type InventaireDemande = z.infer<typeof inventaireSchema>

export type LotInventaire = {
  id: number; nom: string; espece: string
  effectif: number; maximum: number; nominatifs: number
  compte: number | null; ecart: number | null; motif: string | null
  avertissements: string[]; lignes: LigneEffectif[]
}
export type AnimalInventaire = { id: number; identifiant: string | null; nom: string | null; espece: string; sexe: string | null; lot: string | null }
export type ContenuInventaire = { version: 1; date: string; lots: LotInventaire[]; animaux: AnimalInventaire[]; total: number }
