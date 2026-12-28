/**
 * Recalcul du calendrier d'entretien : quels gestes encore à faire sont
 * reconduits, lesquels disparaissent. Un geste reconduit garde sa ligne, donc
 * tout ce que la personne y a saisi (coût, produit, délai…) ; supprimer puis
 * recréer effaçait le coût prévu sans le dire (fiche du 2026-12-27).
 */
import { startOfDay } from "date-fns"

export interface GesteAncien {
  id: number
  type: string
  description: string | null
  date: Date
  datePrevue: Date | null
  fenetreDebut: Date | null
  dateLimite: Date | null
  cout: number | null
}
export interface GesteNouveau { type: string; description: string; datePrevue: Date; fenetreDebut: Date; dateLimite: Date }

/** Ce qu'une personne a pu écrire sur un travail prévu. */
export interface SaisiePortee {
  cout: number | null; produit: string | null; quantite: number | null; dar: number | null; natureProduit: string | null
  dureeMinutes: number | null; tempsHeures: number | null; operateurId: string | null; materiel: string[]
}
/** Chiffré, dosé ou confié à quelqu'un : ce travail n'est plus une simple proposition du calendrier. */
export const porteUneSaisie = (op: SaisiePortee): boolean =>
  op.materiel?.length > 0
  || [op.cout, op.produit, op.quantite, op.dar, op.natureProduit, op.dureeMinutes, op.tempsHeures, op.operateurId].some((v) => v !== null && v !== undefined && v !== '' && v !== 0)

export const libelleGeste = (description: string | null) => description?.split(" — ")[0].trim() || null

const anneeAncienne = (g: GesteAncien) => (g.fenetreDebut ?? g.datePrevue ?? g.date).getFullYear()
const memeLibelle = (a: GesteAncien, n: GesteNouveau) => libelleGeste(a.description) !== null && libelleGeste(a.description) === libelleGeste(n.description)

/** Du plus sûr au moins sûr. Une règle ne relie que des gestes sans autre prétendant : le doute laisse les deux côtés libres. */
const REGLES: ((a: GesteAncien, n: GesteNouveau) => boolean)[] = [
  (a, n) => memeLibelle(a, n) && a.fenetreDebut?.getTime() === n.fenetreDebut.getTime(),
  (a, n) => memeLibelle(a, n) && anneeAncienne(a) === n.fenetreDebut.getFullYear(),
  // Sans fin de fenêtre : la personne lui a choisi un jour après elle.
  (a, n) => a.fenetreDebut?.getTime() === n.fenetreDebut.getTime() && (a.dateLimite === null || a.dateLimite.getTime() === n.dateLimite.getTime()),
]

export function rapprocherGestes<A extends GesteAncien, N extends GesteNouveau>(anciens: A[], nouveaux: N[]) {
  const reconduits: { ancien: A; nouveau: N }[] = []
  let aPlacer = [...anciens]
  let aCreer = [...nouveaux]
  for (const regle of REGLES) {
    const relie = (a: A, n: N) => a.type === n.type && regle(a, n)
    const paires = aPlacer.flatMap((ancien) => {
      const candidats = aCreer.filter((n) => relie(ancien, n))
      return candidats.length === 1 && aPlacer.filter((a) => relie(a, candidats[0])).length === 1
        ? [{ ancien, nouveau: candidats[0] }]
        : []
    })
    reconduits.push(...paires)
    aPlacer = aPlacer.filter((a) => !paires.some((p) => p.ancien === a))
    aCreer = aCreer.filter((n) => !paires.some((p) => p.nouveau === n))
  }
  return { reconduits, retires: aPlacer, aCreer }
}

export interface TravailFait { type: string; description: string | null; date: Date }

/**
 * Gestes que l'arbre a déjà reçus dans le lot dont il sort : le rang taillé en
 * janvier n'est plus à tailler une fois ses arbres passés en fiches. Deux
 * traitements d'une même fenêtre ne se remplacent pas, sauf au même nom. Un
 * travail règle un seul geste : celui de son nom, sinon celui dont la saison a
 * commencé le plus tard (la taille en vert notée laisse la taille après récolte).
 */
export function sansTravauxFaits<N extends GesteNouveau>(gestes: readonly N[], faits: readonly TravailFait[]): N[] {
  const memeNom = (fait: TravailFait, geste: N) => libelleGeste(fait.description) === libelleGeste(geste.description)
  const regles = new Set<N>()
  const regler = (candidats: N[]) => {
    const [regle] = candidats.filter((geste) => !regles.has(geste)).sort((a, b) => b.fenetreDebut.getTime() - a.fenetreDebut.getTime())
    if (regle) regles.add(regle)
  }
  const enSaison = (fait: TravailFait) => gestes.filter((geste) => fait.type === geste.type
    && startOfDay(fait.date) >= startOfDay(geste.fenetreDebut) && startOfDay(fait.date) <= startOfDay(geste.dateLimite))
  // Les noms exacts d'abord ; un second passage du même nom ne règle pas le geste d'à côté.
  const sansNom = faits.filter((fait) => {
    const nommes = enSaison(fait).filter((geste) => memeNom(fait, geste))
    if (nommes.length) regler(nommes)
    return !nommes.length
  })
  for (const fait of sansNom) if (!['traitement', 'autre'].includes(fait.type)) regler(enSaison(fait))
  return gestes.filter((geste) => !regles.has(geste))
}
