import { describe, expect, it } from "vitest"
import { jsonLdSur } from "./json-ld"

describe("données structurées : un texte saisi ne ferme pas la balise", () => {
  it("échappe les chevrons et l'esperluette, et se relit à l'identique", () => {
    const donnees = { name: "Ferme </script><script>alert(1)</script> & fils" }
    const texte = jsonLdSur(donnees)
    expect(texte).not.toContain("<")
    expect(texte).not.toContain(">")
    expect(texte).not.toContain("&")
    expect(JSON.parse(texte)).toEqual(donnees)
  })
})
