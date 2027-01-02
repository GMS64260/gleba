import { exemples, type Stade } from "../catalogue"

const fichier = (n: number) => n.toString(16).padStart(24, "0") + ".glb"
const ORIGINE = [0, 0, 0]
let n = 0
const stades = (...cles: Stade[]) => ({
  stades: Object.fromEntries(cles.map(s => [s, [fichier(++n), 0.2, 0.1, fichier(++n)]])),
  ancrages: Object.fromEntries(cles.map(s => [s, [ORIGINE, ORIGINE]])),
})
const forme = (espece: string, nom: string, supports: string[], implantation = "haut", synonymes: string[] = []) => ({
  espece, groupe: "champignon", nom, description: `Ce qu'on voit d'un ${nom}.`, taxon: `${nom} latin`, synonymes, implantation, supports,
  ...stades("boutons", "jeune", "croissance", "maturite", "recolte"),
})
const pose = (x: number, y = 0) => ({ position: [x, y, 0], angle: 0, roulis: 0, echelle: 1 })
const support = (cle: string, nom: string, emplacements: Record<string, unknown>) => ({ espece: `support-${cle}`, groupe: "support-champignon", nom, emplacements, ...stades("nu") })

/** Autant de formes que l'étagère d'exemple en demande, plus le pleurote gris et son nom courant. */
export const CATALOGUE = Object.fromEntries([
  forme("paris-brun", "Paris brun", ["caissette"]),
  forme("pleurote-gris", "Pleurote gris", ["sac", "paille", "buche"], "avant", ["Pleurote"]),
  forme("pleurote-jaune", "Pleurote jaune", ["paille", "sac"], "avant"),
  forme("pleurote-rose", "Pleurote rose", ["sac", "paille"], "avant"),
  forme("enoki", "Enoki", ["flacon"]),
  forme("shiitake", "Shiitaké", ["buche"]),
  forme("hydne-herisson", "Hydne hérisson", ["sac", "buche"], "avant", ["Crinière de lion"]),
  support("caissette", "Caissette en bois", { haut: [pose(-0.1), pose(0.1)] }),
  support("sac", "Sac de culture", { avant: [pose(0)] }),
  support("paille", "Botte de paille", { avant: [pose(-0.1), pose(0.1)] }),
  support("flacon", "Flacon", { haut: [pose(0)] }),
  support("buche", "Bûche", { haut: [pose(0)], avant: [pose(0)] }),
  support("etagere", "Étagère", { plateau: exemples().map((_, i) => pose(i % 2, Math.floor(i / 2) * 0.4)) }),
].map(f => [f.espece, f]))
