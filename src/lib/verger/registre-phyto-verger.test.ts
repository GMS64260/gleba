import { describe, expect, it } from "vitest"
import { champsManquantsOperation, classifierProduit, ammExigee } from "@/lib/tracabilite/registre-phyto"
import { methodeTraitementVerger, statsRegistreVerger, type LigneRegistreVerger } from "./registre-phyto-verger"

const operation = (natureProduit: string | null, produit: string | null, action: string | null = null) => {
  const { classification, source } = classifierProduit({ natureProduit, nom: produit })
  return methodeTraitementVerger({ classification, sourceClassification: source, natureProduit, produit, action })
}

// Fiche du 2026-12-27 : un nom de produit suffisait à dire « Chimique conventionnel ».
describe("méthode affichée au registre du verger", () => {
  it.each([
    ["biostimulant", "Extrait d’algues", { famille: "autre", libelleMethode: "Biostimulant" }],
    ["substance_base", "Prêle", { famille: "biologique", libelleMethode: "Substance de base / PNPP" }],
    ["amm", "Produit X", { famille: "autre", methode: null, libelleMethode: "Produit phytopharmaceutique avec AMM" }],
    [null, "Produit X", { famille: "autre", methode: null, libelleMethode: "Méthode non précisée" }],
    [null, "Bouillie bordelaise", { famille: "chimique", methode: "chimique_cuivre" }],
    ["biostimulant", "Cuivre foliaire", { famille: "autre", libelleMethode: "Biostimulant" }],
  ])("opération, nature %s, produit %s", (nature, produit, attendu) => {
    expect(operation(nature, produit)).toMatchObject(attendu)
  })
  it("la méthode saisie prime, valeurs historiques comprises", () => {
    expect(methodeTraitementVerger({ methode: "biologique", produit: "Bouillie bordelaise", action: null })).toMatchObject({ methode: "biologique_purin", famille: "biologique" })
  })
  it("un geste sans produit est mécanique, une simple description ne l'est pas", () => {
    expect(methodeTraitementVerger({ geste: "Taille sanitaire", produit: null, action: null }).famille).toBe("mecanique")
    expect(operation(null, null, "Traitement hivernal").libelleMethode).toBe("Méthode non précisée")
  })
  it("un nom qui évoque un purin ne contredit pas un produit déclaré avec AMM", () => {
    const { classification } = classifierProduit({ natureProduit: "amm", nom: "Lait de chaux" })
    expect(ammExigee(classification)).toBe(true)
  })
  it("un biostimulant déclaré n'attend ni AMM ni délai", () => {
    const manques = champsManquantsOperation({ produit: "Algues", quantite: 2, unite: "L", dar: null }, "Biostimulant")
    expect(manques).toEqual(["surfaceTraitee"])
  })
})

describe("compteurs du registre du verger", () => {
  const ligne = (famille: LigneRegistreVerger["famille"], ...cles: string[]) => ({ famille, manques: cles.map((cle) => ({ cle, libelle: cle })) }) as LigneRegistreVerger
  it("compte ce qui reste à compléter et met à part une date à venir", () => {
    expect(statsRegistreVerger([ligne("chimique"), ligne("chimique", "uniteDose"), ligne("autre", "dateFuture"), ligne("mecanique")])).toEqual({
      total: 3, aCompleter: 1, futurs: 1,
      familles: { chimique: { total: 2, aCompleter: 1 }, biologique: { total: 0, aCompleter: 0 }, mecanique: { total: 1, aCompleter: 0 }, autre: { total: 0, aCompleter: 0 } },
    })
  })
})
