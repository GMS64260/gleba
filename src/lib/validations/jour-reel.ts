import { z } from 'zod'

/**
 * Le jour civil écrit « AAAA-MM-JJ », seul ou en tête d'un instant ISO,
 * existe-t-il au calendrier ? `new Date('2026-02-29')` ne refuse rien : il
 * rend le 1er mars. Toute autre forme (objet `Date`, texte libre) n'est pas
 * jugée ici.
 */
export function jourCivilInexistant(valeur: unknown): boolean {
  if (typeof valeur !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(valeur.trim())
  if (!m) return false
  const [annee, mois, jour] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(annee, mois - 1, jour))
  return date.getUTCFullYear() !== annee || date.getUTCMonth() !== mois - 1 || date.getUTCDate() !== jour
}

export const MESSAGE_JOUR_INEXISTANT = 'Ce jour n’existe pas au calendrier : vérifiez la date.'

/**
 * Date d'une saisie : comme `z.coerce.date()`, mais un jour qui n'existe pas
 * (29 février d'une année ordinaire, 31 avril) est refusé au lieu d'être
 * décalé au lendemain. Un binage du « 29 février 2026 » s'inscrivait au 1er
 * mars dans le cahier de culture, sans un mot (fiche du 2026-12-31).
 */
export const dateReelle = () =>
  z.unknown()
    .superRefine((valeur, ctx) => {
      if (jourCivilInexistant(valeur)) ctx.addIssue({ code: 'custom', message: MESSAGE_JOUR_INEXISTANT })
    })
    .pipe(z.coerce.date())
