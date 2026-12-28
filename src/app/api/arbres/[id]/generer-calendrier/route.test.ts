vi.mock("@/lib/stocks/verrou-commercial", () => ({ verrouillerStockCommercial: vi.fn(async () => undefined) }))
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Revue du 2026-10-25 (après le ticket cmvnopnsu) : la régénération du
 * calendrier d'entretien ignorait le plancher d'une plantation à venir et
 * replanifiait une récolte sur un arbre non productif, deux règles que la
 * création applique. Le test rejoue le bouton de la liste des arbres, qui
 * envoie un corps vide (ArbresTab, handleGenererCalendrier).
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  arbreFindFirst: vi.fn(),
  operationDeleteMany: vi.fn(),
  operationCreateMany: vi.fn(),
  operationFindMany: vi.fn(),
  operationUpdate: vi.fn(),
  exploitation: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: async (fn: (tx: unknown) => unknown) => { const { default: db } = await import("@/lib/prisma"); return fn(db) },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    arbre: { findFirst: mocks.arbreFindFirst },
    operationArbre: { findMany: mocks.operationFindMany, update: mocks.operationUpdate, deleteMany: mocks.operationDeleteMany, createMany: mocks.operationCreateMany },
    exploitation: { findUnique: mocks.exploitation },
  },
}))

import { POST } from "./route"
import { findTreeCareProfile, generateCareOperations } from "@/lib/tree-care-calendar"
import { planCalendrierEntretien } from "@/lib/verger/creation-arbre"

const POMMIER = {
  id: 881,
  userId: "u1",
  nom: "Pommier 1",
  type: "fruitier",
  espece: "Pommier",
  variete: null,
  datePlantation: new Date(2027, 2, 1),
  productif: false,
}

const regenerer = (body: Record<string, unknown> = {}) =>
  POST(
    new Request("http://localhost/api/arbres/881/generer-calendrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: "881" }) }
  )

type Borne = { gte?: Date; lte?: Date; lt?: Date }
type OperationStockee = {
  arbreId: number
  userId: string
  notes: string | null
  fait: boolean
  abandonneeLe: Date | null
  datePrevue: Date
  fenetreDebut?: Date | null
  type?: string
  saisonRecommandee?: string | null
}

/** Applique le `where` du deleteMany (champs utilisés par la route) à une opération. */
function seraitSupprimee(op: OperationStockee, where: Record<string, unknown>): boolean {
  const dansBorne = (d: Date, b: Borne) =>
    (b.gte === undefined || d >= b.gte) && (b.lte === undefined || d <= b.lte) && (b.lt === undefined || d < b.lt)
  return (
    op.arbreId === where.arbreId &&
    op.userId === where.userId &&
    op.notes === where.notes &&
    op.fait === where.fait &&
    op.abandonneeLe === where.abandonneeLe &&
    (where.OR as { datePrevue?: Borne; fenetreDebut?: Borne | null; type?: string; saisonRecommandee?: string }[]).some(c =>
      (!c.type || c.type === op.type) && (!c.saisonRecommandee || c.saisonRecommandee === op.saisonRecommandee) &&
      (!c.datePrevue || dansBorne(op.datePrevue, c.datePrevue)) &&
      (c.fenetreDebut === undefined || (c.fenetreDebut === null ? op.fenetreDebut == null : Boolean(op.fenetreDebut && dansBorne(op.fenetreDebut, c.fenetreDebut))))
    )
  )
}

describe("POST /api/arbres/[id]/generer-calendrier — même règle que la création", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 25, 10, 0, 0))
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
    mocks.operationDeleteMany.mockResolvedValue({ count: 0 })
    mocks.operationCreateMany.mockResolvedValue({ count: 0 })
    mocks.operationFindMany.mockResolvedValue([])
    mocks.exploitation.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("arbre à planter, non productif : rien avant la plantation, aucune récolte", async () => {
    mocks.arbreFindFirst.mockResolvedValue(POMMIER)

    const res = await regenerer()

    expect(res.status).toBe(200)
    const corps = await res.json()
    expect(corps.year).toBe(2027)
    const operations = mocks.operationCreateMany.mock.calls[0][0].data
    expect(operations.length).toBeGreaterThan(0)
    expect(operations.some((op: { type: string }) => op.type === "recolte")).toBe(false)
    for (const op of operations) {
      expect(op.datePrevue.getTime()).toBeGreaterThanOrEqual(POMMIER.datePlantation.getTime())
    }
    // Ne sont remplacées que des opérations automatiques non faites et non
    // abandonnées : de l'année régénérée, ou antérieures à la plantation.
    expect(mocks.operationDeleteMany.mock.calls[0][0].where).toMatchObject({
      arbreId: 881,
      userId: "u1",
      notes: "auto:calendrier",
      fait: false,
      abandonneeLe: null,
      OR: expect.arrayContaining([
        { fenetreDebut: { gte: new Date(2027, 0, 1), lte: new Date(2027, 11, 31, 23, 59, 59, 999) } },
        { datePrevue: { lt: new Date(2027, 2, 1) } },
      ]),
    })
  })

  it("plantation corrigée après coup : les opérations automatiques antérieures disparaissent", async () => {
    // Arbre créé depuis le plan le 25/10/2026 (plantation = aujourd'hui) : son
    // calendrier 2026 est généré. La plantation est ensuite corrigée au
    // 15/02/2027 dans la fiche, puis « Recalculer » est cliqué.
    const profil = findTreeCareProfile("Pommier", "fruitier")!
    const creees = planCalendrierEntretien(profil, { ...POMMIER, datePlantation: new Date(2026, 9, 25) }, "u1")
    expect(creees.annee).toBe(2026)
    expect(creees.operations.length).toBeGreaterThan(0)
    const stockees: OperationStockee[] = [
      ...creees.operations.map((op) => ({ ...op, abandonneeLe: null })),
      // Témoins conservés : une opération faite et une fenêtre abandonnée.
      { arbreId: 881, userId: "u1", notes: "auto:calendrier", fait: true, abandonneeLe: null, datePrevue: new Date(2026, 10, 12) },
      { arbreId: 881, userId: "u1", notes: "auto:calendrier", fait: false, abandonneeLe: new Date(2026, 10, 1), datePrevue: new Date(2026, 10, 12) },
    ]
    const plantationCorrigee = new Date(2027, 1, 15)
    mocks.arbreFindFirst.mockResolvedValue({ ...POMMIER, datePlantation: plantationCorrigee })

    const res = await regenerer()

    expect(res.status).toBe(200)
    expect((await res.json()).year).toBe(2027)
    const where = mocks.operationDeleteMany.mock.calls[0][0].where
    const restantes = stockees.filter((op) => !seraitSupprimee(op, where))
    expect(restantes).toHaveLength(2)
    expect(restantes.every((op) => op.fait || op.abandonneeLe !== null)).toBe(true)
    for (const op of mocks.operationCreateMany.mock.calls[0][0].data) {
      expect(op.datePrevue.getTime()).toBeGreaterThanOrEqual(plantationCorrigee.getTime())
    }
  })

  it("année passée demandée explicitement : générée en entier", async () => {
    mocks.arbreFindFirst.mockResolvedValue({ ...POMMIER, datePlantation: new Date(2020, 2, 1), productif: true })

    const res = await regenerer({ year: 2025 })

    expect(res.status).toBe(200)
    const attendu = generateCareOperations(findTreeCareProfile("Pommier", "fruitier")!, 2025, 881, "u1", null, null)
    expect(mocks.operationCreateMany.mock.calls[0][0].data).toEqual(attendu)
  })

  it("année demandée avant la plantation : aucune opération", async () => {
    mocks.arbreFindFirst.mockResolvedValue(POMMIER)

    const res = await regenerer({ year: 2026 })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ count: 0, year: 2026 })
    expect(mocks.operationCreateMany).not.toHaveBeenCalled()
  })

  it.each([["deux-mille"], [1e21], [99999], [1899], [2032], [2025.5]])(
    "refuse l'année %s en désignant le champ",
    async (year) => {
      mocks.arbreFindFirst.mockResolvedValue(POMMIER)

      const res = await regenerer({ year })

      expect(res.status).toBe(400)
      expect((await res.json()).champ).toBe("year")
      expect(mocks.operationDeleteMany).not.toHaveBeenCalled()
    }
  )

  // Fiches du 2026-12-27 : coût saisi perdu au recalcul, arbre mort qui recevait un calendrier.
  describe("coûts saisis et arbre archivé", () => {
    const ADULTE = { ...POMMIER, datePlantation: new Date(2020, 2, 1), productif: true }
    /** Lignes déjà en base : les soldées se lisent d'abord, puis celles à remplacer. */
    const enBase = (aRemplacer: Record<string, unknown>[], soldees: Record<string, unknown>[] = []) =>
      mocks.operationFindMany.mockImplementation(async ({ where }: { where: { fait?: boolean } }) => where.fait === false ? aRemplacer : soldees)
    const calendrier = () => planCalendrierEntretien(findTreeCareProfile("Pommier", "fruitier")!, ADULTE, "u1", { annee: 2027 }).operations
      .map((op, i) => ({ ...op, id: 100 + i, cout: null as number | null }))

    beforeEach(() => mocks.arbreFindFirst.mockResolvedValue(ADULTE))

    it("reconduit chaque taille sur sa ligne, coût compris, deux fois de suite", async () => {
      const lignes = calendrier()
      const tailles = lignes.filter((op) => op.type === "taille")
      expect(tailles.length).toBeGreaterThan(1)
      tailles[0].cout = 15
      tailles[1].cout = 9
      enBase(lignes)

      for (let tour = 0; tour < 2; tour++) {
        vi.clearAllMocks()
        expect((await regenerer({ year: 2027 })).status).toBe(200)
        expect(mocks.operationCreateMany).not.toHaveBeenCalled()
        const maj = mocks.operationUpdate.mock.calls.map(([a]) => a)
        expect(maj.map((a) => a.where.id).sort()).toEqual(lignes.map((l) => l.id).sort())
        // La ligne garde ce qui y est saisi : le recalcul n'écrit que le calendrier.
        for (const a of maj) expect(a.data).not.toHaveProperty("cout")
        for (const taille of tailles) expect(maj.find((a) => a.where.id === taille.id)?.data.fenetreDebut).toEqual(taille.fenetreDebut)
        expect(mocks.operationDeleteMany.mock.calls[0][0].where.id).toEqual({ notIn: expect.arrayContaining(lignes.map((l) => l.id)) })
      }
    })

    it("nomme les coûts des gestes disparus et ne touche à rien sans accord", async () => {
      enBase([{ id: 7, type: "taille", description: "Taille en palmette — ancien geste", date: new Date(2027, 1, 3), datePrevue: new Date(2027, 1, 3), fenetreDebut: null, dateLimite: null, cout: 15 }])

      const refus = await regenerer({ year: 2027 })
      expect(refus.status).toBe(409)
      expect(await refus.json()).toMatchObject({ devise: "EUR", coutsPerdus: [{ libelle: "Taille en palmette", cout: 15 }] })
      for (const ecriture of [mocks.operationUpdate, mocks.operationDeleteMany, mocks.operationCreateMany]) expect(ecriture).not.toHaveBeenCalled()

      expect((await regenerer({ year: 2027, accepterPerteCouts: true })).status).toBe(200)
      expect(mocks.operationDeleteMany).toHaveBeenCalledTimes(1)
    })

    // Revue du 2026-12-28 : le plancher « aujourd'hui » faisait passer pour des gestes de trop
    // ceux dont la fenêtre venait de se refermer, et le recalcul emportait ce qui y était saisi.
    describe("ce que la personne a décidé, daté ou réécrit reste", () => {
      /** Calendrier 2026 tel que posé en janvier ; on est le 25 octobre. */
      const posees = () => generateCareOperations(findTreeCareProfile("Pommier", "fruitier")!, 2026, 881, "u1", null, null)
        .map((op, i) => ({ ...op, id: 100 + i, cout: null as number | null, dateLimite: op.dateLimite as Date | null, materiel: [] as string[], createdAt: new Date(2026, 0, 2) }))
      const refermee = (op: { dateLimite: Date | null }) => op.dateLimite! < new Date(2026, 9, 25)
      const gardees = () => new Set<number>(mocks.operationDeleteMany.mock.calls[0][0].where.id.notIn)
      const ecrites = (id: number) => mocks.operationUpdate.mock.calls.map(([a]) => a).find((a) => a.where.id === id)?.data

      it("une fenêtre refermée cette année garde sa ligne, planifiée ou à solder, sans la recréer", async () => {
        const lignes = posees()
        const closes = lignes.filter(refermee)
        expect(closes.length).toBeGreaterThan(3)
        const greffe = closes.find((op) => op.type === "greffe") ?? closes.find((op) => op.type === "traitement")!
        greffe.aConfirmer = false
        enBase(lignes)
        const corps = await (await regenerer()).json()
        expect(corps).toMatchObject({ year: 2026 })
        for (const op of closes) {
          expect(gardees().has(op.id), op.description).toBe(true)
          expect(ecrites(op.id), op.description).toBeUndefined()
        }
        expect(mocks.operationCreateMany).not.toHaveBeenCalled()
      })

      it("un travail reporté après sa fenêtre garde le jour choisi et ne revient pas en double", async () => {
        const lignes = posees()
        const taille = lignes.filter((op) => op.type === "taille")[0]
        taille.datePrevue = taille.date = new Date(Date.UTC(2026, 10, 20))
        taille.dateLimite = null
        enBase(lignes)
        expect((await regenerer()).status).toBe(200)
        expect(gardees().has(taille.id)).toBe(true)
        expect(ecrites(taille.id)).toBeUndefined()
        expect(mocks.operationCreateMany).not.toHaveBeenCalled()
      })

      it("une consigne réécrite reste, celle du référentiel suit", async () => {
        const lignes = calendrier().map((op) => ({ ...op, materiel: [] as string[], createdAt: new Date(2026, 0, 2) }))
        const [mienne, sienne] = lignes.filter((op) => op.type === "taille")
        mienne.description = `${mienne.description.split(" — ")[0]} — Garder la branche du nid`
        enBase(lignes)
        expect((await regenerer({ year: 2027 })).status).toBe(200)
        expect(ecrites(mienne.id)).not.toHaveProperty("description")
        expect(ecrites(sienne.id)).toHaveProperty("description", sienne.description)
      })

      it("une date choisie reste, une date calculée suit la variété corrigée", async () => {
        const lignes = calendrier().map((op) => ({ ...op, materiel: [] as string[], createdAt: new Date(2026, 0, 2) }))
        const taille = lignes.find((op) => op.type === "taille")!, recolte = lignes.find((op) => op.type === "recolte")!
        taille.datePrevue = taille.date = new Date(Date.UTC(2027, taille.fenetreDebut.getMonth(), 17))
        enBase(lignes)
        mocks.arbreFindFirst.mockResolvedValue({ ...ADULTE, variete: "Belle de Boskoop" })
        expect((await regenerer({ year: 2027 })).status).toBe(200)
        expect(ecrites(taille.id)).not.toHaveProperty("datePrevue")
        expect(ecrites(recolte.id).datePrevue.getMonth()).toBe(9)
        expect(recolte.datePrevue.getMonth()).toBe(8)
      })

      it("espèce corrigée : ce qui n’a pas été touché s’en va sans question, un travail confié à quelqu’un se nomme", async () => {
        const lignes = generateCareOperations(findTreeCareProfile("Poirier", "fruitier")!, 2027, 881, "u1", null, null)
          .map((op, i) => ({ ...op, id: 100 + i, cout: null, operateurId: null as string | null, materiel: [] as string[], createdAt: new Date(2026, 0, 2) }))
        const fumure = lignes.find((op) => op.type === "fertilisation")!
        enBase(lignes)
        expect((await regenerer({ year: 2027 })).status).toBe(200)
        expect(gardees().has(fumure.id)).toBe(false)

        fumure.operateurId = "ouvrier-1"
        vi.clearAllMocks()
        const refus = await regenerer({ year: 2027 })
        expect(refus.status).toBe(409)
        expect((await refus.json()).coutsPerdus).toMatchObject([{ libelle: "Fumure de fond", cout: null }])
        expect(mocks.operationDeleteMany).not.toHaveBeenCalled()
      })
    })

    it("ne supprime que des lignes automatiques, à faire et non soldées", async () => {
      await regenerer({ year: 2027 })
      expect(mocks.operationDeleteMany.mock.calls[0][0].where).toMatchObject({ notes: "auto:calendrier", fait: false, abandonneeLe: null })
    })

    it("refuse un arbre mort, y compris archivé pendant la demande", async () => {
      mocks.arbreFindFirst.mockResolvedValue({ ...ADULTE, etat: "mort" })
      expect((await regenerer()).status).toBe(409)
      mocks.arbreFindFirst.mockReset().mockResolvedValueOnce(ADULTE).mockResolvedValue({ etat: "mort", dateSuppression: null })
      expect((await regenerer()).status).toBe(409)
      for (const ecriture of [mocks.operationUpdate, mocks.operationDeleteMany, mocks.operationCreateMany]) expect(ecriture).not.toHaveBeenCalled()
    })
  })
})
