/** Fruit récolté sur un arbre, au pluriel comme on le vend. */
const FRUITS: Record<string, string> = {
  abricotier: "Abricots", actinidia: "Kiwis", amandier: "Amandes", cassissier: "Cassis", cerisier: "Cerises", chataignier: "Châtaignes",
  citronnier: "Citrons", clementinier: "Clémentines", cognassier: "Coings", feijoa: "Feijoas", figuier: "Figues", fraisier: "Fraises",
  framboisier: "Framboises", grenadier: "Grenades", griottier: "Griottes", groseillier: "Groseilles", kaki: "Kakis", kiwi: "Kiwis", kumquat: "Kumquats",
  mandarinier: "Mandarines", mirabellier: "Mirabelles", murier: "Mûres", myrtillier: "Myrtilles", neflier: "Nèfles", nectarinier: "Nectarines",
  noisetier: "Noisettes", noyer: "Noix", olivier: "Olives", oranger: "Oranges", pecher: "Pêches", plaqueminier: "Kakis", poirier: "Poires",
  pommier: "Pommes", prunier: "Prunes", vigne: "Raisin",
}

/** « Pommier » se vend « Pommes » ; un nom inconnu reste tel quel. */
export function nomDuFruit(espece: string): string {
  return FRUITS[espece.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")] ?? espece
}
