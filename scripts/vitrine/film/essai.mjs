// Essai de cadrages : node scripts/vitrine/film/essai.mjs <sortie> <plans.json>
// plans.json : [{ nom, jour, heure, cadrage, champ, exposition }]. Affiche le temps par image.
import fs from "node:fs"
import path from "node:path"
import { ouvrirPlateau } from "./plateau.mjs"
import { ecrireDataUrl } from "./studio.mjs"

const [sortie, fichierPlans] = process.argv.slice(2)
const largeur = Number(process.env.LARGEUR ?? 1280), hauteur = Number(process.env.HAUTEUR ?? 720), ratio = Number(process.env.RATIO ?? 1)
fs.mkdirSync(sortie, { recursive: true })
const plans = JSON.parse(fs.readFileSync(fichierPlans, "utf8"))
const { page, fermer } = await ouvrirPlateau({ travail: sortie, largeur, hauteur, ratio, assemblage: !process.env.SANS_ASSEMBLAGE })
for (const { nom, champ, exposition, complet, ombres, fondu, ...vue } of plans) {
  const t = Date.now()
  const image = await page.evaluate(([v, o]) => window.film.image(v, o), [vue, { champ, exposition, complet, ombres, fondu }])
  const ms = Date.now() - t
  ecrireDataUrl(path.join(sortie, nom + ".jpg"), image)
  console.log(nom, ms + " ms", await page.evaluate(() => `${window.film.triangles()} triangles, calcul ${window.film.temps[0]} ms, dessin ${window.film.temps[1]} ms`))
}
await fermer()
