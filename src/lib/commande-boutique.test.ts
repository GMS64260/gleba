import { beforeEach, describe, expect, it, vi } from "vitest"

const reglements = vi.hoisted(() => ({
  suiviReglementActif: vi.fn(),
  verifierSuppressionSourceReglee: vi.fn(),
}))
// Paiement et annulation en comptabilité : rejoués sur base réelle par
// `vente-commande.integration.test.ts`.
const comptabilite = vi.hoisted(() => ({ encaisserVenteCommande: vi.fn(), annulerVenteCommande: vi.fn() }))
const verrou = vi.hoisted(() => ({ verrouillerStockCommercial: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ default: {} }))
vi.mock("@/lib/comptabilite/ensure-client", () => ({ ensureClientForUser: vi.fn(async () => 1) }))
vi.mock("@/lib/comptabilite/suivi-reglement-source", () => reglements)
vi.mock("@/lib/comptabilite/vente-commande", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/comptabilite/vente-commande")>(), ...comptabilite,
}))
vi.mock("@/lib/stocks/verrou-commercial", () => verrou)

import {
  annulerCommandeBoutique,
  confirmCommandeBoutique,
  ErreurCommandeBoutique,
  livrerCommandeBoutique,
} from "./commande-boutique"

type Champs = Record<string, unknown>

function transaction(commande: Champs) {
  const ordre: string[] = []
  const etat = {
    id: 12, userId: "ferme", numero: "CMD-2026-0001", clientNom: "Client", clientEmail: null,
    clientTelephone: null, total: 4.8, createdAt: new Date("2026-11-11T08:00:00Z"),
    statut: "confirmee", paiementStatut: "En attente", paiementProvider: null, paiementRef: null,
    venteManuelleId: null as number | null,
    lignes: [{ quantite: 1, total: 4.8, produit: { id: 3, nom: "Œufs", unite: "douzaine", stockDispo: 10, categorie: "oeufs", statutBio: null, recolteId: null } }],
    ...commande,
  }
  const tx = {
    $executeRawUnsafe: vi.fn(async () => { ordre.push("ligne") }),
    // Retour des stocks du verger et de l'élevage : cette commande n'en a sorti aucun.
    $executeRaw: vi.fn(),
    mouvementStockCommercial: { findMany: vi.fn(async () => []) },
    commandeBoutique: {
      findUnique: vi.fn(async () => etat),
      update: vi.fn(async ({ data }: { data: Champs }) => Object.assign(etat, data)),
    },
    produitBoutique: { update: vi.fn(async () => ({ stockDispo: 9 })) },
    recolte: { updateMany: vi.fn() },
    venteManuelle: {
      findFirst: vi.fn(async () => (etat.venteManuelleId ? { id: etat.venteManuelleId, montant: etat.total } : null)),
      create: vi.fn(async ({ data }: { data: Champs }) => ({ id: 77, ...data })),
      update: vi.fn(),
      delete: vi.fn(),
    },
  }
  verrou.verrouillerStockCommercial.mockImplementation(async () => { ordre.push("compte") })
  return { tx: tx as never, brut: tx, ordre }
}

beforeEach(() => {
  vi.clearAllMocks()
  reglements.suiviReglementActif.mockResolvedValue(null)
  reglements.verifierSuppressionSourceReglee.mockResolvedValue(undefined)
})

describe("commande boutique : transitions refusées", () => {
  it("ne confirme pas le paiement d'une commande annulée, sans recette ni stock", async () => {
    const { tx, brut } = transaction({ statut: "annulee", paiementStatut: "Annulé" })
    await expect(confirmCommandeBoutique(12, {}, tx)).rejects.toMatchObject({ status: 409 })
    expect(brut.venteManuelle.create).not.toHaveBeenCalled()
    expect(brut.produitBoutique.update).not.toHaveBeenCalled()
  })

  it("ne livre pas une commande annulée", async () => {
    const { tx, brut } = transaction({ statut: "annulee" })
    await expect(livrerCommandeBoutique(12, tx)).rejects.toBeInstanceOf(ErreurCommandeBoutique)
    expect(brut.venteManuelle.create).not.toHaveBeenCalled()
  })

  it("ne pointe pas « payé » une recette qui porte des versements au journal", async () => {
    reglements.suiviReglementActif.mockResolvedValue({ dossierId: "d", regle: 200, actifs: 1 })
    const { tx, brut } = transaction({ statut: "livree", venteManuelleId: 77 })
    await expect(confirmCommandeBoutique(12, {}, tx)).rejects.toMatchObject({ status: 409 })
    expect(brut.venteManuelle.update).not.toHaveBeenCalled()
    expect(brut.commandeBoutique.update).not.toHaveBeenCalled()
  })

  it("n'annule pas une commande dont la recette manque alors que son journal porte un règlement actif", async () => {
    reglements.verifierSuppressionSourceReglee.mockRejectedValue(new Error("Cette pièce a des règlements."))
    const { tx, brut } = transaction({ statut: "livree" })
    await expect(annulerCommandeBoutique(12, "Annulé", tx)).rejects.toThrow("règlements")
    expect(brut.produitBoutique.update).not.toHaveBeenCalled()
    expect(brut.commandeBoutique.update).not.toHaveBeenCalled()
  })

  it("FB-UBVQAS : annule une commande vendue sans supprimer sa recette, après avoir rendu le stock", async () => {
    const { tx, brut } = transaction({ statut: "livree", paiementStatut: "Confirmé", venteManuelleId: 77 })
    const remboursement = { date: new Date("2026-11-12T00:00:00Z"), modeReglement: "Espèces" }
    await annulerCommandeBoutique(12, "Annulé", tx, { remboursement, acteurId: "salarie" })
    expect(brut.venteManuelle.delete).not.toHaveBeenCalled()
    expect(brut.produitBoutique.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { stockDispo: { increment: 1 } } })
    expect(brut.commandeBoutique.update).toHaveBeenCalledWith(expect.objectContaining({ data: { paiementStatut: "Annulé", statut: "annulee", venteManuelleId: 77 } }))
    expect(comptabilite.annulerVenteCommande).toHaveBeenCalledWith(tx, "salarie", expect.objectContaining({ id: 12 }), expect.objectContaining({ id: 77 }), remboursement)
  })

  it("refuse un remboursement déclaré sur une commande jamais vendue", async () => {
    const { tx, brut } = transaction({})
    await expect(annulerCommandeBoutique(12, "Annulé", tx, { remboursement: { date: new Date(), modeReglement: "CB" } })).rejects.toMatchObject({ status: 409 })
    expect(brut.commandeBoutique.update).not.toHaveBeenCalled()
  })

  it("n'annule pas deux fois : le stock n'est rendu qu'une fois", async () => {
    const { tx, brut } = transaction({ statut: "annulee", paiementStatut: "Annulé" })
    await annulerCommandeBoutique(12, "Annulé", tx)
    expect(brut.produitBoutique.update).not.toHaveBeenCalled()
    expect(brut.commandeBoutique.update).not.toHaveBeenCalled()
  })
})

describe("commande boutique : paiement confirmé", () => {
  it("ne suppose aucun mode de règlement quand il n'est pas déclaré", async () => {
    const { tx, brut } = transaction({})
    await confirmCommandeBoutique(12, { provider: "Manuel" }, tx)
    expect(brut.venteManuelle.create.mock.calls[0][0].data).toMatchObject({ paye: true, modeReglement: null })
  })

  it("FB-H3EYZ2 : avec un mode, la recette naît due et le journal l'encaisse à la date du paiement", async () => {
    const { tx, brut } = transaction({})
    const date = new Date("2026-11-13T00:00:00Z")
    await confirmCommandeBoutique(12, { provider: "Manuel", modeReglement: "Chèque", ref: "CHQ-9", date, acteurId: "salarie" }, tx)
    expect(brut.venteManuelle.create.mock.calls[0][0].data).toMatchObject({ paye: false, date: new Date("2026-11-11T08:00:00Z") })
    expect(comptabilite.encaisserVenteCommande).toHaveBeenCalledWith(tx, "salarie", expect.objectContaining({ id: 12 }), { id: 77, montant: 4.8 }, { date, modeReglement: "Chèque", reference: "CHQ-9" })
  })

  it("une commande offerte est pointée payée, sans encaissement au journal", async () => {
    const { tx, brut } = transaction({ total: 0, lignes: [] })
    await confirmCommandeBoutique(12, { modeReglement: "Espèces" }, tx)
    expect(brut.venteManuelle.create.mock.calls[0][0].data).toMatchObject({ paye: true })
    expect(comptabilite.encaisserVenteCommande).not.toHaveBeenCalled()
  })

  it("prend les verrous du compte avant la ligne de la commande", async () => {
    const { tx, ordre } = transaction({})
    await confirmCommandeBoutique(12, {}, tx)
    expect(ordre).toEqual(["compte", "ligne"])
    expect(verrou.verrouillerStockCommercial).toHaveBeenCalledWith(tx, "ferme")
  })
})

// Revue du 2026-12-19 : le lait cru déclaré en ligne partait au 708000 (catégorie
// « autre »), le même lait vendu en direct au 701500.
describe("commande boutique : classement du lait cru déclaré", () => {
  const ligne = (id: number, categorie: string | null, total: number, laitCruLitres: number | null = null) => ({
    id, produitId: id, nom: `P${id}`, unite: "pièce", quantite: 1, prixUnitaire: total, total, laitCruLitres,
    produit: { id, nom: `P${id}`, unite: "pièce", stockDispo: 10, categorie, statutBio: null, recolteId: null },
  })
  const lait = (total: number) => ligne(1, "autre", total, 0.5)
  it.each([
    ["lait seul", [lait(12)], "transformations"],
    ["même produit sans déclaration", [ligne(1, "autre", 12)], "autre"],
    ["surtout du lait", [lait(12), ligne(2, "legumes", 10)], "transformations"],
    ["lait et fromage réunis", [lait(4), ligne(2, "transformations", 6), ligne(3, "legumes", 8)], "transformations"],
    ["surtout des légumes", [lait(5), ligne(2, "legumes", 15)], "legumes"],
    ["aucune part à la moitié", [ligne(2, null, 6), lait(6), ligne(3, "legumes", 6)], "autre"],
  ])("%s", async (_cas, lignes, attendu) => {
    const { tx, brut } = transaction({ total: lignes.reduce((n, l) => n + l.total, 0), lignes })
    await confirmCommandeBoutique(12, {}, tx)
    expect(brut.venteManuelle.create.mock.calls[0][0].data.categorie).toBe(attendu)
  })
})
