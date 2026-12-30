import { describe, expect, it } from "vitest"
import { reculEcranEtroit } from "@/components/garden/garden3d/cadrage"
import { fermeAuJour } from "@/lib/vitrine/ferme-demo"
import { cadragePlanche, interpolerCadrage, VUES, type Cadrage } from "./cadrages"

const ferme = fermeAuJour(194)
const batiments = ferme.objets.filter(o => o.type === "batiment")
const vues: [string, Cadrage][] = [
  ...Object.values(VUES).map(({ titre, cadrage }): [string, Cadrage] => [titre, cadrage]),
  ...ferme.planches.map((p): [string, Cadrage] => [
    p.nom, cadragePlanche({ x: p.posX ?? 0, y: p.posY ?? 0, largeur: p.largeur ?? 1, longueur: p.longueur ?? 1 }),
  ]),
]

/** Bâtiments que la caméra traverse, ou frôle à moins de 50 cm, en reculant jusqu'à sa place. */
function traverses({ x, z, recul, reculMax }: Cadrage, aspect: number) {
  const fin = reculEcranEtroit(aspect, reculMax)
  return batiments.filter(b => Array.from({ length: 41 }, (_, i) => 1 + (fin - 1) * i / 40).some(f => {
    const cx = x + recul[0] * f, cz = z + recul[2] * f
    return cx > b.posX - 0.5 && cx < b.posX + b.largeur + 0.5 && cz > b.posY - 0.5 && cz < b.posY + b.longueur + 0.5
  })).map(b => b.nom)
}

describe("points de vue de la ferme publique", () => {
  it("sur un téléphone, aucun bâtiment ne se trouve devant la caméra", () => {
    expect(batiments.length).toBeGreaterThan(0)
    for (const aspect of [0.4, 0.46, 0.62, 0.75, 1.6]) for (const [nom, vue] of vues) {
      expect(traverses(vue, aspect), `${nom} à ${aspect}`).toEqual([])
    }
  })

  it("un écran large garde le point de vue choisi, un écran étroit recule jusqu'à sa limite", () => {
    expect(reculEcranEtroit(1.6)).toBe(1)
    expect(reculEcranEtroit(0.46)).toBe(1.72)
    expect(reculEcranEtroit(0.46, 1.1)).toBe(1.1)
  })

  it("passe d'une vue à l'autre sans à-coup de recul", () => {
    const { ferme: depart, tunnel } = VUES
    const milieu = interpolerCadrage(depart.cadrage, tunnel.cadrage, 0.5)
    expect(milieu.reculMax).toBeCloseTo((1.72 + 1.1) / 2)
  })
})
