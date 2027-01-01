/**
 * Ventes manuelles — appartenance du client, au POST comme au PATCH.
 *
 * Défaut corrigé (2026-10-19) : le POST vérifiait que `clientId` désigne un
 * client du compte, le PATCH réaffectait `clientId` sans rien vérifier. Un
 * appel direct à l'API rattachait donc une vente au client d'un autre compte
 * (l'id est un entier facile à deviner). Les deux passent désormais par
 * `exigerClientDuCompte`, avec le même refus qui nomme le champ.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  venteFindFirst: vi.fn(),
  venteUpdate: vi.fn(),
  venteCreate: vi.fn(),
  sourceUpdateMany: vi.fn(),
  clientFindFirst: vi.fn(),
  clientFindMany: vi.fn(),
  clientCreate: vi.fn(),
  queryRaw: vi.fn(),
  venteDelete: vi.fn(),
  // Versements annulés du dossier : aucun par défaut.
  annules: vi.fn<(...appel: unknown[]) => Promise<Array<{ date: Date; annuleLe: Date; natureAnnulation: string | null }>>>(async () => []),
  cloture: vi.fn<(...appel: unknown[]) => Promise<{ id: number } | null>>(async () => null),
  detacher: vi.fn(async () => ({ count: 1 })),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/kpi", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/prisma", () => {
  const db = {
    $queryRaw: (...args: unknown[]) => mocks.queryRaw(...args),
    $executeRaw: async () => 0,
    venteManuelle: {
      findFirst: mocks.venteFindFirst,
      update: mocks.venteUpdate,
      create: mocks.venteCreate,
      delete: mocks.venteDelete,
    },
    venteProduit: { updateMany: mocks.sourceUpdateMany },
    reglement: { findMany: (...args: unknown[]) => mocks.annules(...args) },
    cibleReglement: { findFirst: async () => null, deleteMany: mocks.detacher },
    clotureExercice: { findFirst: (...args: unknown[]) => mocks.cloture(...args) },
    immobilisation: { findFirst: async () => null },
    exploitation: { findUnique: async () => ({ devise: "EUR" }) },
    client: { findFirst: mocks.clientFindFirst, findMany: mocks.clientFindMany, create: mocks.clientCreate },
  }
  return { default: { ...db, $transaction: (callback: (tx: unknown) => unknown) => callback(db) } }
})

import { DELETE, PATCH, POST } from "./route"

const requete = (method: "POST" | "PATCH", body: object) =>
  new NextRequest("http://localhost/api/comptabilite/ventes-manuelles", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

const venteManuelle = {
  id: 12,
  userId: "u1",
  auto: false,
  sourceType: null,
  sourceId: null,
  montant: 30,
  tauxTVA: 5.5,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.queryRaw.mockImplementation(async () => [{ id: 167 }])
  mocks.venteDelete.mockResolvedValue({ id: 12 })
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
  mocks.sourceUpdateMany.mockResolvedValue({ count: 1 })
  mocks.clientFindMany.mockResolvedValue([])
  mocks.clientCreate.mockResolvedValue({ id: 40 })
  mocks.venteFindFirst.mockResolvedValue(venteManuelle)
  mocks.venteUpdate.mockImplementation(({ data }: { data: object }) => ({ ...venteManuelle, ...data }))
  mocks.venteCreate.mockImplementation(({ data }: { data: object }) => ({ id: 13, ...data }))
})

describe("PATCH /api/comptabilite/ventes-manuelles — clientId", () => {
  it("refuse le client d'un autre compte, nomme le champ et n'écrit rien", async () => {
    mocks.clientFindFirst.mockResolvedValue(null)

    const res = await PATCH(requete("PATCH", { id: 12, clientId: 999 }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: "Client 999 introuvable pour ce compte",
      champ: "clientId",
    })
    // La recherche est bornée au compte de la session.
    expect(mocks.clientFindFirst).toHaveBeenCalledWith({
      where: { id: 999, userId: "u1" },
      select: { id: true },
    })
    expect(mocks.venteUpdate).not.toHaveBeenCalled()
  })

  it("accepte un client du compte", async () => {
    mocks.clientFindFirst.mockResolvedValue({ id: 7 })

    const res = await PATCH(requete("PATCH", { id: 12, clientId: 7 }))

    expect(res.status).toBe(200)
    expect(mocks.venteUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ clientId: 7 }) })
    )
  })

  it("détacher le client (null) ne demande aucune vérification", async () => {
    const res = await PATCH(requete("PATCH", { id: 12, clientId: null }))

    expect(res.status).toBe(200)
    expect(mocks.clientFindFirst).not.toHaveBeenCalled()
    expect(mocks.venteUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ clientId: null }) })
    )
  })

  it("le corps de la modale « Corriger l'écriture » (sans clientId) passe comme avant", async () => {
    const res = await PATCH(
      requete("PATCH", { id: 12, date: "2026-10-01", categorie: "legumes", clientNom: "Marché", paye: true })
    )

    expect(res.status).toBe(200)
    expect(mocks.clientFindFirst).not.toHaveBeenCalled()
  })

  it("corriger le nom du client rattache la vente à la fiche de ce client", async () => {
    // Corps envoyé par la fenêtre « Corriger l'écriture » de Transactions : le nom seul.
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, clientId: 3, clientNom: "Épicerie fictive" })
    mocks.clientFindMany.mockResolvedValue([
      { id: 3, nom: "Épicerie fictive", email: null },
      { id: 8, nom: "Restaurant Fictif", email: null },
    ])

    const res = await PATCH(requete("PATCH", { id: 12, clientNom: "restaurant fictif" }))

    expect(res.status).toBe(200)
    expect(mocks.venteUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ clientId: 8, clientNom: "restaurant fictif" }) })
    )
    expect(mocks.clientCreate).not.toHaveBeenCalled()
  })

  it("effacer le nom du client détache la vente de sa fiche", async () => {
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, clientId: 3, clientNom: "Épicerie fictive" })

    const res = await PATCH(requete("PATCH", { id: 12, clientNom: null }))

    expect(res.status).toBe(200)
    expect(mocks.venteUpdate.mock.calls[0][0].data).toMatchObject({ clientId: null, clientNom: null })
  })

  it("un nom inchangé garde la fiche déjà choisie", async () => {
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, clientId: 3, clientNom: "Épicerie fictive" })

    await PATCH(requete("PATCH", { id: 12, clientNom: "Épicerie fictive", montant: 35 }))

    expect(mocks.venteUpdate.mock.calls[0][0].data).not.toHaveProperty("clientId")
  })
})

describe("POST /api/comptabilite/ventes-manuelles — clientId", () => {
  it("refuse le client d'un autre compte avec le même refus qu'au PATCH", async () => {
    mocks.clientFindFirst.mockResolvedValue(null)

    const res = await POST(
      requete("POST", { categorie: "legumes", description: "Panier", montant: 20, clientId: 999 })
    )

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: "Client 999 introuvable pour ce compte",
      champ: "clientId",
    })
    expect(mocks.venteCreate).not.toHaveBeenCalled()
  })
})

/**
 * Ticket cmvgdzsf7 (2026-10-20) — suivi d'une écriture dérivée depuis
 * Comptabilité > Transactions > Revenus (« Règlement et pièce »). Corps réel de
 * `saveSuivi` : l'id du miroir et les seuls champs modifiés parmi
 * `CHAMPS_DE_SUIVI_SAISIS_VENTE` (vide → null).
 */
describe("PATCH /api/comptabilite/ventes-manuelles — écriture dérivée", () => {
  // Miroir de la vente d'œufs « v8-Nathalie 2010 Œufs marché » (86,40 €).
  const miroirVenteProduit = {
    ...venteManuelle,
    id: 909,
    auto: true,
    sourceType: "vente_produit",
    sourceId: 167,
    montant: 86.4,
  }

  beforeEach(() => {
    mocks.venteFindFirst.mockResolvedValue(miroirVenteProduit)
  })

  it("enregistre le règlement, la pièce et les notes envoyés par l'écran", async () => {
    const res = await PATCH(
      requete("PATCH", { id: 909, modeReglement: "Chèque", numeroPiece: "CHQ-0042", notes: "Remis en banque" })
    )

    expect(res.status).toBe(200)
    expect(mocks.venteFindFirst).toHaveBeenCalledWith({ where: { id: 909, userId: "u1" } })
    expect(mocks.venteUpdate).toHaveBeenCalledWith({
      where: { id: 909, userId: "u1" },
      data: { modeReglement: "Chèque", numeroPiece: "CHQ-0042", notes: "Remis en banque" },
    })
  })

  it("efface un champ vidé (null) sans toucher au reste", async () => {
    const res = await PATCH(requete("PATCH", { id: 909, numeroPiece: null }))

    expect(res.status).toBe(200)
    expect(mocks.venteUpdate).toHaveBeenCalledWith({ where: { id: 909, userId: "u1" }, data: { numeroPiece: null } })
  })

  it("refuse le montant d'une ligne dérivée, nomme le champ et dit où corriger", async () => {
    const res = await PATCH(requete("PATCH", { id: 909, montant: 90, numeroPiece: "CHQ-0042" }))

    expect(res.status).toBe(400)
    const corps = await res.json()
    expect(corps.champ).toBe("montant")
    expect(corps.error).toContain("une vente de l'atelier d'élevage")
    expect(mocks.venteUpdate).not.toHaveBeenCalled()
  })

  it("garde « marquer comme payé » des impayés ouvert sur une ligne dérivée", async () => {
    const res = await PATCH(requete("PATCH", { id: 909, paye: true }))

    expect(res.status).toBe(200)
    expect(mocks.venteUpdate).toHaveBeenCalledWith({ where: { id: 909, userId: "u1" }, data: { paye: true } })
    expect(mocks.sourceUpdateMany).toHaveBeenCalledWith({ where: { id: 167, userId: "u1", annule: false, factureId: null }, data: { paye: true, version: { increment: 1 } } })
  })

  it("nomme un mode de règlement hors liste refusé par la validation", async () => {
    const res = await PATCH(requete("PATCH", { id: 909, modeReglement: "Troc" }))

    expect(res.status).toBe(400)
    const corps = await res.json()
    expect(Object.keys(corps.details.fieldErrors)).toEqual(["modeReglement"])
    expect(mocks.venteUpdate).not.toHaveBeenCalled()
  })
})


describe("pointage et source d’élevage", () => {
  it("défaire un pointage corrige aussi la vente d’origine", async () => {
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, auto: true, sourceType: "vente_produit", sourceId: 167 })
    expect((await PATCH(requete("PATCH", { id: 12, paye: false, modeReglement: "Chèque" }))).status).toBe(200)
    expect(mocks.sourceUpdateMany).toHaveBeenCalledWith({ where: { id: 167, userId: "u1", annule: false, factureId: null }, data: { paye: false, version: { increment: 1 } } })
    expect(mocks.venteUpdate).toHaveBeenCalledWith({ where: { id: 12, userId: "u1" }, data: { paye: false, modeReglement: "Chèque" } })
  })
  it("refuse une source disparue, annulée, facturée ou hors du compte sans écrire le miroir", async () => {
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, auto: true, sourceType: "vente_produit", sourceId: 167 })
    mocks.sourceUpdateMany.mockResolvedValue({ count: 0 })
    expect((await PATCH(requete("PATCH", { id: 12, paye: true }))).status).toBe(409)
    expect(mocks.venteUpdate).not.toHaveBeenCalled()
  })
  it("renvoie le paiement d’une commande vers la boutique", async () => {
    mocks.venteFindFirst.mockResolvedValue({ ...venteManuelle, auto: true, sourceType: "commande_boutique", sourceId: 167 })
    expect((await PATCH(requete("PATCH", { id: 12, paye: true }))).status).toBe(409)
    expect(mocks.sourceUpdateMany).not.toHaveBeenCalled()
    expect(mocks.venteUpdate).not.toHaveBeenCalled()
  })
})

/**
 * Revue du 2026-10-29 : l'annulation de l'unique versement laissait le dossier
 * de règlements en place, et la pièce ne pouvait plus être supprimée.
 */
describe("DELETE /api/comptabilite/ventes-manuelles — dossier de règlements", () => {
  const dossier = (actifs: number) =>
    mocks.queryRaw.mockImplementation(async (sql: TemplateStringsArray) =>
      sql.join("?").includes("cibles_reglement") ? [{ dossier_id: "dossier-qa", regle: BigInt(0), actifs: BigInt(actifs) }] : [{ id: 167 }])
  const supprimer = () => DELETE(new NextRequest("http://localhost/api/comptabilite/ventes-manuelles?id=12", { method: "DELETE" }))

  it("supprime une pièce dont tous les versements sont annulés", async () => {
    dossier(0)
    expect((await supprimer()).status).toBe(200)
    expect(mocks.venteDelete).toHaveBeenCalledWith({ where: { id: 12, userId: "u1" } })
  })
  // Fiche du 2026-12-31 : le versement de 2025 annulé en 2027 laissait son écriture et son extourne au journal de
  // deux exercices ; la pièce supprimée, plus rien ne les justifiait.
  const annule = (natureAnnulation: string | null) => ({ date: new Date(2025, 5, 20), annuleLe: new Date(2027, 0, 1), natureAnnulation })
  it("saisie annulée une autre année : la pièce se supprime, et le versement est détaché du journal", async () => {
    dossier(0)
    mocks.annules.mockResolvedValueOnce([annule("erreur")])
    expect((await supprimer()).status).toBe(200)
    expect(mocks.detacher).toHaveBeenCalledTimes(1)
  })
  it("annulé la même année que sa date, le versement se compense déjà : rien n'est détaché", async () => {
    dossier(0)
    mocks.annules.mockResolvedValueOnce([{ date: new Date(2027, 0, 1), annuleLe: new Date(2027, 0, 1, 12), natureAnnulation: "erreur" }])
    expect((await supprimer()).status).toBe(200)
    expect(mocks.detacher).not.toHaveBeenCalled()
  })
  it("paiement rejeté une autre année, ou exercice clos : la pièce est gardée, et le refus le dit", async () => {
    dossier(0)
    mocks.annules.mockResolvedValueOnce([annule("rejet")])
    const rejet = await supprimer()
    expect(rejet.status).toBe(409)
    expect((await rejet.json()).error).toMatch(/^Un versement de cette vente a été rejeté une autre année, ou daté d’un exercice clos/)
    dossier(0)
    mocks.annules.mockResolvedValueOnce([annule("erreur")])
    mocks.cloture.mockResolvedValueOnce({ id: 1 })
    expect((await supprimer()).status).toBe(409)
    expect(mocks.venteDelete).not.toHaveBeenCalled()
    expect(mocks.detacher).not.toHaveBeenCalled()
  })
  it("refuse toujours une pièce qui porte un versement actif", async () => {
    dossier(1)
    expect((await supprimer()).status).toBe(409)
    expect(mocks.venteDelete).not.toHaveBeenCalled()
  })
})
