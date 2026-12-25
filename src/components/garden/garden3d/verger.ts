import { Box3, CatmullRomCurve3, BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three"

// Rayons exprimés en fraction de l’envergure. Les fruits les plus petits
// sont légèrement grossis pour rester lisibles à l'échelle d'un verger.
const FRUITS = new Map([
  ["Pommier", { rayon: 0.024, peau: "#e23323", joue: "#ff9139" }],
  ["Poirier", { rayon: 0.023, peau: "#99b135", joue: "#f6ca47" }],
  ["Prunier", { rayon: 0.018, peau: "#522048", joue: "#9b5b95" }],
  ["Cerisier", { rayon: 0.013, peau: "#930f21", joue: "#e0262b" }],
  ["Pêcher", { rayon: 0.023, peau: "#ee5340", joue: "#ffbc5f" }],
  ["Abricotier", { rayon: 0.019, peau: "#f47921", joue: "#ffbb40" }],
])

// Tirages indépendants pour garder la même charpente à chaque saison et distance.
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
export function arbre(type: string, variante: number, detail: boolean, saison = 5, espece = ""): BufferGeometry {
  const verger = detail && type === "fruitier"
  const patine = aleatoire(variante * 107 + 412)
  const reflets = aleatoire(variante * 43 + 507)
  const rand = aleatoire(variante * 713 + 439)
  const grain = aleatoire(variante * 97 + 126)
  const ecorce = aleatoire(variante * 71 + 726)
  const pedoncule = aleatoire(variante * 83 + 149)
  const floraison = aleatoire(variante * 977 + 28)
  const textureTige = aleatoire(variante * 503 + 412)
  const stade = type === "fruitier" ? saison : 5
  const profil = type === "fruitier" ? FRUITS.get(espece) : undefined
  const peau = new Color(profil?.peau ?? "#ffffff")
  const joue = new Color(profil?.joue ?? "#ffffff")
  const rose = new Color(espece === "Pêcher" ? "#e16b99" : "#f1b6bb")
  const petale = new Color(espece === "Pêcher" ? "#ffc4d8" : "#fff8f1")
  const pollen = new Color("#ffb32e")
  const vert = new Color("#6a9328"), vertClair = new Color("#bec83a")
  const haie = type === "haie"
  const liane = type === "liane"
  const arbuste = haie || liane || type === "petit_fruit"
  const haut = type === "ornement"
  const bois = new Color(arbuste ? "#675032" : verger ? "#89735c" : "#67523f")
  const lichen = new Color("#929675")
  const aubier = new Color()
  const ombre = new Color(stade === 6 ? "#8f3617" : stade === 3 ? "#518933" : haie ? "#284129" : "#214520")
  const soleil = new Color(stade === 6 ? "#ffb532" : stade === 3 ? "#cfe559" : haie ? "#82a550" : haut ? "#8ba94c" : "#a4bd51")
  // Volume du feuillage adulte, calculé même en hiver : la chute des feuilles
  // ne doit ni gonfler le tronc, ni déplacer les embranchements.
  const couronne = new Box3()
  const positions: number[] = []
  const uv: number[] = []
  const couleurs: number[] = []
  const indices: number[] = []

  function sommet(p: Vector3, couleur: Color, intensite: number, x = 0, y = 0) {
    if (verger) uv.push(x, y)
    positions.push(p.x, Math.max(p.y, 0), p.z)
    couleurs.push(couleur.r * intensite, couleur.g * intensite, couleur.b * intensite)
  }

  // Anneaux irréguliers alignés le long de la branche, plus sombres au pied.
  function branche(points: Vector3[], rayons: number[], pans: number, texture = ecorce, parent?: Vector3) {
    const charpente = verger && points.length === 4
    const fut = charpente && pans === 16
    if (charpente) pans = fut ? 44 : 14
    const axe = points[points.length - 1].clone().sub(points[0]).normalize()
    const u = new Vector3(1, 0, 0).cross(axe).normalize()
    const v = axe.clone().cross(u)
    const p = new Vector3()
    const relief = Array.from({ length: pans }, () => texture() * 0.38 + 0.81)
    // Arrondir les coudes du tronc et des grosses branches sans lisser
    // les nervures verticales de l'écorce.
    if (charpente) {
      // La courbe traverse chaque embranchement. Les sections successives
      // suivent la tangente pour ne pas aplatir l'écorce dans les coudes.
      // Naissance dans le bois du parent pour éviter une coupe apparente
      // en regardant le dessous de la fourche.
      if (parent) {
        points = [points[0].clone().lerp(parent, 0.42), ...points]
        rayons = [rayons[0] * 0.48, ...rayons]
      }
      const segments = points.length - 1
      const pas = (fut ? 24 : 12) / segments
      points = new CatmullRomCurve3(points, false, "catmullrom").getPoints(segments * pas)
      rayons = points.map((_, i) => {
        const k = Math.min(segments - 1, Math.floor(i / pas))
        return rayons[k] + (rayons[k + 1] - rayons[k]) * (i / pas - k)
      })
    } else if (detail && points.length > 2) {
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
      if (charpente) {
        axe.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(0, i - 1)]).normalize()
        u.crossVectors(v, axe).normalize()
        v.crossVectors(axe, u)
      }
      for (let j = 0; j < pans; j++) {
        const a = (j + (charpente ? 0.36 * (patine() - 0.5) : 0)) * 2 * Math.PI / pans
        const sillon = charpente ? Math.cos(1.38 * j + 0.07 * i + 0.48 * Math.sin(0.54 * i + a * 4)) ** 4 : 0
        const r = rayons[i] * (charpente ? 0.64 + relief[j] * 0.38 - 0.063 * sillon : relief[j])
        p.copy(point).addScaledVector(u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a))
        const teinte = (0.61 + 0.74 * texture()) * relief[j] ** 2 * Math.min(1, p.y * 5 + 0.5)
        if (charpente) {
          // Fissures, lichen et grain longitudinal. La périphérie de l'atlas
          // Nervures donne un relief fin, sans reprendre la nervure centrale.
          aubier.lerpColors(bois, lichen, patine() ** 6 * 0.82)
          const eclat = 1.18 - 0.82 * sillon + (patine() - 0.5) * 0.76
          sommet(p, aubier, teinte * eclat, 0.62 + 0.07 * (j % 4) + 0.04 * patine(), 0.075 + 0.032 * i + 0.09 * patine())
        } else {
          sommet(p, bois, teinte)
        }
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

  // Boutons et fruits sont formés autour du pédoncule. La deuxième teinte
  // donne une joue colorée du côté exposé, et un revers plus clair.
  function fruit(origine: Vector3, angle: number, taille: number, bouton = false) {
    const cerise = espece === "Cerisier"
    const poire = espece === "Poirier"
    const r = taille * (bouton ? 1 : detail ? 0.72 : 1.09)
    const h = r * (bouton ? 1.45 : poire ? 1.38 : espece === "Prunier" ? 1.17 : 1)
    const attache = origine.clone()
    if (!bouton) {
      attache.add(polaire(angle, cerise ? 0.016 : 0.007, cerise ? -0.036 : -0.016))
      if (detail) branche([origine, attache], [0.0015, 0.0011], 3, textureTige)
      else {
        const s = positions.length / 3
        sommet(origine, bois, 0.75)
        sommet(attache, bois, 1)
        sommet(attache.clone().add(polaire(angle + 1.57, 0.003, 0)), bois, 1)
        indices.push(s, s + 1, s + 2)
      }
    }
    const haut = attache.clone()
    if (bouton) haut.y += 2 * h
    const primaire = bouton ? rose : stade < 5 ? vert : peau
    const secondaire = bouton ? petale : stade < 5 ? vertClair : joue
    const couleur = new Color()
    const simple = !detail || bouton
    const pans = simple ? 4 : cerise ? 9 : 14
    const niveaux = simple ? 2 : cerise ? 6 : 8
    const pomme = espece === "Pommier" && !simple
    const noyau = !simple && (espece === "Pêcher" || espece === "Abricotier" || espece === "Prunier")
    const sommetHaut = positions.length / 3
    // Le texel (1, 0) de Nervures donne à la peau son reflet satiné.
    const satin = simple ? 0 : 1
    const blush = simple ? 0 : reflets() * 0.35 - 0.175
    sommet(haut, primaire, 0.55, satin)
    for (let i = 1; i < niveaux; i++) {
      const t = i / niveaux
      const latitude = Math.cos(t * Math.PI)
      const forme = poire && !bouton ? 0.82 - 0.37 * latitude : pomme ? 1 + 0.1 * latitude + 0.13 * latitude ** 2 : 1
      const rayon = r * Math.sin(t * Math.PI) * forme
      const y = h * (latitude * (pomme ? 1.14 : 1) - 1)
      const debut = positions.length / 3
      for (let j = 0; j < pans; j++) {
        const a = angle + j * 2 * Math.PI / pans
        // Sillon longitudinal des fruits à noyau.
        const point = polaire(a, j === 0 && noyau ? rayon * 0.86 : rayon, y).add(haut)
        if (pomme) point.y += r * 0.045 * Math.cos(5 * a) * latitude
        const ton = 0.5 + 0.48 * Math.cos(a - angle) + blush
        couleur.lerpColors(primaire, secondaire, Math.max(0, Math.min(1, ton)))
        const grainPeau = simple ? 0 : 0.16 * reflets() - 0.08
        sommet(point, couleur, 1.32 - 0.75 * t + grainPeau, satin)
        const s = debut + j, suivant = debut + (j + 1) % pans
        if (i === 1) indices.push(sommetHaut, suivant, s)
        else indices.push(s - pans, suivant - pans, s, suivant - pans, suivant, s)
        if (i === niveaux - 1) indices.push(s, suivant, debut + pans)
      }
    }
    haut.y -= 2 * h
    sommet(haut, primaire, 0.32, satin)
  }

  function fleur(centre: Vector3, a: number, rayon: number) {
    const normale = polaire(a, 1, 0.36 + floraison()).normalize()
    const u = polaire(a + Math.PI / 2, 1, 0)
    const v = normale.clone().cross(u)
    const point = new Vector3()
    const coeur = positions.length / 3
    sommet(centre, pollen, 0.86)
    for (let i = 0; i < 5; i++) {
      const angle = i * 2 * Math.PI / 5 + a
      const s = positions.length / 3
      const divisions = detail ? 4 : 2
      for (let j = 0; j <= divisions; j++) {
        const t = j / divisions - 0.5
        const portee = rayon * (1 - 1.7 * t * t)
        const theta = angle + t * 1.65
        point.copy(centre).addScaledVector(u, portee * Math.cos(theta)).addScaledVector(v, portee * Math.sin(theta))
        point.addScaledVector(normale, portee * (0.2 + t * t))
        sommet(point, j === 0 || j === divisions ? rose : petale, 1)
        if (j > 0) indices.push(coeur, s + j - 1, s + j)
      }
    }
    if (detail) {
      const s = positions.length / 3
      sommet(point.copy(centre).addScaledVector(normale, rayon * 0.34), pollen, 1.25)
      for (let i = 0; i < 5; i++) {
        const theta = i * 2 * Math.PI / 5
        point.copy(centre).addScaledVector(u, 0.26 * rayon * Math.cos(theta)).addScaledVector(v, 0.26 * rayon * Math.sin(theta))
        sommet(point.addScaledVector(normale, rayon * 0.14), pollen, 0.8)
        indices.push(s, s + i + 1, s + (i + 1) % 5 + 1)
      }
    }
  }

  let numeroRameau = 0
  function floraisonEtFruits(depart: Vector3, bout: Vector3) {
    const angle = pedoncule() * 2 * Math.PI
    const point = new Vector3().lerpVectors(depart, bout, 0.56 + pedoncule() * 0.38)
    const garde = numeroRameau++ % 3 === 0
    if (stade === 1 || stade === 2) {
      if (detail || stade === 1 || garde) fruit(point, angle, stade === 1 ? 0.008 : 0.006, true)
      if (stade === 1) {
        fruit(bout, angle, 0.009, true)
      } else {
        fleur(bout, angle, (detail ? 0.018 : 0.03) + floraison() * 0.009)
        if (detail) fleur(point.lerpVectors(depart, bout, 0.35), angle + 2, 0.018)
      }
    } else if (profil && garde && stade >= 3 && stade <= 5) {
      const rayon = profil.rayon * (0.8 + floraison() * 0.4) * (stade === 3 ? 0.36 : stade === 4 ? 0.7 : 1)
      fruit(point, angle, rayon)
      if (espece === "Cerisier" && detail) fruit(point, angle + Math.PI, rayon * 0.9)
    }
  }

  const feuilles = new Color()
  const sauge = new Color("#558153")
  const tendre = new Color("#99c34d")
  const pli = new Vector3()
  const bordure = new Vector3()
  const base = new Vector3(), milieu = new Vector3(), pointe = new Vector3()
  const gauche = new Vector3(), droite = new Vector3()
  const angleOr = Math.PI * (3 - Math.sqrt(5))

  function rameau(depart: Vector3, bout: Vector3) {
    branche([depart, bout], [detail ? 0.0026 : 0.004, 0.0008], 3)
    if (detail) {
      const origine = depart.clone().lerp(bout, 0.52)
      const direction = Math.atan2(bout.z - depart.z, bout.x - depart.x)
      const fleche = origine.clone().add(polaire(direction + 1.04, 0.054, 0.043))
      branche([origine, fleche], [0.0015, 0.0006], 3)
    }
    if (type === "fruitier") floraisonEtFruits(depart, bout)
    // Laisser passer des taches de soleil dans les fruitiers, sans éclaircir les haies.
    const n = type === "fruitier" ? (detail ? 16 : 5) : (detail ? 24 : 6)
    // Les feuilles absentes en hiver participent encore au gabarit adulte.
    const facteur = stade === 2 ? 0.28 : stade === 3 ? 0.64 : 1
    const position = new Vector3()
    let visible = true
    function limbe(p: Vector3, intensite: number, u = 0, v = 0) {
      couronne.expandByPoint(p)
      if (visible) sommet(facteur === 1 ? p : position.lerpVectors(base, p, facteur), feuilles, intensite, u, v)
    }
    const phase = grain() * 2 * Math.PI
    const nuance = (grain() - 0.5) * 0.36
    const exposition = bout.y - (arbuste ? 0.35 : 0.7)
    for (let i = 0; i < n; i++) {
      const t = (i + grain()) / n
      const angle = phase + i * angleOr + grain() * 0.5
      const longueur = (0.037 + grain() * 0.046) * (detail ? 1 : 1.64) * (type === "fruitier" ? 0.89 : 1)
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
      visible = stade >= 2 && (stade !== 2 || i % 8 === 0) && (stade !== 6 || i % 3 !== 0)
      if (verger) {
        // Limbe ovale, courbe et vrillé, avec une nervure en relief.
        // La base et la pointe sont sur l'axe médian de la texture.
        const ton = patine()
        if (stade !== 6) {
          feuilles.lerp(ton > 0.65 ? tendre : sauge, 0.12 + 0.28 * Math.abs(ton - 0.5))
        }
        const torsion = (patine() - 0.5) * 0.72
        const cambrure = largeur * (0.28 + patine() * 0.56)
        limbe(base, 0.53, 0.5, 0)
        for (const cote of [1, -1]) {
          for (let j = 0; j < 3; j++) {
            const v = 0.48 + 0.28 * (j - 1) * cote
            const ecart = (j === 1 ? 1 : 0.68) * (0.92 + 0.17 * patine())
            bordure.lerpVectors(base, pointe, v).addScaledVector(bord, cote * ecart)
            bordure.y += cambrure * Math.sin(Math.PI * v) + largeur * torsion * cote * (v - 0.5)
            limbe(bordure, 0.73 + v * 0.53 + 0.11 * patine(), 0.5 + 0.44 * cote * ecart, v)
          }
          if (cote > 0) limbe(pointe, 1.23, 0.5, 1)
        }
        pli.copy(milieu)
        pli.y += cambrure + largeur * 0.29
        limbe(pli, 1.1, 0.5, 0.45)
        if (visible) {
          for (let j = 0; j < 8; j++) indices.push(s + 8, s + j, s + (j + 1) % 8)
        }
        continue
      }
      limbe(base, 0.46)
      if (detail) {
        gauche.y += courbe
        droite.y += courbe
        limbe(gauche.addScaledVector(nervure, -0.19), 0.74)
        limbe(droite.addScaledVector(nervure, -0.19), 0.65)
        limbe(gauche.addScaledVector(nervure, 0.37), 1.02)
        limbe(droite.addScaledVector(nervure, 0.37), 0.9)
        limbe(pointe, 1.3)
        if (visible) indices.push(s, s + 1, s + 2, s + 1, s + 3, s + 2, s + 2, s + 3, s + 4, s + 3, s + 5, s + 4)
      } else {
        limbe(gauche, 0.93)
        limbe(pointe, 1.15)
        limbe(droite, 0.85)
        if (visible) indices.push(s, s + 1, s + 2, s, s + 2, s + 3)
      }
    }
  }

  const pied = new Vector3()
  const fourche = polaire(rand() * 6.28, 0.035, arbuste ? 0.05 : 0.33)
  const tronc = [pied, fourche.clone().multiplyScalar(0.24), fourche.clone().multiplyScalar(0.69), fourche]
  tronc[1].z -= 0.014
  tronc[2].x -= 0.015
  const epaisseur = arbuste ? 0.019 : 0.035
  branche(tronc, [1.65, 1.06, 0.88, verger ? 0.37 : 0.56].map(r => r * epaisseur), detail ? 16 : 5)

  // Empattements ligneux à demi enterrés.
  if (!arbuste) {
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + variante * 0.31
      const collet = tronc[1].clone().multiplyScalar(0.65)
      const pli = polaire(a, 0.044, 0.013)
      const racine = polaire(a + 0.24 * Math.sin(i), 0.089 + 0.021 * Math.cos(i), -0.003)
      branche([collet, pli, racine], [0.023, 0.016, 0.004], detail ? 6 : 3)
    }
  }

  // Couronne en gobelet pour les fruitiers, départs bas pour les buissons.
  // Les trois dernières branches ferment le sommet sans former une sphère.
  const coudes: { point: Vector3; origine: Vector3 }[] = []
  for (let i = 0; i < 10; i++) {
    const angle = i * angleOr + rand() * 0.33
    const centre = i >= 7
    const rayon = (centre ? 0.09 : 0.245) + rand() * 0.075
    const hauteur = (centre ? 0.8 : 0.45) + rand() * 0.26 - (arbuste ? 0.33 : 0)
    const extremite = polaire(angle, rayon, hauteur)
    const parent = i < 3
      ? { point: tronc[2].clone().lerp(fourche, (i + 1) / 3), origine: tronc[1] }
      : coudes.reduce((a, b) => a.point.distanceToSquared(extremite) < b.point.distanceToSquared(extremite) ? a : b)
    const depart = parent.point
    const coude = depart.clone().lerp(extremite, 0.35).add(polaire(angle + 0.68, 0.046, -0.012))
    if (i < 3) coudes.push({ point: coude, origine: depart })
    const noeud = coude.clone().lerp(extremite, 0.52).add(polaire(angle - 1.46, 0.037, 0.012))
    const rayons = [0.68, 0.5, 0.29, 0.12].map(r => r * epaisseur * (i < 3 ? 1 : 0.68))
    branche([depart, coude, noeud, extremite], rayons, detail ? 7 : 3, ecorce, parent.origine)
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
  if (verger) geo.setAttribute("uv", new Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  const taille = couronne.getSize(new Vector3())
  const profondeur = liane ? 0.62 : 1
  const diametre = Math.max(taille.x, taille.z * profondeur)
  const port = haut ? 1.42 : haie ? 1.12 : liane ? 1.2 : arbuste ? 0.92 : 1.08
  geo.scale(1 / diametre, port / couronne.max.y, profondeur / diametre)
  geo.computeBoundingBox()
  geo.computeVertexNormals()
  return geo
}
