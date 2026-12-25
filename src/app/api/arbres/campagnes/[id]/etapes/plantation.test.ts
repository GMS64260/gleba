import { beforeEach, describe, expect, it, vi } from "vitest"

/** FB-BA8KU8 : la dernière étape de plantation reste, et se rétablit si elle manque. */
type Ligne = { id: number; userId: string; campagneId: number; type: string; description: string | null; fait: boolean; dateRealisation: Date | null }
const m = vi.hoisted(() => {
  const etat = {
    etapes: [] as Ligne[],
    campagne: { typeFormation: "verger", statut: "planifiee", datePlantationPrevue: new Date("2026-12-24T00:00:00Z"), datePlantationReelle: null as Date | null },
  }
  const retirer = async ({ where }: { where: { id: number } }) => { etat.etapes = etat.etapes.filter((e) => e.id !== where.id) }
  const db = {
    $queryRaw: vi.fn(async () => []),
    campagnePlantation: { findFirst: vi.fn(async () => etat.campagne) },
    etapeCampagne: {
      findFirst: vi.fn(async ({ where }: { where: { id: number } }) => etat.etapes.find((e) => e.id === where.id) ?? null),
      count: vi.fn(async ({ where }: { where: { type: string; id?: { not: number } } }) =>
        etat.etapes.filter((e) => e.type === where.type && e.id !== where.id?.not).length),
      create: vi.fn(async ({ data }: { data: Omit<Ligne, "id"> }) => { const e = { id: 99, ...data }; etat.etapes.push(e); return e }),
      update: vi.fn(async ({ data }: { data: Partial<Ligne> }) => data),
      delete: vi.fn(retirer),
      deleteMany: vi.fn(retirer),
    },
  }
  return { etat, db }
})
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: vi.fn(async () => ({ error: null, session: { user: { id: "u1" } } })) }))
vi.mock("@/lib/prisma", () => ({ default: { ...m.db, $transaction: async (fn: (t: typeof m.db) => unknown) => fn(m.db) } }))
vi.mock("@/lib/auto-compta", () => ({ createDepenseFromCampagnePlantation: vi.fn() }))
vi.mock("@/lib/kpi/cache", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/comptabilite/verrou-reglements", () => ({ verrouillerReglements: vi.fn() }))

import { DELETE, PUT } from "./[etapeId]/route"

const etape = (id: number, type: string, description: string | null = null): Ligne =>
  ({ id, userId: "u1", campagneId: 17, type, description, fait: false, dateRealisation: null })
const ctx = (etapeId: number) => ({ params: Promise.resolve({ id: "17", etapeId: String(etapeId) }) })
const supprimer = (id: number) => DELETE({} as never, ctx(id))
const modifier = (id: number, body: object) => PUT({ json: async () => body } as never, ctx(id))

describe("étape de plantation indispensable (FB-BA8KU8)", () => {
  beforeEach(() => {
    m.etat.etapes = [etape(1, "preparation_sol", "Plantation des trous"), etape(2, "plantation", "Mise en terre")]
    m.etat.campagne.datePlantationReelle = null
  })

  it("refuse de retirer la dernière, reconnue par son type, et laisse supprimer les autres", async () => {
    const refus = await supprimer(2)
    expect(refus.status).toBe(409)
    expect((await refus.json()).error).toContain("suivi de reprise")
    expect((await modifier(2, { type: "arrosage" })).status).toBe(409)
    expect((await supprimer(1)).status).toBe(200)
    expect(m.etat.etapes.map((e) => e.id)).toEqual([2])
  })

  it("laisse retirer un doublon de plantation", async () => {
    m.etat.etapes.push(etape(3, "plantation"))
    expect((await supprimer(3)).status).toBe(200)
  })

  it("refuse une date réelle illisible ou à venir", async () => {
    expect((await modifier(2, { fait: true, dateRealisation: "2999-01-01" })).status).toBe(400)
    expect((await modifier(2, { fait: true, dateRealisation: "bientôt" })).status).toBe(400)
  })

  it("rétablit une seule fois l'étape manquante, avec la date réelle déjà connue", async () => {
    const { POST } = await import("./route")
    const retablir = () => POST({ json: async () => ({ type: "plantation" }) } as never, { params: Promise.resolve({ id: "17" }) })
    m.etat.etapes = [etape(1, "preparation_sol")]
    const res = await retablir()
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ type: "plantation", ordre: 1, description: "Plantation des arbres fruitiers", fait: false })
    expect((await retablir()).status).toBe(409)
    m.etat.etapes = []
    m.etat.campagne.datePlantationReelle = new Date("2026-11-20T00:00:00Z")
    expect(await (await retablir()).json()).toMatchObject({ fait: true, dateRealisation: "2026-11-20T00:00:00.000Z" })
  })
})
