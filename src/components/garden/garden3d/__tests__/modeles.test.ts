import { describe, expect, it } from "vitest"
import { diametreCulture, estJeune, indexer, modeleArbre, modeleCulture, modeleHaie, nommerArbre, periodeVariete3D, stadesVoisins, stadesVoisinsArbre, varietes3D } from "../modeles"
import { saisonArbre } from "../saisons"
import type { Arbre3D, Culture3D } from "../types"

const fichier = (i: number) => i.toString(16).padStart(24, "0") + ".glb"
const url = (i: number) => "/dl/plan-3d/modeles/" + fichier(i)
const stade = (i: number, taille = 1): [string, number, number] => [fichier(i), taille, 1]
const tomate = { espece: "Tomate", groupe: "legume", base: null, variete: null }
const pommier = { espece: "Pommier", groupe: "arbre_fruitier", base: null, variete: null }
const catalogue = indexer({
  E1: { ...tomate, stades: {
    levee: stade(1), jeune: stade(2), vegetatif: stade(3), floraison: stade(4), "fruit-vert": stade(5), adulte: stade(6),
  } },
  V1: { ...tomate, base: "E1", variete: "Cocktail", stades: { adulte: stade(7) } },
  V2: { ...tomate, base: "E2", variete: "Mauvaise association", stades: { adulte: stade(8) } },
  E2: { ...pommier, stades: {
    repos: stade(10, 3), jeunes_feuilles: stade(11, 3.5), maturite: stade(12, 4), formation: stade(13, 4),
  } },
  V3: { ...pommier, base: "E2", variete: "Gala", recolte: [35, 4], stades: { maturite: stade(14, 4) } },
  F1: { ...pommier, espece: "Pin maritime", groupe: "foret", stades: { repos: stade(15), maturite: stade(16) } },
  B1: { ...pommier, espece: "Pin maritime", groupe: "bocage", stades: { repos: stade(17), maturite: stade(18) } },
})
const culture: Culture3D = {
  id: 1, varieteId: "Cocktail", croissance: 1, itp: null, nbRangs: null, espacement: null,
  espece: { id: "Tomate", nom: "Plant", couleur: null, etalement: null, famille: null },
}
const arbre: Arbre3D = {
  id: 1, type: "fruitier", nom: "Arbre", especeId: "Pommier", variete: "Gala",
  posX: 0, posY: 0, envergure: 4, couleur: null,
}

describe("catalogue de modèles 3D", () => {
  it("affiche les stades de l’espèce puis le fruit propre à la variété", () => {
    expect(modeleCulture(catalogue, culture, 0)).toBeUndefined()
    expect([0.06, 0.2, 0.3, 0.5, 0.7, 1].map(t => modeleCulture(catalogue, culture, t)?.url))
      .toEqual([1, 2, 3, 4, 5, 7].map(url))
  })

  it("distingue le plant adulte du stade de récolte fourni par le cultivar", () => {
    const ail = { ...tomate, espece: "Ail" }
    const catalogueAil = indexer({
      E: { ...ail, stades: { adulte: stade(20), maturite: stade(21) } },
      V: { ...ail, base: "E", variete: "Clédor", stades: { maturite: stade(22) } },
    })
    const plant = { ...culture, espece: { ...culture.espece, id: "Ail" }, varieteId: "Clédor" }
    expect(modeleCulture(catalogueAil, plant, 0.88)?.url).toBe(url(20))
    expect(modeleCulture(catalogueAil, plant, 1)?.url).toBe(url(22))
    expect(modeleCulture(catalogueAil, { ...plant, varieteId: null }, 1)?.url).toBe(url(21))
  })

  it("isole les variétés par espèce et garde un jardin sans catalogue", () => {
    expect(varietes3D(catalogue, "Tomate")).toEqual(["Cocktail"])
    expect(modeleCulture(catalogue, { ...culture, varieteId: "Gala" })?.url).toBe(url(6))
    expect(modeleCulture(undefined, culture)).toBeUndefined()
    expect(modeleArbre(undefined, arbre, 5, "Pommier")).toBeUndefined()
  })

  it("refuse les chemins libres, les URL distantes et les échelles invalides", () => {
    const invalide = indexer({ E: { ...tomate, stades: {
      jeune: ["../essai.glb", 1, 1], vegetatif: ["https://example.org/" + fichier(3), 1, 1], adulte: stade(7, 0),
    } } })
    for (const t of [0.2, 0.3, 1]) expect(modeleCulture(invalide, culture, t)).toBeUndefined()
  })

  it("garde une échelle commune au tronc d’hiver et aux branches en fruits", () => {
    expect(modeleArbre(catalogue, arbre, 0, "Pommier")).toEqual({ url: url(10), diametre: 3, hauteur: 1, reference: 4 })
    expect(modeleArbre(catalogue, arbre, 5, "Pommier")?.url).toBe(url(14))
    expect(modeleArbre(catalogue, arbre, 5, "")?.url).toBe(url(11))
    expect(modeleArbre(catalogue, { ...arbre, productif: false }, 4, "Pommier")?.url).toBe(url(11))
  })

  it("distingue bocage et forêt même avec une essence en texte libre", () => {
    const pin = { ...arbre, especeId: null, espece: " pin maritime " }
    expect(modeleArbre(catalogue, { ...pin, type: "forestier" }, 0, "")?.url).toBe(url(15))
    expect(modeleArbre(catalogue, { ...pin, type: "haie" }, 0, "")?.url).toBe(url(17))
  })

  it("suit la variété du verger et les récoltes à cheval sur le Nouvel An", () => {
    const periodeRecolteVariete = periodeVariete3D(catalogue, "Pommier", "Gala")
    expect(periodeVariete3D(catalogue, "Tomate", "Gala")).toBeUndefined()
    expect(saisonArbre(35, { ...arbre, periodeRecolteVariete }).saison).toBe(5)
    expect(saisonArbre(39, { ...arbre, periodeRecolteVariete }).espece).toBe("")
    const oranger = { ...arbre, especeId: "Oranger", periodeRecolteVariete: { semaineRecolte: 48, dureeRecolte: 8 } }
    expect([48, 52, 1, 3, 4].map(s => saisonArbre(s, oranger).saison)).toEqual([5, 5, 5, 5, 0])
  })
})

type Ligne = [string, number, number, unknown?]
const legume = (stades: Record<string, Ligne>) => indexer({ E: { ...tomate, stades: stades as never } })

describe("version lointaine", () => {
  it("vient avec le fichier détaillé, au même diamètre", () => {
    const c = legume({ adulte: [fichier(1), 0.5, 1.2, fichier(2)] })
    expect(modeleCulture(c, culture, 0.9)).toEqual({ url: url(1), loin: url(2), diametre: 0.5, hauteur: 1.2, reference: 0.5 })
  })

  it("se passe d’un quatrième élément absent ou suspect sans perdre le modèle", () => {
    for (const loin of [undefined, null, 3, "../loin.glb", "https://example.org/" + fichier(2)]) {
      const modele = modeleCulture(legume({ adulte: [fichier(1), 0.5, 1.2, loin] }), culture, 0.9)
      expect(modele?.url).toBe(url(1))
      expect(modele?.loin).toBeUndefined()
    }
  })
})

describe("stades d’une culture", () => {
  const noms = ["levee", "plantule", "jeune", "vegetatif", "croissance", "floraison", "nouaison", "fruit-vert", "adulte", "maturite"]
  const complet = legume(Object.fromEntries(noms.map((n, i) => [n, [fichier(i + 1), 1, 1, fichier(i + 101)]])))
  const bornes = [0.08, 0.17, 0.28, 0.36, 0.43, 0.58, 0.71, 0.84, 0.96]
  const sans = (...absents: string[]) => legume(Object.fromEntries(noms.map((n, i): [string, Ligne] => [n, stade(i + 1)]).filter(([n]) => !absents.includes(n))))

  it("change de modèle exactement aux bornes du contrat", () => {
    bornes.forEach((borne, i) => {
      expect(modeleCulture(complet, culture, borne - 0.001)?.url).toBe(url(i + 1))
      expect(modeleCulture(complet, culture, borne)?.url).toBe(url(i + 2))
    })
  })

  it("retombe sur le stade le plus proche, sans fleurir ni fructifier trop tôt", () => {
    // Un catalogue sans les nouveaux stades : levée, puis jeune ; végétatif, puis floraison.
    const ancien = sans("plantule", "croissance", "nouaison")
    expect([0.1, 0.13, 0.16, 0.39, 0.42, 0.6, 0.7].map(t => modeleCulture(ancien, culture, t)?.url)).toEqual([1, 1, 3, 4, 6, 6, 8].map(url))
    // Une salade n’a ni fleurs ni fruits.
    const salade = sans("floraison", "nouaison", "fruit-vert", "maturite")
    expect([0.45, 0.6, 0.8, 1].map(t => modeleCulture(salade, culture, t)?.url)).toEqual([5, 5, 9, 9].map(url))
    expect(modeleCulture(legume({ levee: stade(1) }), culture, 1)?.url).toBe(url(1))
  })

  it("reconnaît les noms particuliers et les nuances d’un mélange", () => {
    const asperge = legume({ turion: stade(1), feuilles: stade(2), hampe: stade(3) })
    expect([0.2, 0.33, 0.5].map(t => modeleCulture(asperge, culture, t)?.url)).toEqual([1, 2, 3].map(url))
    const melange = legume({ adulte: stade(1), "adulte-vert": stade(2), "adulte-pourpre": stade(3) })
    expect([0, 1, 2, 3].map(v => modeleCulture(melange, culture, 0.9, v)?.url)).toEqual([1, 2, 3, 1].map(url))
  })

  it("donne à charger d’avance les versions légères du stade suivant et du précédent", () => {
    expect(stadesVoisins(complet, culture, 0.5)).toEqual([url(107), url(105)])
    expect(stadesVoisins(complet, culture, 0.05)).toEqual([url(102)])
    expect(stadesVoisins(complet, culture, 1)).toEqual([url(109)])
    // Les premiers catalogues n’ont pas de version légère : rien à charger d’avance.
    expect(stadesVoisins(catalogue, culture, 0.5)).toEqual([])
    expect(stadesVoisins(undefined, culture, 0.5)).toEqual([])
  })
})

describe("stades d’un arbre", () => {
  const noms = ["repos", "bourgeons", "floraison", "jeunes_feuilles", "formation", "maturite", "automne", "feuillage", "jeune", "jeune-repos", "jeune-automne"]
  const rang = (n: string) => noms.indexOf(n) + 1
  const verger = (...absents: string[]) => indexer({ E: { ...pommier, stades: Object.fromEntries(noms
    .map((n, i): [string, [string, number, number, string]] => [n, [fichier(i + 1), n.startsWith("jeune-") ? 1.8 : n === "jeune" ? 2 : 5, 4, fichier(i + 101)]])
    .filter(([n]) => !absents.includes(n))) } })
  const complet = verger()
  const stadeDe = (c: ReturnType<typeof indexer>, a: Arbre3D, saison: number, espece = "Pommier") => {
    const u = modeleArbre(c, a, saison, espece)?.url
    return u && noms[parseInt(u.slice(-28, -4), 16) - 1]
  }

  it("suit les saisons, puis la récolte faite", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(s => stadeDe(complet, arbre, s))).toEqual(noms.slice(0, 7))
    expect(stadeDe(complet, arbre, 5, "")).toBe("feuillage")
    expect(stadeDe(complet, { ...arbre, productif: false }, 4)).toBe("feuillage")
  })

  it("montre un jeune sujet, à son échelle, sous 30 % de l’envergure adulte", () => {
    const petit = { ...arbre, envergure: 1.4 }
    expect([0, 1, 2, 3, 6].map(s => stadeDe(complet, petit, s))).toEqual(["jeune-repos", "jeune-repos", "jeune", "jeune", "jeune-automne"])
    // Nu ou en feuilles, il garde l’échelle du jeune sujet en pleine feuille.
    expect(modeleArbre(complet, petit, 0, "Pommier")).toMatchObject({ diametre: 1.8, reference: 2 })
    expect(stadeDe(complet, { ...arbre, envergure: 1.5 }, 0)).toBe("repos")
  })

  it("laisse ses fruits à un petit arbre productif, le temps de la récolte", () => {
    const petit = { ...arbre, envergure: 1.4 }
    // Le modèle change d'échelle, pas l'arbre : son lot reste le même toute l'année.
    expect([petit, arbre, { ...petit, especeId: "Inconnu", type: "autre" }].map(a => estJeune(complet, a))).toEqual([true, false, false])
    expect([4, 5].map(s => stadeDe(complet, petit, s))).toEqual(["formation", "maturite"])
    expect(stadeDe(complet, petit, 5, "")).toBe("jeune")
    expect(stadeDe(complet, { ...petit, productif: false }, 5)).toBe("jeune")
  })

  it("garde l’arbre adulte réduit quand le stade du jeune sujet manque", () => {
    const petit = { ...arbre, envergure: 1.4 }
    expect(stadeDe(verger("jeune-repos", "jeune-automne"), petit, 0)).toBe("repos")
    expect(stadeDe(verger("jeune-repos", "jeune-automne"), petit, 3)).toBe("jeune")
    expect(stadeDe(verger("jeune"), petit, 0)).toBe("repos")
  })

  it("préfère un arbre en feuilles à la forme locale, sauf en hiver", () => {
    expect(stadeDe(verger("formation"), arbre, 4)).toBe("feuillage")
    expect(stadeDe(verger("formation", "feuillage"), arbre, 4)).toBe("jeunes_feuilles")
    expect(stadeDe(verger("maturite"), arbre, 5)).toBe("formation")
    expect(stadeDe(verger("formation", "feuillage", "jeunes_feuilles"), { ...arbre, productif: false }, 4)).toBeUndefined()
    expect(modeleArbre(indexer({ E: { ...pommier, stades: { jeunes_feuilles: stade(1), formation: stade(2), automne: stade(3) } } }), arbre, 0, "Pommier")).toBeUndefined()
  })

  it("donne à charger d’avance les saisons voisines", () => {
    expect(stadesVoisinsArbre(complet, arbre, 5, "Pommier")).toEqual(["automne", "feuillage", "formation"].map(n => url(100 + rang(n))))
    expect(stadesVoisinsArbre(complet, arbre, 0, "Pommier")).toEqual(["bourgeons", "automne"].map(n => url(100 + rang(n))))
    expect(stadesVoisinsArbre(catalogue, arbre, 5, "Pommier")).toEqual([])
  })
})

describe("espèce sans fiche", () => {
  const etapesArbre = ["repos", "bourgeons", "floraison", "jeunes_feuilles", "formation", "maturite", "automne", "feuillage"]
  const etapesCulture = ["levee", "plantule", "jeune", "vegetatif", "croissance", "floraison", "nouaison", "fruit-vert", "adulte", "maturite"]
  const nomsDe = new Map<string, string>()
  let numero = 0
  const fiche = (espece: string, groupe: string, etapes: string[]) => ({
    espece, groupe, base: null, variete: null,
    stades: Object.fromEntries(etapes.map((n): [string, [string, number, number]] => { nomsDe.set(url(++numero), espece + "/" + n); return [n, stade(numero, 0.4)] })),
  })
  const arbres = [["Pommier", "arbre_fruitier"], ["Pêcher", "arbre_fruitier"], ["Oranger", "arbre_fruitier"], ["Arbre à pain", "arbre_fruitier"], ["Cassissier", "petit_fruit"], ["Tilleul", "ornement"],
    ["Kiwi", "liane"], ["Charme", "foret"], ["Pin maritime", "foret"], ["Douglas", "foret"], ["Charme commun", "bocage"], ["Châtaignier", "arbre_fruitier"]]
  const cultures = ["Tomate", "Poivron", "Haricot vert", "Pois", "Crosne", "Carotte", "Chou", "Épinard", "Pomme de terre"]
  const complet = indexer(Object.fromEntries([
    ...arbres.map(([e, g], i) => ["A" + i, fiche(e, g, etapesArbre)]), ...cultures.map((e, i) => ["C" + i, fiche(e, "legume", etapesCulture)]),
  ]))
  const plant = (espece: string | null, type = "fruitier", especeId: string | null = null): Arbre3D => ({ ...arbre, variete: null, especeId, espece, type })
  const voir = (a: Arbre3D, saison = 5) => nomsDe.get(modeleArbre(complet, a, saison, "x")?.url ?? "")
  const perso = (nom: string, famille?: string): Culture3D => ({ ...culture, varieteId: null, espece: { ...culture.espece, id: "cmabcdefgh", nom, famille: famille ? { id: famille, couleur: null } : null } })
  const pousse = (c: Culture3D, t = 0.2) => nomsDe.get(modeleCulture(complet, c, t)?.url ?? "")

  it("reconnaît un nom saisi à la main sans casse, accents ni pluriel", () => {
    expect(["Pecher", "PÊCHERS", " pêcher ", "Orangers", "Chataignier"].map(n => voir(plant(n)))).toEqual(["Pêcher", "Pêcher", "Pêcher", "Oranger", "Châtaignier"].map(n => n + "/maturite"))
    expect(["tomates", "Pomme de Terre"].map(n => pousse(perso(n), 1))).toEqual(["Tomate/maturite", "Pomme de terre/maturite"])
  })

  it("ne devine jamais à partir d’un identifiant du référentiel", () => {
    expect(voir(plant(null, "fruitier", "Pecher"))).toBe("Pommier/feuillage")
    expect(pousse({ ...perso("tomates"), espece: { ...culture.espece, id: "tomates", nom: "tomates" } })).toBe("Épinard/jeune")
    // Une espèce personnelle a un code pour identifiant : c’est son nom qui est saisi à la main.
    expect(voir(plant("Pecher", "fruitier", "cmabcdefgh"))).toBe("Pêcher/maturite")
  })

  it("retrouve aussi le calendrier de l’espèce reconnue", () => {
    expect(saisonArbre(13, plant("Pecher")).saison).toBe(1)
    expect(saisonArbre(13, nommerArbre(complet, plant("Pecher"))).saison).toBe(2)
    expect(nommerArbre(complet, plant("Asiminier"))).toEqual(plant("Asiminier"))
    expect(nommerArbre(complet, plant("Pêcher"))).toEqual(plant("Pêcher"))
    expect(nommerArbre(undefined, plant("Pecher"))).toEqual(plant("Pecher"))
  })

  it("prend le port neutre de son type, toute l’année, sans fleur ni fruit", () => {
    const inconnu = (type: string, saison: number) => voir(plant("Asiminier", type), saison)
    expect(["fruitier", "petit_fruit", "ornement", "forestier", "haie", "liane"].map(t => inconnu(t, 4)))
      .toEqual(["Pommier", "Cassissier", "Tilleul", "Charme", "Charme commun", "Kiwi"].map(e => e + "/feuillage"))
    expect([0, 1, 2, 3, 4, 5, 6].map(s => inconnu("fruitier", s)))
      .toEqual(["repos", "bourgeons", "jeunes_feuilles", "jeunes_feuilles", "feuillage", "feuillage", "automne"].map(n => "Pommier/" + n))
    expect(voir(plant(null))).toBe("Pommier/feuillage")
    expect(voir(plant("Asiminier", "autre"))).toBeUndefined()
  })

  it("préfère le port d’un proche parent quand le nom le dit", () => {
    expect([["Pin", "ornement"], ["Cedre", "ornement"], ["Kiwaï", "fruitier"], ["Pommier du voisin", "fruitier"], ["Arbre à kaki", "fruitier"]].map(([n, t]) => voir(plant(n, t))))
      .toEqual(["Pin maritime", "Douglas", "Kiwi", "Pommier", "Pommier"].map(e => e + "/feuillage"))
    expect([["Tomate cerise", "Solanaceae"], ["Pois chiche", "Fabaceae"]].map(([n, f]) => pousse(perso(n, f)))).toEqual(["Tomate/jeune", "Haricot vert/jeune"])
  })

  it("donne à une culture inconnue le port de sa famille, jamais plus loin que la croissance", () => {
    const menthe = perso("Menthe verte et chocolat", "Lamiaceae")
    expect([0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 0.9, 1].map(t => pousse(menthe, t)))
      .toEqual(["levee", "plantule", "jeune", "vegetatif", ...Array(5).fill("croissance")].map(n => "Crosne/" + n))
    expect(pousse(perso("Persil", "Apiaceae"))).toBe("Carotte/jeune")
    expect(pousse(perso("Souci"))).toBe("Épinard/jeune")
    // Aucune graminée au catalogue : la forme locale reste le dernier recours.
    expect(pousse(perso("Seigle", "Poaceae"))).toBeUndefined()
  })

  it("suit la place prévue au plan, dans des bornes crédibles", () => {
    const menthe = perso("Menthe", "Lamiaceae"), taille = (empreinte: number) => diametreCulture(complet, menthe, 0.9, empreinte)
    expect(taille(0.6)).toBeCloseTo(0.6, 5)
    expect(taille(3)).toBeCloseTo(0.72, 5)
    expect(taille(0.05)).toBeCloseTo(0.24, 5)
  })
})

describe("essence d’une haie", () => {
  const bocage = { ...pommier, groupe: "bocage" }
  const haies = indexer({
    B1: { ...bocage, espece: "Charme commun", stades: { repos: stade(1), jeunes_feuilles: stade(2), formation: stade(3), automne: stade(4), feuillage: stade(5) } },
    B2: { ...bocage, espece: "Troène commun", stades: { jeunes_feuilles: stade(6), feuillage: stade(7) } },
    B3: { ...bocage, espece: "Érable champêtre", stades: { repos: stade(8), formation: stade(9), automne: stade(10) } },
  })
  const de = (semaine: number, nom?: string) => modeleHaie(haies, semaine, nom)

  it("prend du charme, qui garde ses feuilles sèches tout l’hiver", () => {
    expect([2, 13, 18, 30, 44, 50].map(s => de(s)?.url)).toEqual([4, 4, 2, 5, 4, 4].map(url))
    expect(de(2)).toMatchObject({ marcescent: true })
    expect(de(44)).toMatchObject({ marcescent: false, garniture: 1 })
    expect(de(13)!.garniture).toBeLessThan(de(2)!.garniture)
  })

  it("suit l’essence écrite dans le nom de l’objet", () => {
    expect(de(30, "Haie de troènes")?.url).toBe(url(7))
    expect(de(2, "Haie de troènes")).toMatchObject({ url: url(7), marcescent: false })
    expect(de(30, "erables du fond")?.url).toBe(url(9))
    expect(de(30, "Haie nord")?.url).toBe(url(5))
  })

  it("garde verte toute l’année une haie de laurier ou de thuya, sans fiche", () => {
    for (const nom of ["Haie de lauriers", "Thuyas", "cyprès du fond"]) {
      expect([2, 13, 30, 44, 50].map(s => de(s, nom)?.url)).toEqual(Array(5).fill(url(5)))
      expect(de(2, nom)).toMatchObject({ garniture: 1, marcescent: false })
    }
  })

  it("laisse la forme locale quand le catalogue n’a ni l’un ni l’autre", () => {
    expect(modeleHaie(undefined, 30)).toBeUndefined()
    expect(modeleHaie(catalogue, 30)).toBeUndefined()
  })
})
