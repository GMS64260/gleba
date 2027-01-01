import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import type { FertilisationHistory } from "@/lib/rotation"
import { FertilisationsPlanche, lienNoterFertilisation } from "./FertilisationsPlanche"

const texte = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ")
// Le navigateur reçoit les dates en texte : c'est ce texte que le composant doit lire.
const le = (iso: string) => `${iso}T10:00:00.000Z` as unknown as Date
const apport = (surcharge: Partial<FertilisationHistory>): FertilisationHistory => ({
  cle: "intervention:1", source: "intervention", id: 1, date: le("2026-03-10"),
  fertilisantId: "Compost maison", fertilisantNom: "Compost maison", quantite: 20, unite: "kg", kg: 20,
  n: 0.3, p2o5: 0.16, k2o: 0.24, nonCalcule: null,
  ...surcharge,
})
const rendre = (fertilisations: FertilisationHistory[], surfaceM2: number | null = 10, annee: number | "all" = "all") =>
  renderToStaticMarkup(createElement(FertilisationsPlanche, { fertilisations, surfaceM2, plancheId: "planche 1", annee }))

describe("Fertilisations d'une planche", () => {
  it("donne les kilos de chaque apport, le total de l'année et la dose au mètre carré", () => {
    const html = texte(rendre([
      apport({}),
      apport({ cle: "import:4", source: "import", id: 4, date: le("2026-02-01"), fertilisantNom: "Fumier de mouton", quantite: 100, kg: 100, n: 0.7, p2o5: 0.3, k2o: 0.8 }),
    ]))
    expect(html).toContain("Compost maison 20 kg 0,3 kg 0,16 kg 0,24 kg")
    expect(html).toContain("Fumier de mouton 100 kg 0,7 kg 0,3 kg 0,8 kg")
    // Total 2026 : 1 kg d'azote sur 10 m², soit 100 g/m².
    expect(html).toContain("2026 1 kg 100 g/m² 0,46 kg 46 g/m² 1,04 kg 104 g/m² 2")
  })

  it("garde l'apport non compté avec sa raison, et dit que le total est un minimum", () => {
    const html = texte(rendre([
      apport({}),
      apport({ cle: "intervention:2", id: 2, fertilisantId: null, fertilisantNom: "Compost du voisin", n: null, p2o5: null, k2o: null, nonCalcule: "sans_fertilisant" }),
    ]))
    expect(html).toContain("Compost du voisin 20 kg Non compté :")
    expect(html).toContain("2026 au moins 0,3 kg")
    expect(html).toContain("Un apport non compté ou une teneur inconnue ne valent pas zéro")
  })

  it("écrit en grammes ce qu'un petit apport contient, jamais « 0 kg »", () => {
    // 50 g d'un fumier à 0,68-0,4-0,63 sur 10 m².
    const html = texte(rendre([apport({ quantite: 50, unite: "g", kg: 0.05, n: 0.00034, p2o5: 0.0002, k2o: 0.000315 })]))
    expect(html).toContain("50 g < 1 g < 1 g < 1 g")
    expect(html).toContain("2026 < 1 g < 0,1 g/m²")
    expect(html).not.toMatch(/(^|[^0-9,])0 kg/)
  })

  it("n'écrit ni zéro ni dose quand rien n'a pu être compté ou que la surface manque", () => {
    const seul = texte(rendre([apport({ quantite: 2, unite: "m3", kg: null, n: null, p2o5: null, k2o: null, nonCalcule: "densite" })]))
    expect(seul).toContain("2026 non compté non compté non compté 1")
    expect(seul).toContain("2 m³ Non compté :")
    expect(texte(rendre([apport({})], null))).not.toContain("g/m²")
  })

  it("signale une teneur inconnue sur le seul élément concerné, et dit que son total est un minimum", () => {
    const html = texte(rendre([apport({ p2o5: null })]))
    expect(html).toContain("0,3 kg teneur inconnue 0,24 kg")
    expect(html).toContain("2026 0,3 kg 30 g/m² non compté 0,24 kg")
    expect(html).toContain("une teneur inconnue ne valent pas zéro")
  })

  it("ne propose pas de noter une fertilisation à qui consulte sans pouvoir écrire", () => {
    const enConsultation = renderToStaticMarkup(createElement(ContexteDroitEcriture.Provider, { value: false },
      createElement(FertilisationsPlanche, { fertilisations: [], surfaceM2: 10, plancheId: "p1", annee: "all" })))
    expect(enConsultation).not.toContain("Noter une fertilisation")
    expect(rendre([])).toContain("Noter une fertilisation")
  })

  it("explique ce qui s'affichera quand rien n'est noté, et mène au formulaire de la planche", () => {
    const html = rendre([], 10, 2026)
    expect(texte(html)).toContain("Aucun apport noté en 2026.")
    expect(html).not.toContain("<table")
    expect(html).toContain('href="/interventions?prefill=type%3Dfertilisation%26plancheId%3Dplanche%2B1"')
    expect(lienNoterFertilisation("p1")).toBe("/interventions?prefill=type%3Dfertilisation%26plancheId%3Dp1")
  })
})
