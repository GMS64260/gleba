/** Mesures du verger relues par le serveur : mêmes bornes que l'écran, virgule acceptée. */
import { describe, expect, it } from "vitest"
import { lireMesures, MESURES_ARBRE, MESURES_OBSERVATION, MESURES_OPERATION } from "./mesures"

describe("lireMesures", () => {
  it("lit la virgule et le point ; absent, vidé et zéro restent trois choses différentes", () => {
    const lues = lireMesures({ hauteur: "7,5", envergure: 2.5, prixAchat: "", age: null, circonferenceCm: 0 }, MESURES_ARBRE)
    expect(lues).toMatchObject({ hauteur: 7.5, envergure: 2.5, prixAchat: null, age: null, circonferenceCm: 0 })
    expect(lues.rendementMoyen).toBeUndefined()
  })

  it.each([
    [{ hauteur: -1.5 }, MESURES_ARBRE, "Hauteur"],
    [{ anneeProduction: 2150 }, MESURES_ARBRE, "Première année de production"],
    [{ age: "2,5" }, MESURES_ARBRE, "Âge à la plantation"],
    [{ quantite: -2 }, MESURES_OPERATION, "Quantité de produit"],
    [{ hygrometriePct: 140 }, MESURES_OPERATION, "Hygrométrie"],
    [{ pctOrganesTouches: 101 }, MESURES_OBSERVATION, "Part d’organes touchés"],
    [{ hauteur: "douze" }, MESURES_ARBRE, "Hauteur"],
    [{ hauteur: true }, MESURES_ARBRE, "Hauteur"],
  ])("refuse %o en nommant le champ", (corps, regles, libelle) => {
    expect(() => lireMesures(corps, regles as typeof MESURES_ARBRE)).toThrow(libelle)
  })

  it("une température sous zéro se saisit", () => {
    expect(lireMesures({ temperatureC: "-4,5" }, MESURES_OPERATION).temperatureC).toBe(-4.5)
  })

  it("une ancienne valeur hors bornes ne bloque pas la correction du reste de la fiche", () => {
    expect(lireMesures({ hauteur: -1.5, envergure: 3 }, MESURES_ARBRE, { hauteur: -1.5 })).toMatchObject({ hauteur: -1.5, envergure: 3 })
    expect(() => lireMesures({ hauteur: -2 }, MESURES_ARBRE, { hauteur: -1.5 })).toThrow("Hauteur")
  })
})
