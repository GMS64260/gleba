// Exécuter depuis la racine avec le chemin du répertoire de sortie.
// Si deux aperçus potager.jpg et portrait.jpg sont présents sous web/,
// ils sont aussi embarqués dans le fichier autonome.
import fs from "node:fs"
import path from "node:path"
import esbuild from "esbuild"
import { createHash } from "node:crypto"
const destination = process.argv[2]
if (!destination) throw Error("Préciser le dossier de sortie")
const web = path.join(destination, "web")
const terrain = path.join(web, "textures")
fs.mkdirSync(terrain, { recursive: true })
const image = (file) => "data:image/jpeg;base64," + fs.readFileSync(file).toString("base64")
const local = {},
  reseau = {}
for (const nom of fs.readdirSync("public/models/terrain").filter((n) => n.endsWith(".jpg"))) {
  const source = "public/models/terrain/" + nom
  const url = "/models/terrain/" + nom
  fs.copyFileSync(source, path.join(terrain, nom))
  local[url] = image(source)
  reseau[url] = "./textures/" + nom
}
esbuild
  .build({
    entryPoints: [path.join(import.meta.dirname, "demo.jsx")],
    bundle: true,
    minify: true,
    write: false,
    jsx: "automatic",
    legalComments: "inline",
    alias: {
      react: "next/dist/compiled/react",
      "react-dom": "next/dist/compiled/react-dom",
      "lucide-react": path.resolve("node_modules/lucide-react"),
    },
    define: { "process.env.NODE_ENV": '"production"' },
  })
  .then((res) => {
    const code = res.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")
    for (const enLigne of [true, false]) {
      const source = fs
        .readFileSync(path.join(import.meta.dirname, "index.html"), "utf8")
        .replace(/\b(potager|portrait)\.jpg/g, (nom) => {
          const f = path.join(web, nom)
          return enLigne ? "./" + nom + "?v=3" : fs.existsSync(f) ? image(f) : "data:,"
        })
      const html =
        source +
        "<script>window.mats=" +
        JSON.stringify(enLigne ? reseau : local) +
        ";</script><script>" +
        code +
        "</script></body></html>"
      const empreintes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
        (m) => "'sha256-" + createHash("sha256").update(m[1]).digest("base64") + "'",
      )
      const csp =
        "default-src 'none'; script-src 'wasm-unsafe-eval' " +
        empreintes.join(" ") +
        "; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'"
      fs.writeFileSync(
        enLigne ? path.join(web, "index.html") : path.join(destination, "Gleba-3D.html"),
        html.replace("CSP_POLICY", csp),
      )
    }
  })
