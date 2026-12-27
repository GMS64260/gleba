/**
 * Recalcul du calendrier d'entretien : quels gestes encore à faire sont
 * reconduits, lesquels disparaissent. Un geste reconduit garde sa ligne, donc
 * tout ce que la personne y a saisi (coût, produit, délai…) ; supprimer puis
 * recréer effaçait le coût prévu sans le dire (fiche du 2026-12-27).
 */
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

export const libelleGeste = (description: string | null) => description?.split(" — ")[0].trim() || null

const anneeAncienne = (g: GesteAncien) => (g.fenetreDebut ?? g.datePrevue ?? g.date).getFullYear()
const memeLibelle = (a: GesteAncien, n: GesteNouveau) => libelleGeste(a.description) !== null && libelleGeste(a.description) === libelleGeste(n.description)

/** Du plus sûr au moins sûr. Une règle ne relie que des gestes sans autre prétendant : le doute laisse les deux côtés libres. */
const REGLES: ((a: GesteAncien, n: GesteNouveau) => boolean)[] = [
  (a, n) => memeLibelle(a, n) && a.fenetreDebut?.getTime() === n.fenetreDebut.getTime(),
  (a, n) => memeLibelle(a, n) && anneeAncienne(a) === n.fenetreDebut.getFullYear(),
  (a, n) => a.fenetreDebut?.getTime() === n.fenetreDebut.getTime() && a.dateLimite?.getTime() === n.dateLimite.getTime(),
]

export function rapprocherGestes<N extends GesteNouveau>(anciens: GesteAncien[], nouveaux: N[]) {
  const reconduits: { ancien: GesteAncien; nouveau: N }[] = []
  let aPlacer = [...anciens]
  let aCreer = [...nouveaux]
  for (const regle of REGLES) {
    const relie = (a: GesteAncien, n: N) => a.type === n.type && regle(a, n)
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
