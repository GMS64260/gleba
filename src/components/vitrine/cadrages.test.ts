import { describe, expect, it } from "vitest"
import { reculEcranEtroit } from "@/components/garden/garden3d/cadrage"
import { abriDePlanche, fermeAuJour, OUVRAGES } from "@/lib/vitrine/ferme-demo"
import { CADRAGE_BANNIERE, cadragePlanche, interpolerCadrage, VUES, type Cadrage } from "./cadrages"

const ferme = fermeAuJour(194)
const batiments = ferme.objets.filter(o => o.type === "batiment")
const vues: [string, Cadrage][] = [
  ["Bannière de l'accueil", CADRAGE_BANNIERE],
  ...Object.values(VUES).flatMap((v): [string, Cadrage][] => "cadrage" in v ? [[v.titre, v.cadrage]] : []),
  ...ferme.planches.map((p): [string, Cadrage] => [p.nom, cadrer(p)]),
]
/** Comme la page : dans un tunnel, la caméra se tient du côté de l'allée centrale. */
function cadrer(p: (typeof ferme.planches)[number]) {
  const abri = OUVRAGES.find(o => o.id === abriDePlanche(p.id)?.objet)
  return cadragePlanche({ x: p.posX ?? 0, y: p.posY ?? 0, largeur: p.largeur ?? 1, longueur: p.longueur ?? 1 }, abri?.type === "tunnel" ? abri.axe : undefined)
}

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

  it("entre dans un ouvrage de la ferme pour chaque vue qui en nomme un", () => {
    const nommees = Object.values(VUES).flatMap(v => "ouvrage" in v ? [v.ouvrage] : [])
    expect(nommees).toEqual(["tunnel", "serre"])
    for (const type of nommees) expect(OUVRAGES.filter(o => o.type === type), type).toHaveLength(1)
  })

  it("montre une planche du tunnel depuis l'allée, dans le tunnel, sur tous les écrans", () => {
    const tunnel = ferme.objets.find(o => o.type === "tunnel")!, dedans = ferme.planches.filter(p => abriDePlanche(p.id)?.objet === tunnel.id)
    expect(dedans.length).toBeGreaterThan(2)
    for (const p of dedans) for (const aspect of [0.46, 1.6]) {
      const { x, z, recul, reculMax } = cadrer(p), f = reculEcranEtroit(aspect, reculMax), oeil = [x + recul[0] * f, recul[1] * f, z + recul[2] * f], milieu = (p.posX ?? 0) + (p.largeur ?? 1) / 2, axe = tunnel.posX + tunnel.largeur / 2
      expect(oeil[0], p.nom).toBeGreaterThan(tunnel.posX + 0.5)
      expect(oeil[0], p.nom).toBeLessThan(tunnel.posX + tunnel.largeur - 0.5)
      expect(oeil[1], p.nom).toBeLessThan(2.8)
      expect(oeil[2], p.nom).toBeLessThan(tunnel.posY + tunnel.longueur)
      // Plus près de l'axe que la planche qu'elle regarde.
      expect(Math.abs(oeil[0] - axe), p.nom).toBeLessThan(Math.abs(milieu - axe) + 0.01)
    }
  })

  it("un écran large garde le point de vue choisi, un écran étroit recule jusqu'à sa limite", () => {
    expect(reculEcranEtroit(1.6)).toBe(1)
    expect(reculEcranEtroit(0.46)).toBe(1.72)
    expect(reculEcranEtroit(0.46, 1.1)).toBe(1.1)
  })

  it("passe d'une vue à l'autre sans à-coup de recul", () => {
    const milieu = interpolerCadrage(VUES.ferme.cadrage, { ...VUES.champ.cadrage, reculMax: 1.1 }, 0.5)
    expect(milieu.reculMax).toBeCloseTo((1.72 + 1.1) / 2)
  })
})
