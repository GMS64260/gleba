import { describe, expect, it } from "vitest"
import type { EauPlanche } from "./arrosage-plan"
import { conduiteEau, phraseDernierArrosage, phraseEtatEau, phrasePluie, phrasePluieAnnoncee, precisionsEau } from "./phrases-eau"

const eau = (champs: Partial<EauPlanche>): EauPlanche => ({
  plancheId: "a1", nom: "A1", niveau: "arroser", inconnu: null, cultureIds: [1], especes: "Tomate", raison: null,
  nonCalculees: [], exclues: [], dansLaTournee: true, nonCochee: false, litresParM2: 28.1, surfaceM2: 8, litres: 225,
  passages: 1, deficitMm: 22.5, joursSansEau: 4, joursAvantArrosage: 0, pluie: null, sousAbri: false, typeInconnu: false,
  pluieAttendue: false, meteoDeRepli: false, aspect: null, fletris: {}, ...champs,
})
const pluie = (annoncee48h: number, annoncee5j: number) => ({ recue7j: 0, annoncee48h, annoncee5j, prochaineDansJours: null })

describe("mots du manque d'eau", () => {
  it("dit le volume, la dose et les passages d'une planche à arroser", () => {
    expect(conduiteEau(eau({}))).toBe("Apporter 225\u00a0L")
    expect(precisionsEau(eau({}))).toEqual(["Soit 28,1\u00a0L par m²."])
    expect(precisionsEau(eau({ passages: 2 }))).toEqual(["Soit 28,1\u00a0L par m², en 2 passages espacés de quelques heures."])
    expect(phraseEtatEau(eau({ niveau: "critique" }))).toBe("Arrosage urgent, 225\u00a0L")
  })

  it("donne l'échéance quand rien ne presse", () => {
    expect(conduiteEau(eau({ niveau: "bien", litres: null }))).toBe("Rien à apporter aujourd'hui")
    expect(precisionsEau(eau({ niveau: "bien", litres: null, joursAvantArrosage: 5 })))
      .toEqual(["À arroser dans environ 5 jours, d'après les prévisions."])
    expect(precisionsEau(eau({ niveau: "surveiller", litres: 90, joursAvantArrosage: 1 })))
      .toEqual(["À arroser dans environ 1 jour, d'après les prévisions.", "Pour refaire le plein dès maintenant : 90\u00a0L."])
  })

  it("date le dernier arrosage", () => {
    expect([null, 0, 1, 9].map(phraseDernierArrosage)).toEqual(["Aucun noté", "Aujourd'hui", "Hier", "Il y a 9 jours"])
  })

  it("annonce la pluie sans répéter le même cumul", () => {
    expect(phrasePluieAnnoncee(pluie(0, 0.4))).toBe("Rien de notable d'ici 5\u00a0jours")
    expect(phrasePluieAnnoncee(pluie(12.4, 12.4))).toBe("12,4\u00a0mm d'ici 48\u00a0h")
    expect(phrasePluieAnnoncee(pluie(2, 18))).toBe("2\u00a0mm d'ici 48\u00a0h, 18\u00a0mm d'ici 5\u00a0jours")
    expect(phrasePluieAnnoncee(pluie(0, 9))).toBe("9\u00a0mm d'ici 5\u00a0jours")
    expect(phrasePluie(pluie(0, 0))).toBe("Pluie : 0\u00a0mm en 7\u00a0jours. Rien de notable d'ici 5\u00a0jours.")
    expect(phrasePluie(pluie(14, 14))).toBe("Pluie : 0\u00a0mm en 7\u00a0jours. Annoncée : 14\u00a0mm d'ici 48\u00a0h.")
  })
})
