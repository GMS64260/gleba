import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Revue du lot QA du 2026-10-20 (cmvgeltj1) — PUT d'un traitement du registre
 * Verger : une ligne « Non conforme » doit rester corrigeable champ par champ
 * (dialogue d'édition, surface comprise), une modification ne vide pas un champ
 * réglementaire, et l'opérateur désigné appartient à l'exploitation.
 */

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  historiqueCreate: vi.fn<(args: { data: Record<string, any> }) => Promise<object>>(async () => ({})),
  observationDelete: vi.fn(async () => ({})),
  requireAuthApi: vi.fn(),
  observationFindFirst: vi.fn(),
  observationUpdate: vi.fn(),
  arbreFindFirst: vi.fn(),
  parcelleFindFirst: vi.fn(),
  membreFindFirst: vi.fn(),
  contexte: vi.fn(async () => ({ cultureRegistre: "Fiche du jour", localisationRegistre: "Fiche du jour", conduiteBio: null })),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/tracabilite/contexte-registre", async (original) => ({
  ...(await original<object>()),
  chargerContexteRegistre: mocks.contexte,
}))
vi.mock("@/lib/prisma", () => {
  const db: Record<string, unknown> = {
    observationSante: { findFirst: mocks.observationFindFirst, update: mocks.observationUpdate, delete: mocks.observationDelete },
    arbre: { findFirst: mocks.arbreFindFirst },
    parcelleGeo: { findFirst: mocks.parcelleFindFirst },
    membreExploitation: { findFirst: mocks.membreFindFirst },
    // Historique du registre (revue de conformité du 2026-11-12, C3).
    registrePhytoHistorique: { create: mocks.historiqueCreate },
  }
  db.$executeRaw = async () => 0
  db.$transaction = (fn: (tx: unknown) => unknown) => fn(db)
  return { default: db }
})

import { DELETE, PUT } from "./route"
import { NextRequest } from "next/server"

const put = (body: unknown) =>
  PUT(
    new Request("http://localhost/api/arbres/observations/70", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: "70" }) },
  )

/** Traitement chimique complet, tel qu'en base. */
const complet = {
  id: 70,
  userId: "user-1",
  arbreId: 839,
  parcelleId: null,
  date: new Date("2026-10-20T00:00:00.000Z"),
  type: "ravageur",
  // Contexte déjà figé sur le traitement.
  cultureRegistre: "Pommier — Pommier du fond",
  localisationRegistre: "Arbre Pommier du fond",
  conduiteBio: null,
  methodeTraitement: "chimique_conventionnel",
  produit: "Produit test",
  numAMM: "9999999",
  doseAppliquee: 0.5,
  uniteDose: "L/ha",
  dar: 7,
  surfaceTraiteeHa: 0.01,
  volumeBouillieLHa: 500,
  volumeBouillieLTotal: 5,
  temperatureC: 15,
  ventKmh: 5,
  hygrometriePct: 70,
  pluie24h: false,
  certiphytoNum: "TEST-1",
  zntRespectee: true,
  dateResolution: null,
}

/** Corps du dialogue « Modifier les données phyto » (handleEditSubmit). */
const corpsEdition = (overrides: Record<string, unknown> = {}) => ({
  produit: "Produit test",
  numAMM: "9999999",
  doseAppliquee: "0.5",
  uniteDose: "L/ha",
  dar: "7",
  surfaceTraiteeHa: "0.01",
  traitement: null,
  methodeTraitement: "chimique_conventionnel",
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
  mocks.observationFindFirst.mockResolvedValue(complet)
  mocks.observationUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...complet, ...data }))
  mocks.membreFindFirst.mockResolvedValue(null)
})

describe("PUT /api/arbres/observations/[id] — conformité réglementaire", () => {
  it("corrige la surface d'une ligne ancienne à laquelle manquent aussi les relevés météo", async () => {
    mocks.observationFindFirst.mockResolvedValue({
      ...complet,
      surfaceTraiteeHa: null,
      temperatureC: null,
      ventKmh: null,
      hygrometriePct: null,
    })
    const res = await put(corpsEdition({ surfaceTraiteeHa: "0.02" }))
    expect(res.status).toBe(200)
    expect(mocks.observationUpdate.mock.calls[0][0].data.surfaceTraiteeHa).toBe(0.02)
  })

  it("refuse de vider un champ exigé (DAR) et le nomme", async () => {
    const res = await put(corpsEdition({ dar: null }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.manquants).toEqual(["DAR (jours)"])
    expect(mocks.observationUpdate).not.toHaveBeenCalled()
  })

  it("passer un biocontrôle en méthode chimique exige ses champs", async () => {
    mocks.observationFindFirst.mockResolvedValue({
      ...complet,
      methodeTraitement: "biocontrole",
      numAMM: null,
      surfaceTraiteeHa: null,
      certiphytoNum: null,
    })
    const res = await put({ methodeTraitement: "chimique_conventionnel" })
    expect(res.status).toBe(400)
    expect((await res.json()).manquants).toEqual(["N° AMM", "Surface traitée (ha)", "N° Certiphyto opérateur"])
  })

  it("un biocontrôle se modifie sans exigence de surface ni de DAR", async () => {
    mocks.observationFindFirst.mockResolvedValue({ ...complet, methodeTraitement: "biocontrole", surfaceTraiteeHa: null, dar: null })
    const res = await put(corpsEdition({ methodeTraitement: "biocontrole", surfaceTraiteeHa: null, dar: null, numAMM: null }))
    expect(res.status).toBe(200)
  })
})

describe("PUT /api/arbres/observations/[id] — champs de texte laissés vides (D328)", () => {
  it("corriger la gravité d'un simple diagnostic ne lui invente pas un traitement : les textes vides restent NULL", async () => {
    const diagnostic = { id: 70, userId: "user-1", date: new Date("2026-10-20T00:00:00.000Z"), type: "maladie", gravite: "critique", diagnostic: "Chancre fictif", methodeTraitement: null, produit: null, numAMM: null, traitement: null, uniteDose: null, dateResolution: null }
    mocks.observationFindFirst.mockResolvedValue(diagnostic)
    const res = await put({ type: "maladie", gravite: "grave", diagnostic: "Chancre fictif", symptome: "", organe: "", traitement: "", methodeTraitement: "", produit: "  ", uniteDose: "", numAMM: "", doseAppliquee: null, dar: null })
    expect(res.status).toBe(200)
    expect(mocks.observationUpdate.mock.calls[0][0].data).toMatchObject({
      gravite: "grave", diagnostic: "Chancre fictif", symptome: null, organe: null,
      traitement: null, methodeTraitement: null, produit: null, uniteDose: null, numAMM: null,
    })
    expect(mocks.historiqueCreate).not.toHaveBeenCalled()
  })
})

describe("PUT /api/arbres/observations/[id] — clés étrangères", () => {
  it("operateurId d'un compte tiers : 400 qui nomme operateurId", async () => {
    const res = await put({ operateurId: "user-tiers" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("operateurId")
    expect(mocks.observationUpdate).not.toHaveBeenCalled()
  })

  it("operateurId d'un membre actif : enregistré", async () => {
    mocks.membreFindFirst.mockResolvedValue({ id: "adhesion-1" })
    const res = await put({ operateurId: "user-membre" })
    expect(res.status).toBe(200)
    expect(mocks.observationUpdate.mock.calls[0][0].data.operateurId).toBe("user-membre")
  })

  it("parcelle d'un autre compte : 400 qui nomme parcelleId", async () => {
    mocks.parcelleFindFirst.mockResolvedValue(null)
    const res = await put({ parcelleId: "parcelle-autre" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("parcelleId")
  })
})

// Revue de conformité du 2026-11-12 (C3) : arrêté du 24 décembre 2025, art. 3.
describe("historique des rectifications d'un traitement du verger", () => {
  it("PUT : l'état d'avant est journalisé avec le motif", async () => {
    const res = await put(corpsEdition({ doseAppliquee: "0.6", motif: "Dose corrigée" }))
    expect(res.status).toBe(200)
    const { data } = mocks.historiqueCreate.mock.calls[0][0]
    expect(data).toMatchObject({ source: "observation_sante", sourceId: 70, action: "modification", motif: "Dose corrigée" })
    expect(data.avant.doseAppliquee).toBe(0.5)
  })

  it("DELETE : l'état complet est journalisé avant la suppression", async () => {
    const res = await DELETE(
      new NextRequest("http://localhost/api/arbres/observations/70?motif=Erreur", { method: "DELETE" }),
      { params: Promise.resolve({ id: "70" }) },
    )
    expect(res.status).toBe(200)
    expect(mocks.historiqueCreate.mock.calls[0][0].data).toMatchObject({ action: "suppression", motif: "Erreur" })
    expect(mocks.historiqueCreate.mock.invocationCallOrder[0]).toBeLessThan(mocks.observationDelete.mock.invocationCallOrder[0])
  })

  it("DELETE d'une simple observation (sans traitement) : rien n'est journalisé", async () => {
    mocks.observationFindFirst.mockResolvedValue({ id: 70, userId: "user-1", methodeTraitement: null, produit: null, numAMM: null })
    await DELETE(new NextRequest("http://localhost/api/arbres/observations/70", { method: "DELETE" }), {
      params: Promise.resolve({ id: "70" }),
    })
    expect(mocks.historiqueCreate).not.toHaveBeenCalled()
  })
})

// Fiches du 2026-12-27.
describe("corriger une observation sans réécrire ce qui n'a pas changé", () => {
  /** Ce que le formulaire Observations renvoie toujours avec la gravité. */
  const inchange = { gravite: "grave", date: "2026-10-20", arbreId: "839", type: "ravageur", parcelleId: null, motif: "Gravité" }
  const donnees = () => mocks.observationUpdate.mock.calls[0][0].data

  it("la gravité seule garde culture et localisation figées", async () => {
    expect((await put(inchange)).status).toBe(200)
    expect(mocks.contexte).not.toHaveBeenCalled()
    for (const champ of ["date", "arbreId", "parcelleId", "cultureRegistre", "localisationRegistre"]) expect(donnees()).not.toHaveProperty(champ)
  })

  it("une date saisie avec son heure, renvoyée au jour, garde son heure", async () => {
    mocks.observationFindFirst.mockResolvedValue({ ...complet, date: new Date(2026, 9, 20, 0, 30) })
    await put(inchange)
    expect(donnees()).not.toHaveProperty("date")
  })

  it.each([
    ["l'arbre", { arbreId: "840" }, { arbreId: 840 }],
    ["la date", { date: "2026-10-19" }, { date: new Date("2026-10-19") }],
    ["la parcelle", { parcelleId: "parcelle-2" }, { parcelleId: "parcelle-2" }],
  ])("changer vraiment %s refige le contexte et garde l'état d'avant", async (_, change, attendu) => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 840 })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parcelle-2" })
    expect((await put({ ...inchange, ...change })).status).toBe(200)
    expect(donnees()).toMatchObject({ ...attendu, cultureRegistre: "Fiche du jour" })
    expect(mocks.historiqueCreate.mock.calls[0][0].data.avant.cultureRegistre).toBe("Pommier — Pommier du fond")
  })

  it("maladie corrigée en carence : méthode, produit et délai s'en vont, l'état d'avant reste", async () => {
    expect((await put({ type: "carence", methodeTraitement: "chimique_conventionnel", produit: "Produit test", motif: "Erreur de type" })).status).toBe(200)
    expect(donnees()).toMatchObject({ type: "carence", methodeTraitement: null, produit: null, numAMM: null, doseAppliquee: null, dar: null })
    expect(mocks.historiqueCreate.mock.calls[0][0].data).toMatchObject({ motif: "Erreur de type", avant: { produit: "Produit test" } })
  })

  it("chimique corrigé en mécanique : plus de produit ni de délai avant récolte", async () => {
    await put(corpsEdition({ methodeTraitement: "mecanique_manuel", traitement: "Rameaux coupés" }))
    expect(donnees()).toMatchObject({ methodeTraitement: "mecanique_manuel", traitement: "Rameaux coupés", produit: null, dar: null, certiphytoNum: null })
  })

  it("marquer résolu ne touche pas une ancienne ligne incohérente", async () => {
    mocks.observationFindFirst.mockResolvedValue({ ...complet, type: "carence" })
    await put({ resolu: true })
    expect(donnees()).not.toHaveProperty("produit")
  })

  it("refuse une date à venir, mais laisse corriger le reste d'une ligne déjà datée ainsi", async () => {
    const avenir = new Date(Date.now() + 7 * 86_400_000)
    const refus = await put({ ...inchange, date: avenir.toISOString().slice(0, 10) })
    expect(refus.status).toBe(400)
    expect(await refus.json()).toMatchObject({ champ: "date", error: expect.stringContaining("planifiez-le") })
    expect(mocks.observationUpdate).not.toHaveBeenCalled()

    mocks.observationFindFirst.mockResolvedValue({ ...complet, date: avenir })
    expect((await put({ gravite: "grave" })).status).toBe(200)
  })
})
