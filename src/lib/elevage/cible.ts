/**
 * Repère d'un animal ou d'un lot dans une liste de choses à faire.
 *
 * QA caprin cms1vbkl4 : nom ET boucle (« Cannelle · FR0041… »). En bâtiment on
 * reconnaît l'animal par son nom, on vérifie par sa boucle ; deux bêtes peuvent
 * porter le même nom. Module pur, partagé entre le serveur et l'écran.
 */
export function nomAnimal(a: { id: number; nom: string | null; identifiant?: string | null }): string {
  if (a.nom && a.identifiant) return `${a.nom} · ${a.identifiant}`
  return a.nom || a.identifiant || `Animal #${a.id}`
}

export function nomLot(l: { id: number; nom: string | null }): string {
  return l.nom || `Lot #${l.id}`
}

/** Catégories d'une tâche de tournée, telles qu'on les lit. */
export const CATEGORIES_TACHE: Record<string, string> = {
  alimentation: 'Alimentation',
  traite: 'Traite',
  soin: 'Soin',
  reproduction: 'Reproduction',
  paturage: 'Pâturage',
  controle: 'Contrôle',
  autre: 'Autre',
}

export const CIBLE_EXPLOITATION = 'Toute l’exploitation'

/**
 * Cible d'une tâche de tournée. `cible` est le nom rendu par le serveur ; une
 * tâche gardée hors connexion avant son ajout n'a que l'identifiant.
 */
export function cibleTache(t: { cible?: string | null; animalId: number | null; lotId: number | null }): string {
  if (t.cible) return t.cible
  if (t.animalId) return `Animal #${t.animalId}`
  return t.lotId ? `Lot #${t.lotId}` : CIBLE_EXPLOITATION
}
