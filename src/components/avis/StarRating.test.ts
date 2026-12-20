import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Star as EtoilePhosphor } from "@phosphor-icons/react/ssr"

// En production, tsconfig redirige `lucide-react` vers Phosphor ; vitest ne lit
// pas cet alias. Sans ce mock, le test verrait les étoiles à trait de Lucide.
vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))

import { StarRating } from "./StarRating"

const trace = (weight: "regular" | "fill") =>
  renderToStaticMarkup(createElement(EtoilePhosphor, { weight })).match(/ d="([^"]+)"/)![1]
const CONTOUR = trace("regular")
const PLEINE = trace("fill")

function etoiles(html: string) {
  return [...html.matchAll(/<svg[^>]*class="([^"]*)"[^>]*>.*?<\/svg>/g)].map(([svg, classes]) => ({
    classes,
    forme: svg.includes(PLEINE) ? "pleine" : svg.includes(CONTOUR) ? "contour" : "autre",
  }))
}

describe("StarRating", () => {
  it("dessine en saisie les étoiles vides en contour et les étoiles notées pleines", () => {
    const html = renderToStaticMarkup(createElement(StarRating, { value: 2, onChange: () => {}, label: "Goût" }))
    const rendu = etoiles(html)
    expect(rendu.map((e) => e.forme)).toEqual(["pleine", "pleine", "contour", "contour", "contour"])
    // Une icône Phosphor est un chemin rempli : une classe fill-* l'efface ou la déforme.
    for (const { classes } of rendu) expect(classes).not.toMatch(/(^|\s)fill-/)
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Goût"')
    expect(html).toContain('aria-label="2 sur 5" aria-pressed="true"')
  })

  it("garde les cinq étoiles visibles sans note, en saisie comme en lecture", () => {
    for (const props of [{ value: null, onChange: () => {} }, { value: 0 }]) {
      const rendu = etoiles(renderToStaticMarkup(createElement(StarRating, props)))
      expect(rendu.filter((e) => e.forme === "contour")).toHaveLength(5)
      for (const { classes } of rendu) expect(classes).not.toMatch(/(^|\s)fill-/)
    }
  })

  it("annonce la note en lecture et superpose les étoiles pleines à l'échelle", () => {
    const html = renderToStaticMarkup(createElement(StarRating, { value: 3.5 }))
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Note : 3,5 sur 5"')
    expect(html).toContain("width:70%")
    const rendu = etoiles(html)
    expect(rendu.filter((e) => e.forme === "contour")).toHaveLength(5)
    expect(rendu.filter((e) => e.forme === "pleine")).toHaveLength(5)
  })
})
