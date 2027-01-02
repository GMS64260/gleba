import { z } from 'zod'
import { IDS_NATURES } from '@/lib/fertilisation/natures'

/**
 * Fiche de fertilisant saisie par une ferme. Les formulaires envoient des
 * chaînes : « 2,5 » vaut 2,5 et un champ vide vaut « inconnu » (null), jamais
 * zéro : une teneur inconnue ne se compte pas.
 */
const nombreSaisi = (v: unknown): unknown => {
  if (v === null || v === undefined) return null
  if (typeof v === 'string') {
    // Des espaces seuls, insécables compris, ne sont pas un zéro : `Number(" ")` vaut 0.
    const texte = v.trim()
    if (texte === '') return null
    const n = Number(texte.replace(',', '.'))
    return Number.isNaN(n) ? v : n
  }
  return v
}
const teneur = (element: string) =>
  z.preprocess(
    nombreSaisi,
    z.number({ message: `Teneur en ${element} : un nombre est attendu.` })
      .min(0, `Teneur en ${element} : elle ne peut pas être négative.`)
      .max(100, `Teneur en ${element} : un pourcentage, 100 au plus.`)
      .nullable(),
  ).optional()

const champs = {
  nom: z.string({ message: 'Nom requis' }).trim().min(1, 'Nom requis').max(100, 'Nom : 100 caractères au plus.'),
  type: z.preprocess((v) => (v === '' ? null : v), z.enum(IDS_NATURES, { message: 'Nature de fertilisant inconnue.' }).nullable()).optional(),
  n: teneur('azote'),
  p: teneur('phosphore'),
  k: teneur('potasse'),
  densite: z.preprocess(
    nombreSaisi,
    z.number({ message: 'Densité : un nombre est attendu.' })
      .gt(0, 'Densité : un nombre positif, en kilos par litre.')
      .max(5, 'Densité : en kilos par litre, 5 au plus.')
      .nullable(),
  ).optional(),
  nDisponiblePct: z.preprocess(
    nombreSaisi,
    z.number({ message: 'Azote disponible : un nombre est attendu.' })
      .min(0, 'Azote disponible : entre 0 et 100 %.')
      .max(100, 'Azote disponible : entre 0 et 100 %.')
      .nullable(),
  ).optional(),
  description: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || null : v),
    z.string().max(500, 'Note : 500 caractères au plus.').nullable(),
  ).optional(),
  actif: z.boolean().optional(),
}

export const MESSAGE_TENEURS_AU_DELA_DE_100 = 'N, P₂O₅ et K₂O dépassent ensemble 100 % du produit.'

/** N + P2O5 + K2O d'un produit brut ne dépassent pas 100 %. */
export function teneursCoherentes(f: { n?: number | null; p?: number | null; k?: number | null }): boolean {
  return (f.n ?? 0) + (f.p ?? 0) + (f.k ?? 0) <= 100
}

export const createFertilisantSchema = z.object(champs)
  .refine(teneursCoherentes, { message: MESSAGE_TENEURS_AU_DELA_DE_100, path: ['n'] })

/** Modification : seuls les champs envoyés changent ; la cohérence des teneurs se juge sur la fiche finale. */
export const updateFertilisantSchema = z.object(champs).partial().extend({ id: z.string().min(1, 'Fiche requise') })

/**
 * Ce que l'écran montrait des champs qu'il change, tel que la lecture l'a servi. Le serveur n'écrit que si ces
 * champs valent encore cela. Facultatif : sans lui (assistant, écran d'avant), rien n'est comparé.
 */
export const valeursLuesSchema = z.object({
  nom: z.string(), type: z.string().nullable(), n: z.number().nullable(), p: z.number().nullable(), k: z.number().nullable(),
  densite: z.number().nullable(), nDisponiblePct: z.number().nullable(), description: z.string().nullable(),
}).partial()

export type FertilisantSaisi = z.infer<typeof createFertilisantSchema>

const CHAMPS_RELUS = ['type', 'n', 'p', 'k', 'densite', 'nDisponiblePct', 'description'] as const

/**
 * Champs d'une fiche relue d'un fichier (import, ancienne sauvegarde). Une
 * valeur hors bornes ou une nature d'avant les six identifiants devient
 * « inconnue » : elle ne fausse aucun calcul, et la ferme la complète ensuite.
 */
export function champsFicheRelue(ligne: Record<string, unknown>) {
  const lu = Object.fromEntries(CHAMPS_RELUS.map((champ) => {
    const essai = champs[champ].safeParse(ligne[champ])
    return [champ, essai.success ? essai.data ?? null : null]
  })) as { [C in (typeof CHAMPS_RELUS)[number]]: NonNullable<FertilisantSaisi[C]> | null }
  return teneursCoherentes(lu) ? lu : { ...lu, n: null, p: null, k: null }
}
