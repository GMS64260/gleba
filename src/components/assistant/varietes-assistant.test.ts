import { describe, expect, it, vi } from "vitest"
import type { VarieteData } from "./AssistantDialog"
import { chargerVarietesEspece, filtrerVarietesAssistant, ordonnerVarietesAssistant } from "./varietes-assistant"

const variete = (id: string, champs: Partial<VarieteData> = {}): VarieteData => ({ id, especeId: "Tomate", ...champs })
const reponse = (data: VarieteData[], totalPages: number) => new Response(JSON.stringify({ data, totalPages }))

describe("chargement des variétés de l'assistant", () => {
  it("lit toutes les pages de l'espèce", async () => {
    const lire = vi.fn()
      .mockResolvedValueOnce(reponse([variete("a")], 2))
      .mockResolvedValueOnce(reponse([variete("Tomate-Marmande")], 2))
    const lues = await chargerVarietesEspece("Tomate cerise", lire)
    expect(lues.map((v) => v.id)).toEqual(["a", "Tomate-Marmande"])
    expect(lire.mock.calls.map(([url]) => url)).toEqual([
      "/api/varietes?especeId=Tomate%20cerise&pageSize=500&page=1",
      "/api/varietes?especeId=Tomate%20cerise&pageSize=500&page=2",
    ])
  })
  it("une page en échec fait échouer tout le chargement", async () => {
    const lire = vi.fn()
      .mockResolvedValueOnce(reponse([variete("a")], 2))
      .mockResolvedValueOnce(new Response("", { status: 500 }))
    await expect(chargerVarietesEspece("Tomate", lire)).rejects.toThrow()
  })
})

describe("ordre et recherche des variétés de l'assistant", () => {
  const liste = [
    variete("Tomate-Ananas"),
    variete("Tomate-Marmande", { userStockNbGraines: 30 }),
    variete("cmperso1", { nom: "Cœur d'Albenga" }),
    variete("Tomate-Précoce", { nom: "Précoce de Marmande" }),
  ]
  const ids = (l: VarieteData[]) => l.map((v) => v.id)

  it("met le stock en tête, puis la variété déjà choisie devant", () => {
    expect(ids(ordonnerVarietesAssistant(liste, null))[0]).toBe("Tomate-Marmande")
    expect(ids(ordonnerVarietesAssistant(liste, "cmperso1")).slice(0, 2)).toEqual(["cmperso1", "Tomate-Marmande"])
  })
  it("cherche sans accents ni casse, depuis un début de mot", () => {
    expect(ids(filtrerVarietesAssistant(liste, "MARMA", null))).toEqual(["Tomate-Marmande", "Tomate-Précoce"])
    expect(ids(filtrerVarietesAssistant(liste, "precoce", null))).toEqual(["Tomate-Précoce"])
    expect(ids(filtrerVarietesAssistant(liste, "coeur d'al", null))).toEqual(["cmperso1"])
    expect(ids(filtrerVarietesAssistant(liste, "mande", null))).toEqual([])
  })
  it("ne cherche pas dans l'identifiant technique d'une variété nommée", () => {
    expect(ids(filtrerVarietesAssistant(liste, "cmpe", null))).toEqual([])
  })
  it("saisie vide : tout", () => {
    expect(filtrerVarietesAssistant(liste, "  ", null)).toHaveLength(4)
  })
  it("garde la variété choisie visible même hors recherche", () => {
    expect(ids(filtrerVarietesAssistant(liste, "marma", "Tomate-Ananas"))).toEqual(["Tomate-Ananas", "Tomate-Marmande", "Tomate-Précoce"])
  })
})
