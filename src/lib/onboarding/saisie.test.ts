import { describe, expect, it } from "vitest"

import { dejaEnregistres, preparerProduction, refusCommune, type SaisieProduction } from "./saisie"

const saisie = (partiel: Partial<SaisieProduction> = {}): SaisieProduction => ({
  modulesActifs: { maraichage: true, verger: true, elevage: true },
  plancheNom: "",
  plancheLongueur: "",
  plancheLargeur: "",
  plancheSol: "Limoneux",
  arbreEspece: "",
  arbreNom: "",
  cheptel: {},
  ...partiel,
})

describe("refusCommune", () => {
  it("refuse une commune tapée mais pas choisie dans la liste", () => {
    expect(refusCommune("Périgueux", null)).toContain("Choisissez votre commune")
  })
  it("laisse passer une commune choisie ou un champ vide", () => {
    expect(refusCommune("Périgueux", { nom: "Périgueux" })).toBeNull()
    expect(refusCommune("  ", null)).toBeNull()
  })
})

describe("preparerProduction", () => {
  it("envoie ce qui est complet, virgule comprise", () => {
    expect(preparerProduction(saisie({
      plancheNom: " Planche 1 ", plancheLongueur: "10", plancheLargeur: "1,2",
      arbreEspece: "Pommier", cheptel: { poule_pondeuse: "12" },
    }))).toEqual({
      corps: {
        etape: "production",
        planche: { nom: "Planche 1", longueur: 10, largeur: 1.2, typeSol: "Limoneux" },
        arbre: { espece: "Pommier", nom: null },
        cheptel: [{ especeAnimaleId: "poule_pondeuse", effectif: 12 }],
      },
    })
  })

  it("ne demande rien quand rien n'est saisi", () => {
    expect(preparerProduction(saisie())).toEqual({ corps: { etape: "production", planche: null, arbre: null, cheptel: [] } })
  })

  it.each([
    ["des animaux cochés sans effectif", { cheptel: { poule_pondeuse: "" } }, "Poules pondeuses"],
    ["des dimensions sans nom de planche", { plancheLongueur: "10", plancheLargeur: "1.2" }, "nom à votre planche"],
    ["un nom d'arbre sans espèce", { arbreNom: "Pommier du fond" }, "espèce de votre arbre"],
    ["une planche plus longue que ce que la fiche accepte", { plancheNom: "Serre", plancheLongueur: "150" }, "100 m"],
    ["une largeur nulle", { plancheNom: "Serre", plancheLargeur: "0" }, "largeur"],
  ])("signale %s", (_titre, partiel, attendu) => {
    const resultat = preparerProduction(saisie(partiel))
    expect("erreur" in resultat && resultat.erreur).toContain(attendu)
  })

  it("ignore les saisies d'un module désactivé", () => {
    const resultat = preparerProduction(saisie({
      modulesActifs: { maraichage: false, verger: false, elevage: false },
      plancheLongueur: "10", arbreNom: "Pommier du fond", cheptel: { poule_pondeuse: "" },
    }))
    expect(resultat).toEqual({ corps: { etape: "production", planche: null, arbre: null, cheptel: null } })
  })
})

describe("dejaEnregistres", () => {
  it("nomme ce que le serveur n'a pas repris", () => {
    const resultat = preparerProduction(saisie({ plancheNom: "Planche 1", arbreEspece: "Pommier", cheptel: { brebis: "8" } }))
    if (!("corps" in resultat)) throw new Error("saisie valide attendue")
    expect(dejaEnregistres(resultat.corps, { planche: null, arbre: { id: 1 }, lots: [] })).toEqual(["planche", "cheptel"])
    expect(dejaEnregistres(resultat.corps, { planche: {}, arbre: {}, lots: [{}] })).toEqual([])
  })
})
