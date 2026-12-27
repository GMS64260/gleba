import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  exploitationFindUnique: vi.fn(),
  exploitationCreate: vi.fn(),
  exploitationUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  parcelleFindMany: vi.fn(),
  parcelleFindFirst: vi.fn(),
  parcelleCreate: vi.fn(),
  parcelleUpdate: vi.fn(),
  plancheCount: vi.fn(),
  plancheCreate: vi.fn(),
  arbreCount: vi.fn(),
  arbreCreate: vi.fn(),
  especeFindFirst: vi.fn(),
  especeAnimaleFindMany: vi.fn(),
  lotCount: vi.fn(),
  lotCreate: vi.fn(),
  cultureCount: vi.fn(),
  prefFindUnique: vi.fn(),
  createSampleDataForUser: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/user-sample-data", () => ({
  createSampleDataForUser: mocks.createSampleDataForUser,
}))
vi.mock("@/lib/prisma", () => {
  const client = {
    exploitation: {
      findUnique: mocks.exploitationFindUnique,
      create: mocks.exploitationCreate,
      update: mocks.exploitationUpdate,
    },
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    parcelleGeo: {
      findMany: mocks.parcelleFindMany,
      findFirst: mocks.parcelleFindFirst,
      create: mocks.parcelleCreate,
      update: mocks.parcelleUpdate,
    },
    planche: { count: mocks.plancheCount, create: mocks.plancheCreate },
    arbre: { count: mocks.arbreCount, create: mocks.arbreCreate },
    espece: { findFirst: mocks.especeFindFirst },
    especeAnimale: { findMany: mocks.especeAnimaleFindMany },
    lotAnimaux: { count: mocks.lotCount, create: mocks.lotCreate },
    culture: { count: mocks.cultureCount },
    userPreference: { findUnique: mocks.prefFindUnique },
    $executeRaw: async () => 1,
    $transaction: (cb: (tx: unknown) => Promise<unknown>) => cb(client),
  }
  return { default: client }
})

import { parcelleCarreeAutour } from "@/lib/onboarding-config"

import { POST } from "./route"

const request = (body: unknown) =>
  new Request("http://localhost/api/onboarding/configurer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as never

describe("POST /api/onboarding/configurer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.exploitationFindUnique.mockResolvedValue(null)
    mocks.userFindUnique.mockResolvedValue({ name: "Juliana", email: "j@x.fr" })
    mocks.parcelleFindMany.mockResolvedValue([])
    mocks.parcelleFindFirst.mockResolvedValue(null)
    mocks.parcelleCreate.mockResolvedValue({ id: "parc-1", nom: "Mon exploitation" })
    mocks.plancheCount.mockResolvedValue(0)
    mocks.plancheCreate.mockImplementation(async ({ data }: { data: { nom: string } }) => ({ id: "pl-1", nom: data.nom }))
    mocks.arbreCount.mockResolvedValue(0)
    mocks.especeFindFirst.mockResolvedValue(null)
    // Le catalogue connaît par défaut toutes les espèces demandées.
    mocks.especeAnimaleFindMany.mockImplementation(async ({ where }: { where: { AND: [{ id: { in: string[] } }] } }) =>
      where.AND[0].id.in.map((id) => ({ id })))
    mocks.arbreCreate.mockImplementation(async ({ data }: { data: { nom: string } }) => ({ id: 7, nom: data.nom }))
    mocks.lotCount.mockResolvedValue(0)
    mocks.lotCreate.mockImplementation(async ({ data }: { data: { nom: string } }) => ({ id: 3, nom: data.nom }))
    mocks.cultureCount.mockResolvedValue(0)
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(["maraichage", "verger"]) })
  })

  it("crée l'exploitation minimale et la parcelle au centre de la commune", async () => {
    const res = await POST(
      request({
        etape: "exploitation",
        nomExploitation: "Ferme des Trois Chênes",
        commune: { nom: "Périgueux", codePostal: "24000", lat: 45.19, lng: 0.72 },
      }),
    )
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.parcelle.action).toBe("creee")
    expect(mocks.exploitationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          raisonSociale: "Ferme des Trois Chênes",
          codePostal: "24000",
          ville: "Périgueux",
        }),
      }),
    )
    const parcelle = mocks.parcelleCreate.mock.calls[0][0].data
    expect(parcelle.centroidLat).toBeCloseTo(45.19, 5)
    expect(parcelle.commune).toBe("Périgueux")
    expect(parcelle.notes).toContain("centre de Périgueux")
  })

  it("RECALE le décor Paris au lieu de créer une seconde parcelle", async () => {
    // Compte d'avant la refonte : la parcelle d'exemple est à Paris 4ᵉ.
    mocks.parcelleFindMany.mockResolvedValue([
      { id: "paris", nom: "Potager", centroidLat: 48.85675, centroidLng: 2.352 },
    ])
    const res = await POST(
      request({
        etape: "exploitation",
        commune: { nom: "Saint-Denis", codePostal: "97400", lat: -20.88, lng: 55.45 },
      }),
    )
    const j = await res.json()
    expect(j.parcelle.action).toBe("recalee")
    expect(mocks.parcelleCreate).not.toHaveBeenCalled()
    const maj = mocks.parcelleUpdate.mock.calls[0][0].data
    expect(maj.centroidLat).toBeCloseTo(-20.88, 5)
    expect(maj.commune).toBe("Saint-Denis")
  })

  it("ne touche pas aux parcelles réelles existantes ni à une exploitation déjà saisie", async () => {
    mocks.exploitationFindUnique.mockResolvedValue({
      raisonSociale: "EARL existante",
      codePostal: "64000",
      ville: "Pau",
    })
    mocks.parcelleFindMany.mockResolvedValue([
      { id: "reel", nom: "Champ nord", centroidLat: 43.3, centroidLng: -0.37 },
    ])
    const res = await POST(
      request({
        etape: "exploitation",
        nomExploitation: "Autre nom",
        commune: { nom: "Bayonne", codePostal: "64100", lat: 43.49, lng: -1.47 },
      }),
    )
    const j = await res.json()
    expect(j.parcelle.action).toBe("existante")
    expect(mocks.parcelleCreate).not.toHaveBeenCalled()
    expect(mocks.parcelleUpdate).not.toHaveBeenCalled()
    expect(mocks.exploitationUpdate).not.toHaveBeenCalled()
  })

  describe("retour en arrière pour corriger la commune", () => {
    // Ce que l'étape a écrit au premier passage : Saint-Denis (93) choisi à la
    // place de Saint-Denis de La Réunion.
    const auto = parcelleCarreeAutour(48.9362, 2.3574)
    const parcelleAuto = {
      id: "parc-1", nom: "Ferme des Troi Chênes",
      geometry: auto.geometry, centroidLat: auto.centroidLat, centroidLng: auto.centroidLng,
      notes: "Position approximative : centre de Saint-Denis. Affinez le contour depuis la carte.",
    }
    const fiche = {
      raisonSociale: "Ferme des Troi Chênes", codePostal: "93200", ville: "Saint-Denis",
      adresseSiege: "", siret: null, identifiantLegal: null,
    }
    const corps = {
      etape: "exploitation",
      nomExploitation: "Ferme des Trois Chênes",
      commune: { nom: "Saint-Denis", codePostal: "97400", lat: -20.8907, lng: 55.4551 },
      zoneClimat: null,
    }

    it("déplace la parcelle posée par le parcours et corrige le nom et le code postal", async () => {
      mocks.exploitationFindUnique.mockResolvedValue(fiche)
      mocks.parcelleFindMany.mockResolvedValue([parcelleAuto])
      const j = await (await POST(request(corps))).json()
      expect(j.parcelle).toEqual({ id: "parc-1", nom: "Ferme des Trois Chênes", action: "recalee" })
      expect(mocks.parcelleCreate).not.toHaveBeenCalled()
      const maj = mocks.parcelleUpdate.mock.calls[0][0].data
      expect(maj.centroidLat).toBeCloseTo(-20.8907, 5)
      expect(maj.nom).toBe("Ferme des Trois Chênes")
      expect(mocks.exploitationUpdate).toHaveBeenCalledWith({
        where: { userId: "u1" },
        data: { raisonSociale: "Ferme des Trois Chênes", codePostal: "97400", ville: "Saint-Denis" },
      })
    })

    it("laisse en place une parcelle dont le contour a été repris sur la carte", async () => {
      mocks.exploitationFindUnique.mockResolvedValue(fiche)
      const contour = JSON.stringify({ type: "Polygon", coordinates: [[[2.35, 48.93], [2.36, 48.93], [2.36, 48.94], [2.35, 48.93]]] })
      mocks.parcelleFindMany.mockResolvedValue([{ ...parcelleAuto, geometry: contour }])
      const j = await (await POST(request(corps))).json()
      expect(j.parcelle.action).toBe("existante")
      expect(mocks.parcelleUpdate).not.toHaveBeenCalled()
    })

    it("ne réécrit pas une identité de facturation déjà remplie", async () => {
      mocks.exploitationFindUnique.mockResolvedValue({ ...fiche, siret: "73282932000074", adresseSiege: "1 rue du Pré" })
      mocks.parcelleFindMany.mockResolvedValue([parcelleAuto])
      await POST(request(corps))
      expect(mocks.exploitationUpdate).not.toHaveBeenCalled()
    })
  })

  it("crée réellement planche, arbre et lots — ce que l'ancien wizard jetait", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1" })
    const res = await POST(
      request({
        etape: "production",
        planche: { nom: "Planche 1", longueur: 10, largeur: 1.2, typeSol: "Limoneux" },
        arbre: { espece: "Pommier", nom: null },
        cheptel: [
          { especeAnimaleId: "poule_pondeuse", effectif: 12 },
          { especeAnimaleId: "espece_inconnue", effectif: 5 }, // hors catalogue : ignorée
        ],
      }),
    )
    const j = await res.json()
    expect(j.planche.nom).toBe("Planche 1")
    expect(j.arbre.nom).toBe("Pommier")
    expect(j.lots).toEqual([{ id: 3, nom: "Poules pondeuses", effectif: 12 }])
    // Rattachements et prudences
    expect(mocks.plancheCreate.mock.calls[0][0].data.parcelleGeoId).toBe("parc-1")
    expect(mocks.plancheCreate.mock.calls[0][0].data.surface).toBe(12)
    expect(mocks.arbreCreate.mock.calls[0][0].data.productif).toBe(false)
    expect(mocks.lotCreate).toHaveBeenCalledTimes(1)
  })

  it("espèce absente du catalogue de l'installation : refus nommé, rien n'est créé (FB-3XVMZ7)", async () => {
    mocks.especeAnimaleFindMany.mockResolvedValue([{ id: "brebis" }])
    const res = await POST(
      request({
        etape: "production",
        planche: { nom: "Planche 1" },
        arbre: { espece: "Pommier" },
        cheptel: [
          { especeAnimaleId: "poule_pondeuse", effectif: 12 },
          { especeAnimaleId: "brebis", effectif: 4 },
        ],
      }),
    )
    expect(res.status).toBe(409)
    const j = await res.json()
    expect(j.champ).toBe("cheptel")
    expect(j.error).toContain("« Poules pondeuses » : espèce absente du catalogue de cette installation. Décochez cet animal")
    expect(j.error).toContain("Rien n'a été enregistré.")
    expect(j.error).not.toContain("Brebis")
    expect(mocks.plancheCreate).not.toHaveBeenCalled()
    expect(mocks.arbreCreate).not.toHaveBeenCalled()
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it("est idempotente : ne duplique rien au rejeu d'une étape reprise", async () => {
    mocks.plancheCount.mockResolvedValue(1)
    mocks.arbreCount.mockResolvedValue(1)
    mocks.lotCount.mockResolvedValue(1)
    const res = await POST(
      request({
        etape: "production",
        planche: { nom: "Planche 1" },
        arbre: { espece: "Pommier" },
        cheptel: [{ especeAnimaleId: "poule_pondeuse", effectif: 12 }],
      }),
    )
    const j = await res.json()
    expect(j).toEqual({ planche: null, arbre: null, lots: [] })
    expect(mocks.plancheCreate).not.toHaveBeenCalled()
    expect(mocks.arbreCreate).not.toHaveBeenCalled()
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it("ancre le décor d'exemple sur la parcelle de l'utilisateur, borné à ses modules", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1" })
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(["maraichage"]) })
    const res = await POST(request({ etape: "exemple", avecExemple: true }))
    const j = await res.json()
    expect(j.exemple).toBe("cree")
    expect(mocks.createSampleDataForUser).toHaveBeenCalledWith("u1", {
      parcelleGeoId: "parc-1",
      avecMaraichage: true,
      avecVerger: false,
    })
  })

  it("refuse le décor d'exemple sur un compte qui a déjà des cultures", async () => {
    mocks.cultureCount.mockResolvedValue(3)
    mocks.arbreCount.mockResolvedValue(1)
    const res = await POST(request({ etape: "exemple", avecExemple: true }))
    const j = await res.json()
    expect(j.exemple).toBe("sans_objet")
    expect(mocks.createSampleDataForUser).not.toHaveBeenCalled()
  })
})
