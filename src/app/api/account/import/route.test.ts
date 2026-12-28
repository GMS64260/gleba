/**
 * POST /api/account/import — jamais sur la ferme de démonstration partagée
 * (2026-10-19) : l'import la remplirait pour tous les visiteurs suivants.
 */

import { gzipSync } from "node:zlib"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  userFindUnique: vi.fn(),
  importAccount: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({ default: { user: { findUnique: mocks.userFindUnique } } }))
vi.mock("@/lib/account-transfer", () => {
  class ErreurCompteDejaRempli extends Error {
    constructor(public readonly existants: Record<string, number>) { super("rempli") }
  }
  return { ErreurCompteDejaRempli, importAccount: mocks.importAccount, isValidExportPayload: () => true }
})

import { POST } from "./route"
import { ErreurCompteDejaRempli } from "@/lib/account-transfer"

// Corps de l'écran Paramètres : multipart, champ « file ».
function requete() {
  const formData = new FormData()
  formData.append("file", new File([JSON.stringify({ version: 1 })], "sauvegarde.json", { type: "application/json" }))
  return new NextRequest("http://localhost/api/account/import", { method: "POST", body: formData })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({
    error: null,
    session: { user: { id: "u1", role: "USER", estProprietaireExploitation: true } },
  })
  mocks.importAccount.mockResolvedValue({ total: 3, imported: {}, skipped: {}, warnings: [] })
})

describe("POST /api/account/import", () => {
  it("refuse en 403 sur le compte de démonstration, sans rien importer", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "demo@gleba.fr" })

    const res = await POST(requete())

    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("COMPTE_DEMO")
    expect(mocks.importAccount).not.toHaveBeenCalled()
  })

  it("importe comme avant sur un compte réel", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "maraicher@example.com" })

    const res = await POST(requete())

    expect(res.status).toBe(200)
    expect(mocks.importAccount).toHaveBeenCalledWith("u1", expect.anything(), { dryRun: false, isAdmin: false })
  })

  // QA cmy7qsol4 (2026-12-28) : au-delà de 10 Mo, le corps arrivait coupé et l'écran
  // conseillait de vérifier que le compte est vierge.
  it("lit la sauvegarde compressée par l'écran", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "maraicher@example.com" })
    const formData = new FormData()
    formData.append("file", new File([gzipSync('{"format":"2.0","data":{"Planche":[]}}')], "sauvegarde.json.gz", { type: "application/gzip" }))
    const res = await POST(new NextRequest("http://localhost/api/account/import", { method: "POST", body: formData }))
    expect(res.status).toBe(200)
    expect(mocks.importAccount).toHaveBeenCalledWith("u1", { format: "2.0", data: { Planche: [] } }, { dryRun: false, isAdmin: false })
  })

  it("dit la taille d'un envoi qui arriverait coupé, sans rien importer", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "maraicher@example.com" })
    const res = await POST(new NextRequest("http://localhost/api/account/import", { method: "POST", headers: { "content-length": String(21 * 1024 * 1024) }, body: "x" }))
    expect(res.status).toBe(413)
    expect((await res.json()).error).toContain("Taille : 21 Mo (max 10 Mo par envoi)")
    expect(mocks.importAccount).not.toHaveBeenCalled()
  })

  it("répond 409 sur un compte déjà rempli, sans promettre un import", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "maraicher@example.com" })
    mocks.importAccount.mockRejectedValueOnce(new ErreurCompteDejaRempli({ planche: 12 }))

    const res = await POST(requete())

    expect(res.status).toBe(409)
    const corps = await res.json()
    expect(corps.code).toBe("COMPTE_DEJA_REMPLI")
    expect(corps.existants).toEqual({ planche: 12 })
  })
})
