import { describe, expect, it } from "vitest"
import { apportDIntervention, apportImporte, INTRANT_SANS_NOM, totaliser, totauxParAnnee, uniteImportee, type FertilisantLu } from "./apports"

const fumierDeMouton: FertilisantLu = { id: "Fumier de mouton", nom: "Fumier de mouton", type: "Amendement", n: 1.3, p: 0.63, k: 1.3, densite: null, nDisponiblePct: null }
const compost: FertilisantLu = { id: "Compost de déchets verts mûr", nom: "Compost de déchets verts mûr", type: "Amendement", n: 1, p: 0.43, k: 0.75, densite: 0.6, nDisponiblePct: null }
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const saisie = (surcharge: Partial<Parameters<typeof apportDIntervention>[0]> = {}) => ({
  id: 12, date: jour("2026-03-10"), cultureId: null,
  intrantNom: "Fumier de mouton", intrantQuantite: 50, intrantUnite: "kg", fertilisant: fumierDeMouton,
  ...surcharge,
})

describe("fertilisation du journal", () => {
  it("compte N, P2O5 et K2O quand elle désigne un fertilisant du catalogue", () => {
    const apport = apportDIntervention(saisie(), "planche-a")
    expect(apport).toMatchObject({
      cle: "intervention:12", source: "intervention", plancheId: "planche-a", fertilisantId: "Fumier de mouton",
      libelle: "Fumier de mouton", quantite: 50, unite: "kg", kg: 50, nonCalcule: null,
    })
    expect(apport.n).toBeCloseTo(0.65, 10)
    expect(apport.p2o5).toBeCloseTo(0.315, 10)
    expect(apport.k2o).toBeCloseTo(0.65, 10)
  })

  it("garde le poids d'un intrant saisi librement, sans inventer ses éléments", () => {
    const apport = apportDIntervention(saisie({ intrantNom: "  Compost du voisin ", fertilisant: null }), "planche-a")
    expect(apport).toMatchObject({
      libelle: "Compost du voisin", fertilisantId: null, kg: 50, nonCalcule: "sans_fertilisant", n: null, p2o5: null, k2o: null,
    })
  })

  it("nomme un intrant resté sans nom", () => {
    expect(apportDIntervention(saisie({ intrantNom: " ", fertilisant: null }), null).libelle).toBe(INTRANT_SANS_NOM)
  })

  it("dit pourquoi un apport relié ne se compte pas", () => {
    expect(apportDIntervention(saisie({ intrantUnite: "unites" }), null)).toMatchObject({ kg: null, nonCalcule: "unite", n: null })
    expect(apportDIntervention(saisie({ intrantUnite: "m3" }), null)).toMatchObject({ kg: null, nonCalcule: "densite", n: null })
    expect(apportDIntervention(saisie({ intrantQuantite: null }), null)).toMatchObject({ kg: null, nonCalcule: "sans_quantite", n: null })
  })

  it("convertit un volume avec la densité du catalogue", () => {
    // Une demi-brouette de 100 L de compost à 0,6 kg/L : 30 kg.
    const apport = apportDIntervention(saisie({ intrantQuantite: 50, intrantUnite: "L", fertilisant: compost }), "planche-a")
    expect(apport.kg).toBeCloseTo(30, 10)
    expect(apport.n).toBeCloseTo(0.3, 10)
    expect(apport.nonCalcule).toBeNull()
  })

  it("garde la culture nommée par la saisie", () => {
    expect(apportDIntervention(saisie({ cultureId: 7 }), "planche-a").cultureId).toBe(7)
  })
})

describe("fertilisation importée", () => {
  it("se compte en kilos, sans culture", () => {
    const apport = apportImporte({ id: 7, date: jour("2025-10-02"), plancheId: "planche-b", quantite: 150, fertilisant: fumierDeMouton })
    expect(apport).toMatchObject({
      cle: "import:7", source: "import", plancheId: "planche-b", cultureId: null, unite: "kg", kg: 150, nonCalcule: null,
      libelle: "Fumier de mouton",
    })
    expect(apport.n).toBeCloseTo(1.95, 10)
  })

  it("se lit en litres pour un fertilisant liquide, et demande alors sa densité", () => {
    expect(uniteImportee("liquide")).toBe("L")
    expect(uniteImportee("Organique")).toBe("kg")
    const purin: FertilisantLu = { id: "Purin", nom: "Purin", type: "liquide", n: 0.2, p: 0.05, k: 0.3, densite: null, nDisponiblePct: null }
    expect(apportImporte({ id: 8, date: jour("2026-05-01"), plancheId: "p", quantite: 10, fertilisant: purin }))
      .toMatchObject({ unite: "L", kg: null, nonCalcule: "densite", n: null })
    expect(apportImporte({ id: 8, date: jour("2026-05-01"), plancheId: "p", quantite: 10, fertilisant: { ...purin, densite: 1 } }).kg).toBe(10)
  })
})

describe("total des apports", () => {
  it("additionne élément par élément", () => {
    const total = totaliser([{ n: 0.65, p2o5: 0.315, k2o: 0.65 }, { n: 0.35, p2o5: 0.185, k2o: 0.35 }])
    expect(total.n).toBeCloseTo(1, 10)
    expect(total.p2o5).toBeCloseTo(0.5, 10)
    expect(total.k2o).toBeCloseTo(1, 10)
    expect(total.partiels).toEqual([])
    expect(total.apports).toBe(2)
  })

  it("devient partiel pour l'élément qu'un apport ne permet pas de compter", () => {
    const total = totaliser([{ n: 0.65, p2o5: 0.315, k2o: 0.65 }, { n: null, p2o5: 0.2, k2o: 0.55 }])
    expect(total.n).toBeCloseTo(0.65, 10)
    expect(total.partiels).toEqual(["n"])
  })

  it("ne compte pas pour zéro un intrant hors catalogue", () => {
    const total = totaliser([{ n: null, p2o5: null, k2o: null }])
    expect(total).toEqual({ n: 0, p2o5: 0, k2o: 0, partiels: ["n", "p2o5", "k2o"], apports: 1 })
  })

  it("vaut zéro, sans réserve, quand rien n'a été apporté", () => {
    expect(totaliser([])).toEqual({ n: 0, p2o5: 0, k2o: 0, partiels: [], apports: 0 })
  })
})

describe("totaux par année civile", () => {
  it("range chaque apport dans l'année de sa date, la plus récente d'abord", () => {
    const totaux = totauxParAnnee([
      { date: jour("2025-10-02"), n: 1.95, p2o5: 0.9, k2o: 1.95 },
      { date: jour("2026-03-10"), n: 0.65, p2o5: 0.3, k2o: 0.65 },
      { date: jour("2026-12-31"), n: 0.35, p2o5: 0.2, k2o: 0.35 },
      // Reçue du client : une date voyage en chaîne dans le JSON.
      { date: "2027-01-01T00:00:00.000Z", n: 0.1, p2o5: 0.1, k2o: 0.1 },
    ])
    expect(totaux.map((t) => t.annee)).toEqual([2027, 2026, 2025])
    expect(totaux[1].total.n).toBeCloseTo(1, 10)
    expect(totaux[1].total.apports).toBe(2)
  })

  it("écarte une date illisible au lieu de la ranger au hasard", () => {
    expect(totauxParAnnee([{ date: "pas une date", n: 1, p2o5: 1, k2o: 1 }])).toEqual([])
  })
})
