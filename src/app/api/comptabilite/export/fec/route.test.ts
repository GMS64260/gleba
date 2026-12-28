/**
 * Export FEC — suivi des ventes générées (ticket cmvgdzsf7, revue du 2026-10-20).
 *
 * Le formulaire « Règlement et pièce » de Transactions > Revenus écrit le
 * règlement et la pièce sur le MIROIR `VenteManuelle` d'une ligne dérivée
 * (vente d'élevage 167 → miroir 909, bois 34 → miroir 910 sur la démo). Le FEC
 * exclut ces miroirs et réinjecte la SOURCE brute : il sortait `ELEV-167` /
 * `BOIS-34` sans mode de règlement, quelle que soit la pièce saisie. Il relit
 * désormais le suivi du miroir (`chargerSuiviDesSources`).
 *
 * Cas repris du test de revue (`route.revue.test.ts`, supprimé). Le mock de
 * `venteManuelle.findMany` évalue le `where` réel de chaque requête (compte,
 * dates, `auto`, `OR` par type, par source ou par id) au lieu de renvoyer ce
 * qu'on veut ; celui de la revue ne connaissait que la forme de la première.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type Ligne = Record<string, unknown>

const etat = vi.hoisted(() => ({
  recoltes: [] as Array<Record<string, unknown>>,
  miroirs: [] as Array<Record<string, unknown>>,
  ventesElevage: [] as Array<Record<string, unknown>>,
  abattages: [] as Array<Record<string, unknown>>,
  // Lots de bois et produits de la boutique désignés par une ligne de facture.
  lotsBois: [] as Array<Record<string, unknown>>,
  produitsBoutique: [] as Array<Record<string, unknown>>,
}))

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  venteManuelleFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    cibleReglement: { findMany: vi.fn().mockResolvedValue([]) },
    reglement: { findMany: vi.fn().mockResolvedValue([]) },
    operationBancaire: { findMany: vi.fn().mockResolvedValue([]) },
    virementBancaire: { findMany: vi.fn().mockResolvedValue([]) },
    regimeTvaPeriode: { findMany: vi.fn().mockResolvedValue([]) },
    exploitation: {
      findUnique: vi.fn().mockResolvedValue({ siren: "123456789", territoire: null, regimeTva: "reel-simplifie" }),
    },
    venteManuelle: { findMany: mocks.venteManuelleFindMany },
    depenseManuelle: { findMany: vi.fn().mockResolvedValue([]) },
    immobilisation: { findMany: vi.fn().mockResolvedValue([]) },
    emprunt: { findMany: vi.fn().mockResolvedValue([]) },
    inventaireStock: { findMany: vi.fn().mockResolvedValue([]) },
    clotureExercice: { findMany: vi.fn().mockResolvedValue([]) },
    facture: { findMany: vi.fn().mockResolvedValue([]) },
    productionBois: {
      // Avec `where.id` : lots relus pour classer une ligne de facture liée.
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => (where.id ? etat.lotsBois.filter((b) => correspond(b, where)) : [
        { id: 34, date: new Date("2026-10-20"), dateVente: new Date("2026-10-20"), prixVente: 450, qualiteBois: null, numLot: null, arbre: { espece: "Châtaignier", nom: "Châtaignier" }, clientNom: null, statut: "vendu" },
      ])),
    },
    produitBoutique: { findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => etat.produitsBoutique.filter((p) => correspond(p, where))) },
    recolteArbre: { findMany: vi.fn().mockResolvedValue([]) },
    venteProduit: { findMany: vi.fn(async () => etat.ventesElevage) },
    recolte: { findMany: vi.fn(async ({ where }) => etat.recoltes.filter(r => correspond(r, where))) },
    abattage: { findMany: vi.fn(async () => etat.abattages) },
  },
}))

import { GET } from "./route"

/** Évalue un `where` Prisma simple : égalité, `in`, `not`, bornes de date, `OR`. */
function correspond(ligne: Ligne, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([champ, condition]) => {
    if (champ === "OR") return (condition as Array<Record<string, unknown>>).some((c) => correspond(ligne, c))
    const valeur = ligne[champ]
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      const c = condition as { in?: unknown[]; not?: unknown; gte?: Date; lte?: Date }
      if (c.in && !c.in.includes(valeur)) return false
      if ("not" in c && valeur === c.not) return false
      if (c.gte && (valeur as Date) < c.gte) return false
      if (c.lte && (valeur as Date) > c.lte) return false
      return true
    }
    return valeur === condition
  })
}

/** Lignes du FEC exporté, par nom de colonne. */
async function exporter(): Promise<Array<Record<string, string>>> {
  const res = await GET(new NextRequest("http://localhost/api/comptabilite/export/fec?exercice=2026"))
  expect(res.status).toBe(200)
  const [entete, ...lignes] = (await res.text()).trim().split("\n").map((l) => l.split("\t"))
  return lignes.map((l) => Object.fromEntries(entete.map((col, i) => [col, l[i]])))
}

const venteOeufs = (paye: boolean) => ({
  id: 167, date: new Date("2026-10-20"), type: "oeufs", description: "v8 Œufs marché", quantite: 72, unite: "œuf", prixTotal: 86.4, tauxTVA: 5.5, client: null, paye, factureId: null,
})

const miroir = (m: Ligne) => ({
  userId: "u1", auto: true, date: new Date("2026-10-20"), clientNom: null, paye: true, notes: null, ...m,
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "u1" } } })
  etat.ventesElevage = [venteOeufs(true)]
  etat.recoltes = []
  etat.abattages = []
  etat.lotsBois = []
  etat.produitsBoutique = []
  // État APRÈS l'enregistrement du formulaire « Règlement et pièce » (PATCH ventes-manuelles).
  etat.miroirs = [
    miroir({ id: 909, sourceType: "vente_produit", sourceId: 167, description: "v8 Œufs marché", categorie: "oeufs", montant: 86.4, montantHT: 81.9, montantTVA: 4.5, tauxTVA: 5.5, modeReglement: "Chèque", numeroPiece: "CHQ-0042" }),
    miroir({ id: 910, sourceType: "production_bois", sourceId: 34, description: "Vente bois", categorie: "bois", montant: 450, montantHT: 409.09, montantTVA: 40.91, tauxTVA: 10, modeReglement: "Virement", numeroPiece: "VIR-12" }),
  ]
  mocks.venteManuelleFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    etat.miroirs.filter((m) => correspond(m, where)),
  )
})

describe("GET /api/comptabilite/export/fec — suivi des ventes générées", () => {
  it("vente d'élevage 167 (miroir 909) : la pièce CHQ-0042 figure au FEC", async () => {
    const lignes = await exporter()
    const ecriture = lignes.filter((l) => l.PieceRef === "CHQ-0042")
    expect(ecriture.length).toBeGreaterThan(0)
    // La référence de la source reste lisible dans le libellé.
    expect(ecriture[0].EcritureLib).toContain("ELEV-167")
    // Chèque encaissé : banque, journal de banque.
    expect(ecriture.find((l) => l.Debit !== "0,00")?.CompteNum).toBe("512100")
    expect(ecriture[0].JournalCode).toBe("BQ")
  })

  it("vente de bois 34 (miroir 910) : la pièce VIR-12 figure au FEC", async () => {
    const lignes = await exporter()
    expect(lignes.some((l) => l.PieceRef === "VIR-12")).toBe(true)
    expect(lignes.some((l) => l.PieceRef === "BOIS-34")).toBe(false)
  })

  it("sans pièce saisie, garde la référence technique et ne lit que les miroirs du compte", async () => {
    etat.miroirs = [
      miroir({ id: 909, sourceType: "vente_produit", sourceId: 167, modeReglement: null, numeroPiece: null }),
      // Même source chez un autre compte : jamais lue.
      miroir({ id: 999, userId: "u2", sourceType: "production_bois", sourceId: 34, modeReglement: "Virement", numeroPiece: "AUTRE-COMPTE" }),
    ]

    const lignes = await exporter()

    expect(lignes.some((l) => l.PieceRef === "ELEV-167")).toBe(true)
    expect(lignes.some((l) => l.PieceRef === "BOIS-34")).toBe(true)
    expect(lignes.some((l) => l.PieceRef === "AUTRE-COMPTE")).toBe(false)
    const lecture = mocks.venteManuelleFindMany.mock.calls.find(([args]) => args.select)?.[0]
    expect(lecture.where).toMatchObject({ userId: "u1", auto: true })
  })

  it("un mode bancaire saisi sur une vente impayée laisse la créance en 411", async () => {
    etat.ventesElevage = [venteOeufs(false)]
    etat.miroirs = [
      miroir({ id: 909, sourceType: "vente_produit", sourceId: 167, paye: false, modeReglement: "Virement", numeroPiece: "VIR-99" }),
    ]

    const lignes = await exporter()
    const ecriture = lignes.filter((l) => l.PieceRef === "VIR-99")

    expect(ecriture.find((l) => l.Debit !== "0,00")?.CompteNum).toBe("411000")
    expect(ecriture.some((l) => l.CompteNum === "512100")).toBe(false)
    expect(ecriture[0].JournalCode).toBe("VE")
  })
})

it('une ancienne récolte au PU seul produit une écriture équilibrée de 20 euros', async () => {
  const r = { id: 7, userId: 'u1', statut: 'vendu', factureId: null, quantite: 10,
    prixKg: 2, prixTotal: null, date: new Date('2026-06-01'), dateVente: new Date('2026-06-02'),
    especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Marché' }
  etat.recoltes = [r, { ...r, id: 8, factureId: 42 }, { ...r, id: 9, userId: 'autre' }]
  const lignes = (await exporter()).filter(l => l.PieceRef.startsWith('RECOLTE-'))
  const montant = (s: string) => Number(s.replace(',', '.'))
  expect(lignes.length).toBeGreaterThan(0)
  expect(lignes.every(l => l.PieceRef === 'RECOLTE-7')).toBe(true)
  expect(lignes.reduce((s,l) => s + montant(l.Debit),0)).toBeCloseTo(20,2)
  expect(lignes.reduce((s,l) => s + montant(l.Credit),0)).toBeCloseTo(20,2)
})

it('le FEC conserve aussi la dernière seconde de l’exercice civil de Paris', async () => {
  etat.recoltes = [{ id: 7, userId: 'u1', statut: 'vendu', factureId: null, quantite: 10, prixKg: 2,
    prixTotal: 20, date: new Date('2026-12-31T22:59:59.500Z'), dateVente: new Date('2026-12-31T22:59:59.500Z'),
    especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Marché' }]
  expect((await exporter()).some(l => l.PieceRef === 'RECOLTE-7')).toBe(true)
})

// Décision du 2026-10-30 : une vente d'abattage est présumée payée ; seul un
// dépointage saisi sur son miroir la laisse en créance. Réglée sans mode
// connu, la contrepartie reste le tiers au journal de banque (`contrepartieReglement`).
it.each([
  ['sans miroir, présumée payée sans mode', null, '411000', 'BQ'],
  ['pointée payée par virement', { paye: true, modeReglement: 'Virement' }, '512100', 'BQ'],
  ['dépointée sur son miroir', { paye: false, modeReglement: 'Virement' }, '411000', 'VE'],
])('une vente d’abattage %s', async (_cas, pointage, compte, journal) => {
  etat.ventesElevage = []
  etat.abattages = [{ id: 31, userId: 'u1', date: new Date('2026-10-28'), prixVente: 100, poidsCarcasse: null, factureId: null, annule: false, destination: 'vente' }]
  etat.miroirs = pointage ? [miroir({ id: 911, sourceType: 'abattage', sourceId: 31, montant: 100, numeroPiece: null, ...pointage })] : []
  const ecriture = (await exporter()).filter((l) => l.PieceRef === 'ABATT-31')
  expect(ecriture.find((l) => l.Debit !== '0,00')?.CompteNum).toBe(compte)
  expect(ecriture[0].JournalCode).toBe(journal)
})

// Revue du 2026-11-04 — une vente de récolte dépointée sur son miroir restait
// exportée encaissée (512) : `paye: true` écrasait le pointage du miroir.
it.each([
  ['pointée payée', true, 'BQ'],
  ['dépointée sur son miroir', false, 'VE'],
])('une vente de récolte %s suit le pointage de son miroir', async (_cas, paye, journal) => {
  etat.ventesElevage = []
  etat.recoltes = [{ id: 7, userId: 'u1', statut: 'vendu', factureId: null, quantite: 10, prixKg: 2,
    prixTotal: 20, date: new Date('2026-06-01'), dateVente: new Date('2026-06-02'),
    especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Restaurant' }]
  etat.miroirs = [miroir({ id: 912, sourceType: 'recolte', sourceId: 7, montant: 20, numeroPiece: null, paye, modeReglement: paye ? 'Virement' : null })]
  const ecriture = (await exporter()).filter((l) => l.PieceRef === 'RECOLTE-7')
  expect(ecriture[0].JournalCode).toBe(journal)
  expect(ecriture.find((l) => l.Debit !== '0,00')?.CompteNum).toBe(paye ? '512100' : '411000')
})

// Revue du 2026-12-19 : « radis » n'est pas dans les mots du classement par
// libellé ; la même vente sortait au 701100 sans facture et au 708000 avec.
it('la facture née d’une récolte de radis sort au 701100, comme la vente sans facture', async () => {
  const db = (await import('@/lib/prisma')).default as unknown as { facture: { findMany: ReturnType<typeof vi.fn> } }
  db.facture.findMany.mockResolvedValueOnce([{
    id: 42, userId: 'u1', numero: 'F-2026-0001', type: 'facture', date: new Date('2026-06-02'), statut: 'payee',
    clientId: null, clientNom: 'Marché', totalHT: 18.96, totalTVA: 1.04, totalTTC: 20, totauxParTauxTva: null,
    modePaiement: 'especes', factureOrigineId: null, emetteurSnapshot: { devise: 'EUR', territoire: 'METROPOLE' },
    lignes: [{ description: 'Radis', montantHT: 18.96, montantTVA: 1.04, tauxTVA: 5.5 }],
    ventesProduits: [], abattages: [], recoltesArbres: [], productionsBois: [],
  }])
  etat.recoltes = [{ id: 8, userId: 'u1', statut: 'vendu', factureId: 42, quantite: 10, prixKg: 2, prixTotal: 20,
    date: new Date('2026-06-01'), dateVente: new Date('2026-06-02'), especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Marché' }]
  const lignes = (await exporter()).filter((l) => l.PieceRef === 'F-2026-0001')
  expect(lignes.length).toBeGreaterThan(0)
  expect(lignes.some((l) => l.CompteNum === '701100')).toBe(true)
  expect(lignes.some((l) => l.CompteNum === '708000')).toBe(false)
})

// Revue du 2026-12-19 : un bon de livraison facturé ou une facture saisie
// depuis les stocks recopie le lien de stock sur chaque ligne sans poser
// `Recolte.factureId`. Le FEC classait ces lignes par les mots du libellé :
// radis, pélardon ou bleu partaient au 708000.
describe('GET /api/comptabilite/export/fec — compte de produit des lignes de facture', () => {
  type Lien = [string, string]
  const ligneFacture = (description: string, montantHT: number, montantTVA: number, tauxTVA: number, lien?: Lien) => ({
    description, montantHT, montantTVA, tauxTVA, articleStockType: lien?.[0] ?? null, articleStockId: lien?.[1] ?? null,
  })
  const piece = (p: Record<string, unknown>) => ({
    userId: 'u1', type: 'facture', date: new Date('2026-06-10'), statut: 'emise', clientId: 3, clientNom: 'Épicerie',
    totauxParTauxTva: null, modePaiement: null, factureOrigineId: null, emetteurSnapshot: { devise: 'EUR', territoire: 'METROPOLE' },
    ventesProduits: [], abattages: [], recoltesArbres: [], productionsBois: [], ...p,
  })
  /** Lignes de produits (classe 7) d'une pièce : [compte, montant], triées. */
  const produits = (lignes: Array<Record<string, string>>, numero: string) => lignes
    .filter((l) => l.PieceRef === numero && l.CompteNum.startsWith('7'))
    .map((l) => [l.CompteNum, l.Credit !== '0,00' ? l.Credit : l.Debit])
    .sort((a, b) => a[0].localeCompare(b[0]))
  const factures = async (...appels: Array<Array<Record<string, unknown>>>) => {
    const db = (await import('@/lib/prisma')).default as unknown as { facture: { findMany: ReturnType<typeof vi.fn> } }
    for (const a of appels) db.facture.findMany.mockResolvedValueOnce(a)
  }

  it('un bon de radis, pélardon et bleu facturé sort au 701100 et au 701500, jamais au 708000', async () => {
    await factures([piece({
      id: 77, numero: 'F-2026-0007', totalHT: 35, totalTVA: 1.93, totalTTC: 36.93,
      lignes: [
        ligneFacture('BL-2026-0004 du 2026-06-02 : Radis rose', 12, 0.66, 5.5, ['recolte', '81']),
        ligneFacture('BL-2026-0004 du 2026-06-02 : Pélardon · L12', 15, 0.83, 5.5, ['fromage', '12']),
        ligneFacture('BL-2026-0004 du 2026-06-02 : Bleu · L13', 8, 0.44, 5.5, ['fromage', '13']),
      ],
    })])
    expect(produits(await exporter(), 'F-2026-0007')).toEqual([['701100', '12,00'], ['701500', '23,00']])
  })

  it('des pommes de terre sans lien sortent en légumes, plus en fruits', async () => {
    await factures([piece({
      id: 78, numero: 'F-2026-0008', totalHT: 10, totalTVA: 0.55, totalTTC: 10.55,
      lignes: [ligneFacture('Pommes de terre', 10, 0.55, 5.5)],
    })])
    expect(produits(await exporter(), 'F-2026-0008')).toEqual([['701100', '10,00']])
  })

  it('un lot de bois lié se classe par sa qualité, jamais d’après le lot d’un autre compte', async () => {
    etat.lotsBois = [
      { id: 5, userId: 'u1', qualiteBois: "Bois d'œuvre" },
      { id: 6, userId: 'u2', qualiteBois: "Bois d'œuvre" },
    ]
    await factures([piece({
      id: 79, numero: 'F-2026-0009', totalHT: 150, totalTVA: 15, totalTTC: 165,
      lignes: [
        ligneFacture("BL-2026-0005 du 2026-06-02 : Bois d'œuvre · LOT-5", 100, 10, 10, ['bois', '5']),
        ligneFacture('BL-2026-0005 du 2026-06-02 : Plateau de chêne', 50, 5, 10, ['bois', '6']),
      ],
    })])
    expect(produits(await exporter(), 'F-2026-0009')).toEqual([['701820', '50,00'], ['701821', '100,00']])
  })

  it('un produit de la boutique se classe par sa catégorie, sa récolte ou son lait cru', async () => {
    etat.produitsBoutique = [
      { id: 7, userId: 'u1', categorie: 'miel', recolteId: null, stockLieType: 'ruche', laitCruLitres: null },
      { id: 8, userId: 'u1', categorie: null, recolteId: 81, stockLieType: null, laitCruLitres: null },
      { id: 10, userId: 'u2', categorie: 'legumes', recolteId: null, stockLieType: null, laitCruLitres: null },
      { id: 11, userId: 'u1', categorie: null, recolteId: null, stockLieType: null, laitCruLitres: 1 },
    ]
    await factures([piece({
      id: 80, numero: 'F-2026-0010', totalHT: 48, totalTVA: 2.65, totalTTC: 50.65,
      lignes: [
        ligneFacture('Pot de 500 g', 20, 1.1, 5.5, ['boutique', '7']),
        ligneFacture('Botte', 6, 0.33, 5.5, ['boutique', '8']),
        ligneFacture('Panier garni', 15, 0.83, 5.5, ['boutique', '9']),
        ligneFacture('Lot mystère', 4, 0.22, 5.5, ['boutique', '10']),
        ligneFacture('Bouteille', 3, 0.17, 5.5, ['boutique', '11']),
      ],
    })])
    expect(produits(await exporter(), 'F-2026-0010')).toEqual([['701100', '6,00'], ['701500', '3,00'], ['701600', '20,00'], ['708000', '19,00']])
  })

  it('un avoir sur une facture de bon de légumes reprend le compte des légumes', async () => {
    const origine = piece({
      id: 81, numero: 'F-2026-0011', totalHT: 20, totalTVA: 1.1, totalTTC: 21.1,
      lignes: [
        ligneFacture('BL-2026-0006 du 2026-06-02 : Radis', 12, 0.66, 5.5, ['recolte', '81']),
        ligneFacture('BL-2026-0006 du 2026-06-02 : Carottes', 8, 0.44, 5.5, ['recolte', '82']),
      ],
    })
    const avoir = piece({
      id: 90, numero: 'A-2026-0001', type: 'avoir', factureOrigineId: 81, date: new Date('2026-06-20'),
      totalHT: 4, totalTVA: 0.22, totalTTC: 4.22, lignes: [ligneFacture('Radis abîmés (TVA 5.5 %)', 4, 0.22, 5.5)],
    })
    await factures([origine, avoir], [], [origine])
    const lignes = await exporter()
    expect(produits(lignes, 'A-2026-0001')).toEqual([['701100', '4,00']])
    expect(lignes.find((l) => l.PieceRef === 'A-2026-0001' && l.CompteNum === '701100')?.Debit).toBe('4,00')
  })

  it('un avoir dont le taux couvre légumes et fromage se répartit au prorata de la facture d’origine', async () => {
    const origine = piece({
      id: 82, numero: 'F-2026-0012', totalHT: 35, totalTVA: 1.93, totalTTC: 36.93,
      lignes: [
        ligneFacture('BL-2026-0007 du 2026-06-02 : Radis', 12, 0.66, 5.5, ['recolte', '81']),
        ligneFacture('BL-2026-0007 du 2026-06-02 : Pélardon · L12', 23, 1.27, 5.5, ['fromage', '12']),
      ],
    })
    const avoir = piece({
      id: 91, numero: 'A-2026-0002', type: 'avoir', factureOrigineId: 82, date: new Date('2026-06-20'),
      totalHT: 7, totalTVA: 0.39, totalTTC: 7.39, lignes: [ligneFacture('Geste commercial (TVA 5.5 %)', 7, 0.39, 5.5)],
    })
    await factures([origine, avoir], [], [origine])
    const lignes = await exporter()
    expect(produits(lignes, 'A-2026-0002')).toEqual([['701100', '2,40'], ['701500', '4,60']])
    expect(lignes.some((l) => l.PieceRef === 'A-2026-0002' && l.CompteNum === '708000')).toBe(false)
  })
})

// Revue du 2026-12-19 : 105,50 € de récolte vendus à un client
// exonéré portaient 5,50 € de TVA jusqu'à l'émission de la facture.
describe('client exonéré de TVA', () => {
  const jour = new Date('2026-06-02')
  const comptes = (lignes: Array<Record<string, string>>, piece: string) => lignes
    .filter((l) => l.PieceRef === piece && l.Credit !== '0,00').map((l) => [l.CompteNum, l.Credit]).sort()
  beforeEach(() => {
    etat.ventesElevage = []
    etat.recoltes = [{ id: 7, userId: 'u1', statut: 'vendu', factureId: null, quantite: 10, prixKg: 10.55, prixTotal: 105.5,
      date: jour, dateVente: jour, especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Cantine' }]
  })
  it.each([
    ['exonéré : tout en produit, aucune TVA', true, [['701100', '105,50']]],
    ['ordinaire : 5,5 %', false, [['445700', '5,50'], ['701100', '100,00']]],
    ['vente d’avant ce suivi : 5,5 %, comme avant', null, [['445700', '5,50'], ['701100', '100,00']]],
  ])('%s', async (_cas, clientExonere, attendu) => {
    etat.miroirs = [miroir({ id: 912, sourceType: 'recolte', sourceId: 7, montant: 105.5, numeroPiece: null, modeReglement: 'Virement', clientExonere })]
    expect(comptes(await exporter(), 'RECOLTE-7')).toEqual(attendu)
  })
  it('vaut aussi pour le bois', async () => {
    etat.miroirs = [miroir({ id: 910, sourceType: 'production_bois', sourceId: 34, montant: 450, numeroPiece: 'VIR-12', modeReglement: 'Virement', clientExonere: true })]
    expect(comptes(await exporter(), 'VIR-12')).toEqual([['701820', '450,00']])
  })
})

// Revue du 2026-12-19 : une récolte payée 12 € en espèces quittait
// la caisse du FEC dès qu'elle était facturée.
it('facturer une récolte déjà payée laisse son encaissement en caisse', async () => {
  const db = (await import('@/lib/prisma')).default as unknown as { facture: { findMany: ReturnType<typeof vi.fn> } }
  const solde = (lignes: Array<Record<string, string>>, compte: string) => Math.round(lignes.filter((l) => l.CompteNum === compte)
    .reduce((n, l) => n + Number(l.Debit.replace(',', '.')) - Number(l.Credit.replace(',', '.')), 0) * 100) / 100
  const jour = new Date('2026-06-02')
  const recolte = { id: 7, userId: 'u1', statut: 'vendu', factureId: null as number | null, quantite: 10, prixKg: 1.2, prixTotal: 12,
    date: jour, dateVente: jour, especeId: 'Radis', espece: { id: 'Radis' }, clientNom: 'Marché' }
  etat.ventesElevage = []
  etat.recoltes = [recolte]
  etat.miroirs = [miroir({ id: 912, sourceType: 'recolte', sourceId: 7, montant: 12, numeroPiece: null, modeReglement: 'Espèces' })]
  expect(solde(await exporter(), '530100')).toBe(12)

  etat.recoltes = [{ ...recolte, factureId: 42 }]
  etat.miroirs = []
  const facture = { id: 42, userId: 'u1', numero: 'F-2026-0001', type: 'facture', objet: 'Vente de radis', date: new Date('2026-06-05'), datePaiement: jour, statut: 'payee',
    clientId: null, clientNom: 'Marché', totalHT: 11.37, totalTVA: 0.63, totalTTC: 12, totauxParTauxTva: null, modePaiement: 'especes', factureOrigineId: null,
    emetteurSnapshot: { devise: 'EUR', territoire: 'METROPOLE' }, lignes: [{ description: 'Radis', montantHT: 11.37, montantTVA: 0.63, tauxTVA: 5.5 }],
    ventesProduits: [], abattages: [], recoltesArbres: [], productionsBois: [], _count: { ventesProduits: 0, abattages: 0, recoltesArbres: 0, productionsBois: 0 } }
  db.facture.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => [facture].filter((f) => correspond(f, where)))
  try {
    const lignes = await exporter()
    expect(solde(lignes, '530100')).toBe(12)
    expect(lignes.filter((l) => l.CompteNum === '411000' && l.PieceRef === 'F-2026-0001').reduce((n, l) => n + Number(l.Debit.replace(',', '.')) - Number(l.Credit.replace(',', '.')), 0)).toBe(0)
  } finally { db.facture.findMany.mockResolvedValue([]) }
})
