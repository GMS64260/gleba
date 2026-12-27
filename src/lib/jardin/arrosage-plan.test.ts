import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))

import { conseil, culture, JOUR, plan, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"
import { bilanArrosage, type CultureConseilPlan, type PlancheDuPlan } from "./arrosage-plan"
import { conduiteEau, mentionEau, nombreInconnues, phraseBilanEau, phraseEtatEau, precisionsEau } from "./phrases-eau"

const lire = (data: CultureConseilPlan[], planches: PlancheDuPlan[]) => bilanArrosage(conseil(data), planches, JOUR)

describe("niveau d'une planche", () => {
  it("suit l'urgence du conseil, du sol pourvu à l'urgence", () => {
    const cas = [[2, "bien"], [9, "bien"], [16, "surveiller"], [24, "arroser"], [40, "critique"]] as const
    for (const [depletion, niveau] of cas) {
      const c = culture("a1", reserve(depletion))
      expect(lire([c], [plan("a1", [c])]).planches.get("a1")).toMatchObject({ niveau, inconnu: null, deficitMm: depletion })
    }
  })

  it("annonce les litres et les cultures de la tournée, même si une autre culture est plus sèche", () => {
    // Le goutte-à-goutte décoché et la salade jamais cochée ne pilotent pas la ligne des Tâches.
    const tomate = culture("a1", reserve(24))
    const exclue = culture("a1", reserve(48), { aIrriguer: false, espece: { nom: "Courgette" } })
    const jamais = culture("a1", reserve(45), { aIrriguer: null, espece: { nom: "Salade" } })
    const source = conseil([exclue, jamais, tomate])
    const bilan = bilanArrosage(source, [plan("a1", [tomate, exclue, jamais])], JOUR)
    const eau = bilan.planches.get("a1")!
    const [ligne] = source.tournee.lignes
    expect(eau).toMatchObject({
      niveau: "arroser", dansLaTournee: true, nonCochee: false, cultureIds: ligne.cultureIds,
      litresParM2: ligne.litresParM2, litres: 200, especes: "Tomate", exclues: ["Courgette"], deficitMm: 24,
    })
    expect(mentionEau(eau)).toBe("200\u00a0L")
    expect(conduiteEau(eau)).toBe("Apporter 200\u00a0L")
    expect(phraseBilanEau(bilan)).toBe("1 planche à arroser\u00a0· 200\u00a0L")
  })

  it("montre une culture jamais cochée qui manque d'eau, sans l'ajouter aux tâches ni au total", () => {
    const c = culture("a1", reserve(40), { aIrriguer: null })
    const bilan = lire([c], [plan("a1", [c])])
    expect(bilan.planches.get("a1")).toMatchObject({ niveau: "critique", dansLaTournee: false, nonCochee: true, litres: 200 })
    expect(bilan).toMatchObject({ aArroser: [], totalLitres: 0, horsTournee: [{ cultureId: c.id, motif: "non_cochee" }] })
    expect(phraseBilanEau(bilan)).toBe("1 planche en manque d'eau, hors de vos tâches")
  })

  it("dit d'attendre quand la pluie annoncée évite l'arrosage", () => {
    const c = culture("a1", reserve(24, { doseMm: 0, litresParM2: 0, passages: 0 }), {
      urgence: "moyenne", meteo: { pluie48h: 0, pluie7j: 0, pluiePrevue48h: 14, pluiePrevue5j: 14, joursAvantPluie: 1 },
    })
    const eau = lire([c], [plan("a1", [c])]).planches.get("a1")!
    expect(eau).toMatchObject({ niveau: "surveiller", pluieAttendue: true, litres: null })
    expect(mentionEau(eau)).toBe("pluie prévue")
    expect(conduiteEau(eau)).toBe("Attendre la pluie annoncée")
  })

  it("ne confond pas la pluie attendue avec un type de planche à renseigner", () => {
    const c = culture("a1", reserve(24, { doseMm: 0, litresParM2: 0 }), { urgence: "moyenne" })
    c.planche!.type = null
    expect(lire([c], [plan("a1", [c])]).planches.get("a1")).toMatchObject({ typeInconnu: true, pluieAttendue: false })
  })

})

function sansDimensions(r: ReturnType<typeof reserve>, dimensions: object = { largeur: null, longueur: null }) {
  const c = culture("s1", r)
  Object.assign(c.planche!, dimensions)
  return c
}

describe("ce qu'on ne sait pas", () => {
  it.each([[3, "pourvue"], [16, "à surveiller"], [24, "à arroser"], [40, "urgente"]])(
    "sans dimensions, une planche au sol vidé de %i mm n'est pas dite %s", (depletion) => {
      const c = sansDimensions(reserve(depletion))
      const bilan = lire([c], [plan("s1", [c])])
      const eau = bilan.planches.get("s1")!
      expect(eau).toMatchObject({ niveau: null, inconnu: "sans-dimensions", aspect: null, fletris: {}, litres: null, raison: null, nonCochee: false, deficitMm: depletion })
      expect(bilan).toMatchObject({ aArroser: [], totalLitres: 0, comptes: { bien: 0, surveiller: 0, arroser: 0, critique: 0 } })
      expect(mentionEau(eau)).toBe("")
      expect(phraseEtatEau(eau)).toBe("Arrosage inconnu : dimensions manquantes")
      expect(phraseBilanEau(bilan)).toMatch(/^Arrosage inconnu : /)
    })

  it("une seule dimension ne suffit pas, une surface saisie suffit", () => {
    const largeurSeule = sansDimensions(reserve(24), { longueur: null })
    expect(lire([largeurSeule], [plan("s1", [largeurSeule])]).planches.get("s1")!.inconnu).toBe("sans-dimensions")
    const surface = sansDimensions(reserve(24), { largeur: null, longueur: null, surface: 8 })
    expect(lire([surface], [plan("s1", [surface])]).planches.get("s1")).toMatchObject({ niveau: "arroser", litres: 200 })
  })

  it("reste d'accord avec les Tâches : une planche due sans dimensions est comptée à part", () => {
    const connue = culture("a1", reserve(24)), sans = sansDimensions(reserve(40)), fraiche = culture("b1", reserve(3))
    const bilan = lire([connue, sans, fraiche], [plan("a1", [connue]), plan("s1", [sans]), plan("b1", [fraiche])])
    expect(bilan).toMatchObject({ totalLitres: 200, ailleurs: 0 })
    expect(bilan.sansVolume.map(eau => eau.plancheId)).toEqual(["s1"])
    expect(phraseBilanEau(bilan)).toBe("1 planche à arroser\u00a0· 200\u00a0L\u00a0· 1\u00a0inconnue")
    expect(precisionsEau(bilan.sansVolume[0]).at(-1)).toBe("Vos tâches du jour demandent 25\u00a0L par m².")
    // Seule due, elle interdit « Rien à arroser aujourd'hui ».
    expect(phraseBilanEau(lire([sans, fraiche], [plan("s1", [sans]), plan("b1", [fraiche])]))).toBe("Arrosage inconnu : 1 planche sans dimensions")
  })

  it("ne dit rien d'une planche sans culture : ni arrosée, ni à sec, ni à revoir", () => {
    const bilan = lire([], [plan("a1")])
    const eau = bilan.planches.get("a1")!
    expect(eau).toMatchObject({ niveau: null, aspect: null, litres: null })
    expect(phraseEtatEau(eau)).toBe("")
    expect(mentionEau(eau)).toBe("")
    expect(nombreInconnues(bilan)).toBe(0)
  })

  it.each(["meteo-indisponible", "sans-coordonnees"] as const)("sans météo (%s), ni niveau, ni aspect, ni volume", (cause) => {
    // Sans bilan, le conseil se replie sur « moyenne » : le plan ne doit pas la montrer « à surveiller ».
    const c = culture("a1", null, { sansMeteo: cause })
    const bilan = lire([c], [plan("a1", [c])])
    const eau = bilan.planches.get("a1")!
    expect(eau).toMatchObject({ niveau: null, inconnu: cause, aspect: null, litres: null, deficitMm: null, raison: null, joursSansEau: 9 })
    expect(bilan.comptes).toEqual({ bien: 0, surveiller: 0, arroser: 0, critique: 0 })
    expect(mentionEau(eau)).toBe("")
    expect(phraseBilanEau(bilan)).toMatch(/^Arrosage inconnu/)
  })

  it("sépare planche vide, culture non calculée et culture exclue par l'éleveur", () => {
    const exclue = culture("c1", reserve(48), { aIrriguer: false })
    const bilan = lire([exclue], [plan("a1"), plan("b1", [{ id: 900, espece: { nom: "Ail" } }]), plan("c1", [exclue])])
    expect(bilan.planches.get("a1")).toMatchObject({ niveau: null, inconnu: "sans-culture", cultureIds: [] })
    expect(bilan.planches.get("b1")).toMatchObject({ niveau: null, inconnu: "non-calcule", nonCalculees: ["Ail"], cultureIds: [900] })
    expect(bilan.planches.get("c1")).toMatchObject({ niveau: null, inconnu: "exclue", aspect: null, deficitMm: null, litres: null })
    expect(phraseEtatEau(bilan.planches.get("c1")!)).toBe("Hors arrosage")
  })

  it("ne prend pas un plant en pépinière pour une planche assez arrosée", () => {
    const c = culture("a1", reserve(0), { dateSemis: "2027-06-20T00:00:00.000Z", semisFait: true, datePlantation: "2027-08-01T00:00:00.000Z", plantationFaite: false })
    expect(lire([c], [plan("a1")]).planches.get("a1")).toMatchObject({ niveau: null, inconnu: "sans-culture" })
  })

  it("flétrit chaque culture selon sa propre réserve, jamais une culture exclue", () => {
    const salade = culture("a1", reserve(50)), tomate = culture("a1", reserve(16)), exclue = culture("a1", reserve(50), { aIrriguer: false })
    expect(lire([salade, tomate, exclue], [plan("a1", [salade, tomate, exclue])]).planches.get("a1")!.fletris)
      .toEqual({ [salade.id]: 1, [tomate.id]: 0 })
  })

  it("garde la surface d'une planche sans calcul, pour noter un arrosage", () => {
    const planche = { ...plan("a1", [{ id: 900, espece: { nom: "Ail" } }]), largeur: 0.8, longueur: 10 }
    expect(lire([], [planche]).planches.get("a1")).toMatchObject({ inconnu: "non-calcule", surfaceM2: 8, litres: null })
  })

  it("nomme la culture sans calcul à côté d'une culture calculée", () => {
    const c = culture("a1", reserve(24))
    const eau = lire([c], [plan("a1", [c, { id: 901, espece: { nom: "Thym" } }])]).planches.get("a1")!
    expect(eau).toMatchObject({ niveau: "arroser", nonCalculees: ["Thym"], especes: "Tomate" })
  })

  it("compte à part les planches sans calcul quand rien n'est à arroser", () => {
    const c = culture("a1", reserve(3))
    const bilan = lire([c], [plan("a1", [c]), plan("b1", [{ id: 902, espece: { nom: "Ail" } }]), plan("c1")])
    expect(phraseBilanEau(bilan)).toBe("Rien à arroser aujourd'hui\u00a0· 1\u00a0inconnue")
    expect(nombreInconnues(bilan)).toBe(1)
  })

  it("signale la météo d'une autre parcelle et l'absence de pluie sous abri", () => {
    const horsParcelle = culture("a1", reserve(24))
    horsParcelle.planche!.parcelleGeo = null
    const serre = culture("b1", reserve(24), { sousAbri: true })
    const bilan = lire([horsParcelle, serre], [plan("a1", [horsParcelle]), plan("b1", [serre])])
    expect(bilan.planches.get("a1")).toMatchObject({ meteoDeRepli: true, pluie: { recue7j: 1.2 } })
    expect(bilan.planches.get("b1")).toMatchObject({ meteoDeRepli: false, sousAbri: true, pluie: null })
  })
})

describe("total du plan", () => {
  it("additionne la tournée des planches affichées et compte celles d'ailleurs", () => {
    const a = culture("a1", reserve(24)), b = culture("b1", reserve(40)), c = culture("c1", reserve(24)), sansPlanche = culture(null, reserve(40))
    const bilan = lire([a, b, c, sansPlanche], [plan("a1", [a]), plan("b1", [b])])
    // Ordre des Tâches : la plus urgente d'abord.
    expect(bilan.aArroser.map(eau => eau.plancheId)).toEqual(["b1", "a1"])
    expect(bilan).toMatchObject({ totalLitres: 400, sansVolume: [], ailleurs: 2, comptes: { arroser: 1, critique: 1 } })
  })

  it("ne résume la pluie que si toutes les planches ont la même", () => {
    const a = culture("a1", reserve(24)), b = culture("b1", reserve(3))
    expect(lire([a, b], [plan("a1", [a]), plan("b1", [b])]).pluie).toMatchObject({ recue7j: 1.2 })
    b.meteo = { ...b.meteo!, pluie7j: 14 }
    expect(lire([a, b], [plan("a1", [a]), plan("b1", [b])]).pluie).toBeNull()
  })
})
