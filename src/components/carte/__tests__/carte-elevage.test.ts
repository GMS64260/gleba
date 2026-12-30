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

let parcelles: ReturnType<typeof parcelle>[], elevage: ElevageDeLaCarte, panne: boolean, panneCarte: boolean, refus: string | null, envois: Record<string, unknown>[]
const ecran = (telephone: boolean) => { window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("min-width") ? !telephone : telephone, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never }
const isoles = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 40 + i, nom: `Isolée ${i + 1}`, espece: "Chèvre" }))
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
  refus = null
  envois = []
  ecran(false)
  parcelles = [parcelle("potager", "Potager", 1), parcelle("pre", "Grand Pré", 5, [lotSurCarte(10, "Laitières", 13)]), parcelle("verger", "Verger", 9)]
  elevage = {
    lots: [lot(10, "Laitières", { parcelleGeoId: "pre", batimentId: 1, soins: [{ id: "s1", libelle: "Parage", cible: null, joursRestants: -2 }], attentes: [{ id: "a1", cible: null, traitement: "Produit fictif", lait: "2027-01-03T23:00:00.000Z", oeufs: null, viande: null }] })],
    betes: [], batiments: [batiment(1, "Chèvrerie", "pre")], animauxSansParcelle: [],
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/carte") return panneCarte ? Response.json({ error: "Panne fictive" }, { status: 500 }) : Response.json(parcelles)
    if (url === "/api/elevage/carte") return panne ? Response.json({ error: "Panne fictive" }, { status: 500 }) : Response.json({ data: elevage })
    if (url === "/api/elevage/placements") {
      if (refus) return Response.json({ error: refus }, { status: 409 })
      const corps = JSON.parse(String(init!.body)), partis = (corps.lots ?? []).map((l: { id: number }) => l.id)
      envois.push(corps)
      elevage = { ...elevage, lots: elevage.lots.map((l) => (partis.includes(l.id) ? { ...l, parcelleGeoId: corps.parcelleId } : l)), animauxSansParcelle: elevage.animauxSansParcelle.filter((a) => !(corps.animaux ?? []).some((b: { id: number }) => b.id === a.id)) }
      parcelles = parcelles.map((p, i) => parcelle(p.id, p.nom, 1 + 4 * i, elevage.lots.filter((l) => l.parcelleGeoId === p.id).map((l) => lotSurCarte(l.id, l.nom, l.presentes))))
      return Response.json({ data: {} }, { status: 201 })
    }
    if (url === "/api/elevage/batiments") {
      const corps = JSON.parse(String(init!.body))
      envois.push(corps)
      elevage = { ...elevage, batiments: [...elevage.batiments, batiment(9, corps.nom, corps.parcelleId)], lots: elevage.lots.map((l) => (corps.lots.includes(l.id) ? { ...l, batimentId: 9 } : l)) }
      return Response.json({ data: { id: 9, nom: corps.nom } }, { status: 201 })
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
    expect(envois).toEqual([{ parcelleId: "verger", lots: [{ id: 10, depuis: "pre" }] }])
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
    expect(await screen.findByRole("button", { name: "Placer 1 lot" })).toBeTruthy()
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
    elevage = { ...elevage, animauxSansParcelle: isoles(2) }
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByRole("button", { name: "Placer 2 animaux" })).toBeTruthy()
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
    elevage = { lots: [lot(11, "Chevrettes", delai("lot"))], batiments: [], animauxSansParcelle: isoles(1), betes: [{ id: 28, nom: "Bête 9", sansParcelle: false, ...delai("posée") }, { id: 40, nom: "Errante", sansParcelle: true, ...delai("errante") }] }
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
    elevage = { lots: [lot(11, "Chevrettes", { batimentId: 2, presentes: 5 }), lot(12, "Vendues", { presentes: 0 })], betes: [], batiments: [batiment(2, "Bergerie", null)], animauxSansParcelle: isoles(3) }
    ecran(true)
    await ouvrir()
    expect(screen.getByText("Aucune bête n’est encore placée sur la carte.")).toBeTruthy()
    await screen.findByRole("button", { name: "Placer 1 lot et 3 animaux isolés" })
    fireEvent.click(screen.getByRole("button", { name: "Liste" }))
    expect(screen.getByRole("link", { name: "Chevrettes" }).getAttribute("href")).toBe("/elevage/lots/11")
    expect(screen.queryByText("Vendues")).toBeNull()
    expect(within(screen.getByRole("region", { name: "Bâtiments sans parcelle" })).getByRole("link", { name: "Voir en 3D : Bergerie" })).toBeTruthy()
    for (const vue of ["Tous les bâtiments", "Pâturage : chargement, eau, clôture", "Tableau des parcelles"]) expect(screen.getByRole("link", { name: vue })).toBeTruthy()
  })

  it("en consultation, rien n'invite à écrire ; sans pâturage, il n'en est pas question", async () => {
    droit.ecrire = false
    await ouvrir("pre", false)
    await screen.findByText("Parage")
    expect(screen.queryByRole("button", { name: /Déplacer|Placer|Ajouter/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Pâturage/ })).toBeNull()
  })

  it("en consultation, dit ce qui n'est pas placé sans proposer de le faire", async () => {
    droit.ecrire = false
    elevage = { ...elevage, animauxSansParcelle: isoles(2) }
    await ouvrir()
    expect(await screen.findByText("2 animaux sans parcelle")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Placer/ })).toBeNull()
  })

  it("avec une seule parcelle, un lot placé par erreur se retire", async () => {
    parcelles = [parcelles[1]]
    await ouvrir("pre")
    const f = await waitFor(() => fiche("Grand Pré"))
    fireEvent.click(await within(f).findByRole("button", { name: "Déplacer Laitières ou retirer de la parcelle" }))
    expect(within(f).getByText("Pour changer de parcelle, dessinez d’abord celle d’arrivée.")).toBeTruthy()
    expect(within(screen.getByLabelText("Parcelle de destination")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choisir une parcelle", "Aucune parcelle"])
    fireEvent.change(screen.getByLabelText("Parcelle de destination"), { target: { value: "retirer" } })
    expect(within(f).getByText("Ce lot ne sera plus sur la carte.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Retirer le lot" }))
    expect(await within(f).findByText("Aucune bête sur cette parcelle.")).toBeTruthy()
    expect(envois).toEqual([{ parcelleId: null, lots: [{ id: 10, depuis: "pre" }] }])
    expect(toast).toHaveBeenCalledWith({ title: "Lot retiré de la parcelle", description: undefined })
    expect(fiche("Grand Pré")).toBe(f)
  })

  it("une bête placée à part de son lot y retourne : elle ne quitte pas la carte", async () => {
    const animaux = [{ id: 20, nom: "Noisette", identifiant: null, espece: "Chèvre", duLot: true }]
    parcelles = [parcelles[1], parcelle("infirmerie", "Infirmerie", 9, [], { betail: { totalTetes: 1, ruches: 0, animauxIndividuels: 1, animaux, lots: [], parEspece: [] } })]
    await ouvrir("infirmerie")
    const f = await waitFor(() => fiche("Infirmerie"))
    fireEvent.click(await within(f).findByRole("button", { name: "Déplacer Noisette vers une autre parcelle" }))
    fireEvent.change(within(f).getByLabelText("Parcelle de destination"), { target: { value: "retirer" } })
    expect(within(f).getByText("Cet animal sera de nouveau compté avec son lot.")).toBeTruthy()
    fireEvent.click(within(f).getByRole("button", { name: "Remettre au lot" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Animal remis avec son lot" })))
    expect(envois).toEqual([{ parcelleId: null, animaux: [{ id: 20, depuis: "infirmerie" }] }])
  })
})

describe("placer ses bêtes et ses bâtiments sans dessiner", () => {
  const vide = () => {
    parcelles = [parcelle("pre", "Grand Pré", 5)]
    elevage = { lots: [lot(11, "Chevrettes", { presentes: 5 }), lot(12, "Boucs", { presentes: 1 })], betes: [], batiments: [], animauxSansParcelle: isoles(1) }
  }

  it("une seule parcelle : deux touches placent tout, et sa fiche s'ouvre, au téléphone aussi", async () => {
    vide()
    ecran(true)
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer 2 lots et 1 animal isolé" }))
    const saisie = screen.getByRole("form", { name: "Où sont ces bêtes ?" })
    expect(document.activeElement).toBe(saisie)
    expect(within(saisie).queryByRole("combobox")).toBeNull()
    fireEvent.click(within(saisie).getByRole("button", { name: "Placer 2 lots et 1 animal isolé" }))
    const f = await waitFor(() => fiche("Grand Pré"))
    expect(envois).toEqual([{ parcelleId: "pre", lots: [{ id: 11, depuis: null }, { id: 12, depuis: null }], animaux: [{ id: 40, depuis: null }] }])
    expect(within(f).getByRole("link", { name: "Chevrettes" })).toBeTruthy()
    expect(screen.queryByText("Mes parcelles")).toBeNull()
    expect(screen.getByText("6 têtes sur 1 parcelle")).toBeTruthy()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sur Grand Pré : 2 lots et 1 animal isolé" }))
  })

  it("plusieurs parcelles : la destination se choisit, et ce qu'on décoche ne part pas", async () => {
    elevage = { ...elevage, lots: [...elevage.lots, lot(11, "Chevrettes"), lot(12, "Boucs")] }
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer 2 lots" }))
    const saisie = screen.getByRole("form", { name: "Où sont ces bêtes ?" })
    // Laitières a déjà sa parcelle : elle ne se propose pas ici.
    expect(within(saisie).getAllByRole<HTMLInputElement>("checkbox").map((c) => c.checked)).toEqual([true, true])
    fireEvent.click(within(saisie).getByRole("button", { name: "Placer 2 lots" }))
    expect(within(saisie).getByRole("alert").textContent).toBe("Choisissez la parcelle où elles sont.")
    fireEvent.change(within(saisie).getByLabelText("Parcelle"), { target: { value: "verger" } })
    for (const nom of [/Chevrettes/, /Boucs/]) fireEvent.click(within(saisie).getByRole("checkbox", { name: nom }))
    fireEvent.click(within(saisie).getByRole("button", { name: "Placer" }))
    expect(within(saisie).getByRole("alert").textContent).toBe("Cochez au moins un lot ou un animal.")
    fireEvent.click(within(saisie).getByRole("checkbox", { name: /Boucs/ }))
    fireEvent.click(within(saisie).getByRole("button", { name: "Placer 1 lot" }))
    await waitFor(() => expect(fiche("Verger")).toBeTruthy())
    expect(envois).toEqual([{ parcelleId: "verger", lots: [{ id: 12, depuis: null }], animaux: [] }])
  })

  it("depuis une fiche, propose aussi les lots d'ailleurs, sans rien cocher à la place de l'éleveur", async () => {
    elevage = { ...elevage, lots: [...elevage.lots, lot(11, "Chevrettes")] }
    await ouvrir("verger")
    const f = await waitFor(() => fiche("Verger"))
    fireEvent.click(await within(f).findByRole("button", { name: "Placer des bêtes ici" }))
    expect(within(f).getAllByRole<HTMLInputElement>("checkbox").map((c) => c.checked)).toEqual([false, false])
    expect(within(f).getByText("13 têtes, sur Grand Pré")).toBeTruthy()
    fireEvent.click(within(f).getByRole("checkbox", { name: /Laitières/ }))
    fireEvent.click(within(f).getByRole("button", { name: "Placer 1 lot" }))
    expect(await within(f).findByText("Parage")).toBeTruthy()
    expect(envois).toEqual([{ parcelleId: "verger", lots: [{ id: 10, depuis: "pre" }], animaux: [] }])
    await waitFor(() => expect(document.activeElement).toBe(within(f).getByRole("button", { name: "Placer des bêtes ici" })))
  })

  it("un refus garde les choix et le dit", async () => {
    vide()
    refus = "La position a changé depuis l'ouverture de cet écran."
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer 2 lots et 1 animal isolé" }))
    const saisie = screen.getByRole("form", { name: "Où sont ces bêtes ?" })
    fireEvent.click(within(saisie).getByRole("checkbox", { name: /Boucs/ }))
    fireEvent.click(within(saisie).getByRole("button", { name: /^Placer/ }))
    expect((await within(saisie).findByRole("alert")).textContent).toBe(refus)
    expect(within(saisie).getByRole<HTMLInputElement>("checkbox", { name: /Boucs/ }).checked).toBe(false)
    expect(toast).not.toHaveBeenCalled()
  })

  it("refermer la liste pour voir la carte garde les choix", async () => {
    vide()
    ecran(true)
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer 2 lots et 1 animal isolé" }))
    fireEvent.click(screen.getByRole("checkbox", { name: /Boucs/ }))
    fireEvent.click(screen.getByRole("button", { name: "Fermer la liste" }))
    expect(screen.queryByRole("form")).toBeNull()
    expect(onEnAttente).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole("button", { name: "Liste" }))
    fireEvent.click(screen.getByRole("button", { name: "Placer 1 lot et 1 animal isolé" }))
    await waitFor(() => expect(fiche("Grand Pré")).toBeTruthy())
    expect(envois).toEqual([{ parcelleId: "pre", lots: [{ id: 11, depuis: null }], animaux: [{ id: 40, depuis: null }] }])
    await waitFor(() => expect(onEnAttente).toHaveBeenLastCalledWith(false))
  })

  it("annuler rend le focus au bouton de la liste", async () => {
    vide()
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer sur une parcelle" }))
    fireEvent.click(within(screen.getByRole("form")).getByRole("button", { name: "Annuler" }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Placer sur une parcelle" })))
  })

  it("quitter une fiche où des bêtes sont cochées se confirme ; déplacer un lot ne ferme pas la saisie de la liste", async () => {
    elevage = { ...elevage, lots: [...elevage.lots, lot(11, "Chevrettes")] }
    await ouvrir("verger")
    const f = await waitFor(() => fiche("Verger"))
    fireEvent.click(await within(f).findByRole("button", { name: "Placer des bêtes ici" }))
    fireEvent.click(within(f).getByRole("checkbox", { name: /Laitières/ }))
    confirmer.mockResolvedValue(false)
    fireEvent.click(screen.getByRole("button", { name: "Grand Pré" }))
    await waitFor(() => expect(confirmer).toHaveBeenCalledTimes(1))
    expect(within(fiche("Verger")).getByRole<HTMLInputElement>("checkbox", { name: /Laitières/ }).checked).toBe(true)
    // La parcelle déjà ouverte ne fait rien perdre : pas de question.
    fireEvent.click(screen.getByRole("button", { name: "Verger" }))
    expect(confirmer).toHaveBeenCalledTimes(1)
    confirmer.mockResolvedValue(true)
    fireEvent.click(screen.getByRole("button", { name: "Grand Pré" }))
    const pre = await waitFor(() => fiche("Grand Pré"))

    fireEvent.click(screen.getByRole("button", { name: "Placer 1 lot" }))
    fireEvent.change(within(screen.getByRole("form", { name: "Où sont ces bêtes ?" })).getByLabelText("Parcelle"), { target: { value: "potager" } })
    fireEvent.click(within(pre).getByRole("button", { name: "Déplacer Laitières vers une autre parcelle" }))
    fireEvent.change(within(pre).getByLabelText("Parcelle de destination"), { target: { value: "verger" } })
    fireEvent.click(within(pre).getByRole("button", { name: "Déplacer le lot" }))
    await waitFor(() => expect(fiche("Verger")).toBeTruthy())
    expect(within(screen.getByRole("form", { name: "Où sont ces bêtes ?" })).getByLabelText<HTMLSelectElement>("Parcelle").value).toBe("potager")
  })

  it("au-delà de 500 bêtes, coche ce qui part en une fois et le dit", async () => {
    parcelles = [parcelle("pre", "Grand Pré", 5)]
    elevage = { lots: [], betes: [], batiments: [], animauxSansParcelle: isoles(501) }
    await ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: "Placer 501 animaux" }))
    const saisie = screen.getByRole("form")
    fireEvent.click(within(saisie).getByRole("button", { name: "Tout cocher" }))
    fireEvent.click(within(saisie).getByRole("button", { name: "Placer 501 animaux" }))
    expect(within(saisie).getByRole("alert").textContent).toMatch(/^500 lots ou animaux au plus/)
    expect(envois).toEqual([])
  })

  it("un bâtiment s'ajoute depuis la fiche de sa parcelle, avec le lot qui y loge", async () => {
    parcelles = [parcelle("pre", "Grand Pré", 5, [lotSurCarte(11, "Chevrettes", 5)])]
    elevage = { lots: [lot(11, "Chevrettes", { parcelleGeoId: "pre", presentes: 5 })], betes: [], batiments: [], animauxSansParcelle: [] }
    await ouvrir("pre")
    const f = await waitFor(() => fiche("Grand Pré"))
    fireEvent.click(await within(f).findByRole("button", { name: "Ajouter un bâtiment" }))
    fireEvent.change(within(f).getByLabelText(/facultatif/), { target: { value: "Bergerie" } })
    fireEvent.change(within(f).getByLabelText("Largeur (m)"), { target: { value: "6" } })
    fireEvent.change(within(f).getByLabelText("Longueur (m)"), { target: { value: "8" } })
    fireEvent.click(within(f).getByRole("checkbox", { name: /Chevrettes/ }))
    fireEvent.click(within(f).getByRole("button", { name: "Ajouter le bâtiment" }))
    expect(await within(f).findByRole("link", { name: "Voir en 3D : Bergerie" })).toBeTruthy()
    expect(envois).toEqual([{ nom: "Bergerie", type: "batiment", largeur: 6, longueur: 8, parcelleId: "pre", lots: [11] }])
    expect(within(f).queryByText("Aucun lot n’y loge.")).toBeNull()
  })

  it("sans parcelle, dit par quoi commencer", async () => {
    vide()
    parcelles = []
    render(createElement(CarteParcelles, { parcelleDemandee: null, elevage: { paturage: true, onFiche, onEnAttente } }))
    expect(await screen.findByText(/^Dessinez une parcelle, ou importez-la du cadastre/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Placer/ })).toBeNull()
  })
})
