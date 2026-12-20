import type { Arbre3D } from "./types"

// Repères graphiques du plan. La période renseignée pour la variété prime
// sur le calendrier visuel par défaut. Ce ne sont pas des prévisions.
const verger = new Map([
  ["Cerisier", [13, 23]], ["Abricotier", [11, 26]], ["Pêcher", [12, 29]],
  ["Prunier", [13, 32]], ["Poirier", [14, 35]], ["Pommier", [16, 37]],
])

export function saisonArbre(semaine: number, arbre?: Arbre3D) {
  const id = arbre?.especeId || arbre?.espece || ""
  const [fleur, maturite] = verger.get(id) ?? [15, 36]
  const periode = arbre?.periodeRecolteVariete
  const debut = periode?.semaineRecolte || maturite
  const duree = periode?.dureeRecolte || 5
  const fin = debut + duree
  // Une fenêtre de récolte renseignée prime sur le repos hivernal générique,
  // notamment pour les agrumes dont la récolte traverse le Nouvel An.
  if (periode?.semaineRecolte && arbre?.productif !== false &&
      ((semaine >= debut && semaine < fin) || (fin > 53 && semaine < fin - 52))) {
    return { saison: 5, espece: id }
  }
  const espece = id && arbre?.productif !== false && semaine < fin ? id : ""
  let saison = 5
  if (semaine < fleur - 4 || semaine >= 48) saison = 0
  else if (semaine < fleur) saison = 1
  else if (semaine < fleur + 2) saison = 2
  else if (semaine < fleur + 5) saison = 3
  else if (semaine >= Math.max(41, Math.min(fin, 45))) saison = 6
  else if (semaine < debut) saison = 4
  return { saison, espece }
}

/** Taille du limbe rapportée au diamètre adulte. Les rosettes s'élargissent
 * jusqu'à la récolte, les légumes-fruits déploient leur port avant de mûrir. */
export function etalementRelatif(modele: string, croissance: number) {
  const fin = ["tomate", "aubergine", "poivron", "concombre", "courgette", "mais", "courge", "haricot"].includes(modele)
    ? 0.81 : 1
  const t = Math.max(0, Math.min(1, croissance / fin))
  return 0.055 + 0.945 * t * t * (3 - 2 * t)
}
