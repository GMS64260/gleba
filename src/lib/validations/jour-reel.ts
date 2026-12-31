import { z } from 'zod'

/**
 * Le jour civil écrit « AAAA-MM-JJ », seul ou en tête d'un instant ISO,
 * existe-t-il au calendrier ? `new Date('2026-02-29')` ne refuse rien : il
 * rend le 1er mars, comme `new Date('2026-2-29')` et `new Date('2026/02/29')`,
 * que le moteur lit aussi. Toute autre forme (objet `Date`, texte libre) n'est
 * pas jugée ici.
 */
export function jourCivilInexistant(valeur: unknown): boolean {
  if (typeof valeur !== 'string') return false
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T ])/.exec(valeur.trim())
  if (!m) return false
  const [annee, mois, jour] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(annee, mois - 1, jour))
  return date.getUTCFullYear() !== annee || date.getUTCMonth() !== mois - 1 || date.getUTCDate() !== jour
}

export const MESSAGE_JOUR_INEXISTANT = 'Ce jour n’existe pas au calendrier : vérifiez la date.'
export const MESSAGE_DATE_ATTENDUE = 'Indiquez une date.'

/**
 * Date d'une saisie : comme `z.coerce.date()`, mais un jour qui n'existe pas
 * (29 février d'une année ordinaire, 31 avril) est refusé au lieu d'être
 * décalé au lendemain. Un binage du « 29 février 2026 » s'inscrivait au 1er
 * mars dans le cahier de culture, un don du même jour prélevait un lot récolté
 * en mars, sans un mot (fiches du 2026-12-31). À employer à la place de
 * `z.coerce.date()` pour tout jour saisi : `.optional()`, `.nullable()` et
 * `.default()` s'enchaînent de la même façon.
 *
 * `obligatoire` : refuse aussi le vide (`null`, `false`, `0`), que
 * `new Date()` lit comme le 1er janvier 1970. À réserver aux dates
 * obligatoires : derrière `.nullable()`, `null` ne passe pas ici.
 */
export const dateReelle = ({ obligatoire = false }: { obligatoire?: boolean } = {}) =>
  z.unknown()
    .superRefine((valeur, ctx) => {
      // `continue: false` : l'analyse s'arrête sur ce refus. Sans cela zod poursuit, et le contrôle d'un objet
      // qui compare deux dates (naissance et arrivée d'un animal) reçoit la chaîne d'origine là où il attend
      // une `Date` : un `TypeError` hors de `safeParse`, donc un 500 au lieu d'un refus de saisie.
      if (jourCivilInexistant(valeur)) ctx.addIssue({ code: 'custom', message: MESSAGE_JOUR_INEXISTANT, continue: false })
      else if (obligatoire && (valeur === null || valeur === false || valeur === 0)) ctx.addIssue({ code: 'custom', message: MESSAGE_DATE_ATTENDUE, continue: false })
    })
    .pipe(z.coerce.date())
