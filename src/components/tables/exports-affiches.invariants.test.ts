/**
 * FB-R7VW9Y — un tableau filtré exportait toute la table : la page ignorait les
 * lignes que `DataTable` lui remet. TypeScript accepte une fonction qui oublie
 * son paramètre ; ce test, non. Un export asynchrone relit le serveur avec la
 * recherche en cours (espèces, ITP) : il n'est pas concerné.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { expect, it } from "vitest"

it("tout export d'un tableau reçoit les lignes affichées", () => {
  const sourds: string[] = []
  let vus = 0
  for (const f of readdirSync("src", { recursive: true, encoding: "utf8" }).filter((n) => n.endsWith(".tsx"))) {
    const code = readFileSync(path.join("src", f), "utf8")
    for (const [, nom] of code.matchAll(/onExport=\{(\w+)/g)) {
      if (nom === "onExport") continue
      vus++
      if (new RegExp(`(?:const ${nom} = \\(\\)\\s*=>|[^c] function ${nom}\\(\\))`).test(code)) sourds.push(`${f} : ${nom}`)
    }
  }
  expect(vus).toBeGreaterThan(8)
  expect(sourds, "exportez les lignes reçues, pas toutes les données de la page").toEqual([])
})
