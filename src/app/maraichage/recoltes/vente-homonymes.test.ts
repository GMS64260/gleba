// @vitest-environment jsdom
/**
 * Revue du 2026-12-19 : deux clients du même nom se confondaient dans la liste
 * de la vente d'une récolte, et la facture partait toujours à la première fiche.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { CLIENT_HOMONYME_A_CHOISIR } from "@/lib/comptabilite/rattachement-client"
import RecoltesPage from "./page"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const recolte = {
  id: 31, especeId: "carotte", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10, unite: "kg", statut: "en_stock",
  dateVente: null, prixKg: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "carotte", nom: "Carotte fictive", prixKg: null, famille: null },
  culture: { id: 5, variete: null, planche: null },
}
const clients = [
  { id: 901, nom: "Camille Martin", ville: "Pau" },
  { id: 902, nom: "Camille Martin", ville: "Lyon" },
]
const envois: Array<Record<string, unknown>> = []

// jsdom n'a ni ResizeObserver ni scrollIntoView, que la liste (cmdk) appelle.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-03T11:00:00Z"))
  envois.length = 0
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      envois.push({ url, ...JSON.parse(String(init.body)) })
      return Response.json({ id: 31 })
    }
    if (url.startsWith("/api/comptabilite/clients")) return Response.json({ data: clients })
    return Response.json({ data: url.includes("en_stock") ? [recolte] : [], total: 0 })
  }))
})
afterEach(() => {
  cleanup()
  // Les onglets mémorisent « Vendu » au retour d’une vente retrouvée.
  window.localStorage.clear()
  // Une vente restée sans réponse se garde le temps de l’onglet.
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function ouvrirVente() {
  render(createElement(RecoltesPage))
  fireEvent.click(await screen.findByRole("button", { name: "Vendre" }))
  fireEvent.change(screen.getByLabelText(/^Prix/), { target: { value: "3" } })
  return screen.getByLabelText("Client") as HTMLInputElement
}

describe("vendre une récolte à un client homonyme", () => {
  it("la fiche choisie dans la liste part par son identifiant", async () => {
    fireEvent.focus(await ouvrirVente())
    fireEvent.click(screen.getByRole("option", { name: /Lyon/ }))
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/recoltes/31", statut: "vendu", clientId: 902, clientNom: "Camille Martin", prixTotal: 30 })
  })

  it("la quantité préremplie se lit avec la virgule, et la corbeille dit ce qu'elle supprime", async () => {
    recolte.quantite = 9.715
    try {
      render(createElement(RecoltesPage))
      expect(await screen.findByRole("button", { name: "Supprimer la récolte : Carotte fictive, 01/12/2026" })).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "Vendre" }))
      expect(screen.getByLabelText<HTMLInputElement>(/^Quantité vendue/).value).toBe("9,715")
    } finally { recolte.quantite = 10 }
  })

  it("le nom seul, porté par deux fiches, n'envoie rien et demande de choisir", async () => {
    fireEvent.change(await ouvrirVente(), { target: { value: "camille martin" } })
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: CLIENT_HOMONYME_A_CHOISIR }))
    expect(envois).toEqual([])
  })
})

describe("une réponse de vente peut se perdre après l’écriture", () => {
  async function interrompre(mode: "coupure" | "passerelle" = "coupure") {
    const champ = await ouvrirVente()
    fireEvent.change(champ, { target: { value: "Foire" } })
    const requetes = vi.mocked(fetch)
    requetes.mockClear()
    if (mode === "coupure") requetes.mockRejectedValueOnce(new TypeError("réseau"))
    else requetes.mockResolvedValueOnce(new Response("", { status: 504 }))
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    const verifier = await screen.findByRole("button", { name: "Vérifier le lot" })
    expect(screen.getByRole("alert").textContent).toContain("Vente à vérifier")
    expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull()
    expect(champ.value).toBe("Foire")
    expect(requetes).toHaveBeenCalledTimes(1)
    return { verifier, requetes }
  }

  it("fermer le dialogue en cours de vente ne permet pas de soumettre un autre lot par erreur", async () => {
    fireEvent.change(await ouvrirVente(), { target: { value: "Foire" } })
    let terminer!: (reponse: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { terminer = resolve }))
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    await screen.findByRole("button", { name: "Enregistrement…" })
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }))
    const vendre = await screen.findByRole("button", { name: "Vendre" }) as HTMLButtonElement
    expect(vendre.disabled).toBe(true)
    terminer(new Response("", { status: 504 }))
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Vente à vérifier" })))
    // La liste est relue après fermeture et le bouton initial a été démonté.
    const reouverture = await screen.findByRole("button", { name: "Vendre" }) as HTMLButtonElement
    expect(reouverture.disabled).toBe(false)
    fireEvent.click(reouverture)
    await screen.findByRole("button", { name: "Vérifier le lot" })
    expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull()
  })

  // Contre-revue du 2026-12-31 : une vente partielle aboutie laisse un reliquat sous un nouvel
  // identifiant ; « Vendre » sur lui rouvrait un formulaire ordinaire, pour une seconde facture.
  const apresVentePartielle = (requetes: ReturnType<typeof vi.mocked<typeof fetch>>) => {
    const reliquat = { ...recolte, id: 32, quantite: 4, recolteOrigineId: 31 }
    requetes.mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        envois.push({ url })
        return Response.json({ id: 32 })
      }
      if (url === "/api/recoltes/31") return Response.json({ ...recolte, statut: "vendu", quantite: 6 })
      if (url.startsWith("/api/comptabilite/clients")) return Response.json({ data: clients })
      return Response.json({ data: url.includes("en_stock") ? [reliquat] : [], total: 0 })
    }) as typeof fetch)
  }
  const vendreLeReliquat = async () => {
    await waitFor(() => expect(screen.getByRole("button", { name: "Supprimer la récolte : Carotte fictive, 01/12/2026" })).toBeTruthy())
    await waitFor(() => expect(screen.queryByText("10 kg")).toBeNull())
    fireEvent.click(await screen.findByRole("button", { name: "Vendre" }))
    return screen.findByRole("button", { name: "Vérifier le lot" })
  }

  it("une vente partielle sans réponse se vérifie depuis son reliquat, sans seconde vente", async () => {
    const { requetes } = await interrompre()
    apresVentePartielle(requetes)
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }))
    const verifier = await vendreLeReliquat()
    expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull()
    fireEvent.click(verifier)
    // C'est le lot vendu qui est relu, pas le reliquat, qui dirait « toujours en stock ».
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Lot déjà vendu" })))
    expect(requetes.mock.calls.some(([url]) => url === "/api/recoltes/31")).toBe(true)
    expect(envois).toEqual([])
  })

  it("après rechargement de la page, la vente sans réponse reste à vérifier", async () => {
    const { requetes } = await interrompre()
    apresVentePartielle(requetes)
    cleanup()
    render(createElement(RecoltesPage))
    await vendreLeReliquat()
    expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull()
  })

  it("le lot supprimé entre-temps ne laisse pas un message de connexion : la vente se reprend", async () => {
    const { verifier, requetes } = await interrompre()
    requetes.mockResolvedValueOnce(Response.json({ error: "Récolte non trouvée" }, { status: 404 }))
    fireEvent.click(verifier)
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Le lot a changé" })))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("après le retour du réseau, relit la vente existante sans en proposer une seconde", async () => {
    const { verifier, requetes } = await interrompre()
    requetes.mockResolvedValueOnce(Response.json({ ...recolte, statut: "vendu", quantite: 6 }))
    fireEvent.click(verifier)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(requetes.mock.calls[1]).toEqual(["/api/recoltes/31", expect.objectContaining({ cache: "no-store" })])
    expect(requetes.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1)
    expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Lot déjà vendu" }))
  })

  it("une relecture en échec ne débloque pas un nouvel envoi", async () => {
    const { verifier, requetes } = await interrompre("passerelle")
    requetes.mockResolvedValueOnce(new Response("", { status: 503 }))
    fireEvent.click(verifier)
    await screen.findByText(/Impossible de vérifier le lot/)
    expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull()
    expect(requetes).toHaveBeenCalledTimes(2)
  })

  it("si le stock est intact, garde le client et attend une nouvelle confirmation", async () => {
    const { verifier, requetes } = await interrompre()
    requetes.mockResolvedValueOnce(Response.json(recolte))
    fireEvent.click(verifier)
    const confirmer = await screen.findByRole("button", { name: "Confirmer la vente" })
    expect(requetes).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText<HTMLInputElement>("Client").value).toBe("Foire")
    fireEvent.click(confirmer)
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/recoltes/31", clientNom: "Foire", quantiteVendue: 10 })
  })

  it("une autre quantité impose de relire le stock avant de vendre", async () => {
    const { verifier, requetes } = await interrompre()
    requetes.mockResolvedValueOnce(Response.json({ ...recolte, quantite: 4 }))
    fireEvent.click(verifier)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Le lot a changé" }))
    expect(requetes.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1)
  })
})
