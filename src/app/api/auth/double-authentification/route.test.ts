/** Double authentification depuis Paramètres : qui peut agir, et avec quelles preuves. */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  verifyPassword: vi.fn(),
  userFindUnique: vi.fn(),
  reemettreSession: vi.fn(),
  preparer: vi.fn(),
  activer: vi.fn(),
  controler: vi.fn(),
  renouveler: vi.fn(),
  retirer: vi.fn(),
  etat: vi.fn(),
}))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi, verifyPassword: mocks.verifyPassword }))
vi.mock("@/lib/prisma", () => ({ default: { user: { findUnique: mocks.userFindUnique } } }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => null, getClientIP: () => "127.0.0.1" }))
vi.mock("@/lib/session-reemission", () => ({ reemettreSession: mocks.reemettreSession }))
vi.mock("@/lib/double-auth/serveur", () => ({
  preparerDoubleAuth: mocks.preparer,
  activerDoubleAuth: mocks.activer,
  controlerSecondFacteur: mocks.controler,
  renouvelerCodesSecours: mocks.renouveler,
  retirerDoubleAuth: mocks.retirer,
  etatDoubleAuth: mocks.etat,
}))

import { GET, POST } from "./route"

const poster = (corps: unknown) =>
  POST(
    new NextRequest("http://localhost/api/auth/double-authentification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    }),
  )

beforeEach(() => {
  vi.resetAllMocks()
  // Un membre invité : `id` est l'exploitation visitée, `acteurId` la personne.
  mocks.requireAuthApi.mockResolvedValue({
    error: null,
    session: { user: { id: "ferme", acteurId: "personne", email: "x@example.com", role: "USER" } },
  })
  mocks.userFindUnique.mockResolvedValue({ email: "x@example.com", password: "hash", _count: { accounts: 0 } })
  mocks.verifyPassword.mockResolvedValue(true)
  mocks.controler.mockResolvedValue("ok")
  mocks.reemettreSession.mockResolvedValue(true)
})

describe("GET /api/auth/double-authentification", () => {
  it("rend l'état de la personne connectée, pas du propriétaire de la ferme", async () => {
    mocks.etat.mockResolvedValue({ active: false })
    const reponse = await GET()
    expect(await reponse.json()).toEqual({ active: false, motDePasse: true, google: false })
    expect(mocks.etat).toHaveBeenCalledWith("personne")
    expect(reponse.headers.get("cache-control")).toBe("no-store")
  })
})

describe("POST /api/auth/double-authentification", () => {
  it("exige une session et une action connue", async () => {
    expect((await poster({ action: "tout" })).status).toBe(400)
    expect((await poster(null)).status).toBe(400)
    mocks.requireAuthApi.mockResolvedValue({ error: NextResponse.json({}, { status: 401 }), session: null })
    expect((await poster({ action: "preparer", motDePasse: "x" })).status).toBe(401)
  })

  it("refuse le compte de démonstration", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "demo@gleba.fr", password: "hash" })
    expect((await poster({ action: "preparer", motDePasse: "x" })).status).toBe(403)
    expect(mocks.preparer).not.toHaveBeenCalled()
  })

  it("prépare après le mot de passe, et rend la clé, son QR code et les codes de secours", async () => {
    expect(await (await poster({ action: "preparer" })).json()).toMatchObject({ champ: "motDePasse" })
    mocks.verifyPassword.mockResolvedValue(false)
    expect((await poster({ action: "preparer", motDePasse: "faux" })).status).toBe(400)
    expect(mocks.preparer).not.toHaveBeenCalled()

    mocks.verifyPassword.mockResolvedValue(true)
    mocks.preparer.mockResolvedValue({ cle: "GEZDGNBV", codesSecours: ["A"] })
    const reponse = await poster({ action: "preparer", motDePasse: "bon" })
    expect(await reponse.json()).toMatchObject({
      cle: "GEZDGNBV",
      codesSecours: ["A"],
      qr: expect.stringMatching(/^data:image\/png;base64,/),
      adresse: expect.stringContaining("secret=GEZDGNBV"),
    })
    expect(reponse.headers.get("cache-control")).toBe("no-store")
    mocks.preparer.mockResolvedValue(null)
    expect((await poster({ action: "preparer", motDePasse: "bon" })).status).toBe(409)
  })

  it("renvoie vers Google un compte sans mot de passe", async () => {
    mocks.userFindUnique.mockResolvedValue({ email: "x@example.com", password: null })
    const reponse = await poster({ action: "preparer", motDePasse: "x" })
    expect(reponse.status).toBe(400)
    expect((await reponse.json()).error).toContain("Google")
  })

  it("active et garde cette session, ou dit qu'elle n'a pas pu être réémise", async () => {
    mocks.activer.mockResolvedValue({ ok: true, sessionVersion: 3 })
    expect(await (await poster({ action: "activer", code: "123456" })).json()).toEqual({ active: true, reconnexion: false })
    expect(mocks.reemettreSession.mock.calls[0][2]).toEqual({ acteurId: "personne", sessionVersion: 3 })
    mocks.reemettreSession.mockResolvedValue(false)
    expect(await (await poster({ action: "activer", code: "123456" })).json()).toEqual({ active: true, reconnexion: true })
  })

  it.each([
    ["code_incorrect", 400],
    ["expiree", 409],
    ["deja_active", 409],
    ["trop_essais", 429],
  ])("dit pourquoi l'activation échoue (%s)", async (motif, statut) => {
    mocks.activer.mockResolvedValue({ ok: false, motif })
    const reponse = await poster({ action: "activer", code: "1" })
    expect(reponse.status).toBe(statut)
    expect((await reponse.json()).error).toBeTruthy()
  })

  it("ne retire la protection et ne change les codes qu'avec le mot de passe ET le code", async () => {
    mocks.renouveler.mockResolvedValue(["B"])
    for (const action of ["retirer", "codes"]) {
      mocks.verifyPassword.mockResolvedValue(false)
      expect((await poster({ action, motDePasse: "faux", code: "123456" })).status).toBe(400)
      mocks.verifyPassword.mockResolvedValue(true)
      for (const [controle, statut] of [["code_requis", 400], ["code_incorrect", 400], ["trop_essais", 429], ["inactive", 409]] as const) {
        mocks.controler.mockResolvedValue(controle)
        expect((await poster({ action, motDePasse: "bon", code: "x" })).status).toBe(statut)
      }
    }
    expect(mocks.retirer).not.toHaveBeenCalled()
    expect(mocks.renouveler).not.toHaveBeenCalled()

    mocks.controler.mockResolvedValue("ok")
    expect(await (await poster({ action: "codes", motDePasse: "bon", code: "123456" })).json()).toEqual({ codesSecours: ["B"] })
    expect((await poster({ action: "retirer", motDePasse: "bon", code: "123456" })).status).toBe(200)
    expect(mocks.retirer).toHaveBeenCalledWith("personne")
  })
})
