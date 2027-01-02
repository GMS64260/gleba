import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  stockCommercialCount: vi.fn(),
  arbreFindUnique: vi.fn(),
  arbreUpdate: vi.fn(),
  parcelleFindFirst: vi.fn(),
  parcelleFindMany: vi.fn(),
  lotArbresFindMany: vi.fn(),
  recolteFindMany: vi.fn(),
  recolteFindFirst: vi.fn(async () => null as unknown),
  recolteUpdateMany: vi.fn<(requete: unknown) => Promise<{ count: number }>>(async () => ({ count: 0 })),
  boisFindMany: vi.fn(),
  interventionFindMany: vi.fn(),
  txVenteDeleteMany: vi.fn(),
  txBoisUpdate: vi.fn(),
  txInterventionUpdate: vi.fn(),
  txInterventionCreate: vi.fn(),
  txObservationFindMany: vi.fn(),
  txOperationFindMany: vi.fn(),
  txArbreDelete: vi.fn(),
  txQueryRaw: vi.fn(),
  txDepenseFindFirst: vi.fn(),
  txDepenseDeleteMany: vi.fn(),
  createDepenseFromAchatArbre: vi.fn(),
  txBoisFindFirst: vi.fn(async () => null as unknown),
  txGreffeFindFirst: vi.fn(async () => null as unknown),
  txGreffeCount: vi.fn(async () => 0),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    mouvementStockCommercial: { count: mocks.stockCommercialCount },
    arbre: {
      findUnique: mocks.arbreFindUnique,
      update: mocks.arbreUpdate,
    },
    parcelleGeo: {
      findFirst: mocks.parcelleFindFirst,
      findMany: mocks.parcelleFindMany,
    },
    lotArbres: { findMany: mocks.lotArbresFindMany },
    recolteArbre: { findMany: mocks.recolteFindMany },
    productionBois: { findMany: mocks.boisFindMany },
    intervention: { findMany: mocks.interventionFindMany },
    $transaction: (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $executeRaw: vi.fn(),
        $queryRaw: mocks.txQueryRaw,
        depenseManuelle: { deleteMany: mocks.txDepenseDeleteMany, findFirst: mocks.txDepenseFindFirst },
        reglement: { findMany: async () => [] },
        mouvementStockCommercial: { count: mocks.stockCommercialCount },
        recolteArbre: { findMany: mocks.recolteFindMany, findFirst: mocks.recolteFindFirst, updateMany: mocks.recolteUpdateMany },
        venteManuelle: { deleteMany: mocks.txVenteDeleteMany },
        productionBois: { findMany: mocks.boisFindMany, update: mocks.txBoisUpdate, findFirst: mocks.txBoisFindFirst },
        greffe: { count: mocks.txGreffeCount, findFirst: mocks.txGreffeFindFirst },
        intervention: {
          findMany: mocks.interventionFindMany,
          update: mocks.txInterventionUpdate,
          create: mocks.txInterventionCreate,
        },
        observationSante: { findMany: mocks.txObservationFindMany, findFirst: vi.fn(async () => null) },
        lotArbres: { findMany: mocks.lotArbresFindMany },
        operationArbre: { findMany: mocks.txOperationFindMany, findFirst: vi.fn(async () => null) },
        arbre: { findUnique: mocks.arbreFindUnique, update: mocks.arbreUpdate, delete: mocks.txArbreDelete, findFirst: vi.fn(async () => null) },
        // Contexte du registre relu avant la suppression (CR-PHY-01).
        culture: { findFirst: vi.fn(async () => null) },
        planche: { findFirst: vi.fn(async () => null) },
        parcelleGeo: { findFirst: vi.fn(async () => null), findMany: mocks.parcelleFindMany },
      }),
  },
}))

vi.mock("@/lib/auto-compta", () => ({ createDepenseFromAchatArbre: mocks.createDepenseFromAchatArbre }))

import { DELETE, PUT } from "./route"

const request = (body: unknown) =>
  new Request("http://localhost/api/arbres/42", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

const params = { params: Promise.resolve({ id: "42" }) }

describe("PUT /api/arbres/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stockCommercialCount.mockResolvedValue(0)
    mocks.txQueryRaw.mockResolvedValue([])
    mocks.txDepenseFindFirst.mockResolvedValue(null)
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      espece: "Pêcher",
      parcelleGeoId: null,
    })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parcelle-1" })
    mocks.parcelleFindMany.mockResolvedValue([])
    mocks.lotArbresFindMany.mockResolvedValue([])
    mocks.arbreUpdate.mockResolvedValue({
      id: 42,
      nom: "Pêcher",
      espece: "Pêcher",
      parcelleGeoId: "parcelle-1",
    })
  })

  it("rattache a posteriori un arbre à une parcelle du compte", async () => {
    const response = await PUT(
      request({ parcelleGeoId: "parcelle-1" }) as never,
      params
    )

    expect(response.status).toBe(200)
    expect(mocks.parcelleFindFirst).toHaveBeenCalledWith({
      where: { id: "parcelle-1", userId: "user-1" },
    })
    expect(mocks.arbreUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 42 },
        data: expect.objectContaining({ parcelleGeoId: "parcelle-1" }),
      })
    )
  })

  it("permet de retirer le rattachement existant", async () => {
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      espece: "Pêcher",
      parcelleGeoId: "parcelle-1",
    })
    mocks.arbreUpdate.mockResolvedValue({
      id: 42,
      nom: "Pêcher",
      parcelleGeoId: null,
    })

    const response = await PUT(request({ parcelleGeoId: null }) as never, params)

    expect(response.status).toBe(200)
    expect(mocks.parcelleFindFirst).not.toHaveBeenCalled()
    expect(mocks.arbreUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parcelleGeoId: null }),
      })
    )
  })

  it("refuse une parcelle qui n’appartient pas au compte", async () => {
    mocks.parcelleFindFirst.mockResolvedValue(null)

    const response = await PUT(
      request({ parcelleGeoId: "parcelle-etrangere" }) as never,
      params
    )

    expect(response.status).toBe(404)
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("refuse le doublon avec un lot agrégé de la même espèce", async () => {
    mocks.lotArbresFindMany.mockResolvedValue([{ espece: "pecher" }])

    const response = await PUT(
      request({ parcelleGeoId: "parcelle-1" }) as never,
      params
    )

    expect(response.status).toBe(409)
    expect(mocks.lotArbresFindMany).toHaveBeenCalledWith({
      where: { userId: "user-1", closLe: null, parcelleGeoId: "parcelle-1" },
      select: { espece: true },
    })
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it.each([
    ["mort et déplacé, il ne gêne pas le lot", { etat: "mort", parcelleGeoId: null }, { parcelleGeoId: "parcelle-1" }, 200],
    ["mort, il redevient vivant face au lot : refus", { etat: "mort", parcelleGeoId: "parcelle-1" }, { etat: "bon" }, 409],
    ["vivant, il est archivé comme mort", { etat: "bon", parcelleGeoId: "parcelle-1" }, { etat: "mort" }, 200],
  ])("arbre archivé et lot de la même espèce : %s", async (_, avant, saisie, statut) => {
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", espece: "Pêcher", ...avant })
    mocks.lotArbresFindMany.mockResolvedValue([{ espece: "pecher" }])
    expect((await PUT(request(saisie) as never, params)).status).toBe(statut)
  })

  it("tolère un conflit historique quand le couple relu sous verrou reste inchangé", async () => {
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", espece: "Pêcher", parcelleGeoId: "parcelle-1" })
    mocks.lotArbresFindMany.mockResolvedValue([{ espece: "pecher" }])
    const response = await PUT(request({ parcelleGeoId: "parcelle-1", notes: "Correction" }) as never, params)
    expect(response.status).toBe(200)
    expect(mocks.lotArbresFindMany).not.toHaveBeenCalled()
    expect(mocks.arbreUpdate).toHaveBeenCalled()
  })

  it("renvoie 404 si l’arbre disparaît entre la lecture initiale et le verrou", async () => {
    mocks.arbreFindUnique.mockResolvedValueOnce({ id: 42, userId: "user-1", espece: "Pêcher", parcelleGeoId: null })
      .mockResolvedValueOnce(null)
    const response = await PUT(request({ notes: "Correction" }) as never, params)
    expect(response.status).toBe(404)
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("rattache un relevé GPS à la parcelle proche quand l'arbre était non assigné", async () => {
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      espece: "Asiminier",
      parcelleGeoId: null,
      gpsLat: null,
      gpsLng: null,
    })
    mocks.parcelleFindMany.mockResolvedValue([
      {
        id: "jardin",
        geometry: JSON.stringify({
          type: "Polygon",
          coordinates: [[
            [-0.332, 43.112],
            [-0.331, 43.112],
            [-0.331, 43.113],
            [-0.332, 43.113],
            [-0.332, 43.112],
          ]],
        }),
      },
    ])

    const response = await PUT(
      request({ gpsLat: 43.1122, gpsLng: -0.3314 }) as never,
      params
    )

    expect(response.status).toBe(200)
    expect(mocks.arbreUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          gpsLat: 43.1122,
          gpsLng: -0.3314,
          parcelleGeoId: "jardin",
        }),
      })
    )
  })

  it("enregistre atomiquement le déplacement 2D et les nouvelles coordonnées GPS", async () => {
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      espece: "Asiminier",
      parcelleGeoId: "jardin",
      gpsLat: 43.112246,
      gpsLng: -0.331275,
    })

    const response = await PUT(
      request({
        posX: 41.2,
        posY: 7.4,
        gpsLat: 43.1122513,
        gpsLng: -0.3312817,
      }) as never,
      params
    )

    expect(response.status).toBe(200)
    expect(mocks.arbreUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          posX: 41.2,
          posY: 7.4,
          gpsLat: 43.1122513,
          gpsLng: -0.3312817,
        }),
      })
    )
  })

  // Revue du 2026-10-29 : chaque modification (même un relevé GPS) supprimait
  // puis recréait la dépense d'achat. Seuls les champs qui l'alimentent la
  // resynchronisent : prix, date d'achat, plantation en repli, nom, fournisseur.
  describe("dépense d'achat", () => {
    const achat = {
      id: 42, userId: "user-1", nom: "Pêcher", espece: "Pêcher", parcelleGeoId: null,
      gpsLat: null, gpsLng: null, prixAchat: 30, fournisseur: "Pépinière",
      dateAchat: new Date("2026-03-01T00:00:00Z"), datePlantation: new Date("2026-03-10T00:00:00Z"),
      createdAt: new Date("2026-03-11T00:00:00Z"),
    }
    beforeEach(() => {
      mocks.arbreFindUnique.mockResolvedValue(achat)
    })

    it("ne régénère pas la dépense d'achat pour un relevé GPS", async () => {
      mocks.arbreUpdate.mockResolvedValue({ ...achat, gpsLat: 43.1, gpsLng: -0.3 })
      const response = await PUT(request({ gpsLat: 43.1, gpsLng: -0.3 }) as never, params)
      expect(response.status).toBe(200)
      expect(mocks.createDepenseFromAchatArbre).not.toHaveBeenCalled()
    })

    it("ne régénère pas la dépense quand la plantation change alors qu'une date d'achat est saisie", async () => {
      mocks.arbreUpdate.mockResolvedValue({ ...achat, datePlantation: new Date("2026-04-01T00:00:00Z") })
      const response = await PUT(request({ datePlantation: "2026-04-01" }) as never, params)
      expect(response.status).toBe(200)
      expect(mocks.createDepenseFromAchatArbre).not.toHaveBeenCalled()
    })

    it.each([
      ["prix d'achat", { prixAchat: 45 }],
      ["date d'achat", { dateAchat: new Date("2026-02-01T00:00:00Z") }],
      ["nom", { nom: "Pêcher de vigne" }],
      ["fournisseur", { fournisseur: "Autre pépinière" }],
    ])("resynchronise la dépense quand le %s change", async (_champ, changement) => {
      mocks.arbreUpdate.mockResolvedValue({ ...achat, ...changement })
      const response = await PUT(request(changement) as never, params)
      expect(response.status).toBe(200)
      expect(mocks.createDepenseFromAchatArbre).toHaveBeenCalledWith(
        "user-1", expect.objectContaining(changement), expect.anything()
      )
    })

    it("resynchronise la dépense quand la plantation sert de date d'achat", async () => {
      mocks.arbreFindUnique.mockResolvedValue({ ...achat, dateAchat: null })
      mocks.arbreUpdate.mockResolvedValue({ ...achat, dateAchat: null, datePlantation: new Date("2026-04-01T00:00:00Z") })
      const response = await PUT(request({ datePlantation: "2026-04-01" }) as never, params)
      expect(response.status).toBe(200)
      expect(mocks.createDepenseFromAchatArbre).toHaveBeenCalledTimes(1)
    })
  })

  it("refuse une année à trois chiffres au lieu de laisser Prisma répondre 500", async () => {
    const response = await PUT(
      request({ datePlantation: "0120-10-06" }) as never,
      params
    )

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("année sur quatre chiffres")
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })
})

// QA cmsofhlzg — Intervention.arbreId est une colonne sans FK : la
// suppression d'un arbre laissait ses traitements phyto « orphelins »
// (registre : « Arbre #587 »). Le registre phyto est une traçabilité
// réglementaire : les interventions sont conservées, détachées de l'arbre
// avec un snapshot de son identité dans les notes.
describe("PUT /api/arbres/[id] — nom obligatoire (D242)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "Pêcher", parcelleGeoId: null })
  })

  it("refuse en 400 un nom vidé, sans rien écrire", async () => {
    const response = await PUT(request({ nom: "   " }) as never, params)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ champ: "nom" })
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("ne refuse pas un arbre déjà sans nom, que le plan renvoie tel quel", async () => {
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "", parcelleGeoId: null })

    const response = await PUT(request({ nom: "", posX: 3, posY: 4 }) as never, params)

    expect(response.status).not.toBe(400)
  })
})

describe("DELETE /api/arbres/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stockCommercialCount.mockResolvedValue(0)
    mocks.txQueryRaw.mockResolvedValue([])
    mocks.txDepenseFindFirst.mockResolvedValue(null)
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      nom: "Pêcher du fond",
      espece: "Pêcher",
    })
    mocks.recolteFindMany.mockResolvedValue([])
    mocks.boisFindMany.mockResolvedValue([])
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.txObservationFindMany.mockResolvedValue([])
    mocks.txOperationFindMany.mockResolvedValue([])
    mocks.txInterventionCreate.mockResolvedValue({ id: 900 })
    mocks.txArbreDelete.mockResolvedValue({ id: 42 })
  })

  const deleteRequest = () =>
    new Request("http://localhost/api/arbres/42", { method: "DELETE" })

  it('conserve l’arbre portant des lots liés à des documents commerciaux', async () => {
    mocks.stockCommercialCount.mockResolvedValue(1)
    const res = await DELETE(new Request('http://localhost/api/arbres/42', { method: 'DELETE' }) as never, params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('bons ou factures')
    expect(mocks.txArbreDelete).not.toHaveBeenCalled()
  })

  // Revue Codex CR-PHY-01 (2026-11-12) : un traitement détaché garde son contexte figé.
  it("un traitement phyto détaché garde son contexte du registre", async () => {
    mocks.interventionFindMany.mockResolvedValue([
      {
        id: 79, notes: null, type: "traitement_phyto", date: new Date("2026-05-02T08:00:00Z"),
        cultureId: null, plancheId: null, parcelleId: null,
        cultureRegistre: "Pêcher — Pêcher du fond", localisationRegistre: "Arbre Pêcher du fond", conduiteBio: true,
      },
    ])
    const response = await DELETE(deleteRequest() as never, params)
    expect(response.status).toBe(200)
    expect(mocks.txInterventionUpdate).toHaveBeenCalledWith({
      where: { id: 79 },
      data: expect.objectContaining({
        arbreId: null,
        cultureRegistre: "Pêcher — Pêcher du fond",
        localisationRegistre: "Arbre Pêcher du fond",
        conduiteBio: true,
      }),
    })
  })

  it("détache les interventions phyto en snapshotant le nom de l'arbre", async () => {
    mocks.interventionFindMany.mockResolvedValue([
      { id: 77, notes: "Vent faible" },
      { id: 78, notes: null },
    ])

    const response = await DELETE(deleteRequest() as never, params)

    expect(response.status).toBe(200)
    expect(mocks.interventionFindMany).toHaveBeenCalledWith({
      where: { arbreId: 42, userId: "user-1" },
      select: expect.objectContaining({ id: true, notes: true, type: true, cultureRegistre: true }),
    })
    // Jamais de suppression : détachement + snapshot en tête de notes.
    expect(mocks.txInterventionUpdate).toHaveBeenCalledTimes(2)
    expect(mocks.txInterventionUpdate).toHaveBeenCalledWith({
      where: { id: 77 },
      data: {
        version: { increment: 1 },
        arbreId: null,
        notes: "[Arbre supprimé : Pêcher du fond (Pêcher)]\nVent faible",
      },
    })
    expect(mocks.txInterventionUpdate).toHaveBeenCalledWith({
      where: { id: 78 },
      data: {
        version: { increment: 1 },
        arbreId: null,
        notes: "[Arbre supprimé : Pêcher du fond (Pêcher)]",
      },
    })
    expect(mocks.txArbreDelete).toHaveBeenCalledWith({ where: { id: 42 } })
  })

  // QA cmswxinhf — les traitements saisis via Verger > Santé & Phyto vivent dans
  // `observations_sante`, dont `arbre_id` est obligatoire et en cascade : un
  // traitement complet (AMM, dose, DAR, ZNT) disparaissait du registre
  // phytosanitaire avec l'arbre. Il est désormais versé au registre.
  it("verse au registre les traitements saisis en observation de santé", async () => {
    mocks.txObservationFindMany.mockResolvedValue([
      {
        id: 7,
        date: new Date("2026-08-17T08:00:00Z"),
        produit: "Bouillie QA",
        numAMM: "AMM-QA-2026-V7B",
        diagnostic: "Tavelure",
        symptome: null,
        traitement: "Rattrapage",
        doseAppliquee: 0.5,
        uniteDose: "L/ha",
        dar: 7,
        zntDistanceM: 20,
        zntRespectee: true,
        surfaceTraiteeHa: null,
        volumeBouillieLHa: null,
        volumeBouillieLTotal: null,
        temperatureC: null,
        ventKmh: null,
        hygrometriePct: null,
        pluie24h: null,
        pluie24hMm: null,
        epiPortes: [],
        parcelleId: null,
        operateurId: null,
        certiphytoNum: null,
        notes: null,
      },
    ])

    const response = await DELETE(deleteRequest() as never, params)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      success: true,
      tracesPhytoConservees: { observations: 1, operations: 0 },
    })
    expect(mocks.txInterventionCreate).toHaveBeenCalledTimes(1)
    const trace = mocks.txInterventionCreate.mock.calls[0][0].data
    expect(trace.type).toBe("traitement_phyto")
    expect(trace.arbreId).toBeNull()
    expect(trace.numAMM).toBe("AMM-QA-2026-V7B")
    expect(trace.dar).toBe(7)
    expect(trace.zntDistanceM).toBe(20)
    expect(trace.notes).toBe("[Arbre supprimé : Pêcher du fond (Pêcher)]")
    expect(mocks.txArbreDelete).toHaveBeenCalledWith({ where: { id: 42 } })
  })

  it("supprime sans toucher aux interventions quand l'arbre n'en a pas", async () => {
    const response = await DELETE(deleteRequest() as never, params)

    expect(response.status).toBe(200)
    expect(mocks.txInterventionUpdate).not.toHaveBeenCalled()
    expect(mocks.txArbreDelete).toHaveBeenCalledWith({ where: { id: 42 } })
  })

  it("refuse la suppression si des récoltes sont facturées, en proposant l'archivage", async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, factureId: 9 }])

    const response = await DELETE(deleteRequest() as never, params)

    expect(response.status).toBe(409)
    expect((await response.json()).error).toContain("Archivez")
    expect(mocks.txArbreDelete).not.toHaveBeenCalled()
  })

  // Revue du 2026-10-29 : la seule existence d'une dépense d'achat bloquait la
  // suppression, même sans aucun versement, et rien n'indiquait comment faire.
  describe("dépense d'achat", () => {
    const miroirAchat = () => mocks.txDepenseFindFirst.mockImplementation(async ({ where }: { where: { sourceType: string } }) =>
      where.sourceType === "achat_arbre" ? { id: 5 } : null)
    const suppressionAchat = { where: { userId: "user-1", auto: true, sourceType: "achat_arbre", sourceId: 42 } }

    it("supprime l'arbre et sa dépense d'achat sans versement, dans la même transaction", async () => {
      miroirAchat()
      const response = await DELETE(deleteRequest() as never, params)

      expect(response.status).toBe(200)
      expect(mocks.txDepenseDeleteMany).toHaveBeenCalledWith(suppressionAchat)
      expect(mocks.txArbreDelete).toHaveBeenCalledWith({ where: { id: 42 } })
    })

    it("supprime aussi quand tous les versements de son dossier sont annulés", async () => {
      miroirAchat()
      mocks.txQueryRaw.mockResolvedValue([{ dossier_id: "dossier-1", regle: BigInt(0), actifs: BigInt(0) }])
      const response = await DELETE(deleteRequest() as never, params)

      expect(response.status).toBe(200)
      expect(mocks.txDepenseDeleteMany).toHaveBeenCalledWith(suppressionAchat)
    })

    it("refuse quand l'achat a des versements actifs, et propose d'archiver", async () => {
      miroirAchat()
      mocks.txQueryRaw.mockResolvedValue([{ dossier_id: "dossier-1", regle: BigInt(3000), actifs: BigInt(1) }])
      const response = await DELETE(deleteRequest() as never, params)

      expect(response.status).toBe(409)
      expect((await response.json()).error).toContain("Archivez")
      expect(mocks.txDepenseDeleteMany).not.toHaveBeenCalled()
      expect(mocks.txArbreDelete).not.toHaveBeenCalled()
    })

    it("conserve la dépense d'achat quand un autre historique bloque la suppression", async () => {
      miroirAchat()
      mocks.recolteFindMany.mockResolvedValue([{ id: 1, factureId: null }])
      const response = await DELETE(deleteRequest() as never, params)

      expect(response.status).toBe(409)
      expect(mocks.txDepenseDeleteMany).not.toHaveBeenCalled()
    })
  })
})

describe("PUT /api/arbres/[id] — type d'arbre (QA 2026-10-19)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stockCommercialCount.mockResolvedValue(0)
    mocks.txQueryRaw.mockResolvedValue([])
    mocks.txDepenseFindFirst.mockResolvedValue(null)
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      type: "petit_fruit",
      espece: "Kiwi",
      parcelleGeoId: null,
    })
    mocks.parcelleFindMany.mockResolvedValue([])
    mocks.lotArbresFindMany.mockResolvedValue([])
    mocks.arbreUpdate.mockResolvedValue({ id: 42, nom: "Kiwi", type: "liane" })
  })

  it("reclasse un kiwi saisi en petit fruit en « Liane fruitière »", async () => {
    const response = await PUT(request({ type: "liane" }) as never, params)
    expect(response.status).toBe(200)
    expect(mocks.arbreUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "liane" }) })
    )
  })

  it("refuse un nouveau type hors liste", async () => {
    const response = await PUT(request({ type: "grimpante" }) as never, params)
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("Type d'arbre inconnu")
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("laisse modifiable une fiche historique dont le type est hors liste", async () => {
    mocks.arbreFindUnique.mockResolvedValue({
      id: 42,
      userId: "user-1",
      type: "vivace",
      espece: "Kiwi",
      parcelleGeoId: null,
    })
    const response = await PUT(request({ type: "vivace", nom: "Kiwi" }) as never, params)
    expect(response.status).toBe(200)
  })
})

describe("PUT /api/arbres/[id] — plantation repoussée après une récolte (FB-LSBHGO)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "Pommier", datePlantation: new Date("2026-01-15T00:00:00Z") })
    mocks.arbreUpdate.mockResolvedValue({ id: 42, nom: "Pommier" })
    mocks.recolteFindFirst.mockResolvedValue({ date: new Date("2026-09-10T00:00:00Z"), arbre: { nom: "Pommier" } })
  })

  it("refuse la date qui rendrait la récolte impossible, sans rien écrire", async () => {
    const res = await PUT(request({ datePlantation: "2027-01-15" }) as never, params)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ champ: "datePlantation", error: expect.stringContaining("10/09/2026") })
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("laisse avancer la plantation ou la repousser avant la première récolte", async () => {
    for (const datePlantation of ["2025-11-20", "2026-09-10", "2026-01-15"]) {
      expect((await PUT(request({ datePlantation }) as never, params)).status).toBe(200)
    }
  })
})

/**
 * Revue du verger du 2026-12-31 : ce qui a été fait sur l'arbre en place borne
 * sa date de plantation et sa date de retrait, et une greffe protège sa fiche.
 */
describe("PUT et DELETE /api/arbres/[id] — revue du 2026-12-31", () => {
  const sansTrace = () => {
    mocks.recolteFindFirst.mockResolvedValue(null)
    mocks.txBoisFindFirst.mockResolvedValue(null)
    mocks.txGreffeFindFirst.mockResolvedValue(null)
    mocks.txGreffeCount.mockResolvedValue(0)
  }
  beforeEach(() => {
    vi.clearAllMocks()
    sansTrace()
    mocks.stockCommercialCount.mockResolvedValue(0)
    mocks.txQueryRaw.mockResolvedValue([])
    mocks.txDepenseFindFirst.mockResolvedValue(null)
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "Pommier", espece: "Pommier", datePlantation: new Date("2026-01-15T00:00:00Z"), dateSuppression: null })
    mocks.arbreUpdate.mockResolvedValue({ id: 42, nom: "Pommier" })
    mocks.recolteFindMany.mockResolvedValue([])
    mocks.boisFindMany.mockResolvedValue([])
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.txObservationFindMany.mockResolvedValue([])
    mocks.txOperationFindMany.mockResolvedValue([])
    mocks.txArbreDelete.mockResolvedValue({ id: 42 })
  })
  afterAll(sansTrace)

  // CAISSE : les récoltes d'avant le suivi de l'identité gardent ce que la fiche disait.
  it("variété corrigée : les anciennes récoltes de l'arbre sont figées sur l'ancienne fiche", async () => {
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "Pommier", espece: "Pommier", variete: "Golden", datePlantation: null, dateSuppression: null })
    mocks.arbreUpdate.mockResolvedValue({ id: 42, nom: "Pommier", espece: "Pommier", variete: "Gala" })
    expect((await PUT(request({ variete: "Gala" }) as never, params)).status).toBe(200)
    expect(mocks.recolteUpdateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", arbreId: 42, especeSnapshot: null, varieteSnapshot: null },
      data: { especeSnapshot: "Pommier", varieteSnapshot: "Golden" },
    })
  })

  it("sans changement d'espèce ni de variété, aucune récolte n'est touchée", async () => {
    mocks.arbreUpdate.mockResolvedValue({ id: 42, nom: "Pommier du haut", espece: "Pommier" })
    expect((await PUT(request({ nom: "Pommier du haut" }) as never, params)).status).toBe(200)
    expect(mocks.recolteUpdateMany).not.toHaveBeenCalled()
  })

  it("refuse la plantation repoussée après une production de bois (PLANT)", async () => {
    mocks.txBoisFindFirst.mockResolvedValue({ date: new Date("2026-03-01T00:00:00Z"), arbre: { id: 42, nom: "Pommier" }, lotArbres: null })
    const res = await PUT(request({ datePlantation: "2026-06-01" }) as never, params)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ champ: "datePlantation", error: expect.stringContaining("production de bois du 01/03/2026") })
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("refuse la plantation repoussée après une greffe faite sur l’arbre en place (PLANT)", async () => {
    mocks.txGreffeFindFirst.mockResolvedValue({ date: new Date("2026-03-01T00:00:00Z"), arbre: { nom: "Pommier" } })
    const res = await PUT(request({ datePlantation: "2026-06-01" }) as never, params)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ champ: "datePlantation", error: expect.stringContaining("greffe du 01/03/2026") })
  })

  it("laisse repousser la plantation jusqu’au jour de la greffe", async () => {
    mocks.txGreffeFindFirst.mockResolvedValue({ date: new Date("2026-03-01T00:00:00Z"), arbre: { nom: "Pommier" } })
    expect((await PUT(request({ datePlantation: "2026-03-01" }) as never, params)).status).toBe(200)
  })

  it("refuse un retrait daté avant une récolte déjà enregistrée (MORT)", async () => {
    mocks.recolteFindFirst.mockResolvedValue({ date: new Date("2026-09-10T00:00:00Z"), arbre: { nom: "Pommier" } })
    const res = await PUT(request({ dateSuppression: "2026-08-01" }) as never, params)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ champ: "dateSuppression", error: expect.stringContaining("10/09/2026") })
    expect(mocks.arbreUpdate).not.toHaveBeenCalled()
  })

  it("accepte le retrait au jour de la dernière récolte, et une fiche déjà incohérente reste corrigeable", async () => {
    mocks.recolteFindFirst.mockResolvedValue({ date: new Date("2026-09-10T00:00:00Z"), arbre: { nom: "Pommier" } })
    expect((await PUT(request({ dateSuppression: "2026-09-10" }) as never, params)).status).toBe(200)
    mocks.arbreFindUnique.mockResolvedValue({ id: 42, userId: "user-1", nom: "Pommier", espece: "Pommier", datePlantation: null, dateSuppression: new Date("2026-08-01T00:00:00Z") })
    expect((await PUT(request({ dateSuppression: "2026-08-01", nom: "Pommier du haut" }) as never, params)).status).toBe(200)
  })

  it("refuse de supprimer la fiche d’un arbre qui porte des greffes (SUIVI)", async () => {
    mocks.txGreffeCount.mockResolvedValue(1)
    const res = await DELETE(new Request("http://localhost/api/arbres/42", { method: "DELETE" }) as never, params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain("porte des greffes")
    expect(mocks.txArbreDelete).not.toHaveBeenCalled()
  })
})
