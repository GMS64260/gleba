/**
 * Grille sans recouvrement pour « Réorganiser » le plan : chaque colonne prend
 * la largeur de sa planche la plus large, chaque rangée la longueur de sa plus
 * longue. Calculé planche par planche sur ses propres dimensions, le pas
 * superposait des planches de tailles différentes (équipe debug, D236).
 * Une planche tournée compte pour son emprise réelle.
 */
type PlancheEnGrille = { largeur?: number | null; longueur?: number | null; rotation2D?: number | null }

/** Emprise d'une planche tournée autour de son centre, et dimensions propres. */
export function emprise(planche: PlancheEnGrille) {
  const largeur = planche.largeur || 0.8
  const longueur = planche.longueur || 2
  const angle = ((planche.rotation2D || 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  return { largeur, longueur, emprisX: largeur * cos + longueur * sin, emprisY: largeur * sin + longueur * cos }
}

export function positionsEnGrille<T extends PlancheEnGrille>(
  planches: T[],
  ecart = 0.5,
  colonnes = Math.max(1, Math.ceil(Math.sqrt(planches.length))),
): Array<{ posX: number; posY: number }> {
  const largeurColonne: number[] = Array(colonnes).fill(0)
  const longueurRangee: number[] = []
  planches.forEach((planche, i) => {
    const colonne = i % colonnes
    const rangee = Math.floor(i / colonnes)
    const e = emprise(planche)
    largeurColonne[colonne] = Math.max(largeurColonne[colonne], e.emprisX)
    longueurRangee[rangee] = Math.max(longueurRangee[rangee] ?? 0, e.emprisY)
  })
  const debuts = (tailles: number[]) => {
    let debut = 0
    return tailles.map(taille => {
      const position = debut
      debut += taille + ecart
      return position
    })
  }
  const x = debuts(largeurColonne)
  const y = debuts(longueurRangee)
  // La position stockée est celle du coin de la planche NON tournée ; la
  // rotation se fait autour du centre : on décale pour que l'emprise tournée
  // commence au début de sa case.
  const arrondi = (n: number) => Math.round(n * 1000) / 1000
  return planches.map((planche, i) => {
    const e = emprise(planche)
    return {
      posX: arrondi(x[i % colonnes] + (e.emprisX - e.largeur) / 2),
      posY: arrondi(y[Math.floor(i / colonnes)] + (e.emprisY - e.longueur) / 2),
    }
  })
}

/** Borne des positions du plan, en mètres : celle du schéma des planches (`posX`, `posY`). */
export const POSITION_PLAN_MAX = 100

/**
 * Vrai si toutes les positions tiennent dans le plan. À vérifier AVANT
 * d'appliquer une grille : l'enregistrement se fait planche par planche, et
 * une position refusée laissait une grille à moitié écrite (D258).
 */
export function grilleDansLePlan(positions: ReadonlyArray<{ posX: number; posY: number }>): boolean {
  return positions.every((p) => Math.abs(p.posX) <= POSITION_PLAN_MAX && Math.abs(p.posY) <= POSITION_PLAN_MAX)
}

type PlancheAPlacer = PlancheEnGrille & { posX: number | null; posY: number | null }
// Remplacer les types des deux coordonnées, même si toutes les positions reçues sont nulles.
type PlanchePlacee<T> = Omit<T, "posX" | "posY"> & { posX: number; posY: number }

// Si le bas et la droite sont déjà occupés, chercher une bande libre en
// remontant depuis la limite. Déplacer toute la grille, jamais un rang seul.
function bandeLibre(
  axe: "posX" | "posY",
  limite: number,
  posees: (PlancheEnGrille & { posX: number; posY: number })[],
  aPlacer: PlancheEnGrille[],
  grille: { posX: number; posY: number }[],
) {
  const intervalle = (p: PlancheEnGrille, position: number) => {
    const e = emprise(p)
    const taille = axe === "posX" ? e.largeur : e.longueur
    const tailleTournee = axe === "posX" ? e.emprisX : e.emprisY
    return { debut: position + (taille - tailleTournee) / 2, fin: position + (taille + tailleTournee) / 2 }
  }
  let debut = Infinity, fin = -Infinity, minimum = -Infinity
  for (const [i, p] of grille.entries()) {
    const bord = intervalle(aPlacer[i], p[axe])
    debut = Math.min(debut, bord.debut)
    fin = Math.max(fin, bord.fin)
    minimum = Math.max(minimum, -POSITION_PLAN_MAX - p[axe])
  }
  const occupees = posees.map(p => intervalle(p, p[axe])).sort((a, b) => b.fin - a.fin)
  let origine = limite
  for (const bande of occupees) {
    if (origine + debut >= bande.fin + 0.5) break
    origine = Math.min(origine, bande.debut - 0.5 - fin)
  }
  return origine >= minimum ? origine : null
}

/**
 * Position d'affichage commune à l'éditeur et à l'accueil. Les coordonnées
 * temporaires ne doivent ni muter la réponse serveur ni déclencher une écriture.
 */
export function placerPlanches<T extends PlancheAPlacer>(planches: readonly T[]): {
  planches: PlanchePlacee<T>[]
  placements: PlanchePlacee<T>[]
} {
  const posees = planches.filter((p): p is T & { posX: number; posY: number } => p.posX !== null && p.posY !== null)
  const aPlacer = planches.filter(p => p.posX === null || p.posY === null)
  if (!aPlacer.length) return { planches: posees, placements: [] }

  // Des rangs longs demandent plus de colonnes qu'un carré de petites
  // planches. Un pas fixe de 3 m superposait toutes les planches de 10 m.
  let largeur = 0, hauteur = 0
  for (const p of aPlacer) {
    const { emprisX, emprisY } = emprise(p)
    largeur += emprisX + 0.5
    hauteur += emprisY + 0.5
  }
  const colonnes = Math.min(aPlacer.length, Math.ceil(Math.sqrt(aPlacer.length * hauteur / largeur)))
  const grille = positionsEnGrille(aPlacer, 0.5, colonnes)
  let bas = 0, droite = 0
  for (const p of posees) {
    const e = emprise(p)
    bas = Math.max(bas, p.posY + (e.longueur + e.emprisY) / 2)
    droite = Math.max(droite, p.posX + (e.largeur + e.emprisX) / 2)
  }
  // Sous les planches en place, ou à droite si la grille dépasserait
  // la borne des coordonnées. Décaler en bloc avant de borner (D258).
  const limiteY = grille.reduce((y, p) => Math.min(y, POSITION_PLAN_MAX - p.posY), POSITION_PLAN_MAX)
  const limiteX = grille.reduce((x, p) => Math.min(x, POSITION_PLAN_MAX - p.posX), POSITION_PLAN_MAX)
  const aDroite = bas + 0.5 > limiteY && droite + 0.5 <= limiteX
  let origineY = Math.min(limiteY, aDroite ? 0 : bas + 0.5)
  let origineX = Math.min(limiteX, aDroite ? droite + 0.5 : 0)
  if (posees.length && bas + 0.5 > limiteY && !aDroite) {
    const y = bandeLibre("posY", limiteY, posees, aPlacer, grille)
    if (y !== null) {
      origineY = y
    } else {
      const x = bandeLibre("posX", limiteX, posees, aPlacer, grille)
      if (x !== null) {
        origineX = x
        origineY = Math.min(limiteY, 0)
      }
    }
  }
  const borner = (n: number) => Math.min(POSITION_PLAN_MAX, Math.max(-POSITION_PLAN_MAX, n))
  const placements = aPlacer.map((p, i) => ({
    ...p,
    posX: borner(origineX + grille[i].posX),
    posY: borner(origineY + grille[i].posY),
  }))
  return { planches: [...posees, ...placements], placements }
}
