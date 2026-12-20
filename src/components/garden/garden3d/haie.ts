import { rnd } from "./procedural"

/** Haie dessinée comme un rectangle, dans le repère centré de l'objet. */
export function placerHaie(largeur: number, longueur: number, hauteur: number) {
  const surX = largeur > longueur
  const portee = Math.max(largeur, longueur)
  const epaisseur = Math.min(largeur, longueur)
  const pasMax = epaisseur * 0.66
  const nb = Math.min(60, 1 + Math.ceil((portee - epaisseur) / Math.max(pasMax, 0.35)))

  // Laisser un demi-buisson à chaque extrémité. Au plafond d'instances,
  // étirer le rang sur son seul axe pour maintenir le chevauchement.
  const pas = nb === 1 ? 0 : Math.min(pasMax, (portee - epaisseur) / (nb - 1))
  const facteur = portee / (epaisseur + (nb - 1) * pas)
  const echelle: [number, number, number] = surX ? [facteur, 1, 1] : [1, 1, facteur]
  const instances = Array.from({ length: nb }, (_, i) => {
    const position = (i - (nb - 1) / 2) * pas
    return {
      x: surX ? position : 0, z: surX ? 0 : position,
      size: epaisseur, rotY: rnd(i) * Math.PI * 2,
    }
  })
  // Le port « haie » du maillage mesure 1,12 pour un diamètre unitaire.
  return { instances, echelle, hauteurRelative: hauteur / (epaisseur * 1.12) }
}
