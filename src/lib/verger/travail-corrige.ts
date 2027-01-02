/**
 * Correction d'un travail du verger pendant qu'un autre écran le corrige aussi.
 *
 * Seuls les champs changés partent, avec la valeur que l'écran en montrait
 * (`vu`). Le serveur relit le travail sous son verrou : un de CES champs a pris
 * une autre valeur entre-temps, rien n'est écrit et la valeur du moment est
 * dite. Un champ que la personne n'a pas touché ne part pas : noter 1,75 h de
 * taille remettait le coût à 12,50 € alors qu'il venait d'être porté à 18,75 €
 * sur un téléphone (fiche du 2027-01-02).
 *
 * Module pur, partagé par le serveur et les écrans.
 */
import { formatNombre } from '@/lib/format-utils'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'

const CHAMPS = {
  cout: 'coût', tempsHeures: 'temps de travail', date: 'date', datePrevue: 'date prévue', description: 'consigne', produit: 'produit',
  quantite: 'quantité', unite: 'unité', dar: 'délai avant récolte', natureProduit: 'nature du produit', materiel: 'matériel',
  operateurId: 'intervenant', notes: 'notes',
} as const
type Champ = keyof typeof CHAMPS
type Travail = { readonly [C in Champ]?: unknown } & { readonly fait?: unknown }

const estDate = (champ: Champ) => champ === 'date' || champ === 'datePrevue'

/** Une même valeur s'écrit pareil d'où qu'elle vienne : jour civil, nombre, texte ; vide et absent se valent. */
function valeur(champ: Champ, v: unknown): string {
  if (v == null || v === '') return ''
  if (estDate(champ)) return jourCivilStocke(v as Date | string) ?? ''
  return typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : Array.isArray(v) ? JSON.stringify(v) : String(v)
}

const vide = (v: unknown) => v == null || v === '' || (Array.isArray(v) && v.length === 0)
const enClair = (champ: Champ, v: unknown) =>
  vide(v) ? 'vide' : estDate(champ) ? jourAffiche(v as Date | string) : typeof v === 'number' ? formatNombre(v, 2) : Array.isArray(v) ? v.join(', ') : String(v)

/** Ce que l'écran montrait des champs qu'il envoie ; pour une date, aussi s'il le montrait fait ou prévu. */
export function valeursVues(travail: Travail, corps: object): Record<string, unknown> {
  const vues = (Object.keys(CHAMPS) as Champ[]).filter((c) => c in corps).map((c) => [c, travail[c] ?? null])
  return Object.fromEntries('date' in corps && typeof travail.fait === 'boolean' ? [...vues, ['fait', travail.fait]] : vues)
}

/**
 * Champs envoyés dont la valeur en base n'est ni celle que l'écran montrait, ni
 * celle qu'il demande (un envoi rejoué après une coupure reste accepté). `null` :
 * rien n'a bougé, ou l'appelant n'a pas dit ce qu'il voyait.
 *
 * Prévu ici, noté fait ailleurs : la date saisie était une date prévue, la
 * renvoyer redaterait le travail et sa dépense. `actuel.fait` dit à l'écran que
 * sa saisie n'a plus d'objet.
 */
export function correctionConcurrente(vu: unknown, corps: Travail, enBase: Travail): { message: string; actuel: Record<string, unknown> } | null {
  if (!vu || typeof vu !== 'object') return null
  const lus = vu as Travail
  if (typeof lus.fait === 'boolean' && corps.fait === undefined && corps.date !== undefined && enBase.fait !== lus.fait) {
    return {
      message: enBase.fait
        ? `Ce travail a été noté fait le ${enClair('date', enBase.date)} sur un autre écran : rien n’a été changé. Relisez-le avant de le corriger.`
        : 'Ce travail a été remis à faire sur un autre écran : rien n’a été changé. Relisez-le avant de le corriger.',
      actuel: { fait: enBase.fait },
    }
  }
  const changes = (Object.keys(CHAMPS) as Champ[]).filter((c) => c in lus && corps[c] !== undefined
    && valeur(c, enBase[c]) !== valeur(c, lus[c]) && valeur(c, enBase[c]) !== valeur(c, corps[c]))
  if (!changes.length) return null
  const dits = changes.map((c) => (c === 'operateurId' || c === 'notes' ? CHAMPS[c] : `${CHAMPS[c]}, maintenant ${enClair(c, enBase[c])}`))
  return {
    message: `Corrigé entre-temps sur un autre écran : ${dits.join(' ; ')}. Rien n’a été enregistré. Enregistrez de nouveau pour garder votre saisie, ou fermez pour garder la valeur actuelle.`,
    actuel: Object.fromEntries(changes.map((c) => [c, enBase[c] ?? null])),
  }
}
