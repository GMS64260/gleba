// Studio de tournage : assemble la scène, la sert en local et ouvre un
// navigateur sans écran. Aucun appel au site en ligne : les modèles et les
// textures viennent du disque (GLEBA_MODELES, défaut /var/www/gleba/dl/plan-3d/modeles).
// Ailleurs que sur ce serveur, GLEBA_MODELES_ORIGINE=https://gleba.fr va chercher
// une fois chaque modèle manquant et le range dans GLEBA_MODELES.
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { pathToFileURL } from "node:url"
import esbuild from "esbuild"

const racine = path.resolve(import.meta.dirname, "../../..")
const modeles = process.env.GLEBA_MODELES ?? "/var/www/gleba/dl/plan-3d/modeles"
const types = { ".js": "text/javascript", ".html": "text/html", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json", ".glb": "model/gltf-binary", ".woff": "font/woff", ".woff2": "font/woff2", ".css": "text/css" }

export async function assembler(entree, sortie) {
  await esbuild.build({
    absWorkingDir: racine,
    entryPoints: [path.join(import.meta.dirname, entree)],
    outfile: sortie,
    bundle: true,
    minify: true,
    format: "esm",
    jsx: "automatic",
    legalComments: "none",
    alias: { react: "next/dist/compiled/react", "react-dom": "next/dist/compiled/react-dom" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "error",
  })
}

async function rapporter(adresse, fichier) {
  const reponse = await fetch(adresse)
  if (!reponse.ok) return console.log("modèle absent :", reponse.status, adresse)
  fs.mkdirSync(path.dirname(fichier), { recursive: true })
  const tampon = `${fichier}.${process.hrtime.bigint()}`
  fs.writeFileSync(tampon, Buffer.from(await reponse.arrayBuffer()))
  fs.renameSync(tampon, fichier)
}

/** `dossiers` : { "/prefixe/": dossier } en plus des textures et des modèles. */
export async function servir(dossiers = {}) {
  const routes = { "/dl/plan-3d/modeles/": modeles, "/": path.join(racine, "public"), ...dossiers }
  const prefixes = Object.keys(routes).sort((a, b) => b.length - a.length)
  const origine = process.env.GLEBA_MODELES_ORIGINE
  const serveur = http.createServer(async (req, res) => {
    const chemin = decodeURIComponent(new URL(req.url, "http://studio").pathname)
    for (const prefixe of prefixes) {
      if (!chemin.startsWith(prefixe)) continue
      const base = path.resolve(routes[prefixe])
      const fichier = path.resolve(base, "." + path.sep + chemin.slice(prefixe.length))
      if (!fichier.startsWith(base)) continue
      if (origine && prefixe.startsWith("/dl/") && !fs.existsSync(fichier)) await rapporter(origine + chemin, fichier)
      if (!fs.existsSync(fichier) || !fs.statSync(fichier).isFile()) continue
      res.writeHead(200, { "content-type": types[path.extname(fichier)] ?? "application/octet-stream", "cache-control": "max-age=3600" })
      return fs.createReadStream(fichier).pipe(res)
    }
    res.writeHead(404).end()
  })
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r))
  return { origine: `http://127.0.0.1:${serveur.address().port}`, fermer: () => serveur.close() }
}

export async function navigateur(options = {}) {
  const module = process.env.PLAYWRIGHT_MODULE ?? "/var/www/escalier/node_modules/playwright/index.mjs"
  const { chromium } = await import(pathToFileURL(module).href)
  return chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--force-color-profile=srgb"],
    ...options,
  })
}

export function ecrireDataUrl(fichier, dataUrl) {
  fs.writeFileSync(fichier, Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"))
}
