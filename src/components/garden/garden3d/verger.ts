import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three"

// Deux flux pour que les charpentières gardent la même silhouette à toutes les distances.
function aleatoire(graine: number) {
  let n = graine | 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

function polaire(angle: number, rayon: number, hauteur: number) {
  return new Vector3(Math.cos(angle) * rayon, hauteur, Math.sin(angle) * rayon)
}

/**
 * Un seul maillage par port et variante, à instancier avec un matériau double
 * face, couleurs par sommet. Le collet reste à l'origine, l'envergure vaut 1.
 */
export function arbre(type: string, variante: number, detail: boolean): BufferGeometry {
  const rand = aleatoire(variante * 713 + 439)
  const grain = aleatoire(variante * 97 + 126)
  const haie = type === "haie"
  const liane = type === "liane"
  const arbuste = haie || liane || type === "petit_fruit"
  const haut = type === "ornement"
  const bois = new Color(arbuste ? "#675032" : "#67523f")
  const ombre = new Color(haie ? "#284129" : "#214520")
  const soleil = new Color(haie ? "#82a550" : haut ? "#8ba94c" : "#a4bd51")
  const positions: number[] = []
  const couleurs: number[] = []
  const indices: number[] = []

  function sommet(p: Vector3, couleur: Color, intensite: number) {
    positions.push(p.x, Math.max(p.y, 0), p.z)
    couleurs.push(couleur.r * intensite, couleur.g * intensite, couleur.b * intensite)
  }

  // Anneaux irréguliers alignés le long de la branche, plus sombres au pied.
  function branche(points: Vector3[], rayons: number[], pans: number) {
    const axe = points[points.length - 1].clone().sub(points[0]).normalize()
    const u = new Vector3(1, 0, 0).cross(axe).normalize()
    const v = axe.clone().cross(u)
    const p = new Vector3()
    const relief = Array.from({ length: pans }, () => grain() * 0.38 + 0.81)
    // Arrondir les coudes du tronc et des grosses branches sans lisser
    // les nervures verticales de l'écorce.
    if (detail && points.length > 2) {
      const centres = [points[0]]
      const epaisseurs = [rayons[0]]
      for (let i = 1; i < points.length - 1; i++) {
        for (const j of [i - 1, i + 1]) {
          const autre = points[j === i - 1 ? i + 1 : i - 1]
          centres.push(points[i].clone().lerp(points[j], 0.32).addScaledVector(points[i].clone().sub(autre), 0.08))
          epaisseurs.push(rayons[i] * 0.68 + rayons[j] * 0.32)
          if (j < i) {
            centres.push(points[i])
            epaisseurs.push(rayons[i])
          }
        }
      }
      points = [...centres, points[points.length - 1]]
      rayons = [...epaisseurs, rayons[rayons.length - 1]]
    }
    points.forEach((point, i) => {
      const debut = positions.length / 3
      for (let j = 0; j < pans; j++) {
        const a = j * 2 * Math.PI / pans
        const r = rayons[i] * relief[j]
        p.copy(point).addScaledVector(u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a))
        sommet(p, bois, (0.61 + 0.74 * grain()) * relief[j] ** 2 * Math.min(1, p.y * 5 + 0.5))
        if (i > 0) {
          const s = debut + j
          const t = debut + (j + 1) % pans
          indices.push(s - pans, t - pans, s, t - pans, t, s)
        }
      }
      if (detail && i === points.length - 1 && points.length > 2) {
        for (let j = 1; j < pans - 1; j++) indices.push(debut, debut + j, debut + j + 1)
      }
    })
  }

  const feuilles = new Color()
  const base = new Vector3(), milieu = new Vector3(), pointe = new Vector3()
  const gauche = new Vector3(), droite = new Vector3()
  const angleOr = Math.PI * (3 - Math.sqrt(5))

  function rameau(depart: Vector3, bout: Vector3) {
    if (detail) branche([depart, bout], [0.0026, 0.0007], 3)
    const n = detail ? 24 : bout.y > 0.55 ? 8 : 7
    const phase = grain() * 2 * Math.PI
    const nuance = (grain() - 0.5) * 0.36
    const exposition = bout.y - (arbuste ? 0.35 : 0.7)
    for (let i = 0; i < n; i++) {
      const t = (i + grain()) / n
      const angle = phase + i * angleOr + grain() * 0.5
      const longueur = (0.037 + grain() * 0.046) * (detail ? 1 : 1.64)
      const pente = grain() * 1.85 - 1.05 + t * 0.5
      const largeur = longueur * (detail ? 0.23 : 0.30)
      const nervure = polaire(angle, Math.cos(pente) * longueur, Math.sin(pente) * longueur)
      const bord = polaire(angle + Math.PI / 2, largeur, largeur * (grain() - 0.5))
      base.lerpVectors(depart, bout, t)
      pointe.copy(base).add(nervure)
      milieu.lerpVectors(base, pointe, 0.45)
      gauche.copy(milieu).add(bord)
      droite.copy(milieu).sub(bord)
      // Les limbes se recourbent et pâlissent vers leur extrémité.
      const courbe = largeur * 0.48
      const lumiere = 0.22 + nuance + exposition * 0.64 + t * 0.24 + grain() * 0.30
      feuilles.lerpColors(ombre, soleil, Math.max(0.03, Math.min(1, lumiere)))
      const s = positions.length / 3
      sommet(base, feuilles, 0.46)
      if (detail) {
        gauche.y += courbe
        droite.y += courbe
        sommet(gauche.addScaledVector(nervure, -0.19), feuilles, 0.74)
        sommet(droite.addScaledVector(nervure, -0.19), feuilles, 0.65)
        sommet(gauche.addScaledVector(nervure, 0.37), feuilles, 1.02)
        sommet(droite.addScaledVector(nervure, 0.37), feuilles, 0.9)
        sommet(pointe, feuilles, 1.3)
        indices.push(s, s + 1, s + 2, s + 1, s + 3, s + 2, s + 2, s + 3, s + 4, s + 3, s + 5, s + 4)
      } else {
        sommet(gauche, feuilles, 0.93)
        sommet(pointe, feuilles, 1.15)
        sommet(droite, feuilles, 0.85)
        indices.push(s, s + 1, s + 2, s, s + 2, s + 3)
      }
    }
  }

  const pied = new Vector3()
  const fourche = polaire(rand() * 6.28, 0.035, arbuste ? 0.05 : 0.33)
  const tronc = [pied, fourche.clone().multiplyScalar(0.24), fourche.clone().multiplyScalar(0.69), fourche]
  tronc[1].z -= 0.014
  tronc[2].x -= 0.015
  const epaisseur = arbuste ? 0.019 : 0.035
  branche(tronc, [1.65, 1.06, 0.88, 0.56].map(r => r * epaisseur), detail ? 16 : 5)

  // Couronne en gobelet pour les fruitiers, départs bas pour les buissons.
  // Les trois dernières branches ferment le sommet sans former une sphère.
  const coudes: Vector3[] = []
  for (let i = 0; i < 10; i++) {
    const angle = i * angleOr + rand() * 0.33
    const centre = i >= 7
    const rayon = (centre ? 0.09 : 0.245) + rand() * 0.075
    const hauteur = (centre ? 0.8 : 0.45) + rand() * 0.26 - (arbuste ? 0.33 : 0)
    const extremite = polaire(angle, rayon, hauteur)
    const depart = i < 3
      ? tronc[2].clone().lerp(fourche, (i + 1) / 3)
      : coudes.reduce((a, b) => a.distanceToSquared(extremite) < b.distanceToSquared(extremite) ? a : b)
    const coude = depart.clone().lerp(extremite, 0.35).add(polaire(angle + 0.68, 0.046, -0.012))
    if (i < 3) coudes.push(coude)
    const noeud = coude.clone().lerp(extremite, 0.52).add(polaire(angle - 1.46, 0.037, 0.012))
    branche([depart, coude, noeud, extremite], [0.68, 0.5, 0.29, 0.12].map(r => r * epaisseur * (i < 3 ? 1 : 0.68)), detail ? 7 : 3)
    for (let j = 0; j < 4; j++) {
      const a = angle + j * 1.57 + rand() * 0.55
      const origine = noeud.clone().lerp(extremite, j / 3)
      const pousse = origine.clone().add(polaire(a, 0.069 + 0.063 * rand(), 0.028 + 0.104 * rand()))
      branche([origine, pousse], [0.006, 0.002], detail ? 4 : 3)
      for (let k = 0; k < 4; k++) {
        const azimut = a + k * 1.57 + rand() * 0.95
        const bout = pousse.clone().add(polaire(azimut, 0.054 + rand() * 0.085, rand() * 0.21 - 0.075))
        rameau(pousse, bout)
      }
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3))
  geo.setAttribute("color", new Float32BufferAttribute(couleurs, 3))
  geo.setIndex(indices)
  geo.computeBoundingBox()
  const taille = geo.boundingBox!.getSize(new Vector3())
  const profondeur = liane ? 0.62 : 1
  const diametre = Math.max(taille.x, taille.z * profondeur)
  const port = haut ? 1.42 : haie ? 1.12 : liane ? 1.2 : arbuste ? 0.92 : 1.08
  geo.scale(1 / diametre, port / taille.y, profondeur / diametre)
  geo.computeVertexNormals()
  return geo
}
