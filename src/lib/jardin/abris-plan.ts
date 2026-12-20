interface ObjetPlan {
  type: string
  posX: number
  posY: number
  largeur: number
  longueur: number
  rotation2D: number
}

interface Planche {
  type?: string | null
  posX: number | null
  posY: number | null
  largeur: number | null
  longueur: number | null
  rotation2D: number | null
}

export function estAbri(objet: ObjetPlan) {
  return objet.type === "serre" || objet.type === "tunnel"
}

function contientPlanche(abri: ObjetPlan, p: Planche) {
  if (p.posX == null || p.posY == null || !p.largeur || !p.longueur) return false

  // Exprimer le centre de la planche dans le repère de l'abri.
  const dx = p.posX + p.largeur / 2 - (abri.posX + abri.largeur / 2)
  const dy = p.posY + p.longueur / 2 - (abri.posY + abri.longueur / 2)
  const angle = abri.rotation2D * Math.PI / 180
  const x = dx * Math.cos(angle) + dy * Math.sin(angle)
  const y = dy * Math.cos(angle) - dx * Math.sin(angle)

  // Projeter les demi-dimensions pour vérifier les quatre coins, même en biais.
  const relatif = (p.rotation2D ?? 0) * Math.PI / 180 - angle
  const cos = Math.abs(Math.cos(relatif)), sin = Math.abs(Math.sin(relatif))
  const demiX = (p.largeur * cos + p.longueur * sin) / 2
  const demiY = (p.largeur * sin + p.longueur * cos) / 2
  const epsilon = 1e-8 // Arrondis de rotation lorsque deux bords coïncident.
  return Math.abs(x) + demiX <= abri.largeur / 2 + epsilon
    && Math.abs(y) + demiY <= abri.longueur / 2 + epsilon
}

/** Un châssis bas reste une protection distincte, même en serre. */
export function abriPlanche(p: Planche, objets: readonly ObjetPlan[]) {
  const type = p.type ?? ""
  // Le type est libre, par exemple « Plein champ sans tunnel ».
  if (/\b(?:hors|sans)\s+(?:abris?|serres?|tunnels?|ch[aâ]ssis)\b/i.test(type)) return null
  if (/\bch[aâ]ssis\b/i.test(type)) return "bas"
  if (!/\b(?:serre|tunnel)s?\b/i.test(type)) return null
  return objets.some(o => estAbri(o) && contientPlanche(o, p)) ? null : "haut"
}
