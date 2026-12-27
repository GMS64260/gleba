// Silhouettes d'arbres du décor : node scripts/vitrine/film/arbres.mjs <dossier de travail>
// Écrit public/plan-3d/arbres-decor.webp (essences en colonnes, saisons en
// lignes) et src/lib/vitrine/arbres-decor.json.
import fs from "node:fs"
import path from "node:path"
import { ouvrirPlateau } from "./plateau.mjs"
import { ecrireDataUrl } from "./studio.mjs"

const racine = path.resolve(import.meta.dirname, "../../..")
const travail = process.argv[2]
const L = 160, H = 176
const ESSENCES = {
  haut: ["Chêne pédonculé", "Frêne commun", "Châtaignier", "Hêtre", "Merisier", "Tilleul à grandes feuilles"],
  bas: ["Aubépine", "Noisetier", "Cornouiller sanguin", "Prunellier"],
}
// Même ordre que `cycle` dans garden3d/modeles.ts.
const SAISONS = ["repos", "bourgeons", "floraison", "jeunes_feuilles", "formation", "maturite", "automne"]

fs.mkdirSync(travail, { recursive: true })
const catalogue = Object.values(JSON.parse(fs.readFileSync((process.env.GLEBA_MODELES ?? "/var/www/gleba/dl/plan-3d/modeles") + "/catalogue.json", "utf8")))
const liste = Object.entries(ESSENCES).flatMap(([port, noms]) => noms.map((nom) => ({ port, nom })))
const { page, fermer } = await ouvrirPlateau({ travail, entree: "arbres-scene.jsx", largeur: 400, hauteur: 400 })
await page.evaluate(([l, h]) => window.film.commencer(l, h), [liste.length * L, SAISONS.length * H])
const essences = []
for (const [i, { port, nom }] of liste.entries()) {
  const fiche = catalogue.find((f) => f.groupe === "foret" && f.espece === nom && !f.base)
  const fraction = await page.evaluate(([f, c, o]) => window.film.essence(f, c, o), [SAISONS.map((s) => fiche.stades[s][0]), i, { L, H }])
  essences.push({ nom, port, fraction })
  console.log(nom, fraction)
}
const image = path.join(racine, "public/plan-3d/arbres-decor.webp")
fs.mkdirSync(path.dirname(image), { recursive: true })
ecrireDataUrl(image, await page.evaluate(() => window.film.terminer(0.82)))
fs.writeFileSync(path.join(racine, "src/lib/vitrine/arbres-decor.json"), JSON.stringify({ image: "/plan-3d/arbres-decor.webp", proportion: L / H, saisons: SAISONS.length, essences }, null, 2) + "\n")
await fermer()
console.log("terminé", Math.round(fs.statSync(image).size / 1024) + " Ko")
