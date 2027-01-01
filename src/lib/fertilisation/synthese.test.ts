import { describe, expect, it } from "vitest"
import { apportDIntervention, type FertilisantLu } from "./apports"
import { syntheseParPlanche } from "./synthese"

const compost: FertilisantLu = { id: "Compost maison", nom: "Compost maison", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null, nDisponiblePct: null }
const planches = [
  { id: "p10", nom: "B10", surfaceM2: 20 },
  { id: "p2", nom: "B2", surfaceM2: null },
]
let numero = 0
const apport = (plancheId: string | null, surcharge: { quantite?: number | null; fertilisant?: FertilisantLu | null } = {}) =>
  apportDIntervention({
    id: ++numero, date: new Date("2026-03-10T00:00:00.000Z"), cultureId: null, intrantNom: "Compost maison",
    intrantQuantite: surcharge.quantite === undefined ? 100 : surcharge.quantite, intrantUnite: "kg",
    fertilisant: surcharge.fertilisant === undefined ? compost : surcharge.fertilisant,
  }, plancheId)

describe("apports regroupés par planche", () => {
  it("additionne les apports d'une planche et range les planches par nom, « B2 » avant « B10 »", () => {
    const { planches: lignes, total } = syntheseParPlanche([apport("p10"), apport("p2"), apport("p10")], planches)
    expect(lignes.map((l) => l.plancheNom)).toEqual(["B2", "B10"])
    expect(lignes[1]).toMatchObject({ plancheId: "p10", surfaceM2: 20, nonComptes: 0 })
    expect(lignes[1].total).toMatchObject({ apports: 2, partiels: [] })
    expect(lignes[1].total.n).toBeCloseTo(3, 10)
    expect(total.apports).toBe(3)
    expect(total.n).toBeCloseTo(4.5, 10)
  })

  it("garde sur une ligne à part, en dernier, les apports sans planche ou d'une planche disparue", () => {
    const { planches: lignes } = syntheseParPlanche([apport(null), apport("supprimee"), apport("p2")], planches)
    expect(lignes.map((l) => l.plancheId)).toEqual(["p2", null])
    expect(lignes[1]).toMatchObject({ plancheNom: null, surfaceM2: null })
    expect(lignes[1].total.apports).toBe(2)
  })

  it("compte les apports non convertis sans les prendre pour zéro", () => {
    const { planches: lignes, total, nonComptes } = syntheseParPlanche(
      [apport("p2"), apport("p2", { fertilisant: null }), apport("p2", { quantite: null })], planches)
    expect(nonComptes).toBe(2)
    expect(lignes[0].nonComptes).toBe(2)
    expect(total.partiels).toEqual(["n", "p2o5", "k2o"])
    expect(total.n).toBeCloseTo(1.5, 10)
  })

  it("compte à part les apports dont le produit n'a pas toutes ses teneurs", () => {
    const cendres: FertilisantLu = { id: "Cendres", nom: "Cendres", type: "Amendement", n: null, p: 2, k: 5.5, densite: null, nDisponiblePct: null }
    const { planches: lignes, total, nonComptes, teneursInconnues } = syntheseParPlanche(
      [apport("p2"), apport("p2", { fertilisant: cendres }), apport("p10", { fertilisant: null })], planches)
    expect({ nonComptes, teneursInconnues }).toEqual({ nonComptes: 1, teneursInconnues: 1 })
    expect(lignes.map((l) => [l.plancheNom, l.nonComptes, l.teneursInconnues])).toEqual([["B2", 0, 1], ["B10", 1, 0]])
    // L'azote des cendres est inconnu : celui de la planche est un minimum, pas son phosphore.
    expect(lignes[0].total.partiels).toEqual(["n"])
    expect(total.partiels).toEqual(["n", "p2o5", "k2o"])
  })

  it("ne rend aucune ligne sans apport", () => {
    expect(syntheseParPlanche([], planches)).toMatchObject({ planches: [], nonComptes: 0, total: { apports: 0, n: 0 } })
  })
})
