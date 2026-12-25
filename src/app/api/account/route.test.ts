/**
 * DELETE /api/account — le compte de démonstration ne se supprime pas.
 *
 * Son mot de passe est public (bouton « Essayer la démo ») : la revérification
 * du mot de passe ne protège rien, un visiteur supprimait la démo et toutes ses
 * données pour les suivants. Corrigé le 2026-10-19.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  verifyPassword: vi.fn(),
  userFindUnique: vi.fn(),
  userDelete: vi.fn(),
  transaction: vi.fn(),
  reprendreReferentielCommunaute: vi.fn(),
  retirerPhotosReferentiel: vi.fn(),
  supprimerFichiersUtilisateur: vi.fn(),
  supprimerDonneesSansCleEtrangere: vi.fn(),
  sendMail: vi.fn(),
  arreterPaiements: vi.fn(),
  txExecuteRaw: vi.fn(),
}))

vi.mock("@/lib/abonnement/stripe", () => ({ arreterAvantSuppression: mocks.arreterPaiements }))
vi.mock("@/lib/auth-utils", () => ({
  requireAuthApi: mocks.requireAuthApi,
  verifyPassword: mocks.verifyPassword,
}))
vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findUnique: mocks.userFindUnique },
    $transaction: mocks.transaction,
  },
}))
vi.mock("@/lib/account-lifecycle", () => ({
  COMMUNAUTE_USER_ID: "communaute",
  reprendreReferentielCommunaute: mocks.reprendreReferentielCommunaute,
  retirerPhotosReferentiel: mocks.retirerPhotosReferentiel,
  supprimerFichiersUtilisateur: mocks.supprimerFichiersUtilisateur,
  supprimerDonneesSansCleEtrangere: mocks.supprimerDonneesSansCleEtrangere,
}))
vi.mock("@/lib/mail", () => ({
  sendMail: mocks.sendMail,
  accountDeletedEmail: () => ({ subject: "Compte supprimé", html: "<p>ok</p>" }),
}))
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: () => null,
  getClientIP: () => "127.0.0.1",
}))

import { DELETE } from "./route"

// Corps exact envoyé par l'écran Paramètres pour un compte à mot de passe.
const requete = (body: object = { password: "mot-de-passe-public" }) =>
  new NextRequest("http://localhost/api/account", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

function compte(email: string) {
  return { id: "u1", email, name: "Ferme", password: "hash", role: "USER" }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({
    error: null,
    session: { user: { id: "u1", acteurId: "u1", role: "USER", impersonatedBy: null } },
  })
  mocks.transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
    callback({ user: { delete: mocks.userDelete }, $executeRaw: mocks.txExecuteRaw })
  )
  mocks.txExecuteRaw.mockResolvedValue(0)
  mocks.reprendreReferentielCommunaute.mockResolvedValue({ reprises: 0 })
  mocks.retirerPhotosReferentiel.mockResolvedValue([])
  mocks.supprimerFichiersUtilisateur.mockResolvedValue({ dossiersSupprimes: 0 })
  mocks.sendMail.mockResolvedValue(undefined)
  mocks.arreterPaiements.mockResolvedValue(undefined)
})

describe("DELETE /api/account — compte de démonstration", () => {
  it("refuse en 403, même avec le bon mot de passe, et ne supprime rien", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("demo@gleba.fr"))
    mocks.verifyPassword.mockResolvedValue(true)

    const res = await DELETE(requete())

    expect(res.status).toBe(403)
    const json = await res.json()
    expect(json.code).toBe("COMPTE_DEMO")
    expect(json.error).toContain("ne peut pas être supprimé")
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(mocks.userDelete).not.toHaveBeenCalled()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })
})

describe("DELETE /api/account — compte réel", () => {
  it("ne supprime pas le compte si l’arrêt des paiements n’a pas été confirmé", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("synthetique@example.invalid"))
    mocks.verifyPassword.mockResolvedValue(true)
    mocks.arreterPaiements.mockRejectedValueOnce(new Error("Prestataire indisponible"))
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await DELETE(requete())
    journal.mockRestore()
    expect(res.status).toBe(500)
    expect((await res.json()).error)
      .toBe("Le compte n’est pas supprimé : l’arrêt de l’abonnement n’a pas été confirmé. Recommencez dans un instant ; si cela continue, écrivez à contact@gleba.fr.")
    // Seule la répétition à blanc a joué, et elle s'annule toujours.
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    await expect(mocks.transaction.mock.results[0].value).rejects.toThrow()
    expect(mocks.supprimerFichiersUtilisateur).not.toHaveBeenCalled()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it("dit que le compte est déjà supprimé quand une autre demande a abouti pendant l’arrêt des paiements", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(true)
    mocks.arreterPaiements.mockImplementationOnce(async () => {
      mocks.userFindUnique.mockResolvedValue(null)
      throw Object.assign(new Error("clé étrangère"), { code: "P2003" })
    })

    const res = await DELETE(requete())

    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe("Ce compte est déjà supprimé.")
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  // Revue du 2026-12-22 : un abonnement résilié ne se rétablit pas. Une base qui
  // refusait la suppression laissait un compte vivant, sans son abonnement.
  it("n’arrête pas l’abonnement quand la base refuserait la suppression, et le dit", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(true)
    mocks.userDelete.mockRejectedValueOnce(new Error("clé étrangère"))
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})

    const res = await DELETE(requete())

    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain("Rien n’a été effacé et l’abonnement n’a pas changé")
    expect(journal).toHaveBeenCalled()
    journal.mockRestore()
    expect(mocks.arreterPaiements).not.toHaveBeenCalled()
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.supprimerFichiersUtilisateur).not.toHaveBeenCalled()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it("recommence après une panne passagère, une fois les paiements arrêtés", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(true)
    mocks.userDelete
      .mockResolvedValueOnce({}) // répétition à blanc
      .mockRejectedValueOnce(new Error("ConnectorError: code 40P01, deadlock detected"))

    const res = await DELETE(requete())

    expect(res.status).toBe(200)
    expect(mocks.arreterPaiements).toHaveBeenCalledTimes(1)
    expect(mocks.userDelete).toHaveBeenCalledTimes(3)
  })

  it("dit que les prélèvements sont arrêtés quand la suppression échoue ensuite, sans effacer de fichier", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(true)
    mocks.userDelete.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("base indisponible"))
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})

    const res = await DELETE(requete())

    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain("Le compte n’est pas encore supprimé, mais les prélèvements éventuels sont arrêtés.")
    journal.mockRestore()
    expect(mocks.supprimerFichiersUtilisateur).not.toHaveBeenCalled()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it("garde la revérification du mot de passe", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(false)

    const res = await DELETE(requete({ password: "faux" }))

    expect(res.status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("supprime le compte comme avant avec le bon mot de passe", async () => {
    mocks.userFindUnique.mockResolvedValue(compte("maraicher@example.com"))
    mocks.verifyPassword.mockResolvedValue(true)

    const res = await DELETE(requete())

    expect(res.status).toBe(200)
    expect(mocks.arreterPaiements).toHaveBeenCalledWith("u1")
    // Répétition annulée, arrêt des paiements, puis suppression validée.
    const [repetition, suppression] = mocks.userDelete.mock.invocationCallOrder
    const [arret] = mocks.arreterPaiements.mock.invocationCallOrder
    expect(repetition).toBeLessThan(arret)
    expect(arret).toBeLessThan(suppression)
    await expect(mocks.transaction.mock.results[0].value).rejects.toThrow()
    await expect(mocks.transaction.mock.results[1].value).resolves.not.toThrow()
    expect(mocks.userDelete).toHaveBeenCalledTimes(2)
    expect(mocks.userDelete).toHaveBeenCalledWith({ where: { id: "u1" } })
    // Revue du 2026-11-04 — les tables sans clé étrangère vers le compte sont
    // vidées dans la même transaction, après le delete.
    expect(mocks.supprimerDonneesSansCleEtrangere).toHaveBeenCalledWith(expect.anything(), "u1")
    expect(mocks.userDelete.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.supprimerDonneesSansCleEtrangere.mock.invocationCallOrder[0],
    )
  })
})
