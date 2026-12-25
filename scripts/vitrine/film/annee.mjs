// Film « une année à la ferme » : caméra fixe, une image tous les deux jours.
//   node scripts/vitrine/film/annee.mjs <dossier d'images> [annee|tunnel|verger]
// Reprend là où il s'est arrêté : relancer jusqu'à « terminé ». SECONDES borne
// une tranche (défaut 150), JOURS_SEULS="0,30,60" limite à quelques jours.
// L'assemblage (montage-annee.sh) fond chaque image dans la suivante.
import fs from "node:fs"
import path from "node:path"
import { getISOWeek } from "date-fns"
import { ouvrirPlateau } from "./plateau.mjs"
import { ecrireDataUrl } from "./studio.mjs"

const [sortie, cadre = "annee"] = process.argv.slice(2)
// Cadre fixe : seules la lumière, les plantes et la terre bougent.
const CADRES = {
  // Au milieu des rangs, au matin.
  annee: { cadrage: { x: 56.4, z: 17, hauteur: 0.3, recul: [0.6, 2.9, 28.6] }, champ: 42, heure: 10, demiAngle: 0.7, hauteur: 960 },
  // Dans l'allée du grand tunnel, à hauteur d'épaule.
  tunnel: { cadrage: { x: 36.4, z: 27, hauteur: 0.75, recul: [0, 1.05, 14.6] }, champ: 52, heure: 11, demiAngle: 0.9, jours: [60, 304], hauteur: 1080 },
  // Le verger, depuis l'allée du bas.
  verger: { cadrage: { x: 15.5, z: 9, hauteur: 1.7, recul: [0.4, 1.5, 17.5] }, champ: 46, heure: 10.5, demiAngle: 0.8, jours: [40, 330], hauteur: 1080 },
}
const PRISE = CADRES[cadre]
if (!PRISE) throw new Error("cadre inconnu : " + cadre)
const largeur = Number(process.env.LARGEUR ?? 1920), hauteur = Number(process.env.HAUTEUR ?? PRISE.hauteur)
const limite = Date.now() + Number(process.env.SECONDES ?? 150) * 1000
fs.mkdirSync(sortie, { recursive: true })
const ferme = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../src/lib/vitrine/ferme-demo.json"), "utf8"))
const JOURS = 365, PAS = 2
const semaineDe = (j) => getISOWeek(new Date(ferme.annee, 0, 1 + j, 12))

const CADRAGE = PRISE.cadrage
/** Exposition : un peu plus ouverte l'hiver, quand le soleil reste bas. */
const exposition = (j) => 1.5 + 0.12 * Math.cos((2 * Math.PI * (j - 8)) / JOURS)

// Stade des arbres, semaine par semaine. Même calcul que `saisonArbre`.
const FLEUR = { Cerisier: 13, Abricotier: 11, Pêcher: 12, Prunier: 13, Poirier: 14, Pommier: 16 }
function stade(semaine, fleur, debut, fin) {
  if (debut && semaine >= debut && semaine < fin) return 5
  const mur = debut ?? 36, terme = fin ?? 41
  if (semaine < fleur - 4 || semaine >= 48) return 0
  if (semaine < fleur) return 1
  if (semaine < fleur + 2) return 2
  if (semaine < fleur + 5) return 3
  if (semaine >= Math.max(41, Math.min(terme, 45))) return 6
  return semaine < mur ? 4 : semaine < terme ? 5 : 7
}
// Mêmes paliers que `Decor` : les parcelles des coteaux changent de couleur.
const PALIERS = [1, 11, 15, 17, 20, 23, 26, 31, 36, 41, 45, 48]
const dansLeCadre = (a) => {
  const x = a.x - CADRAGE.x - CADRAGE.recul[0], z = CADRAGE.z + CADRAGE.recul[2] - a.y
  return z > 0 && Math.abs(Math.atan2(x, z)) < PRISE.demiAngle
}
const palier = (s) => PALIERS.findLastIndex((p) => s >= p)
const signature = (s) => [palier(s), stade(s, 15), ...ferme.arbres.filter(dansLeCadre).map((a) => stade(s, FLEUR[a.espece] ?? 15, a.recolte[0], a.recolte[0] + a.recolte[1]))].join("|")
const changements = []
for (let j = 1; j < JOURS; j++) if (signature(semaineDe(j)) !== signature(semaineDe(j - 1))) changements.push(j)
const DEMI = 4
function vegetation(j) {
  let proche = null
  for (const c of changements) if (Math.abs(j + 0.5 - c) < DEMI && (!proche || Math.abs(j + 0.5 - c) < Math.abs(j + 0.5 - proche))) proche = c
  if (!proche) return { semaine: semaineDe(j) }
  const t = (j + 0.5 - (proche - DEMI)) / (2 * DEMI)
  return { semaine: semaineDe(proche - 1), fondu: { semaine: semaineDe(proche), poids: t * t * (3 - 2 * t) } }
}

const fichier = (j) => path.join(sortie, `j${String(j).padStart(3, "0")}.jpg`)
const [premier, dernier] = PRISE.jours ?? [0, JOURS - 1]
const demandes = process.env.JOURS_SEULS?.split(",").map(Number) ?? Array.from({ length: Math.floor((dernier - premier) / PAS) + 1 }, (_, i) => premier + i * PAS)
const reste = demandes.filter((j) => !fs.existsSync(fichier(j)))
if (!reste.length) { console.log("terminé"); process.exit(0) }
console.log(`${reste.length} images à dessiner, dont ${reste.filter((j) => vegetation(j).fondu).length} en fondu ; ${changements.length} changements de saison`)
if (process.env.COMPTER) process.exit(0)
const { page, fermer } = await ouvrirPlateau({ travail: sortie, largeur, hauteur })
let faites = 0
for (const j of reste) {
  if (Date.now() > limite) break
  const { semaine, fondu } = vegetation(j)
  const image = await page.evaluate(([v, o]) => window.film.image(v, o), [
    { jour: j, heure: PRISE.heure, semaine, cadrage: CADRAGE },
    { champ: PRISE.champ, exposition: exposition(j), fondu },
  ])
  ecrireDataUrl(fichier(j) + ".part", image)
  fs.renameSync(fichier(j) + ".part", fichier(j))
  faites++
}
await fermer()
console.log(`${faites} images dessinées, il en reste ${reste.length - faites}`)
