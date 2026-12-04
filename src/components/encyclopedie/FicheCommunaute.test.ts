// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({
  recherche: new URLSearchParams(),
  session: { data: { user: { id: "membre-fictif" } }, status: "authenticated" },
}))
vi.mock("next/navigation", () => ({
  useSearchParams: () => m.recherche,
  usePathname: () => "/referentiel/vegetaux/espece-fictive",
}))
vi.mock("next-auth/react", () => ({ useSession: () => m.session }))
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))

import { FicheCommunaute } from "./FicheCommunaute"

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/public/referentiel/vegetaux/espece-fictive/communaute") {
      return Response.json({ sections: [], revisions: [], discussions: [] })
    }
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("fiche d'une espèce — retours du terrain à 360 px (D377)", () => {
  it("laisse le libellé du bouton passer à la ligne", async () => {
    render(createElement(FicheCommunaute, { especeId: "espece-fictive", nom: "Espèce fictive" }))
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Retours du terrain" }))
    const bouton = await screen.findByRole("button", { name: "Consulter et partager les retours du terrain" })
    // jsdom ne mesure pas : on vérifie ce qui permet le retour à la ligne, une
    // fois fusionné avec la hauteur fixe et le `nowrap` du bouton de base.
    const classes = bouton.className.split(" ")
    expect(classes).toEqual(expect.arrayContaining(["h-auto", "min-h-11", "whitespace-normal"]))
    expect(classes).not.toContain("h-9")
    expect(classes).not.toContain("whitespace-nowrap")
  })
})
