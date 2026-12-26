/**
 * Nombres saisis dans un formulaire : une seule façon de les afficher et de
 * les relire.
 *
 * Deux pièges ont motivé ce module (équipe debug, D58 et D72) :
 * - `valeur ? String(valeur) : ""` affiche un 0 comme un champ vide, et
 *   l'enregistrement suivant efface la valeur ;
 * - un champ `type="number"` suit la langue du navigateur, pas celle de la
 *   page : selon le réglage, la virgule de « 2,50 » est avalée et le
 *   formulaire envoie 250.
 */

/** Valeur d'un champ pour un nombre stocké : 0 reste « 0 », seul l'absent est vide. */
export function versChampNombre(valeur: number | null | undefined): string {
  return valeur === null || valeur === undefined || !Number.isFinite(valeur) ? '' : String(valeur)
}

const ESPACES = /[\s  ]/g

/**
 * Lit « 2,50 », « 2.5 », « 1 200,5 » ou « -3 ».
 * Rend `null` pour un champ vide et `NaN` pour une saisie illisible : les deux
 * cas ne se confondent pas, un champ vide n'est pas une erreur.
 */
export function lireNombreSaisi(saisie: string | number | null | undefined): number | null {
  if (saisie === null || saisie === undefined) return null
  if (typeof saisie === 'number') return Number.isFinite(saisie) ? saisie : NaN
  let texte = saisie.replace(ESPACES, '')
  if (texte === '') return null
  // Point ET virgule : le dernier est la décimale, l'autre sépare les
  // milliers (« 1.234,56 », « 1,234.56 »). Jamais deviné avec un seul signe.
  if (texte.includes('.') && texte.includes(',')) {
    const decimale = texte.lastIndexOf('.') > texte.lastIndexOf(',') ? '.' : ','
    const milliers = decimale === '.' ? ',' : '.'
    if (texte.indexOf(decimale) !== texte.lastIndexOf(decimale)) return NaN
    if (!new RegExp(`^-?\\d{1,3}(\\${milliers}\\d{3})+\\${decimale}\\d*$`).test(texte)) return NaN
    texte = texte.split(milliers).join('')
  }
  texte = texte.replace(',', '.')
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(texte)) return NaN
  return Number(texte)
}

/** Vrai si la saisie est vide ou se lit comme un nombre, dans les bornes données. */
export function nombreSaisiValide(
  saisie: string,
  bornes: { min?: number; max?: number; strict?: boolean } = {},
): boolean {
  const n = lireNombreSaisi(saisie)
  if (n === null) return true
  if (Number.isNaN(n)) return false
  if (bornes.min !== undefined && (bornes.strict ? n <= bornes.min : n < bornes.min)) return false
  if (bornes.max !== undefined && n > bornes.max) return false
  return true
}

/**
 * Ce qu'un champ décimal laisse taper : chiffres, espaces, virgules, points,
 * et un signe en tête si `negatif`. Rien n'est retiré en silence parmi les
 * séparateurs : « 1.234,56 » collé reste lisible, et une saisie ambiguë est
 * refusée par `lireNombreSaisi` au lieu d'être déformée.
 */
export function filtrerSaisieDecimale(saisie: string): string {
  let sortie = ''
  for (const c of saisie) {
    if ((c >= '0' && c <= '9') || c === ',' || c === '.') sortie += c
    else if (c === ' ' || c === '\u00a0' || c === '\u202f') sortie += sortie === '' ? '' : ' '
    // Le signe est toujours gardé : retiré en silence, « -2 » s'enregistrait
    // comme 2 (équipe debug, D114). Le formulaire refuse ensuite le négatif.
    else if (c === '-' && sortie === '') sortie += c
  }
  return sortie
}

const versNombre = (v: string | number | undefined): number | undefined => {
  if (v === undefined || v === '' || v === 'any') return undefined
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : undefined
}

const enFrancais = (n: number) => String(n).replace('.', ',')

/**
 * Motif de refus d'une saisie selon les bornes d'un champ numérique natif
 * (`min`, `max`, `step`), ou `''` si elle est acceptable. Un champ en texte
 * perd la validation du navigateur : ce contrôle la remplace, avec les mêmes
 * règles (un champ vide n'est jamais refusé ici, c'est le rôle de `required`).
 *
 * Le pas n'est vérifié que si `min` est donné, ou pour un champ `entier`. Sans
 * `min`, un champ natif contrôlé prend sa propre valeur pour base du pas et ne
 * refuse donc rien : vérifier depuis zéro bloquerait une dose de 0,075 dans un
 * champ au pas de 0,01, ou une température de 12,3 °C au pas de 0,5.
 */
export function motifRefusNombre(
  saisie: string,
  bornes: { min?: string | number; max?: string | number; step?: string | number; entier?: boolean } = {},
): string {
  const n = lireNombreSaisi(saisie)
  if (n === null) return ''
  if (Number.isNaN(n)) return 'Indiquez un nombre.'
  const min = versNombre(bornes.min)
  const max = versNombre(bornes.max)
  const pas = versNombre(bornes.step)
  if (min !== undefined && n < min) return `La valeur doit être supérieure ou égale à ${enFrancais(min)}.`
  if (max !== undefined && n > max) return `La valeur doit être inférieure ou égale à ${enFrancais(max)}.`
  if (bornes.entier && !Number.isInteger(n)) return 'Indiquez un nombre entier.'
  if (pas !== undefined && pas > 0 && min !== undefined) {
    const rang = (n - min) / pas
    if (Math.abs(rang - Math.round(rang)) > 1e-7) {
      if (pas === 1 && Number.isInteger(min)) return 'Indiquez un nombre entier.'
      const decimales = -Math.log10(pas)
      return Number.isInteger(decimales) && decimales > 0 && Number.isInteger(min)
        ? `Indiquez ${decimales === 1 ? 'une décimale' : `${['deux', 'trois'][decimales - 2] ?? decimales} décimales`} au plus.`
        : `Valeur non admise : le pas est de ${enFrancais(pas)}.`
    }
  }
  return ''
}

/**
 * Nombre à point venu de l'état (« 9.715 ») montré avec la virgule française :
 * prérempli tel quel, il se lisait neuf mille sept cent quinze (vu le
 * 2026-12-26 dans « Vendre une récolte »). Tout autre texte reste inchangé.
 */
export function enVirgule(texte: string): string {
  return /^-?\d+\.\d+$/.test(texte) ? texte.replace('.', ',') : texte
}

/** Texte d'un champ pour une valeur venue de l'état (nombre ou chaîne) ; 0 reste « 0 ». */
export function versSaisieNombre(valeur: string | number | null | undefined): string {
  if (valeur === null || valeur === undefined) return ''
  if (typeof valeur === 'number') return Number.isFinite(valeur) ? enVirgule(String(valeur)) : ''
  return enVirgule(valeur)
}

/**
 * Valeur transmise au code appelant pour une saisie : le nombre en notation
 * à point (« 2,50 » devient « 2.5 »), `''` pour un champ vide ou une saisie
 * illisible, comme le faisait un champ numérique natif.
 */
export function valeurDeSaisie(saisie: string): string {
  const n = lireNombreSaisi(saisie)
  return n === null || Number.isNaN(n) ? '' : String(n)
}

