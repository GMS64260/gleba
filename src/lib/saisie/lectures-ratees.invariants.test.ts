import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Une lecture ratée n'est pas une liste vide. « Aucune parcelle » lu sur une
 * réponse 500 fait retirer l'arbre de la sienne, « Identité non configurée »
 * envoie refaire une fiche déjà remplie (fiches du 2026-12-27, 52 lectures
 * reprises le 2026-12-28). Un écran a trois états : lu, vide, non lu avec
 * « Réessayer » (`useListesDeChoix`, `lireJson`, `EchecChargement`).
 */
const racine = join(process.cwd(), "src")

const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory()
    ? (e.name === "api" ? [] : fichiers(join(dossier, e.name)))
    : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [join(dossier, e.name)] : [])

const ecrans = ["app", "components", "hooks"].flatMap((d) => fichiers(join(racine, d)))
const sansCommentaires = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/[^\n]*/g, "$1")
const ligne = (source: string, index: number) => source.slice(0, index).split("\n").length

/** `.then((r) => r.json())` : le corps d'une réponse 500 se lit comme une donnée. */
const CORPS_SANS_CONTROLE = /\.then\(\s*(?:async )?\(?\s*(\w+)(?:\s*:\s*\w+)?\s*\)?\s*=>\s*\1\.json\(\)\s*\)/g
/** `r.ok ? r.json() : []` ou `: { data: [] }` : l'échec devient une liste vide. */
const ECHEC_DEVENU_VIDE = /(\w+)\.ok\s*\?\s*(?:await\s+)?\1\.json\(\)\s*:\s*(?:\[\]|\{[^}]*\[\][^}]*\})/g

// Là où une lecture ratée ne trompe personne.
const SANS_CONSEQUENCE: Record<string, string> = {
  "components/gps/GpsMapPickerDialog.tsx": "la carte s'ouvre sur la France au lieu des parcelles",
  "app/jardin/page.tsx": "le calque des associations, facultatif, reste vide",
}

const trouver = (motif: RegExp) => ecrans.flatMap((fichier) => {
  const nom = fichier.slice(racine.length + 1)
  const source = sansCommentaires(readFileSync(fichier, "utf8"))
  return [...source.matchAll(motif)].map((m) => ({ nom, ou: `${nom}:${ligne(source, m.index)}` }))
})

describe("une lecture ratée ne se montre pas comme une liste vide", () => {
  it("aucune réponse n'est lue sans regarder si elle a réussi", () => {
    expect(trouver(CORPS_SANS_CONTROLE).map((f) => f.ou)).toEqual([])
  })

  it("aucun échec ne devient une liste vide", () => {
    const trouves = trouver(ECHEC_DEVENU_VIDE)
    expect(trouves.filter((f) => !(f.nom in SANS_CONSEQUENCE)).map((f) => f.ou)).toEqual([])
    // Une exception qui ne sert plus se retire.
    expect(Object.keys(SANS_CONSEQUENCE).filter((nom) => !trouves.some((f) => f.nom === nom))).toEqual([])
  })

  it("les motifs reconnaissent les écritures interdites", () => {
    for (const ecrit of ["fetch(u).then((r) => r.json())", "fetch(u).then(r => r.json())", "x.then((res: Response) => res.json())"]) {
      expect(ecrit.match(CORPS_SANS_CONTROLE), ecrit).toHaveLength(1)
    }
    for (const ecrit of ["(r) => (r.ok ? r.json() : [])", "res.ok ? await res.json() : { data: [] }"]) {
      expect(ecrit.match(ECHEC_DEVENU_VIDE), ecrit).toHaveLength(1)
    }
    expect("r.ok ? r.json() : null".match(ECHEC_DEVENU_VIDE)).toBeNull()
  })
})
