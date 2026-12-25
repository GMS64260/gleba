// Planches illustrées du référentiel, dessinées avec les modèles du plan 3D.
//   node scripts/vitrine/film/herbier.mjs <dossier de travail>
// Écrit public/referentiel/planches/<slug>-stades.webp, <slug>.webp et l'index
// src/lib/vitrine/herbier.json. Reprend là où il s'est arrêté.
// ESPECES="Tomate,Pommier" limite à quelques espèces, SECONDES borne une tranche.
import fs from "node:fs"
import path from "node:path"
import { ouvrirPlateau } from "./plateau.mjs"
import { ecrireDataUrl } from "./studio.mjs"

const racine = path.resolve(import.meta.dirname, "../../..")
const travail = process.argv[2]
fs.mkdirSync(travail, { recursive: true })
const images = process.env.IMAGES ?? path.join(racine, "public/referentiel/planches")
const index = path.join(process.env.IMAGES ? travail : path.join(racine, "src/lib/vitrine"), "herbier.json")
fs.mkdirSync(images, { recursive: true })
const catalogue = JSON.parse(fs.readFileSync((process.env.GLEBA_MODELES ?? "/var/www/gleba/dl/plan-3d/modeles") + "/catalogue.json", "utf8"))

// Même règle que `slugFicheVegetal` : l'image porte le nom de sa fiche.
const slug = (id) => id.replace(/œ/gi, "oe").replace(/æ/gi, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

const LEGUME = ["levee", "pousse", "reprise", "turion", "jeune", "stolons", "vegetatif", "feuilles", "feuillage", "floraison", "nouaison", "fruit-vert", "grossissement", "formation", "adulte", "maturite"]
const ARBRE = ["repos", "bourgeons", "debourrement", "floraison", "jeunes_feuilles", "ete", "feuillage", "feuilles", "formation", "nouaison", "maturite", "automne"]
const GROUPES = new Set(["legume", "arbre_fruitier", "petit_fruit", "liane", "ornement"])
const MAXI = 7

/** Garde les stades les plus parlants quand l'espèce en compte plus de sept. */
function choisir(fiche) {
  const annuel = fiche.stades.repos || fiche.stades.automne || fiche.stades.bourgeons
  const ordre = fiche.groupe !== "legume" && annuel ? ARBRE : LEGUME
  let noms = ordre.filter((s) => fiche.stades[s])
  // Un artichaut fleurit après la récolte : la floraison passe en dernier.
  if (ordre === LEGUME && fiche.stades.floraison && !fiche.stades.nouaison && !fiche.stades["fruit-vert"] && (fiche.stades.formation || fiche.stades.grossissement)) {
    noms = [...noms.filter((s) => s !== "floraison"), "floraison"]
  }
  const sacrifies = ["debourrement", "feuillage", "feuilles", "ete", "stolons", "grossissement", "nouaison", "bourgeons"]
  for (const s of sacrifies) if (noms.length > MAXI) noms = noms.filter((n) => n !== s)
  return { cycle: ordre === ARBRE ? "annee" : "culture", noms: noms.slice(0, MAXI) }
}

const voulues = process.env.ESPECES?.split(",")
const fiches = Object.values(catalogue).filter((f) => !f.base && GROUPES.has(f.groupe) && (!voulues || voulues.includes(f.espece)))
const connu = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, "utf8")) : {}
const reste = fiches.filter((f) => !connu[f.espece] || !fs.existsSync(path.join(images, slug(f.espece) + ".webp")))
console.log(`${fiches.length} espèces, ${reste.length} à dessiner`)
if (!reste.length) { console.log("terminé"); process.exit(0) }
const limite = Date.now() + Number(process.env.SECONDES ?? 150) * 1000
const { page, fermer } = await ouvrirPlateau({ travail, entree: "herbier-scene.jsx", largeur: 800, hauteur: 600 })
let faites = 0
for (const f of reste) {
  if (Date.now() > limite) break
  const { cycle, noms } = choisir(f)
  if (noms.length < 2) { console.log("ignorée :", f.espece, Object.keys(f.stades)); continue }
  const stades = noms.map((nom) => ({ nom, fichier: f.stades[nom][0], hauteur: f.stades[nom][2] }))
  const planche = await page.evaluate(([s, o]) => window.film.dessiner(s, o), [stades, { caseL: 240, caseH: 270, exposant: cycle === "annee" ? 1 : 0.5 }])
  const beau = ["maturite", "adulte", "formation", "feuillage", "feuilles", "vegetatif", "floraison"].find((s) => f.stades[s])
  const vignette = await page.evaluate(([s, o]) => window.film.dessiner(s, o), [[{ fichier: f.stades[beau][0] }], { caseL: 320, caseH: 320 }])
  const nom = slug(f.espece)
  ecrireDataUrl(path.join(images, nom + "-stades.webp"), planche)
  ecrireDataUrl(path.join(images, nom + ".webp"), vignette)
  connu[f.espece] = { slug: nom, cycle, stades: stades.map(({ nom: s, hauteur }) => [s, Math.round(hauteur * 100)]) }
  const trie = Object.fromEntries(Object.keys(connu).sort((a, b) => a.localeCompare(b, "fr")).map((k) => [k, connu[k]]))
  fs.writeFileSync(index, "{\n" + Object.entries(trie).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n")
  faites++
}
await fermer()
console.log(`${faites} espèces dessinées, il en reste ${reste.length - faites}`)
