/**
 * Dossier d'une intervention du verger : ce que la fenêtre de détail affiche, et
 * ce qu'une correction envoie. Seuls les champs changés partent : la route garde
 * les autres, journalise un traitement du registre et recale la dépense liée.
 * Module pur.
 */
import { formatNombre } from '@/lib/format-utils'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { LIBELLES_NATURE_PRODUIT, type NatureProduitDeclaree } from '@/lib/phyto/delai-avant-recolte'
import { lireNombreSaisi } from '@/lib/saisie/nombre'
import { notesAvecOperateur, notesSansOperateur, operateurDansNotes } from '@/lib/tracabilite/projection-phyto'
import type { LigneCiblee } from './cible'
import { corpsDelaiModifie } from './delai-traitement'

export interface OperationDetail extends LigneCiblee {
  id: number
  arbreId: number | null
  lotArbresId?: number | null
  type: string
  fait: boolean
  aConfirmer?: boolean
  date: string
  datePrevue: string | null
  fenetreDebut?: string | null
  dateLimite?: string | null
  abandonneeLe?: string | null
  description: string | null
  produit: string | null
  quantite: number | null
  unite: string | null
  dar?: number | null
  natureProduit?: string | null
  cout: number | null
  tempsHeures?: number | null
  dureeMinutes?: number | null
  nbPersonnes?: number | null
  temperatureC?: number | null
  ventKmh?: number | null
  hygrometriePct?: number | null
  pluie24h?: boolean | null
  pluie24hMm?: number | null
  materiel?: string[]
  operateur?: { id: string; name: string | null } | null
  recoltes?: { id: number; quantite: number }[]
  notes: string | null
}

/** Marques posées par Gleba dans les notes : elles ne se lisent pas, elles servent à retrouver la ligne. */
const MARQUES = new Set(['auto:calendrier', 'auto:greffe'])

/** Notes écrites par la personne, sans la marque de Gleba ni la mention de l'intervenant, affichée à part. */
export function notesLisibles(notes: string | null | undefined): string {
  const texte = notes?.trim() ?? ''
  return MARQUES.has(texte) ? '' : notesSansOperateur(texte)
}

export const nomIntervenant = (op: Pick<OperationDetail, 'operateur' | 'notes'>): string =>
  op.operateur ? op.operateur.name ?? 'Membre de l’exploitation' : operateurDansNotes(op.notes) ?? ''

const meteo = (op: OperationDetail) => [
  op.temperatureC != null && `${formatNombre(op.temperatureC, 1)} °C`,
  op.ventKmh != null && `vent ${formatNombre(op.ventKmh, 1)} km/h`,
  op.hygrometriePct != null && `humidité ${formatNombre(op.hygrometriePct, 0)} %`,
  op.pluie24hMm ? `${formatNombre(op.pluie24hMm, 1)} mm de pluie en 24 h` : op.pluie24h && 'pluie dans les 24 h',
].filter(Boolean).join(', ')

function duree(op: OperationDetail): string | null {
  const temps = op.tempsHeures ? `${formatNombre(op.tempsHeures, 2)} h` : op.dureeMinutes ? `${formatNombre(op.dureeMinutes, 0)} min` : null
  return temps && op.nbPersonnes && op.nbPersonnes > 1 ? `${temps}, ${op.nbPersonnes} personnes` : temps
}

/** Lignes du dossier, dans l'ordre de lecture ; ce qui n'a pas été noté n'apparaît pas. */
export function lignesDetail(op: OperationDetail, montant: (valeur: number) => string): { libelle: string; valeur: string }[] {
  const lignes: [string, string | null | undefined | false][] = [
    ['Date de réalisation', op.fait && jourAffiche(op.date)],
    ['Date prévue', op.datePrevue && jourAffiche(op.datePrevue)],
    ['Consigne', op.description],
    ['Produit', op.produit],
    ['Quantité', op.quantite ? `${formatNombre(op.quantite, 6)}${op.unite ? ` ${op.unite}` : ''}` : null],
    ['Nature du produit', op.natureProduit && (LIBELLES_NATURE_PRODUIT[op.natureProduit as NatureProduitDeclaree] ?? op.natureProduit)],
    ['Délai avant récolte', op.type === 'traitement' && (op.dar != null ? `${op.dar} j` : 'Non renseigné')],
    ['Durée', duree(op)],
    ['Intervenant', nomIntervenant(op)],
    ['Matériel', op.materiel?.join(', ')],
    ['Météo', meteo(op)],
    ['Coût', op.cout ? montant(op.cout) : null],
    ['Notes', notesLisibles(op.notes)],
  ]
  return lignes.flatMap(([libelle, valeur]) => (valeur ? [{ libelle, valeur }] : []))
}

export interface SaisieCorrection {
  jour: string
  description: string
  produit: string
  quantite: string
  unite: string
  dar: string
  natureProduit: string
  tempsHeures: string
  cout: string
  intervenant: string
  materiel: string[]
  notes: string
}

const nombre = (v: number | null | undefined) => (v == null ? '' : String(v))

export const saisieCorrection = (op: OperationDetail): SaisieCorrection => ({
  jour: jourCivilStocke(op.fait ? op.date : op.datePrevue ?? op.date) ?? '',
  description: op.description ?? '', produit: op.produit ?? '', quantite: nombre(op.quantite), unite: op.unite ?? '',
  dar: nombre(op.dar), natureProduit: op.natureProduit ?? '',
  tempsHeures: nombre(op.tempsHeures), cout: nombre(op.cout), intervenant: nomIntervenant(op), materiel: op.materiel ?? [], notes: notesLisibles(op.notes),
})

/**
 * La fiche a changé ailleurs pendant la correction : chaque champ que la personne
 * n'a pas touché prend sa valeur du moment, sinon l'ancienne passerait pour une
 * saisie. Notes et intervenant partagent une colonne : corriger les unes
 * remettait l'ancien nom.
 */
export function reprendreSaisie(saisie: SaisieCorrection, lue: OperationDetail, actuelle: OperationDetail): SaisieCorrection {
  const avant = saisieCorrection(lue), apres = saisieCorrection(actuelle)
  const champs = Object.keys(saisie) as (keyof SaisieCorrection)[]
  return Object.fromEntries(champs.map((c) => [c, JSON.stringify(saisie[c]) === JSON.stringify(avant[c]) ? apres[c] : saisie[c]])) as unknown as SaisieCorrection
}

/** Corps du PUT : vide quand rien n'a changé. */
export function corpsCorrection(op: OperationDetail, saisie: SaisieCorrection): Record<string, unknown> {
  const avant = saisieCorrection(op)
  const corps: Record<string, unknown> = {}
  // Prévue, l'opération porte son échéance dans les deux colonnes.
  if (saisie.jour !== avant.jour) Object.assign(corps, op.fait ? { date: saisie.jour } : { datePrevue: saisie.jour, date: saisie.jour })
  for (const champ of ['description', 'produit', 'unite'] as const) {
    if (saisie[champ].trim() !== avant[champ].trim()) corps[champ] = saisie[champ].trim() || null
  }
  for (const champ of ['quantite', 'tempsHeures', 'cout'] as const) {
    if (saisie[champ].trim() !== avant[champ]) corps[champ] = lireNombreSaisi(saisie[champ])
  }
  if (op.type === 'traitement') Object.assign(corps, corpsDelaiModifie(op, saisie))
  if (JSON.stringify(saisie.materiel) !== JSON.stringify(avant.materiel)) corps.materiel = saisie.materiel
  const intervenantChange = saisie.intervenant.trim() !== avant.intervenant.trim()
  if (intervenantChange || saisie.notes.trim() !== avant.notes.trim()) {
    // Un compte de l'exploitation se lit dans sa colonne ; un nom écrit à la main vit dans les notes.
    corps.notes = notesAvecOperateur(saisie.notes, op.operateur && !intervenantChange ? null : saisie.intervenant)
    if (op.operateur && intervenantChange) corps.operateurId = null
  }
  return corps
}
