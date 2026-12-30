/// <reference types="vite/client" />
import { describe, expect, it } from "vitest"
import type { Metadata } from "next"
import { readFile } from "node:fs/promises"
import { OG_IMAGE, OG_PLAN_3D } from "./og"

/**
 * Garde-fous SEO des pages publiques (constats du 2026-10-10 sur gleba.fr) :
 * - une canonical héritée du layout racine désignait l'accueil comme original
 *   de /communaute, /glossaire et /licence ;
 * - un `openGraph` déclaré par une page remplaçait celui du layout : l'image
 *   de partage, le nom du site et la locale disparaissaient.
 */

const pagesMetier = import.meta.glob<{ metadata: Metadata }>("/src/app/\\(marketing\\)/**/page.tsx", { eager: true })
const autres: Record<string, () => Promise<{ metadata: Metadata }>> = {
  "": () => import("@/app/page"),
  "/communaute": () => import("@/app/communaute/layout"),
  "/glossaire": () => import("@/app/glossaire/page"),
  "/licence": () => import("@/app/licence/page"),
  "/suppression-compte": () => import("@/app/suppression-compte/page"),
  "/referentiel": () => import("@/app/referentiel/page"),
  "/tarifs": () => import("@/app/tarifs/page"),
  "/cgv": () => import("@/app/cgv/page"),
  "/confidentialite": () => import("@/app/confidentialite/page"),
  "/mentions-legales": () => import("@/app/mentions-legales/page"),
}

function cheminDe(fichier: string): string {
  // Pages imbriquées comprises (/videos/<film>) : tout le chemin sous (marketing).
  return fichier.replace(/^\/src\/app\/\(marketing\)/, "").replace(/\/page\.tsx$/, "")
}

function titreDe(m: Metadata): string {
  const t = m.title
  if (typeof t === "string") return t
  if (t && typeof t === "object" && "absolute" in t) return String(t.absolute)
  return ""
}

function verifier(chemin: string, m: Metadata) {
  expect(m.alternates?.canonical, `canonical de ${chemin || "/"}`).toBe(`https://gleba.fr${chemin}`)
  const og = m.openGraph as { images?: unknown[]; siteName?: string; locale?: string } | undefined
  if (og) {
    // Une page peut porter sa propre image (film), mais toujours un PNG ou un
    // JPEG du site en 1200×630 : le WebP est mal lu par plusieurs réseaux.
    const images = (og.images ?? []) as { url?: string; width?: number; height?: number }[]
    expect(images.length, `image de partage de ${chemin || "/"}`).toBeGreaterThan(0)
    for (const image of images) {
      expect(image.url, `image de partage de ${chemin || "/"}`).toMatch(/^https:\/\/gleba\.fr\/.+\.(?:png|jpe?g)$/)
      expect([image.width, image.height], `dimensions de ${image.url}`).toEqual([1200, 630])
    }
    expect(og.siteName).toBe("Gleba")
    expect(og.locale).toBe("fr_FR")
  }
  // Le gabarit du layout ajoute « | Gleba » : le titre ne répète pas la marque.
  if (typeof m.title === "string") expect(m.title, `titre de ${chemin}`).not.toMatch(/Gleba/)
  expect(titreDe(m).length, `titre de ${chemin || "/"}`).toBeGreaterThan(10)
  expect(m.description?.length ?? 0, `description de ${chemin || "/"}`).toBeGreaterThan(60)
  // Audit SEO du 2026-11-09 : au-delà, Google coupe le titre ou la
  // description dans ses résultats. Le gabarit ajoute « | Gleba » (8 signes).
  const titreAffiche = typeof m.title === "string" ? `${m.title} | Gleba` : titreDe(m)
  expect(titreAffiche.length, `titre affiché de ${chemin || "/"} : « ${titreAffiche} »`).toBeLessThanOrEqual(60)
  expect(m.description?.length ?? 0, `description de ${chemin || "/"}`).toBeLessThanOrEqual(160)
}

describe("métadonnées des pages publiques", () => {
  it("laisse X reprendre le titre et l'image de chaque page", async () => {
    // Un titre posé sur la carte du layout s'imposait à 248 pages sur 253 (audit du 2026-12-30).
    const source = await readFile("src/app/layout.tsx", "utf8")
    expect(source).toContain('twitter: { card: "summary_large_image" },')
    const og = source.slice(source.indexOf("  openGraph: {"), source.indexOf("  twitter:"))
    expect(og).toContain("images: [OG_IMAGE]")
    expect(og).not.toMatch(/title:|description:|url:/)
  })

  it.each([OG_IMAGE, OG_PLAN_3D])("sert l'image de partage $url à ses vraies dimensions", async ({ url, width, height }) => {
    const { default: sharp } = await import("sharp")
    const image = await sharp(`public${new URL(url).pathname}`).metadata()
    expect([image.width, image.height, image.format]).toEqual([width, height, "jpeg"])
  })

  it("trouve les pages du groupe (marketing)", () => {
    // Plancher, pas un compte exact : une page ajoutée est couverte d'office.
    expect(Object.keys(pagesMetier).length).toBeGreaterThanOrEqual(21)
  })

  for (const [fichier, mod] of Object.entries(pagesMetier)) {
    it(`${cheminDe(fichier)} : canonical propre et image de partage`, () => {
      verifier(cheminDe(fichier), mod.metadata)
    })
  }

  for (const [chemin, charger] of Object.entries(autres)) {
    it(`${chemin || "/"} : canonical propre et image de partage`, async () => {
      verifier(chemin, (await charger()).metadata)
    })
  }
})
