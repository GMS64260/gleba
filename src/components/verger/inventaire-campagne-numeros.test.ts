// @vitest-environment jsdom
/** Les numéros annoncés avant d'enregistrer sont ceux que les arbres recevront (FB-25E7XF). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
vi.mock("@/components/exploitation/ZoneSaisie", () => ({ usePeutEcrire: () => true }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
import { InventaireCampagne } from "./InventaireCampagne"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("trois arbres portent déjà ce nom : l'écran annonce 4 et 5", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    plantee: true, surLaParcelle: false, disponibles: [], disponiblesTronques: false, lotsDisponibles: [],
    nomsNumerotes: ["Reinette fictive 1", "reinette fictive 2", "Reinette fictive 3"],
    lignes: [{ id: 1, rang: null, espece: "Pommier", variete: "Reinette fictive", provenance: null, porteGreffe: null, nombrePlants: 5, enInventaire: 3, reste: 2, arbres: [], lots: [] }],
  })))
  render(createElement(InventaireCampagne, { campagneId: 1 }))
  fireEvent.click(await screen.findByRole("button", { name: /inventaire/i }))
  expect(await screen.findByText("2 fiches : « Reinette fictive 4 », « Reinette fictive 5 »")).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/Nom commun/), { target: { value: "Bout de rang" } })
  expect(screen.getByText("2 fiches : « Bout de rang 1 », « Bout de rang 2 »")).toBeTruthy()
})
