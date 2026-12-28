import { describe, expect, it } from "vitest"
import { labelNature, labelStatut, labelTypeFormation } from "@/lib/verger/libelles-campagne"

describe("libellés d'une campagne de plantation", () => {
  it("nomme la nature, le statut et le type de formation au lieu de leur code", () => {
    expect(labelNature("replantation_apres_coupe")).toBe("Replantation après coupe")
    expect(labelStatut("planifiee")).toBe("Planifiée")
    expect(labelTypeFormation("forestier_futaie")).toBe("Futaie forestière")
  })

  it("au verger et en haie, dans les mots de l'assistant de plantation", () => {
    expect(labelNature("boisement", "verger")).toBe("Première plantation")
    expect(labelNature("regarnissage", "haie")).toBe("Complément de rang")
    expect(labelNature("boisement", "forestier_futaie")).toBe("Boisement (terrain nu)")
    expect(labelNature("renouvellement", "verger")).toBe("Renouvellement progressif")
  })

  it("rend un code inconnu lisible plutôt que de le masquer", () => {
    expect(labelNature("essai_local")).toBe("essai local")
    expect(labelStatut("en_attente")).toBe("en attente")
  })
})
