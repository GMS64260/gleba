import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Un chargement qui dépend d'un filtre (année, espèce, recherche…) peut
 * répondre après un second choix : sa réponse remplaçait la liste demandée en
 * dernier, sous le nouveau filtre (signalements du 2026-12-27). Tout chargeur de
 * ce genre écarte une réponse dépassée, par `useDerniereDemande` ou un signal.
 */
// Fixes tant que la page est ouverte : la fiche affichée, le compte.
const IDENTITES = ["toast", "id", "especeId", "plancheId", "isAuthenticated", "base", "demo", "params?.slug"]
const GARDES = /\b(actuelle|estActuelle|signal|numero|demande|tour|seq|requete|requestId|annule|cancelled|ignore)\b/

const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? fichiers(join(dossier, e.name)) : e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [join(dossier, e.name)] : [])

describe("chargements filtrés : une réponse dépassée ne remplace pas la dernière demandée", () => {
  it("chaque chargeur dépendant d'un filtre garde sa dernière demande", () => {
    const racine = join(process.cwd(), "src")
    const fautifs: string[] = []
    for (const fichier of fichiers(racine)) {
      const source = readFileSync(fichier, "utf8")
      for (const m of source.matchAll(/const (\w+) = (?:React\.)?useCallback\(async \([^)]*\)(?:: [^=]+)? => \{([\s\S]*?)\n  \}, \[([^\]]*)\]\)/g)) {
        const [, nom, corps, deps] = m
        const filtres = deps.split(",").map((d) => d.trim()).filter((d) => d && !IDENTITES.includes(d))
        if (!corps.includes("fetch(") || !/\bset[A-Z]\w*\(/.test(corps) || filtres.length === 0 || GARDES.test(corps)) continue
        if (/method:\s*["'](POST|PATCH|PUT|DELETE)/.test(corps)) continue
        fautifs.push(`${fichier.slice(racine.length + 1)}:${nom} [${filtres.join(", ")}]`)
      }
    }
    expect(fautifs).toEqual([])
  })
})
