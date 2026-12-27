import { beforeEach, expect, it, vi } from "vitest"

const confirmer = vi.hoisted(() => vi.fn())
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: confirmer }))
import { envoyerAvecReclassement } from "./demande-reclassement"

const refus = () => Response.json({ code: "TRANSFORMES_A_RECLASSER", error: "x", produits: [{ id: 1, description: "Jus, lot TR-1 : AB devient CONV" }] }, { status: 409 })
beforeEach(() => confirmer.mockReset())

it("nomme les produits, puis renvoie avec l'accord", async () => {
  confirmer.mockResolvedValue(true)
  const envoyer = vi.fn(async (accord: boolean) => (accord ? Response.json({ id: 5 }) : refus()))
  expect((await envoyerAvecReclassement(envoyer))?.status).toBe(200)
  expect(envoyer.mock.calls).toEqual([[false], [true]])
  expect(confirmer.mock.calls[0][0]).toContain("Jus, lot TR-1 : AB devient CONV")
})

it("sans accord, rien ne repart", async () => {
  confirmer.mockResolvedValue(false)
  const envoyer = vi.fn(async () => refus())
  expect(await envoyerAvecReclassement(envoyer)).toBeNull()
  expect(envoyer).toHaveBeenCalledTimes(1)
})

it("un autre conflit garde son corps lisible et ne pose aucune question", async () => {
  const res = await envoyerAvecReclassement(async () => Response.json({ error: "Fiche modifiée ailleurs" }, { status: 409 }))
  expect(await res?.json()).toEqual({ error: "Fiche modifiée ailleurs" })
  expect(confirmer).not.toHaveBeenCalled()
})
