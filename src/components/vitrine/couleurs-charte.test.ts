import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const DOSSIERS = ["src/components/vitrine", "src/components/seo", "src/components/referentiel", "src/components/encyclopedie", "src/components/abonnement", "src/app/(marketing)", "src/app/referentiel"]
const CHARTE = "papier|craie|encre|ardoise|foret|sauge|sauge-doux|prairie|paille|paille-doux|argile|argile-doux|lin|lin-doux"
const TRANSPARENCE = new RegExp(`(?:bg|text|border|from|via|to|decoration|ring|outline|divide)-(?:${CHARTE})/\\d+`, "g")

const fichiers = (dossier: string): string[] =>
  readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom)
    return statSync(chemin).isDirectory() ? fichiers(chemin) : /\.tsx$/.test(nom) ? [chemin] : []
  })

/**
 * Les couleurs de la charte sont des variables CSS : Tailwind n'y applique pas
 * de transparence et n'écrit alors aucune règle. `bg-craie/90` donnait ainsi
 * des boutons sans fond, illisibles sur la ferme en 3D (contrôle du 2026-12-25).
 */
describe("couleurs de la vitrine", () => {
  it("n'emploie pas de transparence sur une couleur de la charte", () => {
    const fautes = DOSSIERS.flatMap(fichiers).flatMap((f) => (readFileSync(f, "utf8").match(TRANSPARENCE) ?? []).map((c) => `${f} : ${c}`))
    expect(fautes).toEqual([])
  })
})
