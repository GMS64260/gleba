// Ouvre le plateau de tournage : scène assemblée, servie et prête à dessiner.
import path from "node:path"
import { assembler, navigateur, servir } from "./studio.mjs"

export async function ouvrirPlateau({ travail, largeur, hauteur, ratio = 1, assemblage = true, entree = "scene.jsx", pret = () => window.film?.pret() }) {
  const paquet = path.join(travail, entree.replace(/\.jsx$/, ".js"))
  if (assemblage) await assembler(entree, paquet)
  const { origine, fermer } = await servir({ "/plateau/": import.meta.dirname })
  const nav = await navigateur()
  const page = await nav.newPage({ viewport: { width: largeur, height: hauteur } })
  page.on("pageerror", (e) => console.log("ERREUR", e.message))
  page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)) })
  await page.route("**/scene.js", (r) => r.fulfill({ path: paquet, contentType: "text/javascript" }))
  await page.goto(origine + "/plateau/plateau.html")
  await page.waitForFunction(pret, null, { timeout: 60000 })
  await page.evaluate((o) => window.film.preparer(o), { largeur, hauteur, ratio })
  return { page, fermer: async () => { await nav.close(); fermer() } }
}
