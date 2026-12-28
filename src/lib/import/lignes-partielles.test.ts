/* eslint-disable no-restricted-syntax -- noms de modèles Prisma, sans accent par construction */
import { Prisma } from "@prisma/client"
import { describe, expect, it } from "vitest"
import { champsDuFichier, dejaIdentique, dejaPresentes, liensDuModele, lieuDesigne } from "./lignes-partielles"
import { aucunEcart, compter, contenuDuFichier, pointsASavoir, refusFichierPartiel } from "./listes-partielles"

const sans = (ligne: Record<string, unknown>, champ: string) => Object.fromEntries(Object.entries(ligne).filter(([nom]) => nom !== champ))

/** FB-9HDSM6, FB-RFW8YY : ce qu'un export partiel emporte revient, et une seule fois. */

describe("champsDuFichier : les colonnes suivent le schéma", () => {
  it("toute colonne du modèle est relue ou vérifiée à part : aucune ne se perd en silence", () => {
    for (const modele of ["Planche", "Culture", "Recolte", "Fertilisation", "ObjetJardin", "Arbre"] as const) {
      const colonnes = Prisma.dmmf.datamodel.models.find((m) => m.name === modele)!.fields.filter((f) => f.kind === "scalar")
      const exemple: Record<string, unknown> = { String: "texte", Int: 3, Float: 1.5, Boolean: false, DateTime: "2026-03-10T00:00:00.000Z" }
      const ligne = Object.fromEntries(colonnes.map((f) => [f.name, exemple[f.type]]))
      const { champs, illisibles } = champsDuFichier(modele, ligne)
      expect(illisibles, modele).toEqual([])
      const attendues = colonnes.map((f) => f.name).filter((nom) => !["id", "userId", "updatedAt", "version"].includes(nom) && !liensDuModele(modele).includes(nom))
      expect(Object.keys(champs).sort(), modele).toEqual(attendues.sort())
    }
  })

  it("les liens à vérifier sont tous connus : un lien ajouté au schéma doit être traité par la route", () => {
    expect(Object.fromEntries((["Planche", "Culture", "Recolte", "Fertilisation", "ObjetJardin", "Arbre"] as const).map((m) => [m, liensDuModele(m).filter((l) => l !== "userId").sort()]))).toEqual({
      Planche: ["parcelleGeoId", "rotationId"],
      Culture: ["especeId", "itpId", "plancheId", "varieteId"],
      Recolte: ["clientId", "consommationId", "cultureId", "especeId", "factureId", "recolteOrigineId"],
      Fertilisation: ["fertilisantId", "plancheId"],
      ObjetJardin: ["parcelleGeoId"],
      Arbre: ["especeId", "ligneCampagneId", "lotOrigineId", "materielOrigineId", "parcelleGeoId", "porteGreffeId", "zoneId"],
    })
  })

  it("garde « non » et zéro, omet l'absent, écarte l'illisible en le comptant", () => {
    const { champs, illisibles } = champsDuFichier("Arbre", {
      productif: false, prixAchat: 0, hauteur: null, envergure: null, datePlantation: "pas une date", age: 2.5, couleur: 12, notes: "ok",
    })
    // `envergure` est obligatoire en base : vide dans le fichier, elle prend le défaut.
    expect(champs).toEqual({ productif: false, prixAchat: 0, hauteur: null, notes: "ok" })
    expect(illisibles.sort()).toEqual(["age", "couleur", "datePlantation"])
  })
})

describe("dejaPresentes : une ligne du fichier déjà dans le compte n'est pas recréée", () => {
  const creee = new Date("2026-03-10T08:00:00.123Z")
  const arbre = (surcharge: Record<string, unknown> = {}) => ({ nom: "Pommier", type: "fruitier", espece: "Pommier", posX: 4, posY: 2, gpsLat: 47.1, productif: false, createdAt: creee, ...surcharge })

  it("reconnue par sa date de création, même corrigée depuis", () => {
    expect(dejaPresentes("Arbre", [{ id: 7, ...arbre({ hauteur: 3.2 }) }], [arbre()])).toEqual(new Map([[0, 7]]))
  })

  it("deux arbres homonymes et identiques restent deux arbres, et leur second import n'en ajoute aucun", () => {
    expect(dejaPresentes("Arbre", [], [arbre(), arbre()]).size).toBe(0)
    expect(dejaPresentes("Arbre", [{ id: 1, ...arbre() }], [arbre(), arbre()])).toEqual(new Map([[0, 1]]))
    expect(dejaPresentes("Arbre", [{ id: 1, ...arbre() }, { id: 2, ...arbre() }], [arbre(), arbre()]).size).toBe(2)
  })

  it("plusieurs lignes d'un même geste corrigées depuis : chacune retrouve la sienne par son nom", () => {
    const compte = [{ id: 1, ...arbre({ nom: "P1", hauteur: 2 }) }, { id: 2, ...arbre({ nom: "P2", hauteur: 3 }) }]
    expect(dejaPresentes("Arbre", compte, [arbre({ nom: "P2" }), arbre({ nom: "P1" })])).toEqual(new Map([[0, 2], [1, 1]]))
  })

  it("fichier d'avant la date de création : reconnue par ce que l'ancien import écrivait", () => {
    const ancien = sans(arbre(), "createdAt")
    // Importé par l'ancienne version : ni GPS, ni « non productif », créé le jour de l'import.
    const compte = [{ id: 9, ...arbre({ gpsLat: null, productif: true, createdAt: new Date("2026-11-02T10:00:00Z") }) }]
    expect(dejaPresentes("Arbre", compte, [ancien])).toEqual(new Map([[0, 9]]))
    expect(dejaPresentes("Arbre", compte, [{ ...ancien, posX: 9 }]).size).toBe(0)
  })

  it("part vendue et reste du même lot : le prix, que l'import n'écrit pas, ne les sépare pas", () => {
    const lot = { especeId: "laitue", cultureId: 1, date: creee, unite: "kg", createdAt: creee }
    const compte = [{ id: 1, ...lot, quantite: 5, statut: "vendu", prixKg: 4, prixTotal: 20 }, { id: 2, ...lot, quantite: 5, statut: "vendu", prixKg: 3, prixTotal: 15 }, { id: 3, ...lot, quantite: 5, statut: "en_stock" }]
    const fichier = compte.map((ligne) => ({ ...sans(ligne, "id"), prixKg: null, prixTotal: null }))
    expect([...dejaPresentes("Recolte", compte, fichier).values()].sort()).toEqual([1, 2, 3])
  })
})

describe("lot vendu ou perdu en partie depuis l'export", () => {
  const saisie = new Date("2026-06-20T07:12:00.456Z")
  const lot = (quantite: number, plus: Record<string, unknown> = {}) => ({ especeId: "carotte", cultureId: 4, date: new Date("2026-06-20T00:00:00Z"), unite: "kg", createdAt: saisie, statut: "en_stock", quantite, ...plus })
  const vendu = { id: 1, ...lot(4, { statut: "vendu" }) }
  const reste = { id: 2, ...lot(6), recolteOrigineId: 1 }

  it("le lot entier du fichier est déjà là, en deux lignes", () => {
    expect(dejaPresentes("Recolte", [reste, vendu], [lot(10)])).toEqual(new Map([[0, 1]]))
  })

  it("dans l'autre sens aussi : fichier d'après la vente, compte d'avant", () => {
    expect(dejaPresentes("Recolte", [{ id: 1, ...lot(10) }], [lot(4, { statut: "vendu" }), lot(6)])).toEqual(new Map([[0, 1], [1, 1]]))
  })

  it("fichier sans date de création : même espèce, même culture, même jour, même total", () => {
    const ancien = sans(lot(10), "createdAt")
    expect(dejaPresentes("Recolte", [vendu, reste], [ancien]).size).toBe(1)
    expect(dejaPresentes("Recolte", [vendu, reste], [{ ...ancien, quantite: 9 }]).size).toBe(0)
  })

  it("une récolte du même geste effacée depuis revient : le total n'y est plus", () => {
    const compte = [{ id: 1, ...lot(3) }]
    expect(dejaPresentes("Recolte", compte, [lot(3), lot(5)])).toEqual(new Map([[0, 1]]))
  })

  it("un autre lot du même jour, saisi à un autre moment, ne compte pas", () => {
    const autre = { id: 3, ...lot(10, { createdAt: new Date("2026-06-20T18:00:00Z") }) }
    expect(dejaPresentes("Recolte", [autre], [lot(4, { statut: "vendu" }), lot(6)]).size).toBe(0)
  })
})

describe("lieuDesigne et dejaIdentique", () => {
  it("un numéro ne vaut que dans son installation : la zone doit aussi porter le même nom", () => {
    const zones = [{ id: 3, nom: "Haut" }, { id: 4, nom: "Bas" }]
    expect(lieuDesigne(zones, 3, "Haut")).toBe(3)
    expect(lieuDesigne(zones, 3, "Bas")).toBe(4)
    expect(lieuDesigne(zones, 3, undefined)).toBeNull()
    expect(lieuDesigne([...zones, { id: 5, nom: "Bas" }], 9, "Bas")).toBeNull()
    expect(lieuDesigne([{ id: "p1", nom: "Pré" }], "p1", undefined)).toBe("p1")
  })

  it("compare les dates par leur instant, l'absent comme le vide", () => {
    const date = new Date("2026-01-01T00:00:00Z")
    expect(dejaIdentique({ a: date, b: null, c: 1 }, { a: new Date(date), b: undefined, c: 1 })).toBe(true)
    expect(dejaIdentique({ a: date }, { a: null })).toBe(false)
  })
})

describe("ce que l'écran dit du fichier", () => {
  it("nomme chaque liste, arbres du verger et positions GPS compris (FB-IYNLL0)", () => {
    expect(contenuDuFichier({
      planches: [{}, {}], cultures: [], arbres: [{ gpsLat: 1, gpsLng: 2 }, { gpsLat: 1 }, {}], objetsJardin: [{}],
    })).toEqual(["2 planches", "1 objet du plan", "3 arbres du verger, dont 1 avec position GPS"])
  })

  it("compte au singulier et au pluriel", () => {
    expect(compter(0, ["arbre", "arbres"])).toBe("0 arbre")
    expect(compter(2, ["arbre", "arbres"])).toBe("2 arbres")
  })

  it("ne dit que ce qui s'est produit", () => {
    expect(pointsASavoir(aucunEcart())).toEqual([])
    expect(pointsASavoir({ ...aucunEcart(), vendues: 1, sansParcelle: 2 })).toEqual([
      "1 récolte vendue revient hors du stock, sans son prix : la vente est dans la comptabilité, que ce fichier ne contient pas.",
      "2 lignes reviennent sans parcelle : aucune parcelle de ce compte ne porte ce nom. Rattachez-les depuis le plan.",
    ])
  })

  it("reconnaît un export partiel, même d'une seule liste", () => {
    expect(refusFichierPartiel({ arbres: [] })).toBeNull()
    expect(refusFichierPartiel({ varietes: [] }, ["varietes"])).toBeNull()
    expect(refusFichierPartiel({ varietes: [] })).not.toBeNull()
  })
})
