import { getISOWeek } from "date-fns"
import { croissanceCulture } from "../../src/lib/plan-croissance"
import { contacts, implantation } from "../../src/components/garden/garden3d/implantation"
import { rangJourAnnee, decalerJoursCivils, ecartJoursCivils } from "../../src/lib/dates/jours-civils"

// Scénario de démonstration autonome. Toutes les dates et positions sont fictives.
// Diamètre en m, pas en cm, jour de mise en place, début et fin de récolte.
const fiches = {
  tomate: ["Tomate", 0.78, 60, "05-15", "08-04", "10-06", true],
  blette: ["Blette", 0.53, 38, "04-15", "07-17", "11-22"],
  betterave: ["Betterave", 0.34, 24, "05-06", "08-01", "10-20"],
  laitue: ["Laitue", 0.34, 32, "06-24", "08-12", "09-06"],
  oignon: ["Oignon", 0.24, 16, "03-16", "07-11", "08-26"],
  courge: ["Courge", 1.53, 135, "05-07", "09-08", "10-16"],
  courgette: ["Courgette", 1.08, 94, "05-12", "07-17", "09-30"],
  mais: ["Maïs", 0.66, 36, "05-04", "08-19", "09-28"],
  patate: ["Pomme de terre", 0.68, 42, "04-29", "08-16", "09-07"],
  epinard: ["Épinard", 0.28, 17, "08-17", "10-04", "12-28"],
  hiver: ["Épinard", 0.28, 17, "02-23", "04-24", "05-19"],
  salade: ["Laitue", 0.33, 30, "03-18", "05-12", "06-04"],
  poireau: ["Poireau", 0.27, 21, "06-10", "10-24", "12-31", true],
  chou: ["Chou pommé", 0.58, 52, "06-04", "09-02", "12-28", true],
  carotte: ["Carotte", 0.25, 13, "05-10", "08-22", "11-06"],
  fraise: ["Fraisier", 0.39, 33, "03-10", "06-08", "09-02", true],
  aubergine: ["Aubergine", 0.64, 54, "05-19", "08-10", "10-03", true],
  haricot: ["Haricot vert", 0.4, 25, "06-10", "08-01", "09-24"],
}
// Les rangs d'une association gardent leur position pendant tout le cycle.
// Une seconde série entre sur une place libérée.
const rangs = [
  [
    ["mais", 2],
    ["oignon", 4],
    ["courge"],
    ["tomate", "laitue"],
    ["salade/laitue", 3],
    ["patate", 2],
    ["blette", 2],
    ["courgette", "blette"],
    ["betterave", 3],
    ["tomate", 2],
    ["hiver/epinard", 4],
    ["courgette"],
    ["tomate", "betterave"],
    ["patate", 2],
  ],
  [
    ["tomate", 2],
    ["salade/laitue", 3],
    ["chou", 2],
    ["poireau", 4],
    ["carotte", 4],
    ["courgette", "haricot"],
    ["aubergine", 2],
    ["fraise", 3],
  ],
]
export function scenario(numero, annee) {
  const petit = numero === 1
  const colonnes = petit ? 4 : 7
  const date = (md) => annee + "-" + md
  const planches = rangs[numero].map(([a, b], i) => {
    const mixte = typeof b === "string"
    const lignes = mixte ? [a, b] : [a]
    const longueur = petit ? 4.5 : [2, 6, 9, 13].includes(i) ? 10 : 11
    const cultures = lignes.map((ligne, k) =>
      ligne.split("/").map((cle, j) => {
        const [nom, etalement, espacement, debut, recolte, fin, repiquage] = fiches[cle]
        return {
          id: 100 + i * 10 + k * 2 + j,
          nbRangs: mixte ? 1 : b || 1,
          espacement,
          itp: null,
          dateSemis: repiquage ? null : date(debut),
          datePlantation: repiquage ? date(debut) : null,
          dateRecolte: date(recolte),
          finRecolte: date(fin),
          espece: { id: nom, nom, couleur: null, etalement, famille: null },
        }
      }),
    )
    return {
      id: "p" + i,
      nom: "Planche " + (i + 1),
      largeur: 1.2,
      longueur,
      posX: (i % colonnes) * (petit ? 1.78 : 1.76),
      posY: i < colonnes ? (petit ? 0 : 11 - longueur) : petit ? 5.5 : 12.25,
      rotation2D: 0,
      type: petit && i === 7 ? "Tunnel" : "Plein champ",
      cultures,
    }
  })
  const objets = (
    petit
      ? [
          ["cloture", -1, -0.8, 0.12, 11.5],
          ["allee", 2.84, 0.9, 0.82, 8.2, 90],
          ["haie", -0.55, -5.3, 1, 8.2, 90],
          ["compost", 7.3, 1, 1.3, 1.3],
        ]
      : [
          ["cloture", -4.6, -1.7, 0.12, 26],
          ["cloture", 13.4, -1.7, 0.12, 26],
          ["cloture", 4.4, -10.65, 0.12, 18, 90],
          ["allee", 5.45, 3.54, 0.9, 16.15, 90],
          ["allee", 12.1, -0.4, 0.84, 24.3],
          ["compost", 10.35, -1.4, 1.25, 1.1],
          ["eau", -4.12, 6.37, 3.48, 3.2],
          ["haie", 13.9, -1.9, 1.18, 26.8],
          ["haie", 4, -11.8, 1.05, 19.5, 90],
        ]
  ).map(([type, posX, posY, largeur, longueur, rotation2D], id) => ({
    type,
    id,
    posX,
    posY,
    largeur,
    longueur,
    rotation2D: rotation2D || 0,
  }))
  const arbres = (
    petit
      ? [
          [-2.1, 7.6, 3.8],
          [-2, 1.3, 3.2],
          [7.5, -1, 3],
        ]
      : [
          [-1.9, 19.55, 4.35],
          [-2.13, 3.4, 4.15],
          [-2.3, 13.2, 3.65],
        ]
  ).map(([posX, posY, envergure], id) => ({
    id,
    posX,
    posY,
    envergure,
    type: "fruitier",
    especeId: id === 1 ? "Cerisier" : "Pommier",
  }))
  return { planches, arbres, objets }
}

export function projeter(p, date) {
  const cultures = p.cultures.map((ligne) => {
    const lots = ligne.map((c) => {
      const t = croissanceCulture(c, date, 0)
      return { ...c, croissance: t === null ? 0 : c.datePlantation ? 0.22 + 0.78 * t : t, present: t !== null }
    })
    return (
      lots.find((c) => c.present) ||
      lots.find((c) => new Date(c.datePlantation || c.dateSemis) > date) ||
      lots.at(-1)
    )
  })
  return { ...p, cultures }
}

export function jardinAu(jardin, date) {
  return {
    ...jardin,
    jourAnnee: rangJourAnnee(date) + 1,
    semaine: getISOWeek(date),
    planches: jardin.planches.map((p) => projeter(p, date)),
  }
}

export function premiereRencontre(p) {
  if (!p || p.cultures.length < 2) return null
  const debut = new Date(
    Math.max(...p.cultures.map((l) => +new Date((l[0].datePlantation || l[0].dateSemis) + "T12:00:00"))),
  )
  const fin = new Date(Math.min(...p.cultures.map((l) => +new Date(l.at(-1).finRecolte + "T12:00:00"))))
  for (let i = 0; i <= ecartJoursCivils(debut, fin); i++) {
    const date = decalerJoursCivils(debut, i)
    const zone = contacts(implantation(projeter(p, date))).sort((a, b) => b.recouvrement - a.recouvrement)[0]
    if (zone) return { date, z: p.posY + p.longueur / 2 + (zone.a.z + zone.b.z) / 2 }
  }
  return null
}

export function jalons(c) {
  const debut = new Date((c.datePlantation || c.dateSemis) + "T12:00:00")
  const fin = new Date(c.dateRecolte + "T12:00:00")
  const duree = ecartJoursCivils(debut, fin)
  const fruits = ["Tomate", "Courge", "Courgette", "Aubergine", "Fraisier", "Haricot vert"].includes(c.espece.nom)
  const dates = [[c.datePlantation ? "Plantation" : "Semis", debut]]
  const ajouter = (libelle, part) => dates.push([libelle, decalerJoursCivils(debut, Math.round(duree * part))])
  if (!c.datePlantation) ajouter("Levée", 0.075)
  ajouter("Feuilles", c.datePlantation ? 0.14 : 0.29)
  if (fruits) {
    ajouter("Fleurs", c.datePlantation ? 0.34 : 0.49)
    ajouter("Fruits", 0.73)
  }
  dates.push(["Récolte", fin], ["Fin", decalerJoursCivils(new Date(c.finRecolte + "T12:00:00"), 1)])
  return dates
}
