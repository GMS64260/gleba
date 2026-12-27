/**
 * Saisie d'une opération du verger : « Planifier » ou « Déjà réalisée », choisi
 * AVANT les dates (fiche du 2026-12-27). Une greffe dont on ne remplissait que
 * la date prévue, le 10 mars suivant, partait réalisée à la date du jour : la
 * case « Opération réalisée » était cochée d'office, plus bas dans le formulaire.
 *
 * Le corps envoyé suit le mode : ce que le mode n'affiche pas (temps passé,
 * météo, matériel d'une opération à venir) ne part pas, même saisi avant de
 * changer d'avis. Module pur, partagé par l'écran et le test de la route.
 */
import type { RefCible } from './cible'

export type ModeOperation = 'prevue' | 'realisee'

export const MODES_OPERATION: { valeur: ModeOperation; libelle: string }[] = [
  { valeur: 'prevue', libelle: 'Planifier' },
  { valeur: 'realisee', libelle: 'Déjà réalisée' },
]

/** Un traitement ou un apport se décrit par son produit ; une taille ou une greffe, rarement. */
export const gesteAvecProduit = (type: string) => type === 'traitement' || type === 'fertilisation'

export const EXEMPLE_DESCRIPTION: Record<string, string> = {
  taille: 'Ex. : taille d’hiver, bois mort',
  greffe: 'Ex. : greffe en fente, Reinette sur M106',
  traitement: 'Ex. : tavelure, face inférieure des feuilles',
  fertilisation: 'Ex. : compost au pied',
}

export interface SaisieOperation {
  mode: ModeOperation
  /** Valeur de la liste : « 12 » pour un arbre, « lot-3 » pour un lot (`valeurCible`). */
  cible: string
  /** Arbres du lot concernés ; `null` tant que l'on n'y a pas touché : tout le lot. */
  effectifConcerne: string | null
  date: string
  datePrevue: string
  type: string
  description: string
  produit: string
  natureProduit: string
  dar: string
  quantite: string
  unite: string
  cout: string
  notes: string
  operateur: string
  tempsHeures: string
}

export const saisieOperationVierge = (aujourdhui: string): SaisieOperation => ({
  mode: 'realisee', cible: '', effectifConcerne: null, date: aujourdhui, datePrevue: '', type: 'taille', description: '',
  produit: '', natureProduit: '', dar: '', quantite: '', unite: '', cout: '', notes: '', operateur: '', tempsHeures: '',
})

/** Date qui compte pour le conseil de saison et le calendrier : l'échéance quand on planifie. */
export const dateDeReference = (s: Pick<SaisieOperation, 'mode' | 'date' | 'datePrevue'>) => (s.mode === 'prevue' ? s.datePrevue : s.date)

/** Déjà réalisée, mais prévue plus tard : l'une des deux informations est sans doute fausse. */
export const echeanceContradictoire = (s: Pick<SaisieOperation, 'mode' | 'datePrevue'>, aujourdhui: string) =>
  s.mode === 'realisee' && s.datePrevue > aujourdhui

/** Détails repliés mais remplis : le repli les nomme, rien ne part sans être annoncé. */
export function detailsRemplis(s: SaisieOperation, plus: { meteo: boolean; materiel: boolean }): string[] {
  const realisee = s.mode === 'realisee'
  return [
    realisee && s.datePrevue && 'date prévue',
    !gesteAvecProduit(s.type) && (s.produit.trim() || s.quantite.trim() || s.unite.trim()) && 'produit',
    s.operateur.trim() && 'opérateur',
    realisee && plus.meteo && 'météo',
    realisee && plus.materiel && 'matériel',
    s.notes.trim() && 'notes',
  ].filter((v): v is string => Boolean(v))
}

/** Saisi avant de passer à « Planifier », et que l'opération à venir ne gardera pas : l'écran le dit. */
export function saisieEcartee(s: Pick<SaisieOperation, 'mode' | 'tempsHeures'>, plus: { meteo: boolean; materiel: boolean }): string[] {
  if (s.mode === 'realisee') return []
  return [s.tempsHeures.trim() && 'temps de travail', plus.meteo && 'météo', plus.materiel && 'matériel'].filter((v): v is string => Boolean(v))
}

export interface MesuresOperation {
  meteo: { temperatureC: unknown; ventKmh: unknown; hygrometriePct: unknown; pluie24h: unknown; pluie24hMm: unknown }
  materiel: string[]
}

/** Corps du POST /api/arbres/operations. `cout` arrive déjà lu et contrôlé. */
export function corpsNouvelleOperation(s: SaisieOperation, cible: RefCible, cout: number | null, mesures: MesuresOperation) {
  const realisee = s.mode === 'realisee'
  const traitement = s.type === 'traitement'
  return {
    ...(cible.lotArbresId != null
      ? { lotArbresId: cible.lotArbresId, ...(s.effectifConcerne ? { effectifConcerne: Number(s.effectifConcerne) } : {}) }
      : { arbreId: cible.arbreId }),
    // `date` est non nullable en base : une opération à faire y porte son
    // échéance, `datePrevue` reste explicite.
    date: realisee ? s.date : s.datePrevue,
    datePrevue: s.datePrevue || null,
    fait: realisee,
    type: s.type,
    description: s.description || null,
    produit: s.produit || null,
    // Délai avant récolte et nature : seulement pour un traitement.
    natureProduit: traitement ? s.natureProduit || null : null,
    dar: traitement && s.dar.trim() !== '' ? parseInt(s.dar, 10) : null,
    quantite: s.quantite ? parseFloat(s.quantite) : null,
    unite: s.unite || null,
    cout,
    // DEV3 #6 — l'API n'accepte que `operateurId` (compte de l'exploitation) :
    // le nom libre rejoint les notes.
    notes: [s.notes.trim(), s.operateur.trim() ? `Opérateur : ${s.operateur.trim()}` : ''].filter(Boolean).join(' — ') || null,
    ...(realisee ? { tempsHeures: s.tempsHeures || null, ...mesures.meteo, materiel: mesures.materiel } : {}),
  }
}
