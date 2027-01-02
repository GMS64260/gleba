// @vitest-environment jsdom
/** Semences nécessaires : le fichier exporté est ce que l'écran montre, onglet et recherche compris (FB-R7VW9Y). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), fichiers: [] as { nom: string; lignes: unknown[][] }[] }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/maraichage/planification/semences",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("../export-csv", async (original) => ({
  ...(await original<object>()),
  telechargerCsv: (nom: string, lignes: unknown[][]) => { m.fichiers.push({ nom, lignes }) },
}))
import SemencesPage from "./page"

const besoin = (especeId: string, mode: string, plus = {}) => ({
  especeId, especeNom: especeId, especeCouleur: null, varieteId: null, varieteNom: null, surfaceTotale: 4, nbPlants: 40, mode, grainesNecessaires: 12.5, besoinCaieux: 0,
  margeSecuritePct: 15, stockActuel: 0, stockUnites: 0, stockPlants: 0, nbGrainesG: 300, doseSemis: 2, uniteDose: "g_m2", tauxGerminationPct: 80, aCommander: 12.5, caieuxACommander: 0,
  grainesNecessairesSansMarge: 10.87, aCommanderSansMarge: 10.87, besoinCaieuxSansMarge: 0, caieuxACommanderSansMarge: 0,
  besoinGraines: null, grainesACommander: null, besoinGrainesSansMarge: null, grainesACommanderSansMarge: null,
  statut: "MISSING", statutSansMarge: "MISSING", stockDateMaj: null, ...plus,
})
/** Physalis sans graines/g : 2 × 40 godets, 15 % de marge, 35 graines et 80 plants en stock. */
const PHYSALIS = besoin("Physalis", "plant_repique", {
  nbPlants: 80, nbGrainesG: null, uniteDose: "graines_plant", grainesNecessaires: 0, grainesNecessairesSansMarge: 0, aCommander: 0, aCommanderSansMarge: 0,
  besoinCaieux: 92, besoinCaieuxSansMarge: 80, caieuxACommander: 57, caieuxACommanderSansMarge: 45,
  besoinGraines: 92, besoinGrainesSansMarge: 80, grainesACommander: 57, grainesACommanderSansMarge: 45,
  stockUnites: 35, stockPlants: 80, stockNbGraines: 35, stockSource: "non_convertible", stockMessage: "graines/g manquant : stock non pris en compte", statut: "LOW", statutSansMarge: "LOW",
})
/** Tomate à 325 graines/g : 36 godets, 35 graines. */
const TOMATE = besoin("Tomate", "plant_repique", {
  nbPlants: 36, nbGrainesG: 325, uniteDose: "graines_plant", margeSecuritePct: 0, grainesNecessaires: 0.110769, grainesNecessairesSansMarge: 0.110769,
  aCommander: 0.003077, aCommanderSansMarge: 0.003077, besoinGraines: 36, besoinGrainesSansMarge: 36, grainesACommander: 1, grainesACommanderSansMarge: 1,
  stockActuel: 0.1077, stockNbGraines: 35, stockSource: "estime", statut: "LOW", statutSansMarge: "LOW",
})

beforeEach(() => {
  m.fichiers.length = 0
  window.localStorage.clear()
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    data: [besoin("Fève", "graine_directe"), besoin("Radis", "graine_directe", { statut: "LOW" }), besoin("Laitue", "plant_repique"), besoin("Ail", "bulbe_caieu", { besoinCaieux: 60, caieuxACommander: 60 })],
    stats: { nbEspeces: 4, nbGraineDirecte: 2, nbPlantRepique: 1, nbBulbeCaieu: 1, totalPlants: 40, totalGraines: 37.5, totalACommander: 37.5, totalCaieux: 60, totalCaieuxACommander: 60, especesSansStock: 4, nbMissing: 3, nbLow: 1, stockObsolete: false, stockObsoleteSeuilJours: 90, derniereMajStockISO: null },
  })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

/** Le nom figure deux fois dans le document : sa colonne sur ordinateur, sous la variété au téléphone. */
const ligne = async (nom: string) => (await screen.findAllByText(nom))[0].closest("tr")!
const exporter = () => fireEvent.click(screen.getByRole("button", { name: /Export/ }))
const especes = () => m.fichiers.at(-1)!.lignes.slice(1).map((l) => l[0])

it("n'exporte que l'onglet affiché, et la recherche en cours", async () => {
  render(createElement(SemencesPage))
  await ligne("Radis")
  exporter()
  expect(especes()).toEqual(["Fève", "Radis"])
  expect(m.fichiers[0].nom).toMatch(/graines\.csv$/)

  fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "feve" } })
  await waitFor(() => expect(screen.queryByText("Radis")).toBeNull())
  exporter()
  expect(especes()).toEqual(["Fève"])

  const onglet = screen.getByRole("tab", { name: /Bulbilles/ })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
  await ligne("Ail")
  exporter()
  expect(especes()).toEqual(["Ail"])
  expect(m.fichiers.at(-1)!.nom).toMatch(/bulbilles\.csv$/)
})

it("écrit les états comme à l'écran, pas en code", async () => {
  render(createElement(SemencesPage))
  await ligne("Radis")
  exporter()
  const cellules = m.fichiers[0].lignes.flat().map(String)
  expect(cellules).toContain("Semis direct")
  expect(cellules).toContain("Manquant")
  expect(cellules).toContain("Insuffisant")
  expect(cellules.some((c) => /graine_directe|MISSING|LOW/.test(c))).toBe(false)
})

const servir = (data: unknown[]) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({
  data,
  stats: { nbEspeces: data.length, nbGraineDirecte: 0, nbPlantRepique: data.length, nbBulbeCaieu: 0, totalPlants: 0, totalGraines: 0, totalACommander: 0, totalCaieux: 0, totalCaieuxACommander: 0, especesSansStock: 0, nbMissing: 0, nbLow: 2, stockObsolete: false, stockObsoleteSeuilJours: 90, derniereMajStockISO: null },
})))
const ouvrirPlants = async () => {
  const onglet = await screen.findByRole("tab", { name: /Plants à produire/ })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
  return ligne("Physalis")
}
const enregistrement = (espece: string) => {
  const [titres, ...lignes] = m.fichiers.at(-1)!.lignes
  const ligne = lignes.find((l) => l[0] === espece)!
  return Object.fromEntries(titres.map((titre, i) => [String(titre), ligne[i]]))
}

it("plants à produire sans graines/g : le stock est en graines, et la marge se retire (#167)", async () => {
  servir([PHYSALIS, TOMATE])
  render(createElement(SemencesPage))
  const ligne = await ouvrirPlants()
  expect(ligne.textContent).toContain("92 graines")
  expect(ligne.textContent).toContain("35 graines")
  expect(ligne.textContent).toContain("et 80 plants en stock")
  expect(ligne.textContent).toContain("57 graines")
  expect(document.body.textContent).toContain("+ 57 graines")

  fireEvent.click(screen.getByRole("switch", { name: /Marge sécurité/ }))
  await waitFor(() => expect(ligne.textContent).toContain("45 graines"))
  expect(ligne.textContent).toContain("80 graines")
  expect(ligne.textContent).not.toContain("92")
  expect(document.body.textContent).toContain("+ 45 graines")
})

it("le fichier nomme l'unité de chaque quantité et l'origine du poids (#167)", async () => {
  servir([PHYSALIS, TOMATE])
  render(createElement(SemencesPage))
  await ouvrirPlants()
  exporter()
  expect(enregistrement("Physalis")).toMatchObject({
    "Besoin (graines), marge comprise": 92, "Graines comptées en stock": 35, "À commander (graines)": 57,
    "Besoin (g), marge comprise": "", "Stock (g)": "", "Origine du poids en stock": "inconnu, graines par gramme manquantes", "À commander (g)": "", "Plants en stock": 80,
  })
  expect(enregistrement("Tomate")).toMatchObject({
    "Besoin (graines), marge comprise": 36, "Graines comptées en stock": 35, "À commander (graines)": 1, "À commander (g)": 0.004, "Origine du poids en stock": "estimé d'après les graines comptées",
  })
  expect(m.fichiers.at(-1)!.lignes[0].join(" ")).not.toMatch(/caïeux/i)

  fireEvent.click(screen.getByRole("switch", { name: /Marge sécurité/ }))
  exporter()
  expect(enregistrement("Physalis")).toMatchObject({ "Besoin (graines), sans marge": 80, "À commander (graines)": 45 })
})

// Fiche du 2026-12-27 : à 390 px, le stock et la commande sortaient de l'écran loin du nom.
it("au téléphone, la colonne de la variété reste fixe et porte l'espèce, la surface et le statut ; le secondaire s'efface", async () => {
  servir([{ ...PHYSALIS, varieteId: "v1", varieteNom: "Goldie" }])
  render(createElement(SemencesPage))
  const cellules = [...(await ouvrirPlants()).querySelectorAll("td")]
  const fixe = cellules.filter((c) => c.className.includes("max-md:sticky"))
  expect(fixe).toHaveLength(1)
  for (const texte of ["Goldie", "Physalis", "4 m², 80 plants", "Insuffisant"]) expect(fixe[0].textContent).toContain(texte)
  const visibles = cellules.filter((c) => !c.className.includes("hidden md:table-cell"))
  expect(visibles.map((c) => c.textContent)).toEqual([expect.stringContaining("Goldie"), "92 graines", expect.stringContaining("35 graines"), "57 graines"])
})

it("au téléphone, la dose et les graines par gramme restent lisibles sous la variété", async () => {
  servir([{ ...TOMATE, especeId: "Physalis", especeNom: "Physalis", varieteId: "v1", varieteNom: "Goldie", nbGrainesGEstime: true }])
  render(createElement(SemencesPage))
  expect((await ouvrirPlants()).querySelector("td.max-md\\:sticky")!.textContent).toContain("Graines/g ~325 est.")
  cleanup()
  window.localStorage.clear()
  servir([besoin("Fève", "graine_directe")])
  render(createElement(SemencesPage))
  expect((await ligne("Fève")).querySelector("td.max-md\\:sticky")!.textContent).toContain("Dose 2 g/m²")
})

it("QA-185 : sous le besoin de la saison, l'écran et le fichier disent ce qui reste à semer", async () => {
  const rien = { grammes: 0, graines: 0, unites: 0 }
  const seme = { ...TOMATE, especeId: "Semée", especeNom: "Semée", aCommander: 0, aCommanderSansMarge: 0, grainesACommander: 0, grainesACommanderSansMarge: 0, statut: "OK", statutSansMarge: "OK", reste: { cultures: 0, avecMarge: rien, sansMarge: rien, pris: { avecMarge: rien, sansMarge: rien } } }
  const enPartie = { ...PHYSALIS, caieuxACommander: 23, grainesACommander: 23, caieuxACommanderSansMarge: 15, grainesACommanderSansMarge: 15, reste: { cultures: 1, avecMarge: { grammes: 0, graines: 46, unites: 46 }, sansMarge: { grammes: 0, graines: 40, unites: 40 }, pris: { avecMarge: { grammes: 0, graines: 12, unites: 12 }, sansMarge: { grammes: 0, graines: 10, unites: 10 } } } }
  servir([seme, enPartie, TOMATE])
  render(createElement(SemencesPage))
  const partielle = await ouvrirPlants()
  const faite = await ligne("Semée")
  expect(faite.textContent).toContain("36 graines")
  expect(faite.textContent).toContain("déjà en culture")
  expect(faite.textContent).toContain("OK")
  expect(partielle.textContent).toContain("92 graines")
  expect(partielle.textContent).toContain("reste 46 graines à semer")
  expect(partielle.textContent).toMatch(/35 graines.*dont 12 graines déjà semées.*et 80 plants en stock/)
  expect((await ligne("Tomate")).textContent).not.toMatch(/en culture|reste|déjà/)
  exporter()
  // De quoi refaire la commande : 46 à semer, 35 en stock dont 12 déjà semées (le calcul est prouvé en base).
  expect(enregistrement("Semée")).toMatchObject({ "Besoin (graines), marge comprise": 36, "Reste à semer (graines)": 0, "À commander (graines)": 0, "Reste à semer (g)": 0, "À commander (g)": 0, Statut: "OK" })
  expect(enregistrement("Physalis")).toMatchObject({ "Besoin (graines), marge comprise": 92, "Reste à semer (graines)": 46, "Graines comptées en stock": 35, "Stock déjà semé (graines)": 12, "À commander (graines)": 23 })
  expect(enregistrement("Tomate")).toMatchObject({ "Besoin (graines), marge comprise": 36, "Reste à semer (graines)": 36, "Graines comptées en stock": 35, "À commander (graines)": 1 })

  fireEvent.click(screen.getByRole("switch", { name: /Marge sécurité/ }))
  await waitFor(() => expect(partielle.textContent).toContain("reste 40 graines à semer"))
})
