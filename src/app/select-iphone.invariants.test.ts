import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

/**
 * FB-TIRRVJ : mesuré dans WebKit à 360 px, un libellé long choisi dans une liste
 * donnait une page de 428 px. `overflow` et `min-width` n'y changent rien ;
 * avec `contain: paint`, la page revient à 360 px.
 */
it("une liste déroulante ne peut pas élargir la page sur iPhone", () => {
  const css = readFileSync("src/app/globals.css", "utf8")
  expect(css).toMatch(/\n\s*select \{\s*contain: paint;\s*\}/)
})
