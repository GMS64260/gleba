// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("annee=2026"),
  usePathname: () => "/maraichage/fertilisation",
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import { apportDIntervention, type FertilisantLu } from "@/lib/fertilisation/apports"
import { syntheseParPlanche, type ApportsPlanche } from "@/lib/fertilisation/synthese"
import { ApportsFerme, lignesCsvApports } from "./ApportsFerme"

const ligne = (surcharge: Partial<ApportsPlanche>): ApportsPlanche => ({
  plancheId: "p1", plancheNom: "Nord 1", surfaceM2: 12.5, nonComptes: 0, teneursInconnues: 0,
  total: { n: 0.3456, p2o5: 0.16, k2o: 0.24, partiels: [], apports: 2 },
  ...surcharge,
})

describe("export CSV des apports par planche", () => {
  it("écrit les kilos puis les doses, en nombres que le tableur additionne", () => {
    const [entete, premiere] = lignesCsvApports([ligne({})])
    expect(entete).toEqual(["Planche", "Surface (m2)", "Apports", "Apports non comptés", "N (kg)", "P2O5 (kg)", "K2O (kg)", "N (g/m2)", "P2O5 (g/m2)", "K2O (g/m2)", "Total partiel"])
    expect(premiere).toEqual(["Nord 1", 12.5, 2, 0, 0.346, 0.16, 0.24, 27.6, 12.8, 19.2, ""])
  })

  it("laisse vides la surface, les doses inconnues et les éléments non comptés, et nomme ceux dont le total est un minimum", () => {
    const [, sansPlanche] = lignesCsvApports([ligne({ plancheId: null, plancheNom: null, surfaceM2: null, nonComptes: 1, total: { n: 0.3, p2o5: 0, k2o: 0, partiels: ["p2o5", "k2o"], apports: 2 } })])
    // Un zéro entrerait dans les sommes du tableur : la cellule d'un élément non compté reste vide.
    expect(sansPlanche).toEqual(["Sans planche", null, 2, 1, 0.3, null, null, null, null, null, "P2O5 K2O"])
  })

  it("garde le zéro d'un élément compté, et le minimum d'un élément partiel", () => {
    const [, l] = lignesCsvApports([ligne({ surfaceM2: 10, nonComptes: 1, total: { n: 0, p2o5: 0.2, k2o: 0.55, partiels: ["k2o"], apports: 2 } })])
    expect(l).toEqual(["Nord 1", 10, 2, 1, 0, 0.2, 0.55, 0, 20, 55, "K2O"])
  })

  it("une trace reste un nombre positif, en kilos comme à la dose", () => {
    const [, l] = lignesCsvApports([ligne({ surfaceM2: 10, total: { n: 0.0013, p2o5: 0.0003, k2o: 0, partiels: [], apports: 1 } })])
    expect(l).toEqual(["Nord 1", 10, 1, 0, 0.0013, 0.0003, 0, 0.13, 0.03, 0, ""])
  })
})

describe("apports de la ferme à l'écran", () => {
  const planches = [{ id: "p1", nom: "Nord 1", surfaceM2: 10 }]
  const compost: FertilisantLu = { id: "Compost maison", nom: "Compost maison", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null, nDisponiblePct: null }
  const cendres: FertilisantLu = { id: "Cendre de bois", nom: "Cendre de bois", type: "Amendement", n: null, p: 2, k: 5.5, densite: null, nDisponiblePct: null }
  const noter = (id: number, quantite: number, unite: string, fertilisant: FertilisantLu | null) =>
    apportDIntervention({
      id, date: new Date("2026-03-10T00:00:00.000Z"), cultureId: null, intrantNom: "Compost du voisin",
      intrantQuantite: quantite, intrantUnite: unite, fertilisant,
    }, "p1")
  const propre = (t: string | null | undefined) => (t ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim()
  const afficher = async (apports: ReturnType<typeof noter>[], options: { ecriture?: boolean; selecteurAnnee?: boolean } = {}) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ annee: 2026, ...syntheseParPlanche(apports, planches) })))
    const { container } = render(createElement(ContexteDroitEcriture.Provider, { value: options.ecriture ?? true },
      createElement(ApportsFerme, { selecteurAnnee: options.selecteurAnnee })))
    await waitFor(() => expect(container.querySelector("tbody")?.textContent).not.toBe(""))
    await waitFor(() => expect(propre(container.querySelector("[aria-live]")?.textContent)).not.toBe("Calcul des apports…"))
    return { phrase: propre(container.querySelector("[aria-live]")?.textContent), tableau: propre(container.querySelector("tbody")?.textContent) }
  }
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it("n'affirme pas zéro kilo pour un apport sans fiche", async () => {
    const { phrase, tableau } = await afficher([noter(1, 20, "kg", null)])
    expect(phrase).toBe("1 apport en 2026 sur 1 planche : N non compté · P₂O₅ non compté · K₂O non compté. 1 apport n’a pas pu être compté (produit sans fiche, quantité ou densité manquante).")
    expect(tableau).toContain("non compténon compténon compté")
  })

  it("prévient qu'un apport noté sans planche n'entre dans le bilan d'aucune planche", async () => {
    const sansPlanche = (id: number) => apportDIntervention({
      id, date: new Date("2026-03-10T00:00:00.000Z"), cultureId: null, intrantNom: "Compost", intrantQuantite: 20, intrantUnite: "kg", fertilisant: compost,
    }, null)
    const avis = () => propre(screen.queryByText(/sans planche n.+ dans/)?.textContent)
    await afficher([noter(1, 20, "kg", compost), sansPlanche(2)])
    expect(avis()).toBe("1 apport noté sans planche n’est compté dans le bilan d’aucune planche : il figure seulement dans le tableau ci-dessous.")
    cleanup()
    await afficher([sansPlanche(2), sansPlanche(3)])
    expect(avis()).toBe("2 apports notés sans planche ne sont comptés dans le bilan d’aucune planche : ils figurent seulement dans le tableau ci-dessous.")
    cleanup()
    // Tout est rattaché à une planche : aucun avis.
    await afficher([noter(1, 20, "kg", compost)])
    expect(avis()).toBe("")
  })

  it("dit que l'azote n'est pas compté quand la fiche n'en donne pas la teneur", async () => {
    const { phrase } = await afficher([noter(1, 10, "kg", cendres)])
    expect(phrase).toBe("1 apport en 2026 sur 1 planche : N non compté · P₂O₅ 0,2 kg · K₂O 0,55 kg. 1 apport emploie un produit dont une teneur n’est pas renseignée.")
  })

  it("donne un minimum quand une partie seulement de l'azote est connue", async () => {
    const { phrase, tableau } = await afficher([noter(1, 10, "kg", cendres), noter(2, 20, "kg", compost)])
    expect(phrase).toContain("N au moins 0,3 kg · P₂O₅ 0,36 kg · K₂O 0,79 kg.")
    expect(tableau).toContain("au moins 0,3 kg")
  })

  it("ne propose de noter une fertilisation qu'à qui peut écrire, et tait l'année quand l'écran d'accueil la choisit déjà", async () => {
    await afficher([noter(1, 20, "kg", compost)])
    expect(screen.getByRole("link", { name: /Noter une fertilisation/ }).getAttribute("href")).toBe("/interventions?prefill=type%3Dfertilisation")
    expect(screen.getByRole("combobox", { name: "Saison" })).toBeTruthy()
    cleanup()
    await afficher([noter(1, 20, "kg", compost)], { ecriture: false, selecteurAnnee: false })
    expect(screen.queryByRole("link", { name: /Noter une fertilisation/ })).toBeNull()
    expect(screen.queryByRole("combobox", { name: "Saison" })).toBeNull()
  })
})
