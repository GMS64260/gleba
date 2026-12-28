/**
 * Ordre de création des modèles d'une sauvegarde : chacun après ceux qu'il cite.
 *
 * Deux modèles peuvent se citer l'un l'autre (un arbre vient d'un lot, un plant
 * vient d'un arbre mère). Le cercle se coupe alors sur un lien facultatif, que
 * la restauration renseigne au second passage, jamais sur un lien que la ligne
 * doit porter dès sa création. Sans cela, tout ce qui suivait un cercle partait
 * dans l'ordre du schéma : l'historique du registre phytosanitaire, qui refuse
 * toute correction, gardait les numéros de l'ancien compte. Module pur.
 */
export interface ModeleACreer {
  nom: string
  /** Modèles à créer avant lui : lien obligatoire, ou numéro écrit une fois pour toutes. */
  requis: readonly string[]
  /** Modèles dont le lien peut attendre le second passage. */
  facultatifs: readonly string[]
}

export function ordreDeCreation(modeles: readonly ModeleACreer[]): string[] {
  const restants = new Map(modeles.map((m) => [m.nom, m]))
  const manquants = (nom: string, liens: "requis" | "tous") => {
    const m = restants.get(nom)
    if (!m) return []
    return [...new Set(liens === "requis" ? m.requis : [...m.requis, ...m.facultatifs])].filter((cible) => cible !== nom && restants.has(cible))
  }
  const dansUnCercle = (depart: string) => {
    const vus = new Set<string>()
    const aVoir = manquants(depart, "tous")
    while (aVoir.length) {
      const nom = aVoir.pop()!
      if (nom === depart) return true
      if (vus.has(nom)) continue
      vus.add(nom)
      aVoir.push(...manquants(nom, "tous"))
    }
    return false
  }
  const ordre: string[] = []
  while (restants.size) {
    const noms = [...restants.keys()]
    const suivant = noms.find((nom) => manquants(nom, "tous").length === 0)
      ?? noms.filter((nom) => manquants(nom, "requis").length === 0 && dansUnCercle(nom))
        .sort((a, b) => manquants(a, "tous").length - manquants(b, "tous").length)[0]
      ?? noms[0]
    ordre.push(suivant)
    restants.delete(suivant)
  }
  return ordre
}
