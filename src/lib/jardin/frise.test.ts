import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { decalerJoursCivils, ecartJoursCivils } from "@/lib/dates/jours-civils"
import { jourLocalISO } from "@/lib/jour-civil"
import {
  decalageAnnees, decalageMois, decalageRang, decalageSemaines, delaiDit, joursDansLAnnee,
  moisDeLAnnee, saisonDuJour, semaineISO, tranchesSaisons, type Hemisphere,
} from "./frise"

const midi = (jour: string) => new Date(`${jour}T12:00:00`)
let ancre = midi("2026-12-25")
const depuis = (jour: string) => ecartJoursCivils(ancre, midi(jour))
const jourDu = (decalage: number | null) => decalage === null ? null : jourLocalISO(decalerJoursCivils(ancre, decalage))
/** Jours du calendrier, comptés en UTC : sans fuseau ni changement d'heure. */
const calendrier = (debut: string, nombre: number, pas = 1) => Array.from({ length: nombre }, (_, i) =>
  new Date(Date.parse(`${debut}T00:00:00Z`) + i * pas * 86_400_000).toISOString().slice(0, 10))

// À Santiago, l'heure change à minuit : le 6 septembre 2026 commence à 1 h.
describe.each([
  ["Europe/Paris", -60, -120],
  ["UTC", 0, 0],
  ["America/Santiago", 180, 240],
  ["Pacific/Noumea", -660, -660],
])("lecture de l'année, fuseau %s", (fuseau, janvier, juillet) => {
  const avant = process.env.TZ
  beforeAll(() => {
    process.env.TZ = fuseau
    ancre = midi("2026-12-25")
  })
  afterAll(() => {
    if (avant === undefined) delete process.env.TZ
    else process.env.TZ = avant
    ancre = midi("2026-12-25")
  })

  it("se joue bien dans ce fuseau", () => {
    expect([new Date(2026, 0, 1), new Date(2026, 6, 1)].map(d => d.getTimezoneOffset())).toEqual([janvier, juillet])
  })

  it.each([2026, 2028])("avance de sept jours civils par étape, de janvier %i à janvier suivant", annee => {
    let decalage: number | null = depuis(`${annee}-01-01`)
    const lus = [jourDu(decalage)]
    while (lus.length < 54) lus.push(jourDu(decalage = decalageSemaines(ancre, decalage!, 1)))
    expect(lus).toEqual(calendrier(`${annee}-01-01`, 54, 7))
    while (lus.length > 1) {
      lus.pop()
      expect(jourDu(decalage = decalageSemaines(ancre, decalage!, -1))).toBe(lus.at(-1))
    }
  })

  it.each([2026, 2028])("rend chaque jour de %i une fois et une seule sous le curseur", annee => {
    const jours = Array.from({ length: joursDansLAnnee(annee) }, (_, rang) => jourDu(decalageRang(ancre, annee, rang)))
    expect(jours).toEqual(calendrier(`${annee}-01-01`, annee === 2028 ? 366 : 365))
  })

  it("mène au 15 de chaque mois, sous son bouton", () => {
    for (const { index, debut, jours } of moisDeLAnnee(2028)) {
      const decalage = decalageMois(ancre, 2028, index)
      expect(jourDu(decalage)).toBe(`2028-${String(index + 1).padStart(2, "0")}-15`)
      expect(decalage - depuis("2028-01-01")).toBe(debut + 14)
      expect(jours).toBeGreaterThan(14)
    }
  })
})

describe("limites du plan, du 1er janvier 2000 au 31 décembre 2200", () => {
  it.each([
    ["2000-01-08", -1, "2000-01-01"], ["2000-01-07", -1, null],
    ["2200-12-24", 1, "2200-12-31"], ["2200-12-25", 1, null],
  ])("semaines : du %s, %i donne %s", (depart, semaines, arrivee) => {
    expect(jourDu(decalageSemaines(ancre, depuis(depart), semaines))).toBe(arrivee)
  })
  it.each([
    ["2001-01-01", -1, "2000-01-01"], ["2000-12-31", -1, null], ["2000-02-29", -1, null],
    ["2199-12-31", 1, "2200-12-31"], ["2200-01-01", 1, null],
  ])("années : du %s, %i donne %s", (depart, annees, arrivee) => {
    expect(jourDu(decalageAnnees(ancre, depuis(depart), annees))).toBe(arrivee)
  })
})

describe("année précédente et année suivante", () => {
  it("mènent le 29 février au 1er mars, puis n'en bougent plus", () => {
    let decalage = depuis("2028-02-29")
    expect(jourDu(decalageAnnees(ancre, decalage, 4))).toBe("2032-02-29")
    expect(jourDu(decalageAnnees(ancre, decalage, -1))).toBe("2027-03-01")
    for (const attendu of ["2029-03-01", "2028-03-01", "2029-03-01", "2028-03-01"]) {
      decalage = decalageAnnees(ancre, decalage, attendu.startsWith("2029") ? 1 : -1)!
      expect(jourDu(decalage)).toBe(attendu)
    }
  })

  it("ramènent tout autre jour de l'année à lui-même", () => {
    for (const jour of calendrier("2028-01-01", 366).filter(j => j !== "2028-02-29")) {
      const suivante = decalageAnnees(ancre, depuis(jour), 1)!
      expect(jourDu(suivante)).toBe(jour.replace("2028", "2029"))
      expect(jourDu(decalageAnnees(ancre, suivante, -1))).toBe(jour)
    }
  })
})

describe("saisons, mois et semaines", () => {
  it("découpe l'année ordinaire du nord, l'hiver des deux côtés", () => {
    expect(tranchesSaisons(2026)).toEqual([
      { saison: "hiver", debut: 0, fin: 58 }, { saison: "printemps", debut: 59, fin: 150 },
      { saison: "ete", debut: 151, fin: 242 }, { saison: "automne", debut: 243, fin: 333 },
      { saison: "hiver", debut: 334, fin: 364 },
    ])
  })

  it.each<[number, Hemisphere]>([[2026, "nord"], [2028, "nord"], [2100, "nord"], [2026, "sud"], [2028, "sud"]])(
    "couvre %i au %s sans trou ni recouvrement, chaque jour dans sa saison", (annee, hemisphere) => {
      const parRang = tranchesSaisons(annee, hemisphere).flatMap(t => Array.from({ length: t.fin - t.debut + 1 }, () => t.saison))
      expect(parRang).toEqual(calendrier(`${annee}-01-01`, joursDansLAnnee(annee)).map(jour => saisonDuJour(midi(jour), hemisphere)))
      expect(tranchesSaisons(annee, hemisphere)).toHaveLength(5)
    })

  it("inverse les saisons au sud", () => {
    expect(["2026-01-15", "2026-04-15", "2026-07-15", "2026-10-15", "2026-12-01"].map(j => saisonDuJour(midi(j), "sud")))
      .toEqual(["ete", "automne", "hiver", "printemps", "ete"])
  })

  it("compte les jours des mois, février compris", () => {
    const mois = moisDeLAnnee(2028)
    expect(mois.map(m => m.jours)).toEqual([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
    expect(mois[1]).toEqual({ index: 1, nom: "Février", court: "Févr.", debut: 31, jours: 29 })
    expect([2000, 2026, 2028, 2100, 2200].map(joursDansLAnnee)).toEqual([366, 365, 366, 365, 365])
  })

  it.each([
    ["2026-12-31", 2026, 53], ["2027-01-01", 2026, 53], ["2027-01-03", 2026, 53], ["2027-01-04", 2027, 1],
    ["2024-12-30", 2025, 1], ["2026-03-29", 2026, 13], ["2026-03-30", 2026, 14],
  ])("place le %s en %i, semaine %i", (jour, annee, semaine) => {
    expect(semaineISO(midi(jour))).toEqual({ annee, semaine })
  })
})

it.each([
  [0, "aujourd'hui"], [1, "demain"], [-1, "hier"], [2, "dans 2 jours"], [12, "dans 12 jours"], [-20, "il y a 20 jours"],
  [21, "dans 3 semaines"], [-24, "il y a 3 semaines"], [59, "dans 8 semaines"], [60, "dans 2 mois"], [-182, "il y a 6 mois"],
  [350, "dans 11 mois"], [365, "dans 1 an"], [-366, "il y a 1 an"], [548, "dans 18 mois"], [730, "dans 2 ans"], [63_557, "dans 174 ans"],
])("dit le délai de %i jours : %s", (jours, texte) => {
  expect(delaiDit(jours)).toBe(texte)
})
