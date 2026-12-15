import { describe, expect, it } from "vitest"
import { labelNature, labelStatut, labelTypeFormation } from "@/lib/verger/libelles-campagne"

describe("libellés d'une campagne de plantation", () => {
  it("nomme la nature, le statut et le type de formation au lieu de leur code", () => {
    expect(labelNature("replantation_apres_coupe")).toBe("Replantation après coupe")
    expect(labelStatut("planifiee")).toBe("Planifiée")
    expect(labelTypeFormation("forestier_futaie")).toBe("Futaie forestière")
  })

  it("rend un code inconnu lisible plutôt que de le masquer", () => {
    expect(labelNature("essai_local")).toBe("essai local")
    expect(labelStatut("en_attente")).toBe("en attente")
  })
})
