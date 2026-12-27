import { readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { PAGES, pagesProches } from "./pages"

const DOSSIER = join(process.cwd(), "src/app/(marketing)")
/** Servie par son propre bloc du plan du site : c'est une page de lecture, pas une page de sujet. */
const HORS_LISTE = new Set(["videos"])

describe("liste des pages de la vitrine", () => {
  it("contient chaque page du dossier (marketing), et rien d'autre", () => {
    const dossiers = readdirSync(DOSSIER, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !HORS_LISTE.has(e.name))
      .map((e) => `/${e.name}`)
    expect(PAGES.map((p) => p.href).sort()).toEqual(dossiers.sort())
  })

  it("ne propose que des pages voisines qui existent, sans se citer elle-même", () => {
    for (const page of PAGES) {
      expect(pagesProches(page.href).map((p) => p.href), page.href).toEqual(page.proches)
      expect(page.proches, page.href).not.toContain(page.href)
      expect(new Set(page.proches).size, page.href).toBe(page.proches.length)
    }
  })

  it("donne à chaque page au moins deux liens « à lire ensuite » venus d'ailleurs", () => {
    const recus = new Map<string, number>(PAGES.map((p) => [p.href, 0]))
    for (const page of PAGES) for (const h of page.proches) recus.set(h, (recus.get(h) ?? 0) + 1)
    expect([...recus].filter(([, n]) => n < 2)).toEqual([])
  })

  it("garde des dates et des priorités que le plan du site accepte", () => {
    for (const page of PAGES) {
      expect(page.maj, page.href).toMatch(/^20\d\d-\d\d-\d\d$/)
      expect(page.priorite, page.href).toBeGreaterThan(0)
      expect(page.priorite, page.href).toBeLessThanOrEqual(1)
      expect(page.resume.length, page.href).toBeLessThanOrEqual(80)
    }
  })
})
