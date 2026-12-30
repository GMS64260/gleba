// @vitest-environment jsdom
/** La carte vue par l'éleveur : ses bêtes d'abord, ce qu'il y a à leur faire, et où elles logent. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createElement, Fragment, useEffect, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ElevageDeLaCarte, LotDeLaCarte } from "@/lib/elevage/batiments"

const carte = vi.hoisted(() => ({ fitBounds: vi.fn(), getSize: () => ({ x: 390, y: 500 }) }))
vi.mock("next/dynamic", () => ({
  default: () => function Couche({ children, onMapReady }: { children?: ReactNode; onMapReady?: (m: typeof carte) => void }) {
    useEffect(() => { onMapReady?.(carte) }, [onMapReady])
    return createElement(Fragment, null, children)
  },
}))
const confirmer = vi.hoisted(() => vi.fn(async () => true))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: confirmer }))
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
const droit = vi.hoisted(() => ({ ecrire: true }))
vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => droit.ecrire }))

import CarteParcelles from "../CarteParcelles"

const contour = (x: number) => JSON.stringify({ type: "Polygon", coordinates: [[[x, 45], [x + 1, 45], [x + 1, 46], [x, 45]]] })
const lotSurCarte = (id: number, nom: string, n: number) => ({ id, nom, espece: "Chèvre Alpine", quantiteActuelle: n, presentes: n, rucher: false })
const parcelle = (id: string, nom: string, x: number, lots: ReturnType<typeof lotSurCarte>[] = [], plus: object = {}) => ({
  id, nom, geometry: contour(x), surface: 1.2, couches: [], usage: null, _count: { planches: 0, arbres: 0, lotsAnimaux: lots.length, objetsJardin: 0 },
  betail: lots.length ? { totalTetes: lots.reduce((n, l) => n + l.presentes, 0), ruches: 0, animauxIndividuels: 0, animaux: [], lots, parEspece: [] } : null, ...plus,
})
const lot = (id: number, nom: string, plus: Partial<LotDeLaCarte> = {}): LotDeLaCarte =>
  ({ id, nom, espece: "Chèvre", famille: "chevre", tetes: 13, presentes: 13, soins: [], attentes: [], parcelleGeoId: null, batimentId: null, rucher: false, ...plus })
const batiment = (id: number, nom: string, parcelleGeoId: string | null, ouvrable = true) => ({ id, nom, type: "batiment", largeur: 8, longueur: 12, ouvrable, parcelleGeoId })

let parcelles: ReturnType<typeof parcelle>[], elevage: ElevageDeLaCarte, panne: boolean, panneCarte: boolean, envois: Record<string, unknown>[]
const ecran = (telephone: boolean) => { window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("min-width") ? !telephone : telephone, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never }
const onFiche = vi.fn(), onEnAttente = vi.fn()
const ouvrir = async (parcelleDemandee: string | null = null, paturage = true) => {
  render(createElement(CarteParcelles, { parcelleDemandee, elevage: { paturage, onFiche, onEnAttente } }))
  await waitFor(() => expect(carte.fitBounds).toHaveBeenCalled())
}
const fiche = (nom: string) => screen.getByRole("heading", { level: 2, name: nom }).closest<HTMLElement>(".overflow-y-auto")!

beforeEach(() => {
  vi.clearAllMocks()
  droit.ecrire = true
  confirmer.mockResolvedValue(true)
  panne = false
  panneCarte = false
  envois = []
  ecran(false)
  parcelles = [parcelle("potager", "Potager", 1), parcelle("pre", "Grand Pré", 5, [lotSurCarte(10, "Laitières", 13)]), parcelle("verger", "Verger", 9)]
  elevage = {
    lots: [lot(10, "Laitières", { parcelleGeoId: "pre", batimentId: 1, soins: [{ id: "s1", libelle: "Parage", cible: null, joursRestants: -2 }], attentes: [{ id: "a1", cible: null, traitement: "Produit fictif", lait: "2027-01-03T23:00:00.000Z", oeufs: null, viande: null }] })],
    betes: [], batiments: [batiment(1, "Chèvrerie", "pre")], animauxSansParcelle: 0,
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/carte") return panneCarte ? Response.json({ error: "Panne fictive" }, { status: 500 }) : Response.json(parcelles)
    if (url === "/api/elevage/carte") return panne ? Response.json({ error: "Panne fictive" }, { status: 500 }) : Response.json({ data: elevage })
    if (url === "/api/elevage/mouvements-cheptel") {
      envois.push(JSON.parse(String(init!.body)))
      const l = parcelles[1].betail!.lots
      parcelles = [parcelles[0], parcelle("pre", "Grand Pré", 5), parcelle("verger", "Verger", 9, l)]
      elevage = { ...elevage, lots: elevage.lots.map((x) => ({ ...x, parcelleGeoId: "verger" })) }
      return Response.json({ data: {} }, { status: 201 })
    }
    if (url === "/api/carte/pre" && init?.method === "DELETE") {
      parcelles = [parcelles[0], parcelles[2]]
      elevage = { ...elevage, lots: elevage.lots.map((x) => ({ ...x, parcelleGeoId: null })), batiments: elevage.batiments.map((b) => ({ ...b, parcelleGeoId: null })) }
      return Response.json({ success: true })
    }
    return new Response(null, { status: 404 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("carte de l'éleveur", () => {
  it("s'ouvre sur les bêtes, sans fiche, et dit où elles sont", async () => {
    await ouvrir()
    expect(carte.fitBounds.mock.calls[0][0]).toEqual([[45, 5], [45, 6], [46, 6], [45, 5]])
    expect(screen.getByText("13 têtes sur 1 parcelle")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Fermer la fiche" })).toBeNull()
    // La parcelle habitée passe en tête de liste, avec son effectif.
    expect(screen.getAllByRole("button", { name: /^(Potager|Grand Pré|Verger)$/ }).map((b) => b.textContent)).toEqual(["Grand Pré", "Potager", "Verger"])
    expect(screen.getByText("13 têtes")).toBeTruthy()
  })

  it("au téléphone, la liste ne cache pas la carte ; la choisir laisse place à la fiche", async () => {
    ecran(true)
    await ouvrir()
    expect(screen.queryByText("Mes parcelles")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Liste" }))
    fireEvent.click(screen.getByRole("button", { name: "Grand Pré" }))
    await waitFor(() => expect(fiche("Grand Pré")).toBeTruthy())
    expect(screen.queryByText("Mes parcelles")).toBeNull()
    // La parcelle reste visible au-dessus de la fiche.
    expect(carte.fitBounds.mock.lastCall![1].paddingBottomRight[1]).toBeGreaterThan(300)
  })

  it("la fiche montre les lots, les soins, les délais et la 3D avant les champs de la parcelle", async () => {
    await ouvrir("pre")
    const f = await waitFor(() => fiche("Grand Pré"))
    await within(f).findByText("Parage")
    const texte = f.textContent!.replace(/\u00a0/g, " ")
    const ordre = ["13 têtes · 1,20 ha", "Laitières", "Parageen retard de 2 j", "Lait 04/01/2027", "Déplacer", "Chèvrerie", "Modifier la parcelle"].map((t) => texte.indexOf(t))
    expect(ordre).not.toContain(-1)
    expect(ordre).toEqual([...ordre].sort((a, b) => a - b))
    expect(within(f).getByRole("link", { name: "Voir en 3D : Chèvrerie" }).getAttribute("href")).toBe("/jardin/3d?batiment=1")
    // Rien d'autre sur le plan : la parcelle entière n'aurait qu'un sol nu à montrer.
    expect(within(f).queryByRole("link", { name: "Voir la parcelle en 3D" })).toBeNull()
    expect(within(f).queryByRole("textbox", { name: "Nom *" })).toBeNull()
    fireEvent.click(within(f).getByRole("button", { name: /Modifier la parcelle/ }))
    expect((within(f).getByRole("textbox", { name: "Nom *" }) as HTMLInputElement).value).toBe("Grand Pré")
    expect(onFiche).toHaveBeenLastCalledWith("pre")
  })

  it("les outils de tracé ne se confondent pas avec le déplacement des bêtes", async () => {
    await ouvrir("pre")
    await screen.findByText("Parage")
    expect(screen.getAllByRole("button", { name: /Déplacer/ }).map((b) => b.textContent)).toEqual(["Déplacer Laitières vers une autre parcelle"])
    fireEvent.click(screen.getByRole("button", { name: /Modifier la parcelle/ }))
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la parcelle sur la carte" }))
    expect(screen.getByText("Glissez la parcelle pour la déplacer")).toBeTruthy()
  })

  it("une saisie en attente garde ses champs ouverts", async () => {
    await ouvrir("pre")
    fireEvent.click(screen.getByRole("button", { name: /Modifier la parcelle/ }))
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Clôture à revoir" } })
    fireEvent.click(screen.getByRole("button", { name: "Potager" }))
    await waitFor(() => fiche("Potager"))
    fireEvent.click(screen.getByRole("button", { name: "Grand Pré" }))
    await waitFor(() => fiche("Grand Pré"))
    expect((screen.getByRole("textbox", { name: "Notes" }) as HTMLTextAreaElement).value).toBe("Clôture à revoir")
  })

  it("déplacer un lot ouvre la fiche d'arrivée, à jour", async () => {
    await ouvrir("pre")
    const depart = await waitFor(() => fiche("Grand Pré"))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer Laitières vers une autre parcelle" }))
    fireEvent.change(screen.getByLabelText("Parcelle de destination"), { target: { value: "verger" } })
    fireEvent.click(screen.getByRole("button", { name: "Déplacer le lot" }))
    const f = await waitFor(() => fiche("Verger"))
    expect(envois).toEqual([expect.objectContaining({ lotId: 10, parcelleAvantId: "pre", parcelleApresId: "verger" })])
    expect(within(f).getByRole("link", { name: "Laitières" })).toBeTruthy()
    expect(within(f).getByText("Parage")).toBeTruthy()
    expect(f).not.toBe(depart) // une fiche neuve : elle ne garde pas le défilement de la précédente
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Lot déplacé" }))
  })

  it("supprimer une parcelle laisse ses lots sans parcelle, et la page le dit aussitôt", async () => {
    await ouvrir("pre")
    await screen.findByText("Parage")
    fireEvent.click(screen.getByRole("button", { name: /Modifier la parcelle/ }))
    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }))
    expect(await screen.findByText("1 lot sans parcelle")).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "Bâtiments sans parcelle" })).getByText("Chèvrerie")).toBeTruthy()
  })

  it("une lecture en échec ne passe pas pour « rien à faire », et se relance", async () => {
    panne = true
    await ouvrir("pre")
    const alerte = await screen.findByRole("alert")
    expect(document.body.textContent).not.toContain("Rien de noté")
    // Les bêtes, lues avec les parcelles, restent là.
    expect(screen.getByRole("link", { name: "Laitières" })).toBeTruthy()
    panne = false
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("Parage")).toBeTruthy()
  })

  it("sans fiche ouverte, l'échec se dit au-dessus de la carte : un vide se lirait « tout est placé »", async () => {
    panne = true
    await ouvrir()
    const alerte = await screen.findByRole("alert")
    expect(alerte.textContent).toContain("délais d’attente")
    panne = false
    elevage = { ...elevage, animauxSansParcelle: 2 }
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("2 animaux sans parcelle")).toBeTruthy()
  })

  it("au téléphone, des parcelles non lues se disent sans ouvrir la liste", async () => {
    panneCarte = true
    ecran(true)
    render(createElement(CarteParcelles, { parcelleDemandee: null, elevage: { paturage: true, onFiche, onEnAttente } }))
    const alerte = await screen.findByRole("alert")
    expect(alerte.textContent).toContain("Impossible de charger vos parcelles")
    expect(screen.queryByText(/première parcelle/)).toBeNull()
    panneCarte = false
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("13 têtes sur 1 parcelle")).toBeTruthy()
  })

  it("une bête sous délai passe devant et ne se replie pas ; sans parcelle, elle se lit sous la liste", async () => {
    const animaux = Array.from({ length: 9 }, (_, i) => ({ id: 20 + i, nom: `Bête ${i + 1}`, identifiant: null, espece: "Chèvre" }))
    const delai = (id: string) => ({ soins: [], attentes: [{ id, cible: null, traitement: `Traitement ${id}`, lait: "2027-01-03T23:00:00.000Z", oeufs: null, viande: null }] })
    parcelles = [parcelle("pre", "Grand Pré", 5, [], { betail: { totalTetes: 9, ruches: 0, animauxIndividuels: 9, animaux, lots: [], parEspece: [] } })]
    elevage = { lots: [lot(11, "Chevrettes", delai("lot"))], batiments: [], animauxSansParcelle: 1, betes: [{ id: 28, nom: "Bête 9", sansParcelle: false, ...delai("posée") }, { id: 40, nom: "Errante", sansParcelle: true, ...delai("errante") }] }
    await ouvrir("pre")
    const seules = await screen.findByRole("region", { name: "Animaux placés seuls" })
    await within(seules).findByText("Traitement posée")
    expect(within(seules).getAllByRole("heading", { level: 4 }).map((h) => h.querySelector("a")?.textContent).filter(Boolean)[0]).toBe("Bête 9")
    expect(screen.getByText("Traitement lot")).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "Animaux sans parcelle" })).getByText("Traitement errante")).toBeTruthy()
  })

  it("une saisie en attente retient les liens de la fiche et prévient l'onglet", async () => {
    await ouvrir("pre")
    await screen.findByText("Parage")
    expect(onEnAttente).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole("button", { name: /Modifier la parcelle/ }))
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Clôture à revoir" } })
    expect(onEnAttente).toHaveBeenLastCalledWith(true)
    confirmer.mockResolvedValue(false)
    expect(fireEvent.click(screen.getByRole("link", { name: "Laitières" }))).toBe(false)
    expect(confirmer).toHaveBeenCalledTimes(1)
    expect((screen.getByRole("textbox", { name: "Notes" }) as HTMLTextAreaElement).value).toBe("Clôture à revoir")
    // Effacée à la main, elle ne replie pas la section sous les doigts.
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "" } })
    expect(onEnAttente).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole("textbox", { name: "Notes" })).toBeTruthy()
  })

  it("montre ce que la carte n'a pas : lots, animaux et bâtiments sans parcelle", async () => {
    parcelles = [parcelle("potager", "Potager", 1)]
    elevage = { lots: [lot(11, "Chevrettes", { batimentId: 2, presentes: 5 }), lot(12, "Vendues", { presentes: 0 })], betes: [], batiments: [batiment(2, "Bergerie", null)], animauxSansParcelle: 3 }
    ecran(true)
    await ouvrir()
    expect(screen.getByText("Aucune bête n’est encore placée sur la carte.")).toBeTruthy()
    fireEvent.click(await screen.findByRole("button", { name: "1 lot et 3 animaux isolés sans parcelle" }))
    expect(screen.getByRole("link", { name: "Chevrettes" }).getAttribute("href")).toBe("/elevage?tab=animaux&sub=lots&editLot=11")
    expect(screen.queryByText("Vendues")).toBeNull()
    expect(within(screen.getByRole("region", { name: "Bâtiments sans parcelle" })).getByRole("link", { name: "Voir en 3D : Bergerie" })).toBeTruthy()
    for (const vue of ["Tous les bâtiments", "Pâturage : chargement, eau, clôture", "Tableau des parcelles"]) expect(screen.getByRole("link", { name: vue })).toBeTruthy()
  })

  it("en consultation, rien n'invite à écrire ; sans pâturage, il n'en est pas question", async () => {
    droit.ecrire = false
    await ouvrir("pre", false)
    await screen.findByText("Parage")
    expect(screen.queryByRole("button", { name: /Déplacer/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Pâturage/ })).toBeNull()
  })

  it("avec une seule parcelle, dit pourquoi le lot ne se déplace pas", async () => {
    parcelles = [parcelles[1]]
    await ouvrir("pre")
    expect(await screen.findByText("Pour déplacer ce lot, dessinez d’abord la parcelle d’arrivée.")).toBeTruthy()
  })
})
