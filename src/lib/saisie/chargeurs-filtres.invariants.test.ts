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
// Un effet se garde aussi par une variable que son nettoyage bascule.
const GARDES_EFFET = /\b(actuelle|estActuelle|signal|numero|demande|tour|seq|requete|requestId|annule|cancelled|ignore|actif|active|vivant|monte|mounted|courant|perime|perimee|depassee)\b/
// Ouverture d'une fenêtre, nouvel essai, formulaire, lecture des listes de choix : la question posée au serveur reste la même.
const IDENTITES_EFFET = [...IDENTITES, "lireListes", "router", "form", "open", "connecte", "tentative", "tentativeRecoltes", "recolteId", "versionFiche", "reload", "reloadVarietes", "familles.length", "checked", "status", "pathname"]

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

  // Contre-revue du 2026-12-28 : ce contrôle ne lisait que les `useCallback`. La météo d'une
  // autre parcelle et le conseil d'une autre année passaient par un `useEffect` sans garde.
  it("chaque effet qui charge selon un filtre écarte la réponse d'un choix quitté", () => {
    const racine = join(process.cwd(), "src")
    const fautifs: string[] = []
    let lus = 0
    for (const fichier of fichiers(racine)) {
      const source = readFileSync(fichier, "utf8")
      for (const m of source.matchAll(/\n  (?:React\.)?useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[([^\]]*)\]\)/g)) {
        const [, corps, deps] = m
        const filtres = deps.split(",").map((d) => d.trim()).filter((d) => d && !IDENTITES_EFFET.includes(d))
        if (!corps.includes("fetch(") || !/\bset[A-Z]\w*\(/.test(corps) || filtres.length === 0) continue
        if (/method:\s*["'](POST|PATCH|PUT|DELETE)/.test(corps)) continue
        lus++
        if (!GARDES_EFFET.test(corps)) fautifs.push(`${fichier.slice(racine.length + 1)}:${source.slice(0, m.index).split("\n").length + 1} [${filtres.join(", ")}]`)
      }
    }
    expect(fautifs).toEqual([])
    // Le motif reconnaît bien les écrans : une réécriture qui le rendrait aveugle se verrait ici.
    expect(lus).toBeGreaterThan(20)
  })
})
