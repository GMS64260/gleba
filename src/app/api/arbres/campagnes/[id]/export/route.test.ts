import PDFDocument from "pdfkit"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Contre-revue du 2026-12-26 : « 1666.6666666666667 » et « H. moy 1 /200 cm » dans un dossier d'aides. */
const m = vi.hoisted(() => ({ campagne: {} as Record<string, unknown>, exploitation: null as unknown, observations: [] as unknown[] }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: vi.fn(async () => ({ error: null, session: { user: { id: "u1" } } })) }))
vi.mock("@/lib/prisma", () => ({
  default: {
    campagnePlantation: { findFirst: vi.fn(async () => m.campagne) },
    user: { findUnique: vi.fn(async () => ({ name: "Ferme fictive", email: null })) },
    exploitation: { findUnique: vi.fn(async () => m.exploitation) },
  },
}))
vi.mock("@/lib/verger/references-campagne", () => ({ masquerReferencesCampagnes: vi.fn(async (_db: unknown, _u: string, lignes: unknown[]) => lignes) }))

import { GET } from "./route"

async function textes() {
  const ecrit = vi.spyOn(PDFDocument.prototype, "text")
  const reponse = await GET({} as never, { params: Promise.resolve({ id: "17" }) })
  expect(reponse.status).toBe(200)
  return ecrit.mock.calls.map((appel) => String(appel[0]))
}
/** Valeur imprimée à la suite de son libellé. */
const valeur = (lignes: string[], libelle: string) => lignes[lignes.indexOf(`${libelle} : `) + 1]

describe("dossier PDF d'une campagne de plantation : nombres imprimables", () => {
  beforeEach(() => {
    m.exploitation = { devise: "EUR", territoire: "metropole" }
    m.campagne = {
      id: 17, nom: "Haie fictive", surfaceHa: 0.25, nombrePlants: 1250, densitePlantsParHa: 1666.6666666666667,
      ecartementRang: 2.5, ecartementPlant: 1, prixUnitaire: 3.5, budgetPrevu: 1250.5, tauxRepriseAn1: 87.5,
      regarnissagePlanifie: true, mortaliteCauses: [],
      observations: [{ date: new Date("2026-06-01"), tauxReprise: 87.5, nbVivants: 1094, hauteurMoyenneCm: 1200 }],
    }
  })
  afterEach(() => vi.restoreAllMocks())

  it("écrit les nombres à la française, sans espace fine", async () => {
    const lignes = await textes()
    expect(valeur(lignes, "Surface (ha)")).toBe("0,25")
    expect(valeur(lignes, "Nombre de plants")).toBe("1\u00a0250")
    expect(valeur(lignes, "Densité (plants/ha)")).toBe("1\u00a0667")
    expect(valeur(lignes, "Écartement rang (m)")).toBe("2,5")
    expect(valeur(lignes, "Budget prévu")).toBe("1\u00a0250,50\u00a0€")
    const tout = lignes.join("\n")
    expect(tout).toContain("H. moy 1\u00a0200 cm")
    expect(tout).toContain("taux 87,5 %")
    expect(tout).toContain("Attention : regarnissage planifié")
    expect(tout).not.toMatch(/[\u202f\u2009⚠]/)
  })

  it("écrit les montants dans la monnaie de la ferme, « — » pour une valeur absente", async () => {
    m.exploitation = { devise: "XPF", territoire: "nouvelle-caledonie" }
    Object.assign(m.campagne, { prixUnitaire: null, surfaceHa: null })
    const lignes = await textes()
    expect(valeur(lignes, "Budget prévu")).toBe("1\u00a0251 F")
    expect(valeur(lignes, "Prix unitaire")).toBe("—")
    expect(valeur(lignes, "Surface (ha)")).toBe("—")
  })
})
