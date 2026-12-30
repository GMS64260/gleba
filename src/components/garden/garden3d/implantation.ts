import { empreintePlantMetres } from "@/lib/plan/unites-plants"
import { portCulture } from "./gltf-map"
import { placerPlants, rnd } from "./procedural"
import { etalementRelatif } from "./saisons"
import type { Planche3D } from "./types"

export function hashId(id: string | number): number {
  const s = String(id)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h) % 100000
}

/** Les bandes répartissent les rangs, jamais les feuilles. Même implantation
 * pour la vue, les zones de contact et leur projection à une autre date. */
export function implantation(p: Planche3D, budget = 160) {
  const l = Math.max(0.01, p.largeur ?? 1)
  const longueur = Math.max(0.01, p.longueur ?? 1)
  const largeur = l / Math.max(1, p.nbBandes ?? p.cultures.length)
  const seed = hashId(p.id)
  return p.cultures.flatMap((c, i) => {
    if (c.croissance < 0.035) return []
    const centre = -l / 2 + largeur * ((c.bande ?? i) + 0.5)
    const port = portCulture(c)
    const diametre = empreintePlantMetres(c)
    const pieds = placerPlants(largeur, longueur, diametre, 1, seed + c.id * 101, budget, c)
    const groupes = pieds.length >= 8 ? [0, 1] : [0]
    return groupes
      .map((g) => {
        // Décalage de développement déterministe, nul au semis.
        const t = c.croissance * (1 - 0.046 * g)
        const taille = etalementRelatif(port.modele, t)
        const instances = pieds
          .filter((pl) => Math.floor(rnd(pl.rotY) * groupes.length) === g)
          .map((pl) => ({ x: pl.x + centre, z: pl.z, size: pl.r * 2 * taille, rotY: pl.rotY }))
        return {
          id: c.id + "/" + g,
          culture: c,
          ...port,
          croissance: Math.max(1, Math.round(t * 25)) / 25,
          /** Emprise moyenne d'un pied à cette date, en mètres. */
          emprise: diametre * taille,
          instances,
        }
      })
      .filter((lot) => lot.instances.length)
  })
}

type Lots = ReturnType<typeof implantation>
type Pied = Lots[number]["instances"][number]
export interface Contact {
  a: Pied
  b: Pied
  distance: number
  recouvrement: number
  cultures: [number, number]
}

/** Intersection des emprises au sol de deux cultures différentes.
 * Balayage sur la longueur pour ignorer les rangs éloignés. */
export function contacts(lots: Lots): Contact[] {
  const resultat: Contact[] = []
  if (new Set(lots.map((lot) => lot.culture.id)).size < 2) return resultat
  const plants = lots.flatMap((lot) => lot.instances.map((p) => ({ p, id: lot.culture.id })))
  plants.sort((a, b) => a.p.z - b.p.z)
  const rayonMax = plants.reduce((r, { p }) => Math.max(r, p.size / 2), 0)
  for (let i = 0; i < plants.length; i++) {
    const { p: a, id } = plants[i]
    for (let j = i + 1; j < plants.length; j++) {
      const { p: b, id: autre } = plants[j]
      if (b.z - a.z > a.size / 2 + rayonMax) break
      if (id === autre) continue
      const distance = Math.hypot(a.x - b.x, a.z - b.z)
      const recouvrement = Math.min((a.size + b.size) / 2 - distance, a.size, b.size)
      if (recouvrement > 0) resultat.push({ a, b, distance, recouvrement, cultures: [id, autre] })
    }
  }
  return resultat
}

export function budgetPlants(planches: Planche3D[]) {
  const total = planches.reduce((n, p) => n + (p.maxBandes ?? p.cultures.length), 0)
  return Math.max(16, Math.min(160, Math.floor(4800 / Math.max(1, total))))
}
