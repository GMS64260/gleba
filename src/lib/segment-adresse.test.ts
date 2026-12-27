import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { lienPlanche } from "./planches/lien"
import { decoderSegment } from "./segment-adresse"

describe("nom qui contient un « % » dans une adresse (FB-VFFYMY)", () => {
  it.each(["Terrain 10 %", "100% bio", "Serre/2", "Carré n° 3", "50%25"])("« %s » : le lien ouvre la planche du même nom", (nom) => {
    const segment = lienPlanche({ plancheId: nom }).split("/").at(-1)!
    expect(decoderSegment(segment)).toBe(nom)
  })

  it("un segment déjà décodé par Next ne casse pas la page", () => {
    expect(decoderSegment("Terrain 10 %")).toBe("Terrain 10 %")
  })

  it("le lien préfère l'identifiant : deux planches peuvent porter le même nom", () => {
    expect(lienPlanche({ plancheRef: "id-fictif", plancheId: "Planche 1" })).toBe("/maraichage/planches/id-fictif")
  })

  it("aucune page ni route ne décode un segment sans garde", () => {
    const racine = join(process.cwd(), "src/app")
    const gardes = [
      "api/especes/[id]/route.ts", "api/especes/[id]/mon-rendement/route.ts", "api/maraichage/especes/[id]/associations/route.ts", // `try` autour du décodage
    ]
    const fautes = readdirSync(racine, { recursive: true, encoding: "utf8" })
      .filter((f) => /\[[^\]]+\]/.test(f) && /\.tsx?$/.test(f) && !f.includes(".test.") && !gardes.includes(f))
      .filter((f) => /\bdecodeURIComponent\(/.test(readFileSync(join(racine, f), "utf8")))
    expect(fautes, "utilisez decoderSegment").toEqual([])
  })
})
