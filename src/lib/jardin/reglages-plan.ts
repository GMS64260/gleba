/**
 * Bornes des réglages du plan du jardin (Paramètres → Plan du jardin).
 *
 * Les bornes n'existaient que dans les attributs `min` / `max` des champs, et
 * le bouton « Enregistrer » n'est pas dans un formulaire : le navigateur les
 * signalait sans rien bloquer, et la route enregistrait une largeur de plan à
 * 0 ou une largeur de planche à −2 m, reprise ensuite par « Nouvelle planche »
 * (« Surface : −20 m² », D344). Ce module est la seule source de ces bornes :
 * l'écran refuse avant d'écrire, la route refuse aussi, et la lecture remet la
 * valeur par défaut d'un réglage déjà enregistré hors bornes.
 *
 * Planches : le plancher vient de l'ancien écran (0,3 m et 1 m), le plafond de
 * ce que la fiche planche accepte (10 m et 100 m, `plancheSchema`).
 */
export const BORNES_REGLAGES_PLAN = {
  planWidth: { min: 10, max: 200, libelle: 'La largeur du plan' },
  planHeight: { min: 10, max: 200, libelle: 'La hauteur du plan' },
  gridSize: { min: 0.5, max: 5, libelle: 'La taille de la grille' },
  defaultPlancheLargeur: { min: 0.3, max: 10, libelle: 'La largeur par défaut des planches' },
  defaultPlancheLongueur: { min: 1, max: 100, libelle: 'La longueur par défaut des planches' },
} as const

export type CleReglagePlan = keyof typeof BORNES_REGLAGES_PLAN

const CLES = Object.keys(BORNES_REGLAGES_PLAN) as CleReglagePlan[]

/**
 * Couleurs du plan. Un texte qui n'en est pas une (« vert », « #12 ») était
 * enregistré tel quel et rendait toutes les planches noires (2026-12-26).
 */
const COULEURS_PLAN = {
  plancheColor: 'des planches',
  plancheSelectedColor: 'de la sélection',
  gridColor: 'de la grille',
} as const

export type CleCouleurPlan = keyof typeof COULEURS_PLAN

const CLES_COULEURS = Object.keys(COULEURS_PLAN) as CleCouleurPlan[]

const estCouleur = (valeur: unknown): valeur is string => typeof valeur === 'string' && /^#[0-9a-f]{6}$/i.test(valeur)

const fr = (n: number) => String(n).replace('.', ',')

function dansLesBornes(cle: CleReglagePlan, valeur: unknown): valeur is number {
  const { min, max } = BORNES_REGLAGES_PLAN[cle]
  return typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= min && valeur <= max
}

/**
 * Message de refus pour le premier réglage inacceptable, `null` si tout est
 * acceptable. Un réglage absent n'est pas refusé : l'envoi peut être partiel.
 */
export function refusReglagesPlan(reglages: unknown): string | null {
  if (reglages === null || typeof reglages !== 'object' || Array.isArray(reglages)) {
    return 'Réglages du plan illisibles.'
  }
  const objet = reglages as Record<string, unknown>
  for (const cle of CLES) {
    if (!(cle in objet)) continue
    if (!dansLesBornes(cle, objet[cle])) {
      const { min, max, libelle } = BORNES_REGLAGES_PLAN[cle]
      return `${libelle} doit être comprise entre ${fr(min)} et ${fr(max)} m.`
    }
  }
  for (const cle of CLES_COULEURS) {
    if (cle in objet && !estCouleur(objet[cle])) {
      return `La couleur ${COULEURS_PLAN[cle]} n’est pas reconnue. Choisissez-la dans la pastille, ou écrivez un code comme #8B5A2B.`
    }
  }
  return null
}

/**
 * Réglages lus (serveur ou navigateur) : une mesure hors bornes ou une couleur
 * illisible reprend sa valeur par défaut, le reste est rendu tel quel.
 */
export function nettoyerReglagesPlan<T extends Record<CleReglagePlan, number> & Record<CleCouleurPlan, string>>(reglages: T, defauts: T): T {
  const propre = { ...reglages }
  for (const cle of CLES) {
    if (!dansLesBornes(cle, propre[cle])) (propre as Record<CleReglagePlan, number>)[cle] = defauts[cle]
  }
  for (const cle of CLES_COULEURS) {
    if (!estCouleur(propre[cle])) (propre as Record<CleCouleurPlan, string>)[cle] = defauts[cle]
  }
  return propre
}
