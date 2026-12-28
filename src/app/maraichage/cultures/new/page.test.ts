// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import NewCulturePage from "./page"

const m = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() }, toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "ferme-test" } } }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/planche", () => ({ RotationAdviceCompact: () => null }))
vi.mock("@/components/cultures/AdjacenceAdvisor", () => ({ AdjacenceAdvisor: () => null }))
vi.mock("@/components/especes/EspeceCombobox", async () => {
  const R = await import("react")
  return {
    EspeceCombobox: ({ options, onChange }: { options: { id: string; nom?: string | null }[]; onChange: (id: string) => void }) =>
      R.createElement("select", { "aria-label": "Espèce test", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) },
        R.createElement("option", { value: "" }, "-"),
        ...options.map((o) => R.createElement("option", { key: o.id, value: o.id }, o.nom ?? o.id))),
  }
})

const itp = {
  id: "itp-radis", nom: "radis — plein champ", userId: null, origine: "gleba", especeId: "radis",
  semaineSemis: 12, semainePlantation: null, semaineRecolte: 18, nbRangs: 6, espacement: 5, espacementRangs: 15, typePlanche: null,
}
const panne = () => Response.json({ error: "Service indisponible" }, { status: 503 })
/** Réponses par préfixe d'adresse ; une panne se répare en changeant la valeur. */
let reponses: Record<string, () => Response>

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  reponses = {
    "/api/especes?": () => Response.json({ data: [{ id: "radis", nom: "Radis", type: "legume" }] }),
    "/api/planches?": () => Response.json({ data: [{ id: "p1", nom: "Planche 1", longueur: 10, type: null }] }),
    "/api/especes/radis": () => Response.json({ varietes: [{ id: "v1", nom: "18 jours", especeId: "radis" }] }),
    "/api/itps?": () => Response.json({ data: [itp] }),
  }
  vi.stubGlobal("fetch", vi.fn(async (entree: string) => {
    const cle = Object.keys(reponses).find((prefixe) => entree.startsWith(prefixe))
    if (!cle) throw new Error(`Requête inattendue : ${entree}`)
    return reponses[cle]()
  }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const especes = () => screen.getByLabelText("Espèce test")
async function choisirRadis() {
  await screen.findByRole("option", { name: "Radis" })
  fireEvent.change(especes(), { target: { value: "radis" } })
}

describe("Nouvelle culture : une lecture en échec n'est pas une liste vide", () => {
  it("dit que les espèces et planches ne sont pas chargées, et recommence", async () => {
    reponses["/api/planches?"] = panne
    render(React.createElement(NewCulturePage))

    expect((await screen.findByRole("alert")).textContent).toContain("n'ont pas pu être chargées")
    reponses["/api/planches?"] = () => Response.json({ data: [{ id: "p1", nom: "Planche 1", longueur: 10 }] })
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))

    expect(await screen.findByRole("option", { name: "Planche 1" })).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("itinéraires en panne : le dit au lieu d'« Aucun ITP », puis les propose", async () => {
    reponses["/api/itps?"] = panne
    render(React.createElement(NewCulturePage))
    await choisirRadis()

    expect((await screen.findByRole("alert")).textContent).toContain("itinéraires de cette espèce")
    expect(document.body.textContent).not.toContain("Aucun ITP")
    reponses["/api/itps?"] = () => Response.json({ data: [itp] })
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    await waitFor(() => expect(document.body.textContent).toContain("radis — plein champ"))
  })
})

describe("Nouvelle culture : avertissements de l'enregistrement", () => {
  it("les réunit dans un seul message : un seul est visible à la fois", async () => {
    const warnings = ["Planche P1 : longueur 40 m pour 10 m.", "Semis hors de la fenêtre conseillée."]
    reponses["/api/cultures"] = () => Response.json({ id: 12, warnings }, { status: 201 })
    render(React.createElement(NewCulturePage))
    await choisirRadis()
    await waitFor(() => expect(document.body.textContent).toContain("radis — plein champ"))
    fireEvent.click(screen.getByRole("button", { name: /Créer|Enregistrer/ }))

    await waitFor(() => expect(m.router.push).toHaveBeenCalledWith("/maraichage/cultures"))
    expect(m.toast).toHaveBeenCalledTimes(1)
    const { title, description } = m.toast.mock.calls[0][0]
    expect(title).toContain("Culture créée")
    for (const texte of warnings) expect(description).toContain(texte)
  })
})

describe("Nouvelle culture : graines manquantes", () => {
  it("les dit dès la variété choisie, sans bloquer l'enregistrement", async () => {
    reponses["/api/especes?"] = () => Response.json({ data: [{ id: "radis", nom: "Radis", type: "legume", modeSemis: "graine_directe", doseSemis: 2, uniteDose: "g_m2", margeSecuritePct: 15 }] })
    reponses["/api/planches?"] = () => Response.json({ data: [{ id: "p1", nom: "Planche 1", longueur: 10, largeur: 1, type: null }] })
    reponses["/api/varietes?"] = () => Response.json({ data: [{ id: "v1", userStockGraines: 12 }] })
    window.history.replaceState(null, "", "/?plancheId=p1")
    render(React.createElement(NewCulturePage))
    await choisirRadis()
    await waitFor(() => expect(document.body.textContent).toContain("radis — plein champ"))
    const variete = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "v1"))!
    fireEvent.change(variete, { target: { value: "v1" } })

    expect(await screen.findByText(/Stock insuffisant : il manque ≈ 800 graines \(8 g\)/)).toBeTruthy()
    expect((screen.getByRole("button", { name: /Enregistrer/ }) as HTMLButtonElement).disabled).toBe(false)
    window.history.replaceState(null, "", "/")
  })
})

describe("Nouvelle culture : fenêtre de l'itinéraire dépassée (QA cmy7nre7s)", () => {
  // Plantation en semaine 1 : toujours passée, le cycle est décalé à aujourd'hui.
  const decale = { ...itp, semaineSemis: null, semainePlantation: 1, semaineRecolte: 18 }
  it.each([["Date plantation", "2027-03-01"], ["Début de récolte", "2027-09-01"]])("le message du décalage part dès que « %s » est corrigée", async (champ, jour) => {
    reponses["/api/itps?"] = () => Response.json({ data: [decale] })
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-10T10:00:00") })
    try {
      render(React.createElement(NewCulturePage))
      await choisirRadis()
      await screen.findByText(/cycle décalé de \d+ j/)
      fireEvent.change(screen.getByLabelText(new RegExp(`^${champ}`)), { target: { value: jour } })
      expect(screen.queryByText(/cycle décalé de/)).toBeNull()
    } finally { vi.useRealTimers() }
  })
})
