// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 et contre-relectures du 2027-01-01 : une commande restait « Prête » avec un lot daté d'après
 * sa livraison (récolte redatée, mise de côté ancienne), à l'écran, à l'impression et à l'enregistrement suivant.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
import { FeuillePreparation } from "./FeuillePreparation"

const lot = (id: number, recolteLe: string) => ({ id, numero: `LOT-${id}`, especeId: "mache", unite: "kg", jusquAu: null, recolteLe, libre: 6, reserves: [] })
const range = (recolteId: number, quantite: number) => ({ recolteId, especeId: "mache", unite: "kg", quantite, aPorter: quantite, caisse: null })
let lots: object[], ranges: object[], bloques: object[], preparation: string
const envois: Array<Record<string, unknown>> = []
beforeEach(() => {
  envois.length = 0; bloques = []; preparation = "prete"
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { envois.push(JSON.parse(String(init.body))); return Response.json({ data: {} }) }
    return Response.json({ data: {
      aujourdhui: "2026-12-31", jour: "2026-12-31", jours: [{ jour: "2026-12-31", commandes: 1 }], tournees: [], tournee: null, lots,
      produits: [{ cle: "kg|mache", especeId: "mache", nom: "Mâche fictive", unite: "kg", total: 6, enStock: 0, aChoisir: 0, aCueillir: 0, introuvable: 6, manqueJour: 6 }],
      commandes: [{
        id: "c1", clientId: 1, clientNom: "Restaurant fictif", dateLivraison: "2026-12-31", statut: "confirmee", notes: null, tournee: null, preparation,
        responsable: null, soldeMotif: null, version: 3, enRetard: false, bons: [], nonComparees: [], bloques, lots: ranges, retenus: [],
        suivi: [{ especeId: "mache", produit: "Mâche fictive", unite: "kg", commande: 6, livre: 0, reste: 6, surBon: 0, aPreparer: 6 }],
        lignes: [{ especeId: "mache", produit: "Mâche fictive", quantite: 6, unite: "kg" }],
      }],
    } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const etat = async () => (await screen.findByLabelText("Préparation") as HTMLSelectElement).value

it("un lot du jour reste choisi et la commande reste prête", async () => {
  lots = [lot(1, "2026-12-31")]; ranges = [range(1, 6)]
  render(createElement(FeuillePreparation))
  expect(await etat()).toBe("prete")
  expect(screen.queryByText(/plus utilisable pour cette livraison/)).toBeNull()
})

it("un lot daté du lendemain est retiré et signalé, et la commande n'est plus dite ni renvoyée « Prête »", async () => {
  lots = [lot(2, "2027-01-01")]; ranges = [range(2, 6)]
  render(createElement(FeuillePreparation))
  expect(await etat()).toBe("a_preparer")
  expect(screen.getByText(/6 kg de « Mâche fictive » mis de côté : le lot n’est plus utilisable pour cette livraison/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la préparation" }))
  await waitFor(() => expect(envois).toHaveLength(1))
  expect(envois[0]).toMatchObject({ preparation: "a_preparer", lots: [], versionLue: 3 })
})

it("une seule des deux caisses est à refaire : la commande repasse en cours", async () => {
  lots = [lot(1, "2026-12-30"), lot(2, "2027-01-01")]; ranges = [range(1, 2), range(2, 4)]
  render(createElement(FeuillePreparation))
  expect(await etat()).toBe("en_cours")
})

// Voisine de la fiche du 2027-01-01 : le lot choisi sous « Mâche », rangé ailleurs sous une autre espèce de la même
// commande, était mis de côté pour elle sans un mot.
it("l'enregistrement dit sous quelle espèce chaque lot était affiché ; refusé, la feuille est relue et le message reste", async () => {
  lots = [lot(1, "2026-12-31")]; ranges = [range(1, 6)]
  const MESSAGE = "Un des lots choisis a été rangé sous une autre espèce depuis l’ouverture de cette feuille."
  const servir = globalThis.fetch
  let lectures = 0
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") { lectures++; return servir(url, init) }
    envois.push(JSON.parse(String(init.body)))
    return Response.json({ error: MESSAGE, code: "LOT_CHANGE" }, { status: 409 })
  }))
  render(createElement(FeuillePreparation))
  expect(await etat()).toBe("prete")
  const avant = lectures
  fireEvent.change(screen.getByLabelText("Responsable"), { target: { value: "Équipe fictive" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la préparation" }))
  await waitFor(() => expect(screen.getByText(MESSAGE)).toBeTruthy())
  expect(envois).toEqual([expect.objectContaining({ lots: [{ recolteId: 1, quantite: 6, caisse: "", especeLue: "mache" }] })])
  await waitFor(() => expect(lectures).toBe(avant + 1))
})

// Fiche du 2027-01-02 : la feuille faisait porter la caisse d'un lot bloqué.
it("la caisse d'un lot bloqué est à mettre à l'écart, à l'écran comme sur la feuille imprimée, et se remplace", async () => {
  lots = [lot(1, "2026-12-31")]; ranges = []; preparation = "a_preparer"
  bloques = [{ recolteId: 9, especeId: "mache", unite: "kg", quantite: 2.375, caisse: "Caisse 1", surBon: true, motif: "Lot bloqué depuis le 31/12/2026 : Odeur suspecte" }]
  render(createElement(FeuillePreparation))
  expect(await etat()).toBe("a_preparer")
  const ligne = screen.getByText(/^Caisse 1, 2,375 kg de « Mâche fictive » : à mettre à l’écart, ne pas livrer\. Lot bloqué depuis le 31\/12\/2026 : Odeur suspecte\. Un bon en attente porte encore ce lot/)
  expect(ligne.closest("[class*='print:hidden']")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Prendre dans un lot" }))
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la préparation" }))
  await waitFor(() => expect(envois).toMatchObject([{ lots: [{ recolteId: 1, quantite: 6 }] }]))
})
