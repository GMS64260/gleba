import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

/**
 * Ticket QA cmvnulry1 (2026-10-25) — Planification 2027, courge créée depuis la
 * rotation de la planche « v8-Marc-2010 (2) » : la fiche de la culture #1237
 * dit semis 2027-04-12 et plantation 2027-05-10, le Registre de culture 2027
 * affichait « 11 avr. ». Les radis saisis à la main étaient justes.
 *
 * Cause : `creerCulturesBatch` écrivait le minuit LOCAL de `semaineVersDate`
 * (11/04 22:00 UTC), le registre rendait l'ISO brut et l'écran le formate en
 * UTC. Scénario rejoué à Paris (fuseau du conteneur et du navigateur de la QA).
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  especeFindMany: vi.fn(),
  itpFindMany: vi.fn(),
  plancheFindMany: vi.fn(),
  cultureFindFirst: vi.fn(),
  cultureCreate: vi.fn(),
  cultureFindMany: vi.fn(),
  interventionFindMany: vi.fn(),
  fertilisationFindMany: vi.fn(),
  mouvementFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => {
  const db = {
    iTP: { findMany: mocks.itpFindMany },
    espece: { findMany: mocks.especeFindMany, findUnique: async () => ({ nom: "Courge", userId: null, partageCommunaute: false }) },
    planche: { findMany: mocks.plancheFindMany },
    culture: { findFirst: mocks.cultureFindFirst, create: mocks.cultureCreate, findMany: mocks.cultureFindMany },
    intervention: { findMany: mocks.interventionFindMany },
    fertilisation: { findMany: mocks.fertilisationFindMany },
    mouvementStockCommercial: { findMany: mocks.mouvementFindMany },
    // La création par lot pose la variété de repli de l'espèce, comme la
    // création unitaire : elle existe déjà dans ce scénario.
    variete: { findFirst: async () => ({ id: "variete-repli" }) },
    // Le lot s'exécute dans une transaction, sous verrou consultatif.
    $executeRaw: async () => 0,
    $transaction: async (lot: (tx: unknown) => Promise<unknown>) => lot(db),
  }
  return { default: db }
})
// Mock partiel : `calendrier-climat` dérive ses zones de `terroir` au chargement.
vi.mock("@/lib/terroir", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/terroir")>()),
  zoneEffectiveUser: vi.fn().mockResolvedValue(null),
}))

import { creerCulturesBatch } from "@/lib/planification"
import { GET } from "./route"

// Le fuseau est fixé au démarrage de Vitest (Paris et UTC dans les contrôles).

/** Format de l'en-tête d'une culture dans l'écran (`formatDateShort`, page /tracabilite). */
const commeLEcran = (jour: string | null) =>
  jour
    ? new Date(jour).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "2-digit", month: "short" })
    : "-"

// Semis S15 et plantation S19 : lundis 12/04 et 10/05/2027.
const ITP_COURGE = {
  id: "Courge-plein-champ",
  especeId: "Courge",
  espece: { id: "Courge", vivace: false },
  userId: null,
  zoneClimat: null,
  semaineSemis: 15,
  semainePlantation: 19,
  semaineRecolte: 33,
  semaineRecolteFin: null,
  dureeRecolte: 6,
  nbRangs: 1,
  espacement: 100,
  espacementRangs: 100,
}

const PLANCHE = { id: "cmvnulpl0000planche0002", nom: "v8-Marc-2010 (2)", largeur: 1.2, longueur: 10, cultures: [] }

/** Ligne `culture.findMany` du registre, à partir des dates stockées. */
function ligneRegistre(id: number, especeId: string, dates: { dateSemis: Date | null; datePlantation: Date | null }) {
  return {
    id,
    especeId,
    espece: { id: especeId, nom: especeId, familleId: null, type: "legume" },
    variete: null,
    itp: null,
    plancheId: PLANCHE.id,
    planche: { nom: PLANCHE.nom, surface: 12, largeur: 1.2, longueur: 10, ilot: null, type: null },
    recoltes: [],
    annee: 2027,
    ...dates,
    dateRecolte: null,
    finRecolte: null,
    semisFait: false,
    plantationFaite: false,
    recolteFaite: false,
    terminee: null,
    quantite: null,
    nbRangs: 1,
    longueur: 10,
    espacement: 100,
    notes: null,
  }
}

async function lireRegistre2027() {
  const res = await GET(new NextRequest("http://localhost/api/tracabilite/registre-culture?annee=2027"))
  expect(res.status).toBe(200)
  return res.json()
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ session: { user: { id: "u-demo" } }, error: null })
  mocks.itpFindMany.mockResolvedValue([ITP_COURGE])
  mocks.especeFindMany.mockResolvedValue([{ id: 'Courge', vivace: false }])
  mocks.plancheFindMany.mockResolvedValue([{ ...PLANCHE, cultures: [] }])
  mocks.cultureFindFirst.mockResolvedValue(null)
  mocks.cultureCreate.mockImplementation(async ({ data }) => ({ id: 1237, ...data }))
  mocks.interventionFindMany.mockResolvedValue([])
  mocks.fertilisationFindMany.mockResolvedValue([])
  mocks.mouvementFindMany.mockResolvedValue([])
})

describe("Registre de culture : semis d'une culture créée depuis la rotation (cmvnulry1)", () => {
  it("affiche la surface de la culture partielle et conserve un repli pour les anciennes fiches", async () => {
    const base = ligneRegistre(1, 'Légume témoin', { dateSemis: null, datePlantation: null })
    mocks.cultureFindMany.mockResolvedValue([
      { ...base, id: 1, longueur: 4 },
      { ...base, id: 2, longueur: null },
      { ...base, id: 3, longueur: 4, planche: { ...base.planche, surface: null } },
      { ...base, id: 4, planche: null },
    ])
    const corps = await lireRegistre2027()
    expect(corps.registre.map((c: { identification: { surface: number | null } }) => c.identification.surface))
      .toEqual([4.8, 12, 4.8, null])
  })

  it("la rotation écrit le jour seul à minuit UTC, comme une saisie de formulaire", async () => {
    const r = await creerCulturesBatch("u-demo", [{ plancheId: PLANCHE.nom, itpId: ITP_COURGE.id, annee: 2027 }])

    expect(r.created).toBe(1)
    const data = mocks.cultureCreate.mock.calls[0][0].data
    expect(data.dateSemis.toISOString()).toBe("2027-04-12T00:00:00.000Z")
    expect(data.datePlantation.toISOString()).toBe("2027-05-10T00:00:00.000Z")
    for (const champ of ["dateRecolte", "finRecolte"] as const) {
      expect(data[champ].getTime() % 86_400_000).toBe(0)
    }
  })

  it("date de la rotation → stockée → affichée « 12 avr. » au registre", async () => {
    await creerCulturesBatch("u-demo", [{ plancheId: PLANCHE.nom, itpId: ITP_COURGE.id, annee: 2027 }])
    const data = mocks.cultureCreate.mock.calls[0][0].data
    mocks.cultureFindMany.mockResolvedValue([ligneRegistre(1237, "Courge", data)])

    const corps = await lireRegistre2027()
    const courge = corps.registre[0]

    expect(courge.dates.semis).toBe("2027-04-12")
    expect(commeLEcran(courge.dates.semis)).toBe("12 avr.")
    expect(courge.chronologie.map((e: { type: string; date: string }) => [e.type, e.date])).toEqual([
      ["semis", "2027-04-12"],
      ["plantation", "2027-05-10"],
    ])
  })

  it("une culture déjà stockée à minuit local s'affiche à son jour, une saisie manuelle aussi", async () => {
    mocks.cultureFindMany.mockResolvedValue([
      // Courge #1237 telle que l'ancienne création depuis la rotation l'a stockée.
      ligneRegistre(1237, "Courge", {
        dateSemis: new Date(2027, 3, 12),
        datePlantation: new Date(2027, 4, 10),
      }),
      // Radis saisi à la main le 01/06/2027 (formulaire « AAAA-MM-JJ »).
      ligneRegistre(1240, "Radis", { dateSemis: new Date("2027-06-01T00:00:00.000Z"), datePlantation: null }),
    ])

    const corps = await lireRegistre2027()
    const [courge, radis] = corps.registre

    expect(commeLEcran(courge.dates.semis)).toBe("12 avr.")
    expect(courge.dates.plantation).toBe("2027-05-10")
    expect(commeLEcran(radis.dates.semis)).toBe("01 juin")
  })
})

// Défaut D51 de l'équipe debug : une perte de 1 kg sur une récolte de 10 kg
// scinde le lot en deux lignes de même date, et le cahier listait deux récoltes.
describe("Registre de culture : une récolte scindée reste une récolte", () => {
  // `saisie` : heure de saisie le 22/11 ; une part garde celle de son lot.
  const recolte = (id: number, quantite: number, statut: string, dateSortie: string | null, unite = "kg", origine: number | null = null, saisie = 8) => ({
    id, date: new Date("2027-11-22T00:00:00.000Z"), quantite, unite, statut,
    dateSortie: dateSortie ? new Date(dateSortie) : null,
    recolteOrigineId: origine, createdAt: new Date(Date.UTC(2027, 10, 22, saisie)), notes: null as string | null,
  })
  const chronologieDe = async (recoltes: unknown[]) => {
    const base = ligneRegistre(1, "Radis témoin", { dateSemis: null, datePlantation: null })
    mocks.cultureFindMany.mockResolvedValue([{ ...base, recoltes }])
    const registre = await lireRegistre2027()
    const culture = registre.registre[0]
    return { culture, evenements: culture.chronologie.map((e: { date: string; type: string; description: string }) => [e.date, e.type, e.description]) }
  }

  it("garde une seule récolte de 10 kg et date la perte de 1 kg", async () => {
    const { culture, evenements } = await chronologieDe([
      recolte(1, 1, "perte", "2027-11-23T00:00:00.000Z"),
      recolte(2, 9, "en_stock", null),
    ])
    expect(evenements).toEqual([
      ["2027-11-22", "recolte", "Récolte : 10 kg"],
      ["2027-11-23", "sortie", "Perte : 1 kg"],
    ])
    expect(culture.totalRecolte).toBe(10)
  })

  it("suit la lignée : deux récoltes saisies le même jour restent deux événements", async () => {
    const { evenements } = await chronologieDe([
      recolte(1, 1, "perte", "2027-11-23T00:00:00.000Z", "kg", null, 8),
      recolte(2, 9, "en_stock", null, "kg", 1, 8),
      recolte(3, 4, "en_stock", null, "kg", null, 17),
    ])
    expect(evenements).toEqual([
      ["2027-11-22", "recolte", "Récolte : 10 kg"],
      ["2027-11-22", "recolte", "Récolte : 4 kg"],
      ["2027-11-23", "sortie", "Perte : 1 kg"],
    ])
  })

  it("regroupe aussi une part d'avant la lignée, par son instant de saisie, et ne date pas une sortie sans jour connu", async () => {
    const { evenements } = await chronologieDe([
      recolte(1, 2, "don", null),
      recolte(2, 3, "en_stock", null),
      recolte(3, 12, "vendu", null, "tige", null, 17),
    ])
    expect(evenements).toEqual([
      ["2027-11-22", "recolte", "Récolte : 5 kg"],
      ["2027-11-22", "recolte", "Récolte : 12 tiges"],
    ])
  })

  it("une part redatée reste dans sa récolte, à la date de la récolte saisie", async () => {
    const { evenements } = await chronologieDe([
      recolte(1, 6, "en_stock", null),
      { ...recolte(2, 4, "en_stock", null, "kg", 1), date: new Date("2027-11-20T00:00:00.000Z") },
    ])
    expect(evenements).toEqual([["2027-11-22", "recolte", "Récolte : 10 kg"]])
  })

  // Vente partielle d'avant le 2026-11-24 : le reliquat n'a ni lignée ni
  // l'instant de saisie de son lot, seulement la note qui le cite.
  it("relie un ancien reliquat à son lot par sa note, pas une note qui cite un autre jour", async () => {
    const reliquat = (id: number, quantite: number, cite: number, date = "2027-11-22T00:00:00.000Z") => ({
      ...recolte(id, quantite, "en_stock", null, "kg", null, 17), date: new Date(date), notes: `Reliquat non vendu de la récolte #${cite}`,
    })
    const { evenements } = await chronologieDe([
      recolte(1, 3, "vendu", null),
      reliquat(2, 5, 1),
      { ...recolte(3, 2, "en_stock", null, "kg", null, 18), notes: "Reliquat de la récolte #2" },
      reliquat(4, 1, 1, "2027-11-24T00:00:00.000Z"),
    ])
    expect(evenements).toEqual([
      ["2027-11-22", "recolte", "Récolte : 10 kg"],
      ["2027-11-24", "recolte", "Récolte : 1 kg"],
    ])
  })
})


// Revue du 2026-12-19 : une vivace binée dans l'année sans jalon ni pesée de
// l'année sortait du cahier ; une perte sur un lot déjà livré en partie par un
// bon (sortie par le journal, le lot garde son statut) n'y figurait pas.
describe("Registre de culture : interventions de l'année et sorties du journal", () => {
  const debut2027 = new Date(2027, 0, 1)
  const fin2027 = new Date(2027, 11, 31, 23, 59, 59)
  const lot = (id: number, quantite: number, unite = "kg") => ({
    id, date: new Date("2027-09-01T00:00:00.000Z"), quantite, unite, statut: "en_stock", dateSortie: null,
    recolteOrigineId: null, createdAt: new Date("2027-09-01T08:00:00.000Z"), notes: null as string | null,
  })
  const evenements = (culture: { chronologie: Array<{ date: string; type: string; description: string }> }) =>
    culture.chronologie.map((e) => [e.date, e.type, e.description])

  it("une perte, un don de caisse et un écart passés par le journal figurent au cahier, à leur jour", async () => {
    const base = ligneRegistre(1, "Radis témoin", { dateSemis: null, datePlantation: null })
    mocks.cultureFindMany.mockResolvedValue([{ ...base, recoltes: [lot(11, 10)] }])
    mocks.mouvementFindMany.mockResolvedValue([
      { recolteId: 11, nature: "perte", quantite: 2, date: new Date("2027-09-10T00:00:00.000Z") },
      { recolteId: 11, nature: "caisse_don", quantite: 0.5, date: new Date(2027, 8, 12, 18, 30) },
      { recolteId: 11, nature: "ecart", quantite: 0.25, date: new Date("2027-09-14T00:00:00.000Z") },
    ])
    const registre = await lireRegistre2027()
    expect(evenements(registre.registre[0])).toEqual([
      ["2027-09-01", "recolte", "Récolte : 10 kg"],
      ["2027-09-10", "sortie", "Perte : 2 kg"],
      ["2027-09-12", "sortie", "Don : 0,5 kg"],
      ["2027-09-14", "sortie", "Écart d’inventaire : 0,25 kg"],
    ])
    expect(registre.registre[0].totalRecolte).toBe(10)
    const [{ where }] = mocks.mouvementFindMany.mock.calls[0]
    expect(where.userId).toBe("u-demo")
    expect(where.recolteId).toEqual({ in: [11] })
    expect(where.quantite).toEqual({ gt: 0 })
    expect(where.nature.in).toEqual(expect.arrayContaining(["perte", "don", "consomme", "ecart", "caisse_perte", "caisse_don", "caisse_personnel", "caisse_transformation"]))
    expect(where.nature.in).not.toContain("livraison")
  })

  it("une sortie du journal garde l'unité du lot, et une culture sans lot ne lit pas le journal", async () => {
    const base = ligneRegistre(1, "Dahlia témoin", { dateSemis: null, datePlantation: null })
    mocks.cultureFindMany.mockResolvedValue([{ ...base, recoltes: [lot(12, 40, "tige")] }])
    mocks.mouvementFindMany.mockResolvedValue([{ recolteId: 12, nature: "perte", quantite: 3, date: new Date("2027-09-10T00:00:00.000Z") }])
    expect(evenements((await lireRegistre2027()).registre[0])).toContainEqual(["2027-09-10", "sortie", "Perte : 3 tiges"])

    mocks.mouvementFindMany.mockClear()
    mocks.cultureFindMany.mockResolvedValue([base])
    await lireRegistre2027()
    expect(mocks.mouvementFindMany).not.toHaveBeenCalled()
  })

  it("une culture qui porte une intervention réalisée de l'année entre au cahier", async () => {
    mocks.interventionFindMany.mockImplementation(async (args: { distinct?: unknown }) => (args.distinct ? [{ cultureId: 42 }, { cultureId: null }] : []))
    mocks.cultureFindMany.mockResolvedValue([])
    await lireRegistre2027()
    const lecturePrealable = mocks.interventionFindMany.mock.calls.find(([args]) => args.distinct)?.[0]
    expect(lecturePrealable.where).toEqual({ userId: "u-demo", fait: true, date: { gte: debut2027, lte: fin2027 }, cultureId: { not: null } })
    expect(mocks.cultureFindMany.mock.calls[0][0].where.OR).toContainEqual({ id: { in: [42] } })
  })

  it("filtrée par son identifiant, la culture binée dans l'année reste au cahier", async () => {
    mocks.interventionFindMany.mockImplementation(async (args: { distinct?: unknown }) => (args.distinct ? [{ cultureId: 42 }] : []))
    mocks.cultureFindMany.mockResolvedValue([])
    const res = await GET(new NextRequest("http://localhost/api/tracabilite/registre-culture?annee=2027&cultureId=42"))
    expect(res.status).toBe(200)
    const lecturePrealable = mocks.interventionFindMany.mock.calls.find(([args]) => args.distinct)?.[0]
    expect(lecturePrealable.where.cultureId).toBe(42)
    const where = mocks.cultureFindMany.mock.calls[0][0].where
    expect(where.id).toBe(42)
    expect(where.OR).toContainEqual({ id: { in: [42] } })
  })

  it("un apport de la table des fertilisations s'arrête à la fin du dernier jour de la culture", async () => {
    const base = { ...ligneRegistre(1, "Radis témoin", { dateSemis: new Date("2027-03-01T00:00:00.000Z"), datePlantation: null }), finRecolte: new Date("2027-04-30T00:00:00.000Z") }
    mocks.cultureFindMany.mockResolvedValue([base])
    await lireRegistre2027()
    expect(mocks.fertilisationFindMany.mock.calls[0][0].where.date).toEqual({ gte: debut2027, lte: new Date("2027-04-30T23:59:59.999Z") })
  })

  it("une vivace dont la récolte a fini une année antérieure garde les apports de l'année", async () => {
    const vivace = { ...ligneRegistre(2, "Asperge témoin", { dateSemis: null, datePlantation: new Date("2025-04-10T00:00:00.000Z") }), finRecolte: new Date("2026-06-15T00:00:00.000Z") }
    mocks.cultureFindMany.mockResolvedValue([vivace])
    await lireRegistre2027()
    expect(mocks.fertilisationFindMany.mock.calls[0][0].where.date).toEqual({ gte: debut2027, lte: fin2027 })
  })
})

/**
 * Une intervention saisie sur la planche, sans culture précise, revient à la
 * culture qui occupait la planche ce jour-là.
 */
describe("Registre de culture : interventions saisies sur la planche seule", () => {
  type Bornes = { gte?: Date; lte?: Date; lt?: Date }
  type Ligne = { id: number; type: string; date: Date; produitPhyto?: string }
  const dans = (d: Date, b: Bornes) => (!b.gte || d >= b.gte) && (!b.lte || d <= b.lte) && (!b.lt || d < b.lt)
  /** Applique le filtre envoyé à la base aux lignes « planche seule » du scénario. */
  const surLaPlanche = (lignes: Ligne[]) => {
    mocks.interventionFindMany.mockImplementation(async ({ where, distinct }) => {
      if (distinct) return []
      const planche = where.OR.find((c: { plancheId?: string }) => c.plancheId === PLANCHE.id)
      return lignes.filter((l) =>
        planche && dans(l.date, where.date) && dans(l.date, planche.date) &&
        !(planche.NOT && l.type === planche.NOT.type && dans(l.date, planche.NOT.date)))
    })
  }
  const jourUtc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
  const cuivre = (id: number, date: Date): Ligne => ({ id, type: "traitement_phyto", date, produitPhyto: "Bouillie bordelaise" })
  const recolte = (id: number, iso: string) => ({
    id, date: jourUtc(iso), quantite: 12, unite: "kg", statut: "en_stock", dateSortie: null,
    recolteOrigineId: null, createdAt: jourUtc(iso), prixKg: null, prixTotal: null, notes: null,
  })
  const traites = async () => (await lireRegistre2027()).registre[0].traitementsPhyto.map((x: { date: string }) => x.date)

  it("une tomate récoltée jusqu'en septembre garde le traitement d'août, sans prendre celui de la salade d'avril", async () => {
    // Semée en pépinière en février, plantée le 10 mai ; récolte prévue mi-juillet, sans fin saisie.
    const tomate = { ...ligneRegistre(1, "Tomate", { dateSemis: jourUtc("2027-02-15"), datePlantation: jourUtc("2027-05-10") }), dateRecolte: jourUtc("2027-07-15") }
    mocks.cultureFindMany.mockResolvedValue([{ ...tomate, recoltes: [recolte(1, "2027-07-20"), recolte(2, "2027-09-12")] }])
    surLaPlanche([
      cuivre(1, jourUtc("2027-04-10")),
      { id: 2, type: "travail_sol", date: jourUtc("2027-05-05") },
      cuivre(3, jourUtc("2027-06-15")),
      cuivre(4, jourUtc("2027-08-20")),
      cuivre(5, jourUtc("2027-10-05")),
    ])
    const { registre } = await lireRegistre2027()
    expect(registre[0].traitementsPhyto.map((x: { date: string }) => x.date)).toEqual(["2027-06-15", "2027-08-20"])
    // La préparation du sol avant la plantation reste à la culture.
    expect(registre[0].interventions.map((x: { date: string }) => x.date)).toEqual(["2027-05-05"])
  })

  it("le dernier jour compte en entier, le lendemain non", async () => {
    const radis = { ...ligneRegistre(1, "Radis", { dateSemis: jourUtc("2027-03-01"), datePlantation: null }), dateRecolte: jourUtc("2027-04-10"), finRecolte: jourUtc("2027-04-30") }
    mocks.cultureFindMany.mockResolvedValue([radis])
    surLaPlanche([cuivre(1, new Date("2027-04-30T08:30:00.000Z")), cuivre(2, jourUtc("2027-05-01"))])
    expect(await traites()).toEqual(["2027-04-30"])
  })

  it("une vivace en place garde les traitements faits après sa récolte", async () => {
    const asperge = ligneRegistre(1, "Asperge", { dateSemis: null, datePlantation: jourUtc("2024-04-10") })
    mocks.cultureFindMany.mockResolvedValue([{
      ...asperge, espece: { ...asperge.espece, vivace: true }, dateRecolte: jourUtc("2027-04-15"), finRecolte: jourUtc("2027-06-15"),
    }])
    surLaPlanche([cuivre(1, jourUtc("2027-08-05"))])
    expect(await traites()).toEqual(["2027-08-05"])
  })

  it("une culture finie l'an passé ne prend pas les traitements de la suivante", async () => {
    const chou = { ...ligneRegistre(1, "Chou", { dateSemis: null, datePlantation: jourUtc("2026-07-01") }), dateRecolte: jourUtc("2026-11-15") }
    mocks.cultureFindMany.mockResolvedValue([chou])
    surLaPlanche([cuivre(1, jourUtc("2027-06-15"))])
    expect(await traites()).toEqual([])
  })
})

describe("Registre de culture : produit, quantité et lot employés (FB-ZXSYC3)", () => {
  it("les montre pour un apport noté en intervention et pour un traitement, sans texte vide", async () => {
    mocks.cultureFindMany.mockResolvedValue([ligneRegistre(1, "Radis témoin", { dateSemis: null, datePlantation: null })])
    const vide = { description: null, produitPhyto: null, numAMM: null, doseAppliquee: null, uniteDose: null, surfaceTraitee: null, dar: null, cibleTraitement: null, conditionsMeteo: null, intrantNom: null, intrantQuantite: null, intrantUnite: null, intrantNumLot: null, dureeMinutes: null, notes: null }
    const le = (jour: string) => new Date(`2027-${jour}T00:00:00.000Z`)
    mocks.interventionFindMany.mockImplementation(async (args: { distinct?: unknown }) => (args.distinct ? [] : [
      { ...vide, id: 1, date: le("03-01"), type: "fertilisation", intrantNom: "Compost forestier", intrantQuantite: 4.5, intrantUnite: "kg", intrantNumLot: "LOT-FICTIF" },
      { ...vide, id: 2, date: le("03-02"), type: "desherbage" },
      { ...vide, id: 3, date: le("03-03"), type: "traitement_phyto", produitPhyto: "Produit fictif", doseAppliquee: 2.5, uniteDose: "L/ha", numAMM: "0000000" },
    ]))
    const { registre } = await lireRegistre2027()
    expect(registre[0].chronologie.map((e: { description: string; precision?: string }) => [e.description, e.precision])).toEqual([
      ["Fertilisation", "Compost forestier, 4,5 kg, lot LOT-FICTIF"],
      ["Désherbage", undefined],
      ["Produit fictif", "AMM 0000000, 2,5 L/ha"],
    ])
  })
})

describe("Registre de culture : ce qu'une fertilisation apporte", () => {
  const sansEspaceInsecable = (texte?: string) => texte?.replace(/[\u00a0\u202f]/g, " ")
  const compost = { id: "Compost témoin", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null }
  const vide = { description: null, produitPhyto: null, numAMM: null, doseAppliquee: null, uniteDose: null, surfaceTraitee: null, dar: null, cibleTraitement: null, conditionsMeteo: null, intrantNom: null, intrantQuantite: null, intrantUnite: null, intrantNumLot: null, dureeMinutes: null, notes: null, fertilisant: null }
  const le = (jour: string) => new Date(`2027-${jour}T00:00:00.000Z`)

  it("écrit les kilos d'azote, de phosphore et de potasse d'une fertilisation reliée au catalogue", async () => {
    mocks.cultureFindMany.mockResolvedValue([ligneRegistre(1, "Radis témoin", { dateSemis: null, datePlantation: null })])
    mocks.interventionFindMany.mockImplementation(async (args: { distinct?: unknown }) => (args.distinct ? [] : [
      { ...vide, id: 1, date: le("03-01"), type: "fertilisation", intrantNom: "Compost témoin", intrantQuantite: 20, intrantUnite: "kg", intrantNumLot: "LOT-FICTIF", fertilisant: compost },
      // Sans conversion possible en kilos, rien n'est affirmé.
      { ...vide, id: 2, date: le("03-02"), type: "fertilisation", intrantNom: "Compost témoin", intrantQuantite: 2, intrantUnite: "m3", fertilisant: compost },
      // Un paillage ne compte pas, même relié par erreur à une fiche.
      { ...vide, id: 3, date: le("03-03"), type: "paillage", intrantNom: "Compost témoin", intrantQuantite: 20, intrantUnite: "kg", fertilisant: compost },
    ]))
    const { registre } = await lireRegistre2027()
    expect(registre[0].chronologie.map((e: { precision?: string }) => sansEspaceInsecable(e.precision))).toEqual([
      "Compost témoin, 20 kg, soit N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg, lot LOT-FICTIF",
      "Compost témoin, 2 m³",
      "Compost témoin, 20 kg",
    ])
  })

  it("fait de même pour une fertilisation importée, sans écrire zéro pour une teneur inconnue", async () => {
    mocks.cultureFindMany.mockResolvedValue([ligneRegistre(1, "Radis témoin", { dateSemis: null, datePlantation: null })])
    mocks.fertilisationFindMany.mockResolvedValue([
      { id: 1, date: le("02-10"), quantite: 100, notes: null, fertilisant: { ...compost, p: null } },
      { id: 2, date: le("02-11"), quantite: 10, notes: null, fertilisant: { ...compost, n: null, p: null, k: null } },
    ])
    const { registre } = await lireRegistre2027()
    const [connue, inconnue] = registre[0].chronologie
    expect(sansEspaceInsecable(connue.precision)).toBe("N 1,5 kg · P₂O₅ non compté · K₂O 1,2 kg")
    expect(connue.details.npk).toBe("1,5-?-1,2")
    expect(inconnue.precision).toBeUndefined()
    expect(inconnue.details.npk).toBe("?-?-?")
    expect(registre[0].fertilisations.map((f: { npk: string }) => f.npk)).toEqual(["1,5-?-1,2", "?-?-?"])
  })

  it("garde sur la culture la fumure de fond notée au journal avant le semis, comme une fertilisation importée", async () => {
    const radis = { ...ligneRegistre(1, "Radis témoin", { dateSemis: le("03-01"), datePlantation: null }), finRecolte: le("04-30") }
    mocks.cultureFindMany.mockResolvedValue([radis])
    await lireRegistre2027()
    const lecture = mocks.interventionFindMany.mock.calls.find(([args]) => !args.distinct)?.[0]
    expect(lecture.where.OR).toContainEqual({
      // Par identifiant, ou par le nom que d'anciennes lignes ont gardé.
      plancheId: { in: [PLANCHE.id, PLANCHE.nom] }, cultureId: null,
      type: { equals: "fertilisation", mode: "insensitive" },
      date: { gte: new Date(2027, 0, 1), lte: new Date("2027-04-30T23:59:59.999Z") },
    })
    expect(lecture.select.fertilisant).toEqual({ select: { id: true, nom: true, type: true, densite: true, n: true, p: true, k: true, nDisponiblePct: true } })
  })
})

describe("Registre de culture : à quelle culture revient un apport noté sur la planche", () => {
  type Bornes = { gte?: Date; lte?: Date; lt?: Date }
  type Clause = { cultureId?: number | null; plancheId?: string | { in: string[] }; type?: string | { equals: string }; date?: Bornes; NOT?: { type: string; date: Bornes } }
  type Ligne = { id: number; date: Date; plancheId: string }
  const dans = (d: Date, b?: Bornes) => !b || ((!b.gte || d >= b.gte) && (!b.lte || d <= b.lte) && (!b.lt || d < b.lt))
  const le = (jour: string) => new Date(`2027-${jour}T00:00:00.000Z`)
  const compost = { id: "Compost témoin", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null }
  const vide = { description: null, produitPhyto: null, numAMM: null, doseAppliquee: null, uniteDose: null, surfaceTraitee: null, dar: null, cibleTraitement: null, conditionsMeteo: null, intrantNumLot: null, dureeMinutes: null, notes: null }
  const auJournal = (id: number, jour: string, plancheId = PLANCHE.id): Ligne & Record<string, unknown> => ({
    ...vide, id, date: le(jour), plancheId, cultureId: null, type: "fertilisation",
    intrantNom: "Compost témoin", intrantQuantite: 20, intrantUnite: "kg", fertilisant: compost,
  })
  const importee = (id: number, jour: string) => ({ id, date: le(jour), quantite: 100, notes: null, fertilisant: compost })
  /** La base ne rend que ce que le filtre envoyé laisse passer, pour des lignes notées sur la planche seule. */
  const enBase = (journal: ReturnType<typeof auJournal>[], imports: ReturnType<typeof importee>[] = []) => {
    mocks.interventionFindMany.mockImplementation(async ({ where, distinct }: { where: { date: Bornes; OR: Clause[] }; distinct?: unknown }) => {
      if (distinct) return []
      return journal.filter((l) => dans(l.date, where.date) && where.OR.some((c) => {
        if (c.cultureId !== null) return false
        const planches = typeof c.plancheId === "string" ? [c.plancheId] : c.plancheId?.in ?? []
        const type = typeof c.type === "string" ? c.type : c.type?.equals
        return planches.includes(l.plancheId) && (!type || type === "fertilisation") && dans(l.date, c.date)
      }))
    })
    mocks.fertilisationFindMany.mockImplementation(async ({ where }: { where: { date: Bornes } }) => imports.filter((f) => dans(f.date, where.date)))
  }
  const radis = { ...ligneRegistre(1, "Radis", { dateSemis: le("03-01"), datePlantation: null }), dateRecolte: le("04-15"), finRecolte: le("04-30") }
  const tomate = { ...ligneRegistre(2, "Tomate", { dateSemis: le("06-01"), datePlantation: null }), dateRecolte: le("09-01"), finRecolte: le("09-30") }
  const poireau = { ...ligneRegistre(3, "Poireau", { dateSemis: le("10-10"), datePlantation: null }), dateRecolte: le("12-20") }
  const apports = async () => {
    const { registre, stats } = await lireRegistre2027()
    const de = (id: number) => registre.find((c: { id: number }) => c.id === id).chronologie
      .filter((e: { type: string }) => e.type === "fertilisation").map((e: { date: string }) => e.date)
    return { de, stats }
  }

  it("le compost épandu au pied des radis en mars ne s'inscrit pas au cahier des tomates semées en juin", async () => {
    mocks.cultureFindMany.mockResolvedValue([radis, tomate])
    enBase([auJournal(1, "03-20")], [importee(7, "03-21")])
    const { de } = await apports()
    expect(de(1)).toEqual(["2027-03-20", "2027-03-21"])
    expect(de(2)).toEqual([])
  })

  it("sur planche nue, l'apport d'avant semis revient à la culture qu'il prépare, pas à celle d'après", async () => {
    mocks.cultureFindMany.mockResolvedValue([radis, tomate, poireau])
    // Février : avant toute culture. Mai : entre les radis et les tomates.
    enBase([auJournal(1, "02-10"), auJournal(2, "05-15")], [importee(7, "05-16")])
    const { de } = await apports()
    expect(de(1)).toEqual(["2027-02-10"])
    expect(de(2)).toEqual(["2027-05-15", "2027-05-16"])
    expect(de(3)).toEqual([])
  })

  it("une tomate encore en pépinière ne prend pas l'apport fait sur la culture en place", async () => {
    const enPepiniere = { ...tomate, dateSemis: le("02-15"), datePlantation: le("06-01") }
    mocks.cultureFindMany.mockResolvedValue([radis, enPepiniere])
    enBase([auJournal(1, "03-20"), auJournal(2, "05-15")])
    const { de } = await apports()
    expect(de(1)).toEqual(["2027-03-20"])
    expect(de(2)).toEqual(["2027-05-15"])
  })

  it("deux cultures qui partagent la planche ce jour-là notent toutes deux l'apport", async () => {
    const basilic = { ...ligneRegistre(4, "Basilic", { dateSemis: le("06-10"), datePlantation: null }), dateRecolte: le("08-01"), finRecolte: le("09-15") }
    mocks.cultureFindMany.mockResolvedValue([tomate, basilic])
    enBase([auJournal(1, "07-01")])
    const { de } = await apports()
    expect(de(2)).toEqual(["2027-07-01"])
    expect(de(4)).toEqual(["2027-07-01"])
  })

  it("retrouve la fertilisation d'une ancienne ligne qui désigne la planche par son nom", async () => {
    mocks.cultureFindMany.mockResolvedValue([tomate])
    enBase([auJournal(1, "06-20", PLANCHE.nom)])
    const { de } = await apports()
    expect(de(2)).toEqual(["2027-06-20"])
  })

  it("garde sur la culture l'apport qu'on lui a expressément attribué, quel que soit le jour", async () => {
    mocks.cultureFindMany.mockResolvedValue([radis, tomate])
    mocks.interventionFindMany.mockImplementation(async ({ where, distinct }: { where: { OR: Clause[] }; distinct?: unknown }) =>
      distinct ? [] : where.OR.some((c) => c.cultureId === 2) ? [{ ...auJournal(1, "03-20"), cultureId: 2 }] : [])
    const { de } = await apports()
    expect(de(2)).toEqual(["2027-03-20"])
    expect(de(1)).toEqual([])
  })
})
