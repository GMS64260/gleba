import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

/**
 * `<Label>` se relie seul au champ qui le suit (`components/ui/label.tsx`). Un
 * `<label>` natif, lui, ne nomme rien sans `htmlFor` ni champ à l'intérieur :
 * le toucher ne fait rien et un lecteur d'écran annonce un champ sans nom
 * (signalement du 2026-12-27).
 */
const CHAMP = /<(input|select|textarea|Input|Textarea|Checkbox|Switch|RadioGroupItem|ChampNombre|ChampDecimal\w*|SelectNatif)\b/

const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? fichiers(join(dossier, e.name)) : e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [join(dossier, e.name)] : [])

it("aucun libellé natif sans champ", () => {
  const racine = join(process.cwd(), "src")
  const seuls: string[] = []
  let lus = 0
  for (const fichier of fichiers(racine)) {
    // Un ancien écran gardé en commentaire n'est pas un écran ; ses lignes restent comptées.
    const source = readFileSync(fichier, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    for (const m of source.matchAll(/<label\b([^>]*(?:=>[^>]*)*)>([\s\S]*?)<\/label>/g)) {
      lus++
      // Un composant ou un enfant dynamique peut porter le champ : `{children}`, `<ChampX />`.
      if (/htmlFor/.test(m[1]) || CHAMP.test(m[2]) || /\{(?:children|champ|controle)\b/.test(m[2])) continue
      seuls.push(`${fichier.slice(racine.length + 1)}:${source.slice(0, m.index).split("\n").length}`)
    }
  }
  expect(seuls).toEqual([])
  expect(lus).toBeGreaterThan(50)
})
