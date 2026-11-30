import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/prisma", () => ({ default: {} }))

import { ensureClientForUser } from "./ensure-client"

function base(clients: Array<{ id: number; nom: string; email: string | null }>) {
  const create = vi.fn().mockResolvedValue({ id: 99 })
  const tx = {
    client: {
      findFirst: vi.fn(async ({ where }: { where: { email?: { equals: string } } }) =>
        clients.find((c) => c.email?.toLowerCase() === where.email?.equals.toLowerCase()) ?? null),
      findMany: vi.fn(async () => clients),
      create,
    },
  }
  return { tx: tx as never, create }
}

describe("ensureClientForUser : homonymes (D273)", () => {
  it("ne rattache pas un acheteur à son homonyme qui porte une autre adresse", async () => {
    const { tx, create } = base([{ id: 1, nom: "Camille Martin", email: "camille.un@example.org" }])
    const id = await ensureClientForUser("u1", { nom: "camille martin", email: "Camille.Deux@example.org" }, tx)
    expect(id).toBe(99)
    expect(create.mock.calls[0][0].data).toMatchObject({ nom: "camille martin", email: "camille.deux@example.org" })
  })

  it("reprend l'homonyme sans adresse", async () => {
    const { tx, create } = base([{ id: 1, nom: "Camille Martin", email: null }])
    expect(await ensureClientForUser("u1", { nom: "Camille MARTIN", email: "camille@example.org" }, tx)).toBe(1)
    expect(create).not.toHaveBeenCalled()
  })

  it("retrouve la fiche par son adresse avant tout rapprochement par nom", async () => {
    const { tx } = base([
      { id: 1, nom: "Camille Martin", email: "camille.un@example.org" },
      { id: 2, nom: "Camille Martin", email: "camille.deux@example.org" },
    ])
    expect(await ensureClientForUser("u1", { nom: "Camille Martin", email: "camille.deux@example.org" }, tx)).toBe(2)
  })

  it("sans adresse fournie, garde le rapprochement par nom", async () => {
    const { tx } = base([{ id: 1, nom: "Camille Martin", email: "camille.un@example.org" }])
    expect(await ensureClientForUser("u1", { nom: "Camille Martin" }, tx)).toBe(1)
  })

  it("retrouve une fiche saisie à la main avec des majuscules dans l'adresse", async () => {
    const { tx, create } = base([{ id: 1, nom: "Camille Martin", email: "Camille.Martin@example.org" }])
    expect(await ensureClientForUser("u1", { nom: "Camille Martin", email: "camille.martin@example.org" }, tx)).toBe(1)
    expect(create).not.toHaveBeenCalled()
  })
})
