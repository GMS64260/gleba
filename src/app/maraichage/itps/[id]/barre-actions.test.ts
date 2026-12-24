// @vitest-environment jsdom
import * as React from "react"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import EditITPPage from "./page"

const m = vi.hoisted(() => ({ toast: vi.fn(), router: { push: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router, useParams: () => ({ id: "cmx0itpprive00000000000001" }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "proprietaire-fictif", role: "USER" } }, status: "authenticated" }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "proprietaire-fictif" } }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({
  AppHeader: () => null,
  PageToolbar: ({ children }: { children: React.ReactNode }) => React.createElement("header", null, children),
}))
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))

// D378 : itinéraire personnel modifiable par son propriétaire.
const itp = {
  id: "cmx0itpprive00000000000001", nom: "Radis de printemps fictif", userId: "proprietaire-fictif", origine: "perso",
  partageCommunaute: false, especeId: null, espece: null, sourceRecordId: null,
  actif: true, statutValidation: "PERSONNEL", _count: { cultures: 0, rotationsDetails: 0 },
}
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    let data: unknown
    if (url === `/api/itps/${itp.id}`) data = itp
    else if (url.startsWith("/api/especes?")) data = { data: [] }
    else if (url === "/api/calendrier-climat") data = { zone: null }
    else throw new Error(`Requête inattendue : ${url}`)
    return { ok: true, json: async () => data } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("fiche d'un itinéraire personnel — barre d'actions à 360 px (D378)", () => {
  it("laisse les boutons passer à la ligne, Enregistrer restant à droite", async () => {
    render(React.createElement(EditITPPage))
    const enregistrer = await screen.findByRole("button", { name: "Enregistrer" })
    // jsdom ne mesure pas : on vérifie ce qui permet le retour à la ligne.
    const groupe = enregistrer.parentElement!
    const barre = groupe.parentElement!
    expect(barre.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-wrap"]))
    expect(groupe.className.split(" ")).toContain("ml-auto")
    expect(within(barre).getByRole("button", { name: "Supprimer" })).toBeDefined()
    // Coupé seulement s'il ne tient pas seul sur sa ligne (pas `break-all`).
    expect(screen.getByText(itp.id).className).toContain("[overflow-wrap:anywhere]")
  })
})
