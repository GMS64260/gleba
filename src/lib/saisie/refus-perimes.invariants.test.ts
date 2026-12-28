import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Un refus décrit la saisie envoyée. « Les parts font 70,00 €, plus que la
 * dépense » restait affiché après la correction (QA cmy7pbxiy, 2026-12-28), dans
 * quarante formulaires. Le formulaire l'efface dès qu'un champ change :
 * `<form onChange={() => setErreur(null)}>`.
 */
const racine = join(process.cwd(), "src")
const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? fichiers(join(dossier, e.name)) : e.name.endsWith(".tsx") ? [join(dossier, e.name)] : [])

// Le message ne porte pas que sur la saisie : l'effacer cacherait le reste.
const GARDENT_LEUR_MESSAGE: Record<string, string> = {
  "components/commercial/FormulaireDocument.tsx": "dit aussi que clients et exploitation n'ont pas été lus",
  "components/verger/InventaireCampagne.tsx": "demande de relire l'inventaire avant de recommencer",
  "components/avis/PartagerRecolte.tsx": "dit aussi que la récolte n'a pas été lue",
}

/** Fin de la balise ouvrante, accolades et flèches comprises. */
const finBalise = (s: string, debut: number) => {
  for (let i = debut, niveau = 0; i < s.length; i++) {
    if (s[i] === "{") niveau++
    else if (s[i] === "}") niveau--
    else if (s[i] === ">" && niveau === 0 && s[i - 1] !== "=") return i + 1
  }
  return s.length
}

const muets = ["app", "components"].flatMap((d) => fichiers(join(racine, d))).flatMap((fichier) => {
  const source = readFileSync(fichier, "utf8")
  return [...source.matchAll(/<form\b/g)].flatMap((m) => {
    const fin = finBalise(source, m.index)
    const refus = source.slice(fin, source.indexOf("</form>", fin)).match(/\{(\w+) && (?:\(\s*)?<p[^>]*role="alert"[^>]*>\s*\{\1\}|<Refus message=/)
    return refus && !source.slice(m.index, fin).includes("onChange") ? [fichier.slice(racine.length + 1)] : []
  })
})

describe("un refus disparaît quand la saisie est corrigée", () => {
  it("chaque formulaire qui affiche son refus l'efface au changement d'un champ", () => {
    expect(muets.filter((nom) => !(nom in GARDENT_LEUR_MESSAGE))).toEqual([])
    // Une exception qui ne sert plus se retire.
    expect(Object.keys(GARDENT_LEUR_MESSAGE).filter((nom) => !muets.includes(nom))).toEqual([])
  })
})
