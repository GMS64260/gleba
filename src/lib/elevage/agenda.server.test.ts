import { beforeEach, describe, expect, it, vi } from "vitest"

const base = vi.hoisted(() => ({ injections: [] as object[], taches: [] as object[], soins: [] as object[], stocks: [] as object[] }))
vi.mock("@/lib/prisma", () => {
  const vide = { findMany: vi.fn(async () => []) }
  return { default: {
    saillie: vide, userStockAliment: { findMany: vi.fn(async () => base.stocks) }, stockMedicamentElevage: vide, prophylaxieElevage: vide, echeanceAdministrativeElevage: vide,
    soinAnimal: { findMany: vi.fn(async () => base.soins) },
    tacheTerrainElevage: { findMany: vi.fn(async () => base.taches) },
    animal: { findMany: vi.fn(async () => [{ id: 1, nom: "Brune", identifiant: "FR-0001" }, { id: 2, nom: null, identifiant: "FR-0002" }]) },
    lotAnimaux: { findMany: vi.fn(async () => [{ id: 9, nom: "Pondeuses" }]) },
    $queryRaw: vi.fn(async () => base.injections),
  } }
})
vi.mock("@/lib/elevage/attentes-query", () => ({ chargerAttentesConsolidees: vi.fn(async () => []) }))
vi.mock("@/lib/elevage/fenetre-mise-bas", () => ({ chargerFenetresMiseBas: vi.fn(async () => []) }))

import { chargerAgendaElevage, chargerSoinsAttendus } from "./agenda.server"

const maintenant = new Date("2026-12-26T09:00:00Z")
const agenda = async () => (await chargerAgendaElevage("ferme-fictive", { maintenant })).echeances
const injection = (i: object) => ({
  id: "i1", soinId: 50, numero: 1, nombreInjections: 1, soinFait: false, soinDatePrevue: null, datePrevue: new Date("2026-12-27T00:00:00Z"),
  produit: null, type: "Parage onglons", dose: null, voie: null, finAttenteLait: null, finAttenteOeufs: null, finAttenteViande: null,
  animalId: 1, animalNom: "Brune", animalIdentifiant: "FR-0001", lotId: null, lotNom: null, ...i,
})

beforeEach(() => { base.injections = []; base.taches = []; base.soins = []; base.stocks = [] })

describe("échéances de l'élevage", () => {
  it("un parage porte son nom et se valide comme un soin (FB-Q6K7A6)", async () => {
    base.injections = [injection({})]
    const [e, ...autres] = await agenda()
    expect(autres).toEqual([])
    expect(e.titre).toBe("Parage onglons — Brune · FR-0001")
    expect(e.action).toEqual({ soinId: 50 })
  })

  it("dit l'échéance avec des mots : en retard, aujourd'hui, dans 2 jours", async () => {
    const soin = (id: number, jour: string) => ({ id, type: "Tonte", datePrevue: new Date(`${jour}T00:00:00Z`), animal: null, lot: { id: 9, nom: "Pondeuses" } })
    base.soins = [soin(1, "2026-12-23"), soin(2, "2026-12-26"), soin(3, "2026-12-28")]
    expect((await agenda()).map((e) => e.detail).sort()).toEqual(["aujourd'hui", "dans 2 j", "en retard de 3 j"])
  })

  it("écrit un stock bas en kilos, avec une virgule", async () => {
    base.stocks = [{ alimentId: "a1", stock: 12.5, stockMin: 20.25, aliment: { nom: "Foin" } }]
    expect((await agenda())[0]).toMatchObject({ titre: "Réapprovisionner — Foin", detail: "stock 12,5 kg, seuil 20,3 kg" })
  })

  it("avec un rappel, le soin n'est compté qu'une fois, à la date du rappel", async () => {
    base.soins = [{ id: 50, type: "Vaccination", datePrevue: new Date("2027-01-04T00:00:00Z"), animal: { id: 1, nom: "Brune", identifiant: "FR-0001" }, lot: null }]
    base.injections = [injection({ soinDatePrevue: new Date("2027-01-04T00:00:00Z") })]
    expect((await agenda()).map((e) => [e.titre, e.joursRestants])).toEqual([["Vaccination — Brune · FR-0001", 9]])
  })

  it("un protocole garde ses injections numérotées, première annulée comprise", async () => {
    base.injections = [
      injection({ id: "i1", soinId: 51, nombreInjections: 3, type: "Traitement vétérinaire", produit: "Produit fictif" }),
      injection({ id: "i2", soinId: 52, numero: 2, nombreInjections: 1, type: "Traitement vétérinaire" }),
    ]
    const titres = (await agenda()).map((e) => [e.titre, e.action?.injectionId])
    expect(titres).toEqual([["Injection 1/3 — Brune · FR-0001", "i1"], ["Injection 2/2 — Brune · FR-0001", "i2"]])
  })

  it("deux tâches de même titre disent chacune leur animal (FB-06KCK4)", async () => {
    const tache = (id: string, cible: object) => ({ id, titre: "Vérifier l'abreuvoir", categorie: "controle", priorite: "normale", prochaineEcheance: new Date("2026-12-26T10:00:00Z"), animalId: null, lotId: null, ...cible })
    base.taches = [tache("a", { animalId: 1 }), tache("b", { animalId: 2 }), tache("c", { lotId: 9 }), tache("d", {})]
    expect((await agenda()).map((e) => e.titre)).toEqual([
      "Tournée — Vérifier l'abreuvoir — Brune · FR-0001",
      "Tournée — Vérifier l'abreuvoir — FR-0002",
      "Tournée — Vérifier l'abreuvoir — Pondeuses",
      "Tournée — Vérifier l'abreuvoir",
    ])
  })

  it("chaque soin attendu garde la bête ou le lot qu'il vise, pour se ranger par bâtiment", async () => {
    base.soins = [{ id: 7, type: "Tonte", datePrevue: new Date("2026-12-23T00:00:00Z"), animal: null, lot: { id: 9, nom: "Pondeuses" } }]
    base.injections = [injection({ nombreInjections: 3, numero: 2 })]
    const soins = await chargerSoinsAttendus("ferme-fictive", { horizonJours: 30, maintenant })
    expect(soins.map(({ libelle, cible, animalId, lotId, echeance }) => [libelle, cible, animalId, lotId, echeance.joursRestants])).toEqual([
      ["Tonte", "Pondeuses", null, 9, -3],
      ["Injection 2/3", "Brune · FR-0001", 1, null, 1],
    ])
  })
})
