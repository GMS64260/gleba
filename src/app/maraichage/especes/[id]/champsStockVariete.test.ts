import { createElement } from "react"
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ChampsStockVariete } from "./champsStockVariete"

const formulaire = { stockGraines: "", stockNbGraines: "", stockPlants: "" }
const html = renderToStaticMarkup(createElement(ChampsStockVariete, { valeurs: formulaire, onChange: () => {} }))

describe("champs de stock du dialogue de variété", () => {
  it("trois champs dans une grille dont les zones de saisie sont alignées en bas", () => {
    expect(html).toMatch(/^<div class="grid grid-cols-3 items-end gap-4">/)
    expect(html.match(/<input/g)).toHaveLength(3)
  })
  it("libellés courts (alignement conservé même s'ils passent sur deux lignes), avec la précision « mon stock » en title", () => {
    expect(html).toContain(">Stock (g)<")
    expect(html).toContain(">Nb de graines<")
    expect(html).toContain(">Mes plants<")
    expect(html).toContain('title="Mon stock de graines, en grammes"')
  })
})
