/** Largeur approximative en cadratins, sans mesure du DOM à chaque déplacement. */
export function largeurTexte(texte: string) {
  let largeur = 0
  for (const lettre of texte) {
    if (/[ilI.,' ·]/.test(lettre)) largeur += 0.32
    else if (/[MWmw@]/.test(lettre)) largeur += 0.95
    else if (/[A-Z0-9]/.test(lettre)) largeur += 0.72
    else largeur += 0.59
  }
  return largeur
}

/**
 * Un seul repère par planche, dans son axe long et jamais à l'envers.
 * Le nom est prioritaire. Au dézoom on réduit le détail des cultures
 * avant de réduire le nom. Le titre et le nom accessible restent complets.
 */
export function etiquettePlanche(
  nom: string, cultures: string[], largeur: number, longueur: number, rotation: number, echelle: number,
) {
  const verticale = longueur > largeur
  const axe = verticale ? rotation - 90 : rotation
  const angle = ((axe + 90) % 180 + 180) % 180 - 90
  const espace = Math.max(largeur, longueur) * echelle
  const travers = Math.min(largeur, longueur) * echelle
  const taille = Math.min(14, travers * 0.65)
  const nomEm = largeurTexte(nom)
  // Laisser les extrémités libres pour la prise en main de la planche.
  const budget = (espace * 0.72) / taille - 1
  let detail = ""
  for (let n = Math.min(3, cultures.length); n > 0 && taille >= 8; n--) {
    const reste = cultures.length - n
    const extrait = " · " + cultures.slice(0, n).join(", ")
    const candidat = extrait + (reste ? ` +${reste}` : "")
    if (nomEm + largeurTexte(candidat) <= budget) {
      detail = candidat
      break
    }
  }
  const texteEm = nomEm + largeurTexte(detail)
  const corps = Math.min(taille, espace * 0.82 / (texteEm + 1)) / echelle
  return { angle, detail, corps, largeur: (texteEm + 1) * corps, hauteur: corps * 1.5 }
}
