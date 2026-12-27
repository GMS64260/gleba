// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SelectionSubTab } from "./SelectionSubTab"

const etat = vi.hoisted(() => ({ filiere: "compagnie" }))
vi.mock("@/lib/elevage/filiere-context", async (original) => ({ ...(await original<object>()), useFiliereSelection: () => etat.filiere }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
// La liste à recherche a ses propres tests ; ici seul compte ce que l'écran lui propose et en retient.
vi.mock("./AnimalCombobox", () => ({
  AnimalCombobox: ({ animaux, value, onChange, emptyLabel }: { animaux: { id: number; nom: string }[]; value: string; onChange: (v: string) => void; emptyLabel: string }) =>
    createElement("select", { "aria-label": emptyLabel, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) },
      createElement("option", { value: "" }, "Aucun"), ...animaux.map((a) => createElement("option", { key: a.id, value: a.id }, a.nom))),
}))

const animal = (id: number, nom: string, sexe: string, espece: string, filiere: string) => ({ id, nom, identifiant: null, sexe, race: null, especeAnimale: { id: espece, nom: espece, filiere } })
const ANIMAUX = [
  animal(1, "Chienne", "femelle", "chien", "compagnie"), animal(2, "Chien", "male", "chien", "compagnie"),
  animal(3, "Chatte", "femelle", "chat", "compagnie"), animal(4, "Jument", "femelle", "cheval", "equin"),
  animal(5, "Étalon poney", "male", "poney_shetland", "equin"),
]
const fetchMock = vi.fn<typeof fetch>()
let repondreCoi: ((r: Response) => void) | null = null

beforeEach(() => {
  etat.filiere = "compagnie"
  repondreCoi = null
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    const u = String(url)
    if (u.startsWith("/api/elevage/animaux")) return Response.json({ data: ANIMAUX })
    if (u.startsWith("/api/elevage/consanguinite")) return new Promise<Response>((r) => { repondreCoi = r })
    if (init?.method === "POST" || init?.method === "PUT") return Response.json({ data: { id: "x" } }, { status: 201 })
    if (u.startsWith("/api/elevage/pedigree")) return Response.json({ data: { numeroLof: "LOF-FICTIF", updatedAt: "2026-12-01T00:00:00Z" } })
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const liste = (nom: string) => screen.getByLabelText<HTMLSelectElement>(nom)
const choisir = (nom: string, valeur: string) => fireEvent.change(liste(nom), { target: { value: valeur } })
const ouvrir = async () => { const vue = render(createElement(SelectionSubTab)); await screen.findAllByRole("option", { name: "Chienne" }); return vue }

describe("Sélection : un animal sorti de la liste n'est plus choisi", () => {
  it("l'atelier équin n'enregistre rien sur la chienne choisie avant (FB-KF9XIR, FB-6LQ3RO)", async () => {
    const { rerender } = await ouvrir()
    choisir("Choisir…", "1")
    choisir("Choisir un animal…", "1")
    expect(await screen.findByDisplayValue("LOF-FICTIF")).toBeTruthy()

    etat.filiere = "equin"
    rerender(createElement(SelectionSubTab))
    expect(liste("Choisir…").value).toBe("")
    expect(liste("Choisir un animal…").value).toBe("")
    expect((screen.getByRole("button", { name: /Ajouter le test/ }) as HTMLButtonElement).disabled).toBe(true)
    // Le formulaire des papiers de la chienne a disparu avec elle.
    expect(screen.queryByDisplayValue("LOF-FICTIF")).toBeNull()
    expect(fetchMock.mock.calls.filter(([, i]) => i?.method === "POST" || i?.method === "PUT")).toHaveLength(0)

    choisir("Choisir…", "4")
    fireEvent.click(screen.getByRole("button", { name: /Ajouter le test/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => i?.method === "POST" && String(u).includes("tests-sante") && JSON.parse(i.body as string).animalId === 4)).toBe(true))
  })

  it("une chatte ne se compare pas au chien resté choisi (FB-JTVZP5)", async () => {
    await ouvrir()
    choisir("Choisir la femelle…", "1")
    choisir("Choisir le mâle…", "2")
    choisir("Choisir la femelle…", "3")
    expect(liste("Choisir le mâle…").value).toBe("")
    expect((screen.getByRole("button", { name: "Vérifier la compatibilité" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("un étalon poney se propose à une jument", async () => {
    etat.filiere = "equin"
    render(createElement(SelectionSubTab))
    await screen.findAllByRole("option", { name: "Jument" })
    choisir("Choisir la femelle…", "4")
    choisir("Choisir le mâle…", "5")
    expect(liste("Choisir le mâle…").value).toBe("5")
  })

  it("une réponse arrivée après un changement d'animal ne s'affiche pas", async () => {
    await ouvrir()
    choisir("Choisir la femelle…", "1")
    choisir("Choisir le mâle…", "2")
    fireEvent.click(screen.getByRole("button", { name: "Vérifier la compatibilité" }))
    await waitFor(() => expect(repondreCoi).not.toBeNull())
    choisir("Choisir la femelle…", "3")
    repondreCoi!(Response.json({ consanguinite: false, ancetres: [] }))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(/Aucun ancêtre commun/)).toBeNull()
  })
})
