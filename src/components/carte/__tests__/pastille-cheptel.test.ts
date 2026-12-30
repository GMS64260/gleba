// @vitest-environment jsdom
import { expect, it } from "vitest"
import { pastilleCheptel } from "../ParcelleLayer"

it("la pastille s'élargit à son texte et se lit avec le nom de la parcelle, jamais exécuté", () => {
  const nom = 'Pré <img src=x onerror="alert(1)">'
  const element = pastilleCheptel(nom, "71 têtes").createIcon()
  // Sans cela, Leaflet lui donne 12 × 12 px et le texte déborde d'un rond.
  expect([element.style.width, element.style.height]).toEqual(["", ""])
  expect(element.textContent).toBe(`${nom} : 71 têtes`)
  expect(element.querySelector("img")).toBeNull()
})
