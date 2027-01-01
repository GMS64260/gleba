import { describe, expect, it } from "vitest"
import {
  besoinKg, bilanDePlanche, campagneDeLaCulture, campagneDeLApport, culturesDeLaCampagne, cumulerBilans, etatDuSol, lireBilan,
  type ApportDeCampagne, type BilanElement, type CultureDuBilan,
} from "./bilan"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const TOMATE = { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2026, especeNom: "Tomate", surfaceM2: 100, reperes: TOMATE, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const apport = (extra: Partial<ApportDeCampagne> = {}): ApportDeCampagne => ({ plancheId: "p1", annee: 2026, n: 0.8, p2o5: 0.4, k2o: 0.9, ...extra })
const ligne = (extra: Partial<BilanElement> = {}): BilanElement => ({ besoin: 1, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport: 1, apportsComptes: 1, apportPartiel: false, ecart: 0, ...extra })

describe("besoin d'une culture", () => {
  it("vaut le repère de l'espèce rapporté à la surface occupée", () => {
    // 110 kg/ha sur 100 m² : 1,1 kg d'azote.
    expect(besoinKg(culture(), "n")).toBeCloseTo(1.1, 10)
    expect(besoinKg(culture(), "p2o5")).toBeCloseTo(0.3, 10)
    expect(besoinKg(culture({ surfaceM2: 12.5 }), "k2o")).toBeCloseTo(0.2, 10)
  })

  it("reste inconnu sans repère ou sans surface, jamais nul", () => {
    expect(besoinKg(culture({ reperes: null }), "n")).toBeNull()
    expect(besoinKg(culture({ reperes: { ...TOMATE, k2o: null } }), "k2o")).toBeNull()
    expect(besoinKg(culture({ surfaceM2: null }), "n")).toBeNull()
    expect(besoinKg(culture({ surfaceM2: 0 }), "n")).toBeNull()
  })

  it("ne compte pas d'azote pour une légumineuse, mais bien son phosphore et sa potasse", () => {
    const haricot = culture({ fixeAzote: true, reperes: { n: 30, p2o5: 60, k2o: 200, rendementRef: 1.5 } })
    expect(besoinKg(haricot, "n")).toBe(0)
    expect(besoinKg(haricot, "p2o5")).toBeCloseTo(0.6, 10)
    // Même sans repère du tout, son besoin d'azote est connu : zéro.
    expect(besoinKg(culture({ fixeAzote: true, reperes: null }), "n")).toBe(0)
  })

  it("un engrais vert au repère nul demande zéro, ce qui n'est pas « inconnu »", () => {
    expect(besoinKg(culture({ reperes: { n: 0, p2o5: 0, k2o: 0, rendementRef: null } }), "k2o")).toBe(0)
  })
})

describe("campagne d'une culture", () => {
  it("est son année, sinon l'année de sa mise en place", () => {
    expect(campagneDeLaCulture(culture())).toBe(2026)
    expect(campagneDeLaCulture(culture({ annee: null }))).toBe(2026)
    expect(campagneDeLaCulture(culture({ annee: null, datePlantation: null, dateSemis: jour("2025-10-02") }))).toBe(2025)
    expect(campagneDeLaCulture(culture({ annee: null, datePlantation: null, dateSemis: null }))).toBeNull()
  })

  it("retient les cultures de l'année, les vivaces encore en place, et écarte les lignes « non significatives »", () => {
    const fraisier = culture({ id: 2, annee: 2023, especeId: "fraisier", especeNom: "Fraisier", datePlantation: jour("2023-04-01"), dateRecolte: jour("2023-06-01"), finRecolte: null, espece: { vivace: true } })
    // Arrachée à l'automne 2024 : elle a compté jusque-là, plus après.
    const arrache = culture({ id: 3, annee: 2023, especeId: "rhubarbe", datePlantation: jour("2023-04-01"), espece: { vivace: true }, terminee: "x", closeLe: jour("2024-10-01") })
    const ancienne = culture({ id: 4, annee: 2025 })
    const ecartee = culture({ id: 5, terminee: "NS" })
    const future = culture({ id: 6, annee: 2027, especeId: "asperge", espece: { vivace: true }, datePlantation: jour("2027-03-01") })
    expect(culturesDeLaCampagne([culture(), fraisier, arrache, ancienne, ecartee, future], 2026).map((c) => c.id)).toEqual([1, 2])
    // Clore une vivace ne réécrit pas les années où elle était là.
    expect(culturesDeLaCampagne([fraisier, arrache], 2024).map((c) => c.id)).toEqual([2, 3])
    expect(culturesDeLaCampagne([arrache], 2025)).toEqual([])
  })
})

describe("campagne d'un apport", () => {
  const tomate = culture()
  const ail = culture({ id: 2, annee: 2027, especeNom: "Ail", datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-20"), finRecolte: jour("2027-07-05") })
  const epandu = (iso: string, cultureId: number | null = null) => ({ date: jour(iso), cultureId })

  it("revient aux cultures en place ce jour-là", () => {
    expect(campagneDeLApport(epandu("2026-06-01"), [tomate, ail])).toBe(2026)
    // L'ail planté à l'automne est déjà en terre : l'apport de décembre sert la campagne suivante.
    expect(campagneDeLApport(epandu("2026-12-05"), [tomate, ail])).toBe(2027)
    expect(campagneDeLApport(epandu("2027-03-01"), [tomate, ail])).toBe(2027)
  })

  it("sinon à la culture suivante : la fumure de fond d'avant plantation", () => {
    expect(campagneDeLApport(epandu("2026-03-15"), [tomate, ail])).toBe(2026)
    // Entre la tomate et l'ail : l'apport d'octobre prépare l'ail.
    expect(campagneDeLApport(epandu("2026-10-10"), [tomate, ail])).toBe(2027)
    // Fumier d'automne pour la culture du printemps suivant.
    expect(campagneDeLApport(epandu("2025-11-10"), [tomate])).toBe(2026)
  })

  it("sinon à son année civile : rien après, ou une culture trop lointaine", () => {
    expect(campagneDeLApport(epandu("2027-09-01"), [tomate, ail])).toBe(2027)
    expect(campagneDeLApport(epandu("2024-02-01"), [tomate])).toBe(2024)
    expect(campagneDeLApport(epandu("2026-04-01"), [])).toBe(2026)
  })

  it("suit la culture nommée par la saisie, même hors de ses dates", () => {
    expect(campagneDeLApport(epandu("2026-12-05", 1), [tomate, ail])).toBe(2026)
    expect(campagneDeLApport(epandu("2026-06-01", 2), [tomate, ail])).toBe(2027)
    // Culture inconnue de la planche : on retombe sur les cultures en place.
    expect(campagneDeLApport(epandu("2026-06-01", 99), [tomate, ail])).toBe(2026)
  })

  it("donne à une vivace en place sa fumure de l'année, jamais celle d'avant sa plantation", () => {
    const fraisier = culture({ id: 3, annee: 2023, datePlantation: jour("2023-04-01"), dateRecolte: null, finRecolte: null, espece: { vivace: true } })
    expect(campagneDeLApport(epandu("2026-03-01"), [fraisier])).toBe(2026)
    expect(campagneDeLApport(epandu("2026-03-01", 3), [fraisier])).toBe(2026)
    const asperge = culture({ id: 4, annee: 2027, datePlantation: jour("2027-03-20"), dateRecolte: null, finRecolte: null, espece: { vivace: true } })
    expect(campagneDeLApport(epandu("2026-11-15"), [asperge])).toBe(2027)
  })

  it("ne laisse pas une annuelle sans date de fin capter les apports des années suivantes", () => {
    const sansFin = culture({ dateRecolte: null, finRecolte: null })
    expect(campagneDeLApport(epandu("2026-08-01"), [sansFin])).toBe(2026)
    expect(campagneDeLApport(epandu("2028-08-01"), [sansFin])).toBe(2028)
  })

  it("compte en jours civils : un apport du jour de plantation, enregistré la veille au soir en temps universel, est bien du jour", () => {
    // Minuit à Paris le 10 mai : 22 h la veille en temps universel.
    const plantee = culture({ datePlantation: new Date("2026-05-09T22:00:00.000Z") })
    expect(campagneDeLApport({ date: new Date("2026-05-09T22:00:00.000Z"), cultureId: null }, [plantee])).toBe(2026)
  })
})

describe("bilan d'une planche", () => {
  it("dit le besoin, l'apport et l'écart : « besoin 1,1 kg, apport 0,8 kg, il manque 0,3 kg »", () => {
    const bilan = bilanDePlanche("p1", 2026, [culture()], [apport()])
    expect(bilan.elements.n).toMatchObject({ besoinPartiel: false, besoinInconnu: false, apportPartiel: false })
    expect(bilan.elements.n.besoin).toBeCloseTo(1.1, 10)
    expect(bilan.elements.n.apport).toBeCloseTo(0.8, 10)
    expect(bilan.elements.n.ecart).toBeCloseTo(-0.3, 10)
    expect(lireBilan(bilan.elements.n)).toEqual({ etat: "manque", incertain: false })
    expect(bilan.cultures).toEqual([{ id: 1, especeNom: "Tomate", surfaceM2: 100, rendementRef: 5, fixeAzote: false, partDeLAnnee: 1, besoin: { n: expect.closeTo(1.1, 10), p2o5: expect.closeTo(0.3, 10), k2o: expect.closeTo(1.6, 10) } }])
    expect(bilan.apports).toBe(1)
  })

  it("additionne les cultures de la campagne et ne prend que les apports de la planche et de l'année", () => {
    const radis = culture({ id: 2, especeNom: "Radis", surfaceM2: 50, reperes: { n: 40, p2o5: 10, k2o: 40, rendementRef: 1.5 } })
    const bilan = bilanDePlanche("p1", 2026, [culture(), radis, culture({ id: 3, annee: 2025 })], [
      apport(), apport({ n: 0.5 }), apport({ annee: 2025, n: 9 }), apport({ plancheId: "p2", n: 9 }),
    ])
    expect(bilan.elements.n.besoin).toBeCloseTo(1.1 + 0.2, 10)
    expect(bilan.elements.n.apport).toBeCloseTo(1.3, 10)
    expect(lireBilan(bilan.elements.n)).toEqual({ etat: "couvert", incertain: false })
    expect(bilan.apports).toBe(2)
  })

  it("marque le besoin partiel quand une culture n'a pas de repère, et l'apport partiel quand un apport n'est pas compté", () => {
    const inconnue = culture({ id: 2, especeNom: "Crosne", reperes: null })
    const bilan = bilanDePlanche("p1", 2026, [culture(), inconnue], [apport(), apport({ n: null, p2o5: null, k2o: null })])
    expect(bilan.elements.n).toMatchObject({ besoinPartiel: true, besoinInconnu: false, apportPartiel: true })
    expect(lireBilan(bilan.elements.n)).toEqual({ etat: "manque", incertain: true })
  })

  it("ne calcule aucun écart sans aucun repère : inconnu, pas « tout va bien »", () => {
    const bilan = bilanDePlanche("p1", 2026, [culture({ reperes: null })], [apport()])
    expect(bilan.elements.k2o).toMatchObject({ besoin: 0, besoinInconnu: true, besoinPartiel: false, ecart: null })
    expect(lireBilan(bilan.elements.k2o)).toEqual({ etat: "inconnu", incertain: false })
    // Planche sans culture cette année : rien à comparer non plus, mais ce n'est pas un besoin « inconnu ».
    expect(bilanDePlanche("p1", 2024, [culture()], [apport({ annee: 2024 })]).elements.n).toMatchObject({ sansCulture: true, besoinInconnu: false, besoin: 0, ecart: null, apport: 0.8 })
  })

  it("lit un excédent, et laisse dix pour cent de tolérance autour du besoin", () => {
    expect(lireBilan(ligne({ besoin: 1, apport: 1.6, ecart: 0.6 })).etat).toBe("excedent")
    expect(lireBilan(ligne({ besoin: 1, apport: 0.92, ecart: -0.08 })).etat).toBe("couvert")
    expect(lireBilan(ligne({ besoin: 1, apport: 1.09, ecart: 0.09 })).etat).toBe("couvert")
    expect(lireBilan(ligne({ besoin: 1, apport: 0.85, ecart: -0.15 })).etat).toBe("manque")
    // Besoin nul (légumineuse, engrais vert) : un apport est un excédent, son absence est « couvert ».
    expect(lireBilan(ligne({ besoin: 0, apport: 0, ecart: 0 })).etat).toBe("couvert")
    expect(lireBilan(ligne({ besoin: 0, apport: 0.5, ecart: 0.5 })).etat).toBe("excedent")
  })
})

describe("cumul de plusieurs campagnes", () => {
  it("additionne besoins et apports, et reste partiel dès qu'une campagne l'est", () => {
    const b2024 = bilanDePlanche("p1", 2024, [culture({ annee: 2024 })], [apport({ annee: 2024, k2o: 1 })])
    const b2025 = bilanDePlanche("p1", 2025, [culture({ annee: 2025 })], [apport({ annee: 2025, k2o: null })])
    const b2026 = bilanDePlanche("p1", 2026, [culture()], [apport({ k2o: 2 })])
    const cumul = cumulerBilans([b2024, b2025, b2026])
    expect(cumul.k2o.besoin).toBeCloseTo(4.8, 10)
    expect(cumul.k2o.apport).toBeCloseTo(3, 10)
    expect(cumul.k2o).toMatchObject({ besoinPartiel: false, apportPartiel: true })
    expect(etatDuSol(cumul.k2o, 0)).toBeNull()
    expect(etatDuSol(cumulerBilans([b2024, b2026]).k2o, 0)).toBe("normal")
  })

  it("une campagne sans repère rend le cumul partiel, sans effacer les autres", () => {
    const connue = bilanDePlanche("p1", 2026, [culture()], [])
    const inconnue = bilanDePlanche("p1", 2025, [culture({ annee: 2025, reperes: null })], [])
    expect(cumulerBilans([connue, inconnue]).n).toMatchObject({ besoinInconnu: false, besoinPartiel: true })
    expect(cumulerBilans([inconnue]).n).toMatchObject({ besoinInconnu: true, ecart: null })
  })

  it("une campagne sans culture compte pour zéro : elle ne rend pas le cumul partiel", () => {
    const cultivee = bilanDePlanche("p1", 2026, [culture()], [apport({ k2o: 2 })])
    const nue = bilanDePlanche("p1", 2025, [culture()], [apport({ annee: 2025, k2o: 1 })])
    const cumul = cumulerBilans([nue, cultivee])
    expect(cumul.k2o).toMatchObject({ besoinPartiel: false, besoinInconnu: false, sansCulture: false })
    expect(cumul.k2o.besoin).toBeCloseTo(1.6, 10)
    expect(cumul.k2o.apport).toBeCloseTo(3, 10)
    expect(etatDuSol(cumul.k2o, 0)).toBe("enriched")
    // Aucune culture sur toute la période : pas d'état du sol à en tirer.
    expect(cumulerBilans([nue]).k2o).toMatchObject({ sansCulture: true, ecart: null })
    expect(etatDuSol(cumulerBilans([nue]).k2o, 0)).toBeNull()
  })
})

describe("état du sol lu sur le bilan", () => {
  it("s'appauvrit sous la moitié des besoins, s'enrichit au-delà d'une fois et demie", () => {
    expect(etatDuSol(ligne({ besoin: 2, apport: 0.9 }), 0)).toBe("depleted")
    expect(etatDuSol(ligne({ besoin: 2, apport: 1 }), 0)).toBe("normal")
    expect(etatDuSol(ligne({ besoin: 2, apport: 3 }), 0)).toBe("normal")
    expect(etatDuSol(ligne({ besoin: 2, apport: 3.1 }), 0)).toBe("enriched")
  })

  it("ne dit rien quand le cumul n'est pas sûr : l'ancienne estimation reste", () => {
    expect(etatDuSol(ligne({ besoinPartiel: true }), 0)).toBeNull()
    expect(etatDuSol(ligne({ apportPartiel: true }), 0)).toBeNull()
    expect(etatDuSol(ligne({ besoinInconnu: true, ecart: null }), 0)).toBeNull()
    expect(etatDuSol(ligne({ besoin: 0, apport: 1 }), 0)).toBeNull()
  })
})
