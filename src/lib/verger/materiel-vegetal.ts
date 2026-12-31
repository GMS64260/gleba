/**
 * Réserve de matériel végétal : greffons, porte-greffes en pépinière, boutures.
 * Le solde se calcule des mouvements datés, il ne se saisit jamais. Module pur.
 */
import { jourCivilStocke } from '@/lib/jour-civil'
import { controleConseille } from './greffes'

export const NATURES_MATERIEL = [
  { value: 'greffon', label: 'Greffons', singulier: 'greffon' },
  { value: 'porte_greffe', label: 'Porte-greffes', singulier: 'porte-greffe' },
  { value: 'bouture', label: 'Boutures', singulier: 'bouture' },
] as const
export type NatureMateriel = (typeof NATURES_MATERIEL)[number]['value']
export const estNatureMateriel = (n: unknown): n is NatureMateriel => NATURES_MATERIEL.some((x) => x.value === n)
export const libelleNature = (n: string) => NATURES_MATERIEL.find((x) => x.value === n)?.label ?? n

export type TypeMouvementMateriel = 'enracinement' | 'perte' | 'repiquage' | 'utilisation' | 'correction'
export type EtatBouture = 'attente' | 'enracinee'
export const LIBELLES_MOUVEMENT_MATERIEL: Record<TypeMouvementMateriel, string> = {
  enracinement: 'Enracinées', perte: 'Écartés ou perdus', repiquage: 'Repiqués', utilisation: 'Utilisés en greffe', correction: 'Correction du compte',
}

/** Gestes possibles selon la nature : seules les boutures s'enracinent. */
export const MOUVEMENTS_PAR_NATURE: Record<NatureMateriel, readonly TypeMouvementMateriel[]> = {
  greffon: ['utilisation', 'perte', 'correction'],
  porte_greffe: ['utilisation', 'repiquage', 'perte', 'correction'],
  bouture: ['enracinement', 'perte', 'repiquage', 'utilisation', 'correction'],
}

export interface MouvementMateriel { type: string; quantite: number; etat?: string | null; date: Date | string }
export interface BilanMateriel {
  initiale: number
  /** Boutures : sans racines encore. Nul pour les autres. */
  attente: number
  /** Disponible : enracinées pour des boutures, en réserve pour le reste. */
  disponible: number
  pertes: number
  repiques: number
  utilises: number
  enracinees: number
}

export function bilanMateriel(nature: string, initiale: number, mouvements: readonly MouvementMateriel[]): BilanMateriel {
  const bouture = nature === 'bouture'
  const b: BilanMateriel = { initiale, attente: bouture ? initiale : 0, disponible: bouture ? 0 : initiale, pertes: 0, repiques: 0, utilises: 0, enracinees: 0 }
  for (const m of mouvements) {
    const enAttente = bouture && m.etat !== 'enracinee'
    if (m.type === 'enracinement') { b.attente -= m.quantite; b.disponible += m.quantite; b.enracinees += m.quantite }
    else if (m.type === 'perte') { b.pertes += m.quantite; if (enAttente) b.attente -= m.quantite; else b.disponible -= m.quantite }
    else if (m.type === 'repiquage') { b.repiques += m.quantite; b.disponible -= m.quantite }
    else if (m.type === 'utilisation') { b.utilises += m.quantite; b.disponible -= m.quantite }
    else if (m.type === 'correction') { if (enAttente) b.attente += m.quantite; else b.disponible += m.quantite }
  }
  return b
}

/**
 * Premier jour où le solde passerait sous zéro, `null` si jamais : une
 * utilisation antidatée ne consomme pas ce qui n'était pas encore là. Le même
 * jour, les entrées comptent avant les sorties.
 */
export function jourDeSoldeNegatif(nature: string, initiale: number, mouvements: readonly MouvementMateriel[]): string | null {
  const parJour = new Map<string, MouvementMateriel[]>()
  for (const m of mouvements) {
    const jour = jourCivilStocke(m.date) ?? ''
    parJour.set(jour, [...(parJour.get(jour) ?? []), m])
  }
  const passes: MouvementMateriel[] = []
  for (const jour of [...parJour.keys()].sort()) {
    passes.push(...parJour.get(jour)!)
    const b = bilanMateriel(nature, initiale, passes)
    if (b.attente < 0 || b.disponible < 0) return jour
  }
  return null
}

const n = (x: number, mot: string, pluriel = `${mot}s`) => `${x} ${x > 1 ? pluriel : mot}`

/** « 8 enracinées et 4 en attente » ; « 5 disponibles » pour une réserve. */
export function phraseSolde(nature: string, b: BilanMateriel): string {
  return nature === 'bouture' ? `${n(b.disponible, 'enracinée')} et ${b.attente} en attente` : n(b.disponible, 'disponible')
}

/**
 * Contrôle à prévoir après un geste daté : un rendez-vous à venir tient ; échu,
 * ce geste l'honore, et le suivant ne se propose que si des boutures attendent
 * encore leurs racines.
 */
export function prochainControleApres(prevu: string | null, jour: string, enAttente: number): string {
  if (!prevu || !jour || prevu > jour) return prevu ?? ''
  return enAttente > 0 ? controleConseille(jour) : ''
}

/** Début du motif d'une sortie de greffons posés sur un arbre en place (`creerGreffe`). */
export const MOTIF_GREFFE_SUR_ARBRE = 'Greffe sur « '

/**
 * Sortie qui a créé ce plant : celle écrite au même instant (`createdAt`
 * recopié sur le plant), sinon la plus proche pour l'historique. Sans ce lien,
 * un geste sans création de fiche donnait du mou aux autres : on rendait à la
 * réserve des porte-greffes déjà plantés (revue du 2026-12-31).
 */
export function sortieDuPlant<S extends { id: number; createdAt: Date | string }>(plant: { createdAt: Date | string }, sorties: readonly S[]): S | null {
  const ecart = (s: S) => Math.abs(new Date(s.createdAt).getTime() - new Date(plant.createdAt).getTime())
  return [...sorties].sort((a, b) => ecart(a) - ecart(b) || a.id - b.id)[0] ?? null
}

export interface SortieDeLot { id: number; materielId: number; type: string; quantite: number; date: Date | string; motif: string | null; greffeId: number | null; createdAt: Date | string }

/** Début du motif noté sur le lot de porte-greffes d'une greffe sur table. */
export const MOTIF_PORTE_GREFFES = 'Greffés avec « '
const DUREE_MAX_DU_GESTE = 5_000

/**
 * Greffe sur table : une seule saisie sort les greffons d'un lot et les
 * porte-greffes d'un autre. Les deux lignes, écrites au même instant,
 * s'annulent ensemble. `autres` : les sorties des autres lots.
 */
export function sortieJumelle<M extends SortieDeLot>(geste: SortieDeLot, autres: readonly M[]): M | null {
  if (geste.type !== 'utilisation' || geste.greffeId !== null) return null
  const portePorteGreffes = (m: SortieDeLot) => m.motif?.startsWith(MOTIF_PORTE_GREFFES) ?? false
  const ecart = (m: SortieDeLot) => Math.abs(new Date(m.createdAt).getTime() - new Date(geste.createdAt).getTime())
  return autres
    .filter((m) => m.type === 'utilisation' && m.greffeId === null && m.materielId !== geste.materielId && m.quantite === geste.quantite
      && jourCivilStocke(m.date) === jourCivilStocke(geste.date) && portePorteGreffes(m) !== portePorteGreffes(geste) && ecart(m) <= DUREE_MAX_DU_GESTE)
    .sort((a, b) => ecart(a) - ecart(b))[0] ?? null
}
