import { describe, expect, it } from "vitest"
import { isValidSlug, slugify } from "./slug"

describe("adresse de boutique tirée du nom", () => {
  it("retire accents et ponctuation", () => {
    expect(slugify("Ferme de l'Étang — Légumes & fruits")).toBe("ferme-de-l-etang-legumes-fruits")
  })

  // La coupe à 60 caractères tombait parfois sur un tiret : l'adresse proposée était refusée à l'enregistrement.
  it("un nom long donne toujours une adresse acceptée, où que tombe la coupe", () => {
    for (let n = 50; n <= 70; n++) {
      const slug = slugify(`${"a".repeat(n)} ferme fictive des grands champs`)
      expect(isValidSlug(slug), slug).toBe(true)
    }
  })
})
