import { inflateSync } from "node:zlib"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  reservationFindFirst: vi.fn(),
  exploitationFindUnique: vi.fn(),
  naissanceFindFirst: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    reservationElevage: { findFirst: mocks.reservationFindFirst },
    exploitation: { findUnique: mocks.exploitationFindUnique },
    naissanceAnimale: { findFirst: mocks.naissanceFindFirst },
  },
}))

import { GET } from "./route"

describe("projets de documents de réservation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.reservationFindFirst.mockResolvedValue({
      id: "resa-1",
      userId: "user-1",
      acquereurNom: "Camille Test",
      acquereurEmail: "camille@example.test",
      acquereurTel: null,
      naissanceId: null,
      petitNaissanceId: null,
      statut: "attente",
      acompte: 100,
      montant: 800,
      dateReservation: new Date("2026-07-20T00:00:00.000Z"),
      dateLivraison: null,
      notes: null,
    })
    mocks.exploitationFindUnique.mockResolvedValue(null)
    mocks.naissanceFindFirst.mockResolvedValue(null)
  })

  it.each(["contrat", "engagement", "attestation"])(
    "génère le projet %s avec un avertissement préparatoire",
    async (type) => {
      const response = await GET(
        new NextRequest(
          `http://localhost/api/elevage/reservations/resa-1/document?type=${type}`,
        ),
        { params: Promise.resolve({ id: "resa-1" }) },
      )
      const bytes = new Uint8Array(await response.arrayBuffer())

      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toBe("application/pdf")
      expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF")
      expect(mocks.reservationFindFirst).toHaveBeenCalledWith({
        where: { id: "resa-1", userId: "user-1" },
      })
    },
  )

  it.each([["XPF", "800 F", "700 F"], ["EUR", "800,00 €", "700,00 €"]])("écrit le prix dans la monnaie de la ferme : %s", async (devise, prix, solde) => {
    mocks.exploitationFindUnique.mockResolvedValue({ devise })
    const reponse = await GET(new NextRequest("http://localhost/api/elevage/reservations/resa-1/document?type=contrat"), { params: Promise.resolve({ id: "resa-1" }) })
    const pdf = Buffer.from(await reponse.arrayBuffer()).toString("latin1")
    const texte = [...pdf.matchAll(/FlateDecode\n>>\nstream\n([\s\S]*?)\nendstream/g)]
      .map((flux) => inflateSync(Buffer.from(flux[1], "latin1")).toString("latin1")).join("\n")
      .replace(/\[([^\]]*)\] TJ/g, (_, morceaux: string) => new TextDecoder("windows-1252").decode(Buffer.from([...morceaux.matchAll(/<([0-9a-f]*)>/g)].map((m) => m[1]).join(""), "hex")))
      .replace(/\u00a0/g, " ")
    expect(texte).toContain(`Prix de cession convenu : ${prix}.`)
    expect(texte).toContain(`un solde de ${solde}`)
  })

  it("rejette un type inconnu avant la lecture de la réservation", async () => {
    const response = await GET(
      new NextRequest(
        "http://localhost/api/elevage/reservations/resa-1/document?type=officiel",
      ),
      { params: Promise.resolve({ id: "resa-1" }) },
    )

    expect(response.status).toBe(400)
    expect(mocks.reservationFindFirst).not.toHaveBeenCalled()
  })
})
