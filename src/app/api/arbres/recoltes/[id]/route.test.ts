vi.mock("@/lib/stocks/verrou-commercial", () => ({ verrouillerStockCommercial: vi.fn(async () => undefined) }))
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * QA cmv2ebsdk (2026-10-10) : en modification d'une récolte de fruits, le
 * nouvel arbre choisi était ignoré (lot et notes enregistrés, arbre inchangé) :
 * la route PUT ne lisait pas `arbreId`. Impossible de corriger un rattachement.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  recolteFindUnique: vi.fn(),
  recolteUpdate: vi.fn(),
  recolteCount: vi.fn(),
  arbreFindFirst: vi.fn(),
  parcelleFindFirst: vi.fn(),
  parcelleFindUnique: vi.fn(),
  varieteFindMany: vi.fn(),
  mouvementsLot: [] as Array<{ type: string; quantite: number; date: Date }>,
  fabrications: [] as Array<Record<string, unknown>>,
  marche: new Map<string, number>(),
}))

// Kilos emportés au marché : le module public de la caisse ne réserve jamais rien.
vi.mock("@/lib/caisse/reservations", async (original) => ({ ...(await original<Record<string, unknown>>()), quantitesCaisse: vi.fn(async () => mocks.marche) }))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: async (fn: (tx: unknown) => unknown) => { const { default: db } = await import("@/lib/prisma"); return fn(db) },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(async () => [{ dernier_numero: 1 }]),
    recolteArbre: {
      findUnique: mocks.recolteFindUnique,
      update: mocks.recolteUpdate,
      count: mocks.recolteCount,
    },
    arbre: { findFirst: mocks.arbreFindFirst },
    parcelleGeo: { findFirst: mocks.parcelleFindFirst, findUnique: mocks.parcelleFindUnique },
    variete: { findMany: mocks.varieteFindMany },
    lotTransforme: { findMany: async () => [] },
    mouvementLotArbres: { findMany: vi.fn(async () => mocks.mouvementsLot) },
    mouvementStockCommercial: { findMany: vi.fn(async () => mocks.fabrications) },
    zoneVerger: { findFirst: vi.fn(async () => null) },
    // Aucun document à livrer ne porte ces lots (`lot-corrige.postgres.integration.test.ts` rejoue le refus).
    documentCommercial: { findFirst: vi.fn(async () => null) },
    facture: { findFirst: vi.fn(async () => null) },
  },
}))
vi.mock("@/lib/auto-compta", () => ({ createVenteFromRecolteArbre: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock("@/lib/facture-utils", () => ({ creerFacture: vi.fn(), annulerFactureLiee: vi.fn() }))

vi.mock("@/lib/verger/dar", () => ({ avertissementsDarFruit: vi.fn(async () => []) }))
import { PUT } from "./route"

const RECOLTE = {
  id: 132,
  userId: "u1",
  arbreId: 10,
  // Midi UTC : le lot lit la date en heure locale, minuit UTC tomberait la
  // veille à l'ouest de Greenwich.
  date: new Date("2026-10-10T12:00:00.000Z"),
  parcelleId: "parc-1",
  numLot: "20261010-Verger-Prunier-01",
  arbre: { espece: "Prunier" },
}

const modifier = (body: Record<string, unknown>) =>
  PUT(
    new Request("http://localhost/api/arbres/recoltes/132", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: "132" }) }
  )

describe("PUT /api/arbres/recoltes/[id] — changement d'arbre", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.recolteFindUnique.mockResolvedValue(RECOLTE)
    mocks.recolteUpdate.mockImplementation(async ({ data }) => ({ ...RECOLTE, ...Object.fromEntries(Object.entries(data).filter(([,v]) => v !== undefined)) }))
    mocks.recolteCount.mockResolvedValue(0)
    mocks.parcelleFindUnique.mockResolvedValue({ nom: "Verger" })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
  })

  it("enregistre le nouvel arbre, vérifié dans le compte", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 20, espece: "Prunier" })

    const res = await modifier({ arbreId: 20, numLot: "TEST-LOT", notes: "Récolte de test" })

    expect(res.status).toBe(200)
    expect(mocks.arbreFindFirst).toHaveBeenCalledWith({
      where: { id: 20, userId: "u1" },
      select: expect.objectContaining({ espece: true, datePlantation: true }),
    })
    const data = mocks.recolteUpdate.mock.calls[0][0].data
    expect(data.arbreId).toBe(20)
    expect(data.numLot).toBe("TEST-LOT")
    expect(data.notes).toBe("Récolte de test")
  })

  it("refuse un arbre d'un autre compte sans rien écrire", async () => {
    mocks.arbreFindFirst.mockResolvedValue(null)

    const res = await modifier({ arbreId: 99 })

    expect(res.status).toBe(404)
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  it("refuse un identifiant d'arbre illisible", async () => {
    const res = await modifier({ arbreId: "abc" })
    expect(res.status).toBe(400)
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  it("ne relit pas l'arbre quand il est inchangé", async () => {
    const res = await modifier({ arbreId: 10, notes: "x" })

    expect(res.status).toBe(200)
    expect(mocks.arbreFindFirst).not.toHaveBeenCalled()
    expect(mocks.recolteUpdate.mock.calls[0][0].data.arbreId).toBeUndefined()
  })

  it("régénère un lot automatique quand l'espèce change avec l'arbre", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 30, espece: "Pommier" })

    // Lot d'avant le suivi de l'origine des numéros : la personne a répondu « renuméroter ».
    await modifier({ arbreId: 30, numeroLotAncien: "renumeroter" })

    const data = mocks.recolteUpdate.mock.calls[0][0].data
    expect(data.arbreId).toBe(30)
    expect(data.numLot).toBe("20261010-Verger-Pommier-01")
  })

  // Revue : le formulaire renvoie le lot affiché ; ce lot inchangé ne doit pas
  // bloquer la régénération (sinon arbre Pommier et lot « Prunier »).
  it("régénère le lot automatique quand l'écran renvoie le lot affiché, inchangé", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 30, espece: "Pommier" })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })

    await modifier({ arbreId: 30, numLot: RECOLTE.numLot, notes: null, parcelleId: "parc-1", numeroLotAncien: "renumeroter" })

    expect(mocks.recolteUpdate.mock.calls[0][0].data.numLot).toBe("20261010-Verger-Pommier-01")
  })

  it("garde un nouveau lot saisi dans le formulaire", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 30, espece: "Pommier" })

    await modifier({ arbreId: 30, numLot: "  ETIQUETTE-42 " })

    expect(mocks.recolteUpdate.mock.calls[0][0].data.numLot).toBe("ETIQUETTE-42")
  })

  it("garde un lot saisi à la main sous la forme d'un lot automatique quand la date change (D354)", async () => {
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, numLot: "20261010-QALOT-Prunier-77" })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })

    await modifier({ arbreId: 10, numLot: "20261010-QALOT-Prunier-77", date: "2026-10-11T12:00:00.000Z" })

    expect(mocks.recolteUpdate.mock.calls[0][0].data.numLot).toBeUndefined()
  })

  it("régénère toujours le lot automatique de la récolte quand la date change (D354)", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })

    await modifier({ arbreId: 10, numLot: RECOLTE.numLot, date: "2026-10-11T12:00:00.000Z", numeroLotAncien: "renumeroter" })

    expect(mocks.recolteUpdate.mock.calls[0][0].data.numLot).toBe("20261011-Verger-Prunier-01")
  })

  it("ne touche jamais un lot saisi à la main", async () => {
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, numLot: "LOT-MANUEL-1010" })
    mocks.arbreFindFirst.mockResolvedValue({ id: 30, espece: "Pommier" })

    // Corps réel de l'écran : il renvoie le lot affiché.
    await modifier({ arbreId: 30, numLot: "LOT-MANUEL-1010" })

    expect(mocks.recolteUpdate.mock.calls[0][0].data.numLot).toBeUndefined()
  })
})

/**
 * QA cmvkoxe5o (2026-10-23) — la modification ne contrôlait pas la saison :
 * une récolte de Mirabelle de Nancy (S33-S34) déplacée au 10 juillet passait
 * sans un mot, alors que la création l'aurait signalée.
 */
describe("PUT /api/arbres/recoltes/[id] — saison de la variété", () => {
  const ARBRE_MIRABELLE = { id: 10, nom: "Prunier 3", type: "fruitier", espece: "Prunier", especeId: "Prunier", variete: "Mirabelle de Nancy" }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, numLot: "LOT-MANUEL" })
    mocks.recolteUpdate.mockImplementation(async ({ data }) => ({
      ...RECOLTE,
      numLot: "LOT-MANUEL",
      date: data.date ?? RECOLTE.date,
      arbre: ARBRE_MIRABELLE,
    }))
    mocks.varieteFindMany.mockResolvedValue([
      { id: "Mirabelle de Nancy", nom: "Mirabelle de Nancy", nomNormalise: "mirabelle de nancy", especeId: "Prunier", userId: null, semaineRecolte: 33, dureeRecolte: 2 },
    ])
  })

  // Corps réel de l'écran en modification (ProductionsTab) : tout le
  // formulaire, date comprise, parcelle d'origine comprise.
  const corpsEcran = (over: Record<string, unknown> = {}) => ({
    arbreId: 10, date: "2026-10-10", quantite: 12.5, qualite: null, prixKg: null, datePeremption: null,
    notes: null, statutBioSnapshot: null, numLot: "LOT-MANUEL", categorieCommerciale: null,
    destinationCommerce: null, conditionnement: null, parcelleId: "parc-1", ...over,
  })

  it("renvoie l'alerte quand la date modifiée sort de la période de la variété", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
    const res = await modifier(corpsEcran({ date: "2026-07-10" }))
    expect(res.status).toBe(200)
    const payload = await res.json()
    expect(payload.warnings).toHaveLength(1)
    expect(payload.warnings[0]).toContain("Mirabelle de Nancy")
    expect(mocks.varieteFindMany).toHaveBeenCalledTimes(1)
  })

  it("se tait quand la date revient dans la période de la variété", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
    const res = await modifier(corpsEcran({ date: "2026-08-14" }))
    expect((await res.json()).warnings).toBeUndefined()
  })

  it("ne relance pas le contrôle quand seul le prix change (date renvoyée inchangée)", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
    // RECOLTE.date = 2026-10-10 à midi UTC : l'écran renvoie le jour affiché.
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, numLot: "LOT-MANUEL", date: new Date("2026-10-10") })
    const res = await modifier(corpsEcran({ prixKg: 3.2 }))
    expect(res.status).toBe(200)
    expect((await res.json()).warnings).toBeUndefined()
    expect(mocks.varieteFindMany).not.toHaveBeenCalled()
  })

  it("retire des notes la mention figée par l'ancienne création", async () => {
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
    await modifier(corpsEcran({ date: "2026-08-14", notes: "⚠️ Hors saison : Prunier Mirabelle de Nancy se récolte normalement semaines 33-35 (saisie semaine 28).\nCueillie à l'échelle" }))
    expect(mocks.recolteUpdate.mock.calls[0][0].data.notes).toBe("Cueillie à l'échelle")
  })
})

// Même règle qu'au maraîchage : la péremption ne précède jamais la récolte.
describe("PUT /api/arbres/recoltes/[id] — la péremption ne précède pas la récolte", () => {
  const PERISSABLE = { ...RECOLTE, datePeremption: new Date("2026-10-12T00:00:00.000Z") }
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.recolteFindUnique.mockResolvedValue(PERISSABLE)
    mocks.recolteUpdate.mockImplementation(async ({ data }) => ({ ...PERISSABLE, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) }))
    mocks.recolteCount.mockResolvedValue(0)
    mocks.parcelleFindUnique.mockResolvedValue({ nom: "Verger" })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
  })

  it("refuse de redater la récolte après la péremption du lot, avant toute écriture", async () => {
    const res = await modifier({ date: "2026-10-13", quantite: 5 })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ champ: "date", error: expect.stringContaining("La péremption (12/10/2026) précède la récolte (13/10/2026)") })
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    // Aucun numéro de lot consommé par un refus.
    const { default: db } = await import("@/lib/prisma")
    expect(db.$queryRaw).not.toHaveBeenCalled()
  })

  it("accepte la récolte redatée au jour de la péremption", async () => {
    expect((await modifier({ date: "2026-10-12", quantite: 5, numeroLotAncien: "garder" })).status).toBe(200)
  })

  it("refuse une péremption ramenée avant la récolte", async () => {
    const res = await modifier({ datePeremption: "2026-10-09", quantite: 5 })
    expect(res.status).toBe(400)
    expect((await res.json()).champ).toBe("datePeremption")
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  it("laisse corriger la quantité d'un ancien lot déjà incohérent", async () => {
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, datePeremption: new Date("2026-10-05T00:00:00.000Z") })
    expect((await modifier({ date: "2026-10-10", datePeremption: "2026-10-05", quantite: 7 })).status).toBe(200)
  })
})

describe("PUT /api/arbres/recoltes/[id] — chronologie (FB-EFZIYD, FB-LSBHGO)", () => {
  const plantation = new Date("2026-09-01T00:00:00Z")
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, arbre: { espece: "Prunier", datePlantation: plantation } })
    mocks.recolteUpdate.mockResolvedValue(RECOLTE)
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger" })
  })

  it("refuse une nouvelle date future ou antérieure à la plantation", async () => {
    for (const date of ["2099-10-11", "2026-08-31"]) {
      const res = await modifier({ date })
      expect(res.status).toBe(400)
      expect((await res.json()).champ).toBe("date")
    }
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  it("refuse le rattachement à un arbre planté après la récolte", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ id: 20, espece: "Prunier", datePlantation: new Date("2026-11-02T00:00:00Z") })
    expect((await modifier({ arbreId: 20 })).status).toBe(400)
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  it("laisse corriger un ancien lot mal daté, puis sa date", async () => {
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, date: new Date("2099-10-11T00:00:00Z"), arbre: { espece: "Prunier", datePlantation: plantation } })
    expect((await modifier({ date: "2099-10-11", notes: "Correction" })).status).toBe(200)
    expect((await modifier({ date: "2026-10-11" })).status).toBe(200)
  })
})

/**
 * Revue du verger du 2026-12-31 : corrections d'une récolte de fruits.
 */
describe("PUT /api/arbres/recoltes/[id] — revue du 2026-12-31", () => {
  const ARBRE = { espece: "Prunier", especeId: null, variete: "Reine-Claude", datePlantation: null, dateSuppression: null, parcelleGeoId: "parc-1", zoneId: null }
  const LOT = { ...RECOLTE, arbreId: null, arbre: null, lotArbresId: 5, effectifConcerne: 12, lotArbres: { nom: "Rang nord", closLe: null, espece: "Prunier", datePlantation: null, effectif: 15 } }
  const ecrit = () => mocks.recolteUpdate.mock.calls[0][0].data

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.mouvementsLot = []
    mocks.fabrications = []
    mocks.marche = new Map()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, quantite: 10, stockDisponibleCommercial: null, numLotAuto: true, operationArbreId: null, statutBioSnapshot: null, effectifConcerne: null, lotArbresId: null })
    mocks.recolteUpdate.mockImplementation(async ({ data }) => ({ ...RECOLTE, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) }))
    mocks.recolteCount.mockResolvedValue(0)
    mocks.arbreFindFirst.mockResolvedValue(ARBRE)
    mocks.parcelleFindUnique.mockResolvedValue({ nom: "Verger" })
    mocks.parcelleFindFirst.mockResolvedValue({ id: "parc-1", nom: "Verger", statutBio: "AB", dateDebutConversion: null })
    mocks.varieteFindMany.mockResolvedValue([])
  })
  const existant = (over: Record<string, unknown>) => mocks.recolteFindUnique.mockResolvedValue({ ...RECOLTE, quantite: 10, stockDisponibleCommercial: null, numLotAuto: true, operationArbreId: null, statutBioSnapshot: null, effectifConcerne: null, lotArbresId: null, ...over })

  describe("numéro de lot saisi à la main (RÉF)", () => {
    it("ne renumérote pas un numéro noté « saisi », même sous la forme d’un numéro généré", async () => {
      existant({ numLotAuto: false })
      await modifier({ date: "2026-10-11T12:00:00.000Z" })
      expect(ecrit().numLot).toBeUndefined()
      expect(ecrit().numLotAuto).toBeUndefined()
    })

    it("renumérote un numéro noté « généré », et le garde noté ainsi", async () => {
      existant({ numLotAuto: true })
      await modifier({ date: "2026-10-11T12:00:00.000Z" })
      expect(ecrit()).toMatchObject({ numLot: "20261011-Verger-Prunier-01", numLotAuto: true })
    })

    it("un numéro généré déjà à jour ne change pas pour une heure différente du même jour", async () => {
      existant({ numLotAuto: true })
      expect((await modifier({ date: "2026-10-10", quantite: 7 })).status).toBe(200)
      expect(ecrit().numLot).toBeUndefined()
    })

    it("note « saisi » le numéro tapé dans le formulaire", async () => {
      existant({ numLotAuto: true })
      await modifier({ numLot: "ETIQUETTE-42" })
      expect(ecrit()).toMatchObject({ numLot: "ETIQUETTE-42", numLotAuto: false })
    })

    // Lot d'avant ce suivi (origine inconnue), au numéro de la forme et du préfixe d'un numéro généré.
    it("ancien lot : rien ne s'écrit sans réponse, et la question nomme le numéro", async () => {
      existant({ numLotAuto: null })
      const res = await modifier({ date: "2026-10-11T12:00:00.000Z" })
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ code: "NUMERO_LOT_A_CONFIRMER", champ: "numLot", numLot: RECOLTE.numLot, attendu: { numeroLotAncien: ["renumeroter", "garder"] } })
      expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    })

    it("ancien lot : « garder » laisse le numéro et le note saisi, « renuméroter » le note généré", async () => {
      existant({ numLotAuto: null })
      expect((await modifier({ date: "2026-10-11T12:00:00.000Z", numeroLotAncien: "garder" })).status).toBe(200)
      expect(ecrit().numLot).toBeUndefined()
      expect(ecrit().numLotAuto).toBe(false)
      mocks.recolteUpdate.mockClear()
      expect((await modifier({ date: "2026-10-11T12:00:00.000Z", numeroLotAncien: "renumeroter" })).status).toBe(200)
      expect(ecrit()).toMatchObject({ numLot: "20261011-Verger-Prunier-01", numLotAuto: true })
    })

    it("ancien lot : une correction qui ne touche ni la date, ni la parcelle, ni l'arbre ne demande rien", async () => {
      existant({ numLotAuto: null })
      expect((await modifier({ notes: "Calibre moyen" })).status).toBe(200)
    })

    it("ancien lot : la fiche renvoie son jour à une autre heure, le numéro reste et rien n'est demandé", async () => {
      existant({ numLotAuto: null })
      // Même jour civil que le lot, autre instant : le préfixe du numéro ne changerait pas.
      const res = await modifier({ date: "2026-10-10", quantite: 7 })
      expect(res.status).toBe(200)
      expect(ecrit().numLot).toBeUndefined()
      expect(ecrit().numLotAuto).toBeUndefined()
    })
  })

  it("refuse un statut bio inconnu avec un message et son champ (SAISIE)", async () => {
    const res = await modifier({ statutBioSnapshot: "Bio maison" })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ champ: "statutBioSnapshot" })
    expect(mocks.recolteUpdate).not.toHaveBeenCalled()
  })

  describe("arbre retiré (MORT)", () => {
    beforeEach(() => existant({ arbre: { espece: "Prunier", datePlantation: null, dateSuppression: new Date("2026-10-15T00:00:00Z") } }))

    it("refuse de redater la récolte après le retrait de l’arbre", async () => {
      const res = await modifier({ date: "2026-10-20" })
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ champ: "date", error: expect.stringContaining("15/10/2026") })
      expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    })

    it("laisse la redater au jour du retrait", async () => {
      expect((await modifier({ date: "2026-10-15" })).status).toBe(200)
    })
  })

  describe("effectif du lot le jour de la récolte (RANG)", () => {
    beforeEach(() => {
      mocks.recolteFindUnique.mockResolvedValue({ ...LOT, quantite: 10, stockDisponibleCommercial: null, numLotAuto: false, operationArbreId: null, statutBioSnapshot: null })
      // Vingt arbres le 10 octobre, cinq perdus le 12 : quinze aujourd'hui.
      mocks.mouvementsLot = [{ type: "perte", quantite: 5, date: new Date("2026-10-12T00:00:00Z") }]
    })

    it("accepte les vingt arbres d’une récolte antérieure à la perte", async () => {
      expect((await modifier({ effectifConcerne: 20 })).status).toBe(200)
      expect(ecrit().effectifConcerne).toBe(20)
    })

    it("refuse vingt arbres pour une récolte redatée après la perte", async () => {
      const res = await modifier({ effectifConcerne: 20, date: "2026-10-20" })
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ champ: "effectifConcerne", error: expect.stringContaining("de 1 à 15") })
      expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    })
  })

  describe("date limite ramenée avant une fabrication (JUS)", () => {
    beforeEach(() => {
      existant({ datePeremption: new Date("2026-10-30T00:00:00Z") })
      mocks.fabrications = [{ date: new Date("2026-10-14T10:00:00Z"), transformation: { produit: "Jus de prune", numLot: "T-2026-01", _count: { mouvements: 0 } } }]
    })

    it("refuse, en nommant le produit fabriqué", async () => {
      const res = await modifier({ datePeremption: "2026-10-12" })
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ champ: "datePeremption", error: expect.stringContaining("Jus de prune (lot T-2026-01) le 14/10/2026") })
      expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    })

    it("oriente vers le blocage du produit quand il est déjà sorti", async () => {
      mocks.fabrications = [{ date: new Date("2026-10-14T10:00:00Z"), transformation: { produit: "Jus de prune", numLot: null, _count: { mouvements: 2 } } }]
      expect((await (await modifier({ datePeremption: "2026-10-12" })).json()).error).toContain("bloquez le lot du produit")
    })

    it("accepte une date limite au jour de la fabrication", async () => {
      expect((await modifier({ datePeremption: "2026-10-14" })).status).toBe(200)
    })
  })

  describe("kilos emportés au marché (MARCHÉ)", () => {
    beforeEach(() => { mocks.marche = new Map([["fruit:132:kg", 6]]) })

    it("refuse de ramener la quantité sous ce qui est au marché, avec un message", async () => {
      const res = await modifier({ quantite: 4 })
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ champ: "quantite", error: expect.stringContaining("6 kg de ce lot sont emportés au marché") })
      expect(mocks.recolteUpdate).not.toHaveBeenCalled()
    })

    it("laisse baisser la quantité tant qu’elle couvre le marché", async () => {
      expect((await modifier({ quantite: 7 })).status).toBe(200)
    })
  })

  describe("espèce et variété de l’étiquette (CAISSE)", () => {
    it("ne les touche pas quand l’arbre ne change pas", async () => {
      await modifier({ notes: "x" })
      expect(ecrit()).not.toHaveProperty("especeSnapshot")
    })

    it("reprend la fiche de l’arbre sur demande explicite", async () => {
      mocks.arbreFindFirst.mockResolvedValue({ ...ARBRE, espece: "Pommier", variete: "Gala" })
      await modifier({ reprendreIdentite: true })
      expect(ecrit()).toMatchObject({ especeSnapshot: "Pommier", varieteSnapshot: "Gala" })
    })

    it("garde dans les notes l’étiquette d’avant la reprise", async () => {
      existant({ especeSnapshot: "Pommier", varieteSnapshot: "Golden", notes: "Calibre moyen" })
      mocks.arbreFindFirst.mockResolvedValue({ ...ARBRE, espece: "Pommier", variete: "Gala" })
      await modifier({ reprendreIdentite: true })
      expect(ecrit()).toMatchObject({ varieteSnapshot: "Gala" })
      expect(ecrit().notes).toMatch(/^Calibre moyen · Étiquette reprise de la fiche le \d{2}\/\d{2}\/\d{4} : elle indiquait « Pommier · Golden »\.$/)
    })

    it("ne trace rien quand la fiche dit déjà ce que porte l’étiquette", async () => {
      existant({ especeSnapshot: "Pommier", varieteSnapshot: "Gala", notes: "Calibre moyen" })
      mocks.arbreFindFirst.mockResolvedValue({ ...ARBRE, espece: "Pommier", variete: "Gala" })
      await modifier({ reprendreIdentite: true })
      expect(ecrit().notes).toBeUndefined()
    })

    it("prend celles du nouvel arbre quand la récolte change d’arbre", async () => {
      mocks.arbreFindFirst.mockResolvedValue({ ...ARBRE, id: 30, espece: "Pommier", variete: "Golden" })
      await modifier({ arbreId: 30 })
      expect(ecrit()).toMatchObject({ arbreId: 30, especeSnapshot: "Pommier", varieteSnapshot: "Golden" })
    })
  })

  describe("récolte rattachée à un autre arbre", () => {
    it("retire le lien avec le travail de récolte de l’ancien arbre et le dit (LIEN)", async () => {
      existant({ operationArbreId: 55 })
      const res = await modifier({ arbreId: 30 })
      expect(ecrit().operationArbreId).toBeNull()
      expect((await res.json()).warnings).toEqual(expect.arrayContaining([expect.stringContaining("le lien est retiré")]))
    })

    it("garde le lien quand l’arbre ne change pas", async () => {
      existant({ operationArbreId: 55 })
      await modifier({ notes: "x" })
      expect(ecrit().operationArbreId).toBeUndefined()
    })

    it("suit la parcelle du nouvel arbre, jusqu’à « aucune parcelle » (AB)", async () => {
      mocks.arbreFindFirst.mockResolvedValue({ ...ARBRE, id: 30, parcelleGeoId: null })
      await modifier({ arbreId: 30 })
      expect(ecrit().parcelleId).toBeNull()
    })
  })

  describe("lot déclassé à la main (STATUT)", () => {
    it("reste conventionnel quand on corrige sa date sur une parcelle AB", async () => {
      existant({ statutBioSnapshot: "Conventionnel" })
      expect((await modifier({ date: "2026-10-11", statutBioSnapshot: "Conventionnel" })).status).toBe(200)
      expect(ecrit().statutBioSnapshot).toBeUndefined()
    })

    it("un lot sans statut prend celui de sa parcelle quand sa date change", async () => {
      await modifier({ date: "2026-10-11" })
      expect(ecrit().statutBioSnapshot).toBe("AB")
    })
  })
})
