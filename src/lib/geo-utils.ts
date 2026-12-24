/**
 * Utilitaires geographiques isomorphes (client + serveur)
 * Calcul de surface et centroide a partir de coordonnees GeoJSON
 *
 * GEO-01 (revue Codex du 2026-11-12) : seul le premier anneau de la première
 * composante était lu. Une parcelle en plusieurs morceaux (MultiPolygon) ou
 * percée d'un trou (mare, bâtiment) avait une surface fausse, recalculée à
 * chaque PUT de géométrie, et le ratio de cuivre par hectare avec elle. Toutes
 * les composantes sont désormais sommées, trous déduits. La surface n'est plus
 * arrondie à 0,01 ha avant stockage (moins de 50 m² devenait 0) : les écrans
 * arrondissent à l'affichage.
 */

type Anneau = number[][]
/** Un polygone GeoJSON : anneau extérieur puis trous. */
type Polygone = Anneau[]

const RAYON_TERRE_M = 6378137

/**
 * Anneau GeoJSON valide (RFC 7946) : au moins quatre positions [lng, lat]
 * numériques et finies, premier point égal au dernier.
 */
export function anneauValide(anneau: unknown): anneau is Anneau {
  if (!Array.isArray(anneau) || anneau.length < 4) return false
  if (!anneau.every((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))) return false
  const premier = anneau[0] as number[]
  const dernier = anneau[anneau.length - 1] as number[]
  return premier[0] === dernier[0] && premier[1] === dernier[1]
}

/** Anneau lisible pour le calcul : au moins trois positions numériques finies (fermeture non exigée). */
function anneauLisible(anneau: unknown): anneau is Anneau {
  return (
    Array.isArray(anneau) &&
    anneau.length >= 3 &&
    anneau.every((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
  )
}

/** Composantes brutes d'un GeoJSON Polygon/MultiPolygon, sans contrôle. */
function composantesBrutes(geojsonStr: string): unknown[] | null {
  try {
    const geo = JSON.parse(geojsonStr)
    const brut: unknown =
      geo?.type === 'MultiPolygon' ? geo.coordinates
      : geo?.type === 'Polygon' ? [geo.coordinates]
      : null
    return Array.isArray(brut) && brut.length > 0 ? brut : null
  } catch {
    return null
  }
}

/**
 * Contrôle strict d'une géométrie à ENREGISTRER : toutes les composantes et
 * tous leurs anneaux (trous compris) sont valides. Reliquat de GEO-01 (contre-
 * revue Codex) : seul le premier anneau était contrôlé, et un trou `null`
 * passait le schéma puis faisait lever le calcul du centroïde (500).
 */
export function geometrieParcelleValide(geojsonStr: string): boolean {
  const composantes = composantesBrutes(geojsonStr)
  return (
    composantes != null &&
    composantes.every((p) => Array.isArray(p) && p.length > 0 && p.every((anneau) => anneauValide(anneau)))
  )
}

/**
 * Composantes LISIBLES d'une géométrie, ou null. Lecture tolérante des données
 * déjà enregistrées : une composante dont l'extérieur est invalide est
 * ignorée, un trou invalide aussi ; jamais d'exception.
 */
function lirePolygones(geojsonStr: string): Polygone[] | null {
  const composantes = composantesBrutes(geojsonStr)
  if (!composantes) return null
  const polygones: Polygone[] = []
  for (const p of composantes) {
    if (!Array.isArray(p) || !anneauLisible(p[0])) continue
    polygones.push([p[0], ...p.slice(1).filter((t): t is Anneau => anneauLisible(t))])
  }
  return polygones.length > 0 ? polygones : null
}

/** Surface d'un anneau en m², sans signe (formule sphérique de l'ancienne version). */
function surfaceAnneauM2(coords: Anneau): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  let area = 0
  for (let i = 0; i < coords.length; i++) {
    const j = (i + 1) % coords.length
    const lat1 = toRad(coords[i][1])
    const lat2 = toRad(coords[j][1])
    const dLng = toRad(coords[j][0] - coords[i][0])
    area += dLng * (2 + Math.sin(lat1) + Math.sin(lat2))
  }
  return Math.abs((area * RAYON_TERRE_M * RAYON_TERRE_M) / 2)
}

/** Surface d'un polygone en m² : extérieur moins les trous, jamais négative. */
function surfacePolygoneM2([exterieur, ...trous]: Polygone): number {
  const nette = surfaceAnneauM2(exterieur) - trous.reduce((s, t) => s + surfaceAnneauM2(t), 0)
  return Math.max(0, nette)
}

/**
 * Calcule la surface en hectares a partir d'un GeoJSON string (Polygon/MultiPolygon)
 * Somme des composantes, trous déduits ; valeur non arrondie.
 */
export function calculateSurfaceHa(geojsonStr: string): number | null {
  const polygones = lirePolygones(geojsonStr)
  if (!polygones) return null
  return polygones.reduce((s, p) => s + surfacePolygoneM2(p), 0) / 10000
}

/**
 * Aire signée (plane) et centroïde d'un anneau, formule du lacet, en
 * coordonnées relatives à `origine` pour ne pas perdre de précision.
 */
function momentAnneau(coords: Anneau, origine: number[]): { aire: number; x: number; y: number } {
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < coords.length; i++) {
    const x0 = coords[i][0] - origine[0]
    const y0 = coords[i][1] - origine[1]
    const suivant = coords[(i + 1) % coords.length]
    const x1 = suivant[0] - origine[0]
    const y1 = suivant[1] - origine[1]
    const f = x0 * y1 - x1 * y0
    a += f
    cx += (x0 + x1) * f
    cy += (y0 + y1) * f
  }
  a /= 2
  return a === 0 ? { aire: 0, x: 0, y: 0 } : { aire: a, x: cx / (6 * a), y: cy / (6 * a) }
}

/**
 * Calcule le centroide d'un polygone GeoJSON
 * Barycentre des surfaces : toutes les composantes, trous déduits. Le repère
 * plan en degrés suffit à l'échelle d'une parcelle (la correction en cos(lat)
 * est commune à tous les anneaux et ne déplace pas le barycentre).
 * Géométrie dégénérée (surface nulle) : moyenne des sommets extérieurs.
 */
export function calculateCentroid(geojsonStr: string): { lat: number; lng: number } | null {
  const polygones = lirePolygones(geojsonStr)
  if (!polygones) return null
  const origine = polygones[0][0][0]
  let aire = 0
  let sx = 0
  let sy = 0
  for (const anneaux of polygones) {
    anneaux.forEach((anneau, index) => {
      const m = momentAnneau(anneau, origine)
      // Extérieur compté positivement, trous négativement, quel que soit le sens.
      const poids = index === 0 ? Math.abs(m.aire) : -Math.abs(m.aire)
      aire += poids
      sx += poids * m.x
      sy += poids * m.y
    })
  }
  if (aire > 0) return { lng: origine[0] + sx / aire, lat: origine[1] + sy / aire }
  const sommets = polygones.flatMap(([exterieur]) => exterieur)
  const somme = sommets.reduce((acc, c) => [acc[0] + c[0], acc[1] + c[1]], [0, 0])
  return { lng: somme[0] / sommets.length, lat: somme[1] / sommets.length }
}

/**
 * Géométrie éditable sur la carte (un seul contour), ou `null`.
 *
 * Une parcelle importée du cadastre est enregistrée en `MultiPolygon`, même
 * avec une seule composante. L'éditeur de sommets de Leaflet.Draw ne sait
 * manier qu'un polygone : il plantait à l'ouverture (« Cannot read properties
 * of null (reading 'lat') », équipe debug, D399). Une composante unique se
 * ramène au polygone équivalent ; plusieurs composantes ne s'éditent pas ici.
 */
export function geometrieEditable(geometrie: unknown): { type: 'Polygon'; coordinates: number[][][] } | null {
  const g = geometrie as { type?: string; coordinates?: unknown } | null
  if (!g || !Array.isArray(g.coordinates)) return null
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates as number[][][] }
  if (g.type === 'MultiPolygon' && g.coordinates.length === 1 && Array.isArray(g.coordinates[0])) {
    return { type: 'Polygon', coordinates: g.coordinates[0] as number[][][] }
  }
  return null
}

type PolygoneGeo = { type: 'Polygon'; coordinates: number[][][] }

/**
 * Contours d'une parcelle, un polygone par composante, ou `null` si la
 * géométrie n'est ni un `Polygon` ni un `MultiPolygon` lisible.
 *
 * L'éditeur de sommets ne manie qu'un polygone à la fois : une parcelle à
 * plusieurs contours (deux morceaux de part et d'autre d'un chemin) s'édite
 * donc contour par contour, puis se recompose (`recomposerContours`). Suite de
 * D399, où ces parcelles ne pouvaient qu'être déplacées.
 */
export function contoursEditables(geometrie: unknown): PolygoneGeo[] | null {
  const g = geometrie as { type?: string; coordinates?: unknown } | null
  if (!g || !Array.isArray(g.coordinates) || g.coordinates.length === 0) return null
  if (g.type === 'Polygon') return [{ type: 'Polygon', coordinates: g.coordinates as number[][][] }]
  if (g.type !== 'MultiPolygon') return null
  const composantes = g.coordinates as unknown[]
  if (!composantes.every((c) => Array.isArray(c) && c.length > 0)) return null
  return composantes.map((c) => ({ type: 'Polygon', coordinates: c as number[][][] }))
}

/** Géométrie d'une parcelle à partir de ses contours : `Polygon` s'il n'y en a qu'un, sinon `MultiPolygon`. */
export function recomposerContours(
  contours: readonly { coordinates: number[][][] }[],
): PolygoneGeo | { type: 'MultiPolygon'; coordinates: number[][][][] } | null {
  if (contours.length === 0) return null
  if (contours.length === 1) return { type: 'Polygon', coordinates: contours[0].coordinates }
  return { type: 'MultiPolygon', coordinates: contours.map((c) => c.coordinates) }
}
