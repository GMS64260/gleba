import { describe, expect, it } from "vitest"
import { lotDeSortieParDefaut, sortieHorsDateAConfirmer, datesLotOeufs, refusModificationCollecteEntamee, statutLotOeufs, stockRestantLotOeufs } from "./stock-oeufs"

describe("stock d'œufs", () => {
  it("calcule la limite de vente à J+21 et la DCR à J+28", () => {
    const dates = datesLotOeufs(new Date("2026-07-01T00:00:00Z"))
    expect(dates.limiteVente.toISOString().slice(0, 10)).toBe("2026-07-22")
    expect(dates.dcr.toISOString().slice(0, 10)).toBe("2026-07-29")
  })

  it("distingue commercialisable, à consommer et périmé", () => {
    const ponte = new Date("2026-07-01T00:00:00Z")
    expect(statutLotOeufs(ponte, new Date("2026-07-20T00:00:00Z"))).toBe("commercialisable")
    expect(statutLotOeufs(ponte, new Date("2026-07-25T00:00:00Z"))).toBe("a_consumer")
    expect(statutLotOeufs(ponte, new Date("2026-07-30T00:00:00Z"))).toBe("perime")
  })

  it("soustrait casses, sales et sorties typées sans stock négatif", () => {
    expect(stockRestantLotOeufs({
      quantite: 30,
      casses: 2,
      sales: 1,
      sorties: [{ quantite: 10 }, { quantite: 3 }],
    })).toBe(14)
    expect(stockRestantLotOeufs({ quantite: 3, sorties: [{ quantite: 9 }] })).toBe(0)
  })
})

describe("refusModificationCollecteEntamee", () => {
  const collecte = { quantite: 300, casses: 0, sales: 0, date: new Date("2026-11-05T00:00:00Z"), lotId: 71, animalId: null }
  const sorties = [{ quantite: 24, date: new Date("2026-11-06T10:00:00Z") }]

  it("laisse tout corriger tant qu'aucun œuf n'est sorti", () => {
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, quantite: 1, lotId: 3 }, [])).toBeNull()
  })

  it("admet la faute de frappe corrigée (300 → 30) et les champs sans effet sur le stock", () => {
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, quantite: 30 }, sorties)).toBeNull()
    expect(refusModificationCollecteEntamee(collecte, { ...collecte }, sorties)).toBeNull()
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, date: new Date("2026-11-04T00:00:00Z") }, sorties)).toBeNull()
  })

  // Fiche du 2026-12-31 : la collecte du 21 décembre ramenée au 1er laissait six œufs vendus le 23, après leur limite.
  it("refuse une ponte ramenée en arrière quand une vente tombe après la limite de vente ; don et vente rendue ne bloquent pas", () => {
    const du21 = { ...collecte, quantite: 13, date: new Date("2026-12-21T00:00:00Z") }
    const au1er = { ...du21, date: new Date("2026-12-01T00:00:00Z") }
    const vente = { quantite: 6, date: new Date("2026-12-23T00:00:00Z"), type: "vente" }
    const refus = refusModificationCollecteEntamee(du21, au1er, [vente])
    expect(refus).toContain("vendus le 23/12/2026")
    expect(refus).toContain("jusqu'au 22/12/2026")
    // Le 3 décembre, la vente du 23 reste dans les 21 jours.
    expect(refusModificationCollecteEntamee(du21, { ...du21, date: new Date("2026-12-03T00:00:00Z") }, [vente])).toBeNull()
    // Un don n'a pas de limite de vente ; une vente rendue en entier non plus.
    expect(refusModificationCollecteEntamee(du21, au1er, [{ ...vente, type: "don" }])).toBeNull()
    expect(refusModificationCollecteEntamee(du21, au1er, [vente, { quantite: -6, date: new Date("2026-12-24T00:00:00Z"), type: "retour" }])).toBeNull()
    // Le retour entier d'une autre vente, restée dans la limite, ne couvre pas celle qui en sort.
    // (Six rendus pour six hors limite : sans cette règle, le retour couvrait la vente hors limite et la date passait.)
    const enRegle = { quantite: 6, date: new Date("2026-12-10T00:00:00Z"), type: "vente" }
    expect(refusModificationCollecteEntamee({ ...du21, quantite: 20 }, { ...au1er, quantite: 20 }, [enRegle, vente, { quantite: -6, date: new Date("2026-12-24T00:00:00Z"), type: "retour_commercial" }])).toContain("vendus le 23/12/2026")
    // Et au-delà des ventes en règle, le retour compte bien : douze rendus, dont six pour la vente en règle, couvrent les six hors limite.
    expect(refusModificationCollecteEntamee({ ...du21, quantite: 20 }, { ...au1er, quantite: 20 }, [enRegle, vente, { quantite: -12, date: new Date("2026-12-24T00:00:00Z"), type: "retour_commercial" }])).toBeNull()
    // Rendue en partie seulement : il reste des œufs vendus hors limite.
    expect(refusModificationCollecteEntamee(du21, au1er, [vente, { quantite: -2, date: new Date("2026-12-24T00:00:00Z"), type: "retour" }])).toContain("vendus le 23/12/2026")
  })

  it("refuse une quantité nette sous le total sorti, un jour après la première sortie, un autre lot", () => {
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, quantite: 20 }, sorties)).toContain("24 œufs")
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, quantite: 30, casses: 10 }, sorties)).toContain("sous 24")
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, date: new Date("2026-11-07T00:00:00Z") }, sorties)).toContain("première sortie")
    expect(refusModificationCollecteEntamee(collecte, { ...collecte, lotId: 72 }, sorties)).toContain("lot")
  })
})

// Fiche du 2026-12-31 : la fenêtre de sortie proposait d'office, en autoconsommation, la ponte « DCR dépassée ».
describe("sortie de stock d'œufs : lot proposé et confirmation", () => {
  const lots = [{ id: 1, statut: "perime" }, { id: 2, statut: "bloque_lot" }, { id: 3, statut: "a_consumer" }, { id: 4, statut: "commercialisable" }]
  it("propose le premier lot encore consommable, jamais une ponte hors date ni un lot bloqué", () => {
    expect(lotDeSortieParDefaut(lots)?.id).toBe(3)
    expect(lotDeSortieParDefaut(lots.slice(0, 2))).toBeNull()
    expect(lotDeSortieParDefaut([])).toBeNull()
  })
  it("demande une confirmation pour consommer ou donner des œufs hors date, pas pour les détruire", () => {
    expect(["autoconsommation", "don", "casse", "destruction", "ajustement"].map((type) => sortieHorsDateAConfirmer(lots[0], type))).toEqual([true, true, false, false, false])
    expect(sortieHorsDateAConfirmer(lots[2], "autoconsommation")).toBe(false)
    expect(sortieHorsDateAConfirmer(undefined, "don")).toBe(false)
  })
  // Contre-relecture du 2027-01-01 : ponte du 12 novembre (DCR au 10 décembre), mangée le 5 décembre et notée le 1er janvier.
  it("juge « hors date » au jour de la sortie saisie, pas au jour de la saisie", () => {
    const ponte = { statut: "perime", datePonte: "2026-11-12T00:00:00.000Z" }
    expect(sortieHorsDateAConfirmer(ponte, "autoconsommation", "2026-12-05", "2027-01-01")).toBe(false)
    expect(sortieHorsDateAConfirmer(ponte, "autoconsommation", "2026-12-09", "2027-01-01")).toBe(false)
    // Le jour même de la date limite (10 décembre) n'est pas hors date.
    expect(sortieHorsDateAConfirmer(ponte, "autoconsommation", "2026-12-10", "2027-01-01")).toBe(false)
    expect(sortieHorsDateAConfirmer(ponte, "don", "2026-12-11", "2027-01-01")).toBe(true)
    // Datée d'aujourd'hui, la sortie suit le statut affiché.
    expect(sortieHorsDateAConfirmer(ponte, "autoconsommation", "2027-01-01", "2027-01-01")).toBe(true)
    expect(sortieHorsDateAConfirmer({ ...ponte, statut: "a_consumer" }, "autoconsommation", "2027-01-01", "2027-01-01")).toBe(false)
  })
})

