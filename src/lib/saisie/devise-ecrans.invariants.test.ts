import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Une ferme de Nouvelle-Calédonie ou de Polynésie compte en francs Pacifique.
 * « 1 500 € » écrit en dur dans l'écran d'une vente de 1 500 F est un montant
 * faux. Un écran de la ferme prend sa monnaie de `useDevise()`
 * (`symboleDevise`, `formatMontantDevise`), jamais d'un signe tapé.
 */
const racine = join(process.cwd(), "src")

const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory()
    ? (e.name === "api" ? [] : fichiers(join(dossier, e.name)))
    : e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [join(dossier, e.name)] : [])

const sansCommentaires = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/[^\n]*/g, "$1")
// Le signe, ou « EUR » écrit dans une phrase (« 12 000 EUR vendus »), jamais le code comparé.
const EURO = /€|&euro;|\\u20ac|\}\s*EUR\b|\bEUR(?=\s+[a-zà-ÿ]|\s*<)/g

/** Le prix de Gleba et les pages publiques, écrits en euros pour tout le monde. */
const HORS_FERME = /^(app\/(\(marketing\)|tarifs|conditions-service|\(auth\))|components\/(seo|abonnement|vitrine))\//

/** Écrans propres à la version hébergée, rangés avec leurs raisons à côté d'elle. */
const COMPLEMENT = join(racine, "lib/saisie/devise-ecrans.admis.json")

/** Où le signe est à sa place, et pourquoi. */
const ADMIS: Record<string, string> = {
  ...(existsSync(COMPLEMENT) ? JSON.parse(readFileSync(COMPLEMENT, "utf8")) as Record<string, string> : {}),
  "app/comptabilite/rapports/page.tsx": "choisi selon la monnaie de chaque groupe de montants",
  "app/parametres/exploitation/page.tsx": "nomme la monnaie du territoire, et cite les 40 € du code de commerce",
  "app/parametres/page.tsx": "nomme les monnaies possibles",
  "components/etiquettes/EtiquettesCaisses.tsx": "choisi selon la monnaie du lot",
  "components/tours/tour-comptabilite.tsx": "cite les 40 € du code de commerce",
}

const trouves = ["app", "components"].flatMap((d) => fichiers(join(racine, d))).flatMap((fichier) => {
  const nom = fichier.slice(racine.length + 1)
  if (HORS_FERME.test(nom)) return []
  const source = sansCommentaires(readFileSync(fichier, "utf8"))
  return [...source.matchAll(EURO)].map((m) => ({ nom, ou: `${nom}:${source.slice(0, m.index).split("\n").length}` }))
})

describe("la monnaie affichée est celle de la ferme", () => {
  it("aucun écran n'écrit « € » lui-même", () => {
    expect(trouves.filter((f) => !(f.nom in ADMIS)).map((f) => f.ou)).toEqual([])
  })

  it("une exception qui ne sert plus se retire", () => {
    expect(Object.keys(ADMIS).filter((nom) => !trouves.some((f) => f.nom === nom))).toEqual([])
  })
})
