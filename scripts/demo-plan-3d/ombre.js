import { rnd } from "../../src/components/garden/garden3d/procedural"
import { directionSoleil } from "../../src/components/garden/garden3d/soleil"

// Projection des triangles du pommier sur le sol de la planche témoin.
// Les cases couvertes par plusieurs feuilles ne sont comptées qu'une fois.
// La démonstration a des planches parallèles au nord et une terre haute de 9,5 cm.
export function partOmbre(geo, arbre, planche, semaine, heure, jourAnnee) {
  const [est, haut, sud] = directionSoleil(semaine, heure, 46.5, jourAnnee)
  if (haut <= 0) return null
  const pas = 0.04
  const w = Math.round(planche.largeur / pas),
    h = Math.round(planche.longueur / pas)
  const masque = new Uint8Array(w * h)
  const rotation = rnd(arbre.id + 5) * 2 * Math.PI
  const vertical = 0.9 + 0.2 * rnd(rotation * 73)
  const c = Math.cos(rotation),
    s = Math.sin(rotation)
  const pos = geo.attributes.position
  const indices = geo.index.array
  const x = new Float32Array(pos.count),
    z = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const hauteur = Math.max(0, pos.getY(i) * arbre.envergure * vertical - 0.095)
    x[i] =
      (arbre.posX - planche.posX + arbre.envergure * (pos.getX(i) * c + pos.getZ(i) * s) - (hauteur * est) / haut) /
      pas
    z[i] =
      (arbre.posY - planche.posY + arbre.envergure * (pos.getZ(i) * c - pos.getX(i) * s) - (hauteur * sud) / haut) /
      pas
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      d = indices[i + 2]
    const gauche = Math.max(0, Math.floor(Math.min(x[a], x[b], x[d])))
    const droite = Math.min(w, Math.ceil(Math.max(x[a], x[b], x[d])))
    if (gauche >= droite) continue
    const devant = Math.max(0, Math.floor(Math.min(z[a], z[b], z[d])))
    const fond = Math.min(h, Math.ceil(Math.max(z[a], z[b], z[d])))
    const bx = x[b] - x[a],
      bz = z[b] - z[a],
      dx = x[d] - x[a],
      dz = z[d] - z[a]
    const det = bx * dz - bz * dx
    if (Math.abs(det) < 1e-8) continue
    for (let k = devant; k < fond; k++)
      for (let j = gauche; j < droite; j++) {
        if (masque[k * w + j]) continue
        const u = j + 0.5 - x[a],
          v = k + 0.5 - z[a]
        const r = (u * dz - v * dx) / det,
          t = (v * bx - u * bz) / det
        if (r >= 0 && t >= 0 && r + t <= 1) masque[k * w + j] = 1
      }
  }
  return masque.reduce((s, n) => s + n, 0) / masque.length
}
