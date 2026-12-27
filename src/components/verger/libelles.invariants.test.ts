/**
 * Un libellé sans champ associé n'est pas annoncé par un lecteur d'écran, et le
 * toucher ne vise rien (fiche du 2026-12-27 sur le formulaire d'opération).
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

const fichiers = [
  ...readdirSync("src/components/verger").map((f) => join("src/components/verger", f)),
  ...readdirSync("src/components/phyto").map((f) => join("src/components/phyto", f)),
  "src/app/verger/[id]/page.tsx",
].filter((f) => f.endsWith(".tsx"))

it("chaque <Label> du verger désigne un champ présent dans son fichier", () => {
  const defauts = fichiers.flatMap((f) => {
    const source = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
    return [...source.matchAll(/<Label\b([^>]*)>/g)].flatMap(([balise, attributs]) => {
      const cible = /htmlFor=(?:"([^"]+)"|\{([^}]+)\})/.exec(attributs)
      if (!cible) return [`${f} : ${balise} sans htmlFor`]
      const [, texte, expression] = cible
      const presente = texte ? source.includes(`id="${texte}"`) : source.includes(`id={${expression}}`)
      return presente ? [] : [`${f} : ${balise} ne trouve pas son champ`]
    })
  })
  expect(fichiers.length).toBeGreaterThan(20)
  expect(defauts).toEqual([])
})
