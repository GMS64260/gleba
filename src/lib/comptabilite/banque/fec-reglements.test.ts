import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => {
  const vide = () => vi.fn().mockResolvedValue([])
  return { operations: vide(), virements: vide(), factures: vide(), cibles: vide(), recoltes: vide(), reglements: vide() }
})
vi.mock('@/lib/prisma', () => ({
  default: {
    exploitation: { findUnique: async () => ({ devise: 'EUR', territoire: null }) },
    reglement: { findMany: mocks.reglements, count: async () => 0 },
    facture: { findMany: mocks.factures },
    cibleReglement: { findMany: mocks.cibles },
    recolte: { findMany: mocks.recoltes },
    operationBancaire: { findMany: mocks.operations },
    virementBancaire: { findMany: mocks.virements },
  },
}))
import type { Prisma } from '@prisma/client'
import { resoudreCibleReglement } from '../cibles-reglement'
import { genererFec, validerEquilibre, type FecInputVente, type FecInputReglement } from '../fec'
import { chargerFecReglements } from './fec-reglements'

const vente: FecInputVente = {
  id: 1,
  date: new Date('2026-01-02'),
  description: 'Vente fictive',
  categorie: 'oeufs',
  modeReglement: 'CB',
  numeroPiece: 'V-QA',
  tauxTVA: 20,
  montant: 120,
  montantHT: 100,
  montantTVA: 20,
  clientNom: 'Client fictif',
  paye: false,
  reglementDetaille: true,
}
const reglement: FecInputReglement = {
  id: 'r-qa',
  date: new Date('2026-02-03'),
  montant: 40,
  sens: 'encaissement',
  modeReglement: 'CB',
  piece: 'CB-QA',
  libelle: 'Vente fictive',
  annuleLe: null,
  compteTresorerie: { num: '511500', lib: 'Stripe fictif' },
}
const valeur = (v: string) => Number(v.replace(',', '.'))
const solde = (lignes: ReturnType<typeof genererFec>, compte: string) =>
  Math.round(
    lignes
      .filter((l) => l.CompteNum === compte)
      .reduce((n, l) => n + valeur(l.Debit) - valeur(l.Credit), 0) * 100,
  ) / 100

describe('trésorerie des règlements détaillés au FEC', () => {
  it('garde une seule vente et une seule TVA, avec une créance partiellement soldée', () => {
    const lignes = genererFec({
      ventes: [vente],
      depenses: [],
      factures: [],
      reglements: [reglement],
      exercice: 2026,
    })
    expect(validerEquilibre(lignes).equilibre).toBe(true)
    expect(solde(lignes, '411000')).toBe(80)
    expect(solde(lignes, '511500')).toBe(40)
    expect(solde(lignes, '445700')).toBe(-20)
    expect(lignes.filter((l) => l.JournalCode === 'VE')).toHaveLength(3)
    expect(lignes.filter((l) => l.JournalCode === 'BQ')).toHaveLength(2)
  })
  it('inverse un remboursement sans montant négatif ni nouvelle charge', () => {
    const lignes = genererFec({
      ventes: [],
      depenses: [],
      factures: [],
      reglements: [reglement, { ...reglement, id: 'refund', montant: -10 }],
      exercice: 2026,
    })
    expect(solde(lignes, '511500')).toBe(30)
    expect(lignes.every((l) => valeur(l.Debit) >= 0 && valeur(l.Credit) >= 0)).toBe(true)
    expect(validerEquilibre(lignes).equilibre).toBe(true)
  })
  it('extourne une saisie dans son exercice de correction', () => {
    const r = { ...reglement, date: new Date('2025-12-15'), annuleLe: new Date('2026-01-15') }
    const lignes = genererFec({
      ventes: [],
      depenses: [],
      factures: [],
      reglements: [r],
      exercice: 2026,
    })
    expect(lignes).toHaveLength(2)
    expect(solde(lignes, '511500')).toBe(-40)
    expect(lignes.every((l) => l.EcritureDate === '20260115')).toBe(true)
  })
  // Fiche du 2026-12-31 : un chèque rejeté par la banque sortait en « Annulation de saisie ».
  it('nomme un rejet de paiement pour ce qu’il est, et garde « Annulation de saisie » pour une erreur', () => {
    const annule = { ...reglement, date: new Date('2026-03-10'), annuleLe: new Date('2026-03-20') }
    const libelles = (nature: string | null) => genererFec({ ventes: [], depenses: [], factures: [], reglements: [{ ...annule, natureAnnulation: nature }], exercice: 2026 })
      .filter((l) => l.EcritureDate === '20260320').map((l) => l.EcritureLib)
    expect(libelles('rejet').every((l) => l.startsWith('Rejet du paiement · Règlement · '))).toBe(true)
    expect(libelles('rejet')).toHaveLength(2)
    expect(libelles('erreur').every((l) => l.startsWith('Annulation de saisie · Règlement · '))).toBe(true)
    expect(libelles(null).every((l) => l.startsWith('Annulation de saisie · Règlement · '))).toBe(true)
  })

  it('solde les deux côtés d’un virement par 580 sans produit ni charge', () => {
    const lignes = genererFec({
      ventes: [],
      depenses: [],
      factures: [],
      mouvementsInternes: [
        {
          id: 'sortie',
          date: new Date('2026-02-03'),
          montant: 97,
          sens: 'sortie',
          piece: 'po-qa',
          compteTresorerie: { num: '511500', lib: 'Stripe' },
        },
        {
          id: 'entree',
          date: new Date('2026-02-04'),
          montant: 97,
          sens: 'entree',
          piece: 'bank-qa',
          compteTresorerie: { num: '512000', lib: 'Banque' },
        },
      ],
    })
    expect(validerEquilibre(lignes).equilibre).toBe(true)
    expect(solde(lignes, '580000')).toBe(0)
    expect(solde(lignes, '511500')).toBe(-97)
    expect(solde(lignes, '512000')).toBe(97)
    expect(lignes.some((l) => /^[67]/.test(l.CompteNum))).toBe(false)
  })
})

/**
 * Revue du 2026-10-29 : les versements Stripe entraient au FEC même exclus, et
 * même quand les ventes, pointées « payé / CB », étaient déjà en 512.
 */
describe('versements Stripe au FEC', () => {
  const debut = new Date('2026-01-01'),
    fin = new Date('2026-12-31T23:59:59Z')
  const compte = (id: string, stripe: boolean) => ({ id, nom: id, devise: 'EUR', connexionStripeId: stripe ? 'cx-' + id : null })
  const op = (id: string, c: ReturnType<typeof compte>, brut: number, famille: string, statut = 'comptabilisee') => ({
    id, compteId: c.id, compte: c, brutCentimes: BigInt(brut), montantCentimes: BigInt(brut), famille, statut,
    aVerifier: false, referenceExterne: 'ref-' + id, date: new Date('2026-05-10'),
  })
  const rapproche = compte('stripe-rapproche', true),
    direct = compte('stripe-direct', true),
    banque = compte('banque', false)
  // Encaissements : rapprochés en entier sur le premier compte, jamais sur le second.
  const jourVente = new Date('2026-05-02')
  const regle = (centimes: number, annuleLe: Date | null = null) => ({ montantCentimes: BigInt(centimes), date: jourVente, annuleLe })
  const commerciaux = [
    { compteId: rapproche.id, date: jourVente, brutCentimes: BigInt(10000), reglements: [regle(6000), regle(4000)] },
    { compteId: direct.id, date: jourVente, brutCentimes: BigInt(5000), reglements: [] as Array<ReturnType<typeof regle>> },
  ]
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.operations.mockImplementation(async (q: { where: { famille: { in?: string[]; notIn?: string[] }; compteId?: { in: string[] } } }) =>
      q.where.famille.in
        ? [op('po-rapproche', rapproche, -9700, 'payout'), op('po-direct', direct, -5000, 'payout')]
        : commerciaux.filter((o) => q.where.compteId?.in.includes(o.compteId)))
    mocks.virements.mockResolvedValue([
      { operationSortie: op('po-direct', direct, -5000, 'payout'), operationEntree: op('releve-direct', banque, 5000, 'releve'),
        operationSortieId: 'po-direct', operationEntreeId: 'releve-direct' },
      { operationSortie: op('po-rapproche', rapproche, -9700, 'payout'), operationEntree: op('releve-rapproche', banque, 9700, 'releve'),
        operationSortieId: 'po-rapproche', operationEntreeId: 'releve-rapproche' },
    ])
  })

  it('ne lit que les versements comptabilisés, pas ceux exclus ou en attente', async () => {
    await chargerFecReglements('u1', debut, fin)
    const versements = mocks.operations.mock.calls.find(([q]) => q.where.famille.in)![0]
    expect(versements.where.statut).toBe('comptabilisee')
  })

  it('n’exporte que les versements d’un compte dont les encaissements passent par 511500', async () => {
    const journal = await chargerFecReglements('u1', debut, fin)
    expect(journal.mouvementsInternes.map((m) => m.id).sort()).toEqual(['po-rapproche', 'releve-rapproche'])
    // Ferme qui pointe ses ventes « payé / CB » : 512 n'est débité qu'une fois, 511500 reste à zéro.
    const banque512 = (lignes: ReturnType<typeof genererFec>) =>
      Math.round(lignes.filter((l) => l.CompteNum.startsWith('512')).reduce((n, l) => n + valeur(l.Debit) - valeur(l.Credit), 0) * 100) / 100
    const lignes = genererFec({
      ventes: [{ ...vente, id: 2, montant: 50, montantHT: 50, montantTVA: 0, tauxTVA: 0, paye: true, reglementDetaille: false }],
      depenses: [],
      factures: [],
      ...journal,
      mouvementsInternes: journal.mouvementsInternes.filter((m) => m.id.endsWith('direct')),
      exercice: 2026,
    })
    expect(banque512(lignes)).toBe(50)
    expect(solde(lignes, '511500')).toBe(0)
    expect(validerEquilibre(lignes).equilibre).toBe(true)
  })

  it('écarte aussi un compte dont un seul encaissement reste à rapprocher, ou sans encaissement', async () => {
    commerciaux[0].reglements = [regle(6000)]
    expect((await chargerFecReglements('u1', debut, fin)).mouvementsInternes).toEqual([])
    commerciaux[0].reglements = [regle(10000)]
    mocks.operations.mockImplementation(async (q: { where: { famille: { in?: string[] } } }) =>
      q.where.famille.in ? [op('po-seul', compte('stripe-vide', true), -100, 'payout')] : [])
    mocks.virements.mockResolvedValue([])
    expect((await chargerFecReglements('u1', debut, fin)).mouvementsInternes).toEqual([])
  })

  // Fiche du 2026-12-27 : départ le 31 décembre, arrivée le 2 janvier, une vente
  // de mars non rapprochée : 580 restait ouvert de 97 €.
  it('garde les deux côtés d’un virement à cheval sur deux exercices, quoi qu’il arrive ensuite', async () => {
    const depart = { ...op('depart', rapproche, -9700, 'payout'), date: new Date('2025-12-31T10:00:00Z') },
      arrivee = { ...op('arrivee', banque, 9700, 'releve'), date: new Date('2026-01-02T12:00:00Z') }
    const ventes = (annuleLe: Date | null) => [
      { compteId: rapproche.id, date: new Date('2025-12-28'), brutCentimes: BigInt(10000), reglements: [{ montantCentimes: BigInt(10000), date: new Date('2025-12-28'), annuleLe }] },
      { compteId: rapproche.id, date: new Date('2026-03-04'), brutCentimes: BigInt(2500), reglements: [] },
    ]
    const cotes = async (annee: number, annuleLe: Date | null = null) => {
      const borne = { debut: new Date(`${annee}-01-01`), fin: new Date(`${annee}-12-31T23:59:59Z`) }
      mocks.operations.mockImplementation(async (q: { where: { famille: { in?: string[]; notIn?: string[] } } }) =>
        q.where.famille.in ? [depart].filter((o) => o.date >= borne.debut && o.date <= borne.fin) : q.where.famille.notIn ? ventes(annuleLe) : [])
      mocks.virements.mockResolvedValue([{ operationSortie: depart, operationEntree: arrivee, operationSortieId: 'depart', operationEntreeId: 'arrivee' }])
      return (await chargerFecReglements('u1', borne.debut, borne.fin)).mouvementsInternes.map((m) => m.id)
    }
    expect([await cotes(2025), await cotes(2026)]).toEqual([['depart'], ['arrivee']])
    // Annulé après la clôture : l'année close ne change pas, son autre côté non plus.
    expect([await cotes(2025, new Date('2026-02-01')), await cotes(2026, new Date('2026-02-01'))]).toEqual([['depart'], ['arrivee']])
    // Annulé dans l'année du départ : aucun des deux côtés.
    expect([await cotes(2025, new Date('2025-12-30')), await cotes(2026, new Date('2025-12-30'))]).toEqual([[], []])
  })

  it('un dépôt d’espèces vide la caisse et remplit la banque, sans recette', async () => {
    mocks.virements.mockResolvedValue([])
    mocks.operations.mockImplementation(async (q: { where: { famille: unknown } }) => q.where.famille === 'especes' ? [op('depot', banque, 30000, 'especes')] : [])
    const journal = await chargerFecReglements('u1', debut, fin)
    const lignes = genererFec({ ventes: [], depenses: [], factures: [], ...journal, exercice: 2026 })
    expect([solde(lignes, '512000'), solde(lignes, '530100'), solde(lignes, '580000')]).toEqual([300, -300, 0])
    expect(lignes.filter((l) => l.CompteNum === '530100').map((l) => l.JournalCode)).toEqual(['CA'])
    expect(validerEquilibre(lignes).equilibre).toBe(true)
  })

  it('n’exporte pas un virement dont un côté est exclu', async () => {
    mocks.virements.mockResolvedValue([
      { operationSortie: op('sortie', banque, -300, 'releve'), operationEntree: op('entree', compte('banque-2', false), 300, 'releve', 'ignoree'),
        operationSortieId: 'sortie', operationEntreeId: 'entree' },
    ])
    expect((await chargerFecReglements('u1', debut, fin)).mouvementsInternes.map((m) => m.id)).toEqual(['po-rapproche'])
  })
})

/**
 * Revue du 2026-12-19 : une récolte vendue 12 € en espèces puis
 * facturée ne laissait au FEC que la créance de la facture.
 */
describe('factures de vente déclarées payées sans règlement détaillé', () => {
  const debut = new Date('2026-01-01T00:00:00+01:00'), fin = new Date('2026-12-31T23:59:59+01:00')
  const jourVente = new Date('2026-06-02T10:00:00Z')
  const facture = {
    id: 42, numero: 'F-2026-0001', objet: 'Vente de radis', date: new Date('2026-06-05T10:00:00Z'), datePaiement: jourVente as Date | null,
    modePaiement: 'especes', totalTTC: 12, clientId: null, clientNom: 'Marché', emetteurSnapshot: { devise: 'EUR', territoire: 'METROPOLE' },
    neeDUneVente: false, _count: { ventesProduits: 0, abattages: 0, recoltesArbres: 0, productionsBois: 0 },
  }
  let avoirs: unknown[] = []
  const preparer = (f: Partial<typeof facture> = {}, o: { recolte?: boolean; cible?: boolean } = {}) => {
    mocks.factures.mockImplementation(async ({ where }: { where: { type?: unknown } }) => (where.type === 'avoir' ? avoirs : [{ ...facture, ...f }]))
    mocks.recoltes.mockResolvedValue(o.recolte === false ? [] : [{ factureId: 42 }])
    mocks.cibles.mockResolvedValue(o.cible ? [{ cle: 'facture:42' }] : [])
  }
  const lire = async () => (await chargerFecReglements('u1', debut, fin)).reglements
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.operations.mockResolvedValue([])
    mocks.virements.mockResolvedValue([])
    avoirs = []
  })

  it('l’argent reçu solde le client dans la caisse, à la date de la vente', async () => {
    preparer()
    const reglements = await lire()
    expect(reglements).toEqual([expect.objectContaining({ id: 'facture-declaree:42', date: jourVente, montant: 12, sens: 'encaissement', modeReglement: 'Espèces', piece: 'F-2026-0001', annuleLe: null })])
    const lignes = genererFec({
      ventes: [], depenses: [], reglements, exercice: 2026,
      factures: [{ id: 42, numero: 'F-2026-0001', type: 'facture', date: facture.date, statut: 'payee', clientId: null, clientNom: 'Marché', totalHT: 11.37, totalTVA: 0.63, totalTTC: 12, totauxParTauxTva: null, modePaiement: 'especes' }],
    })
    expect(validerEquilibre(lignes).equilibre).toBe(true)
    expect(solde(lignes, '411000')).toBe(0)
    expect(solde(lignes, '530100')).toBe(12)
  })

  it.each([
    ['fruits', { recoltesArbres: 1 }], ['bois', { productionsBois: 1 }], ['vente d’élevage', { ventesProduits: 1 }], ['abattage', { abattages: 1 }],
  ])('vaut aussi pour une facture de %s', async (_source, n) => {
    preparer({ _count: { ...facture._count, ...n } }, { recolte: false })
    expect(await lire()).toHaveLength(1)
  })

  it('garde l’encaissement quand la récolte vendue est effacée ensuite', async () => {
    preparer({ neeDUneVente: true }, { recolte: false })
    expect(await lire()).toHaveLength(1)
  })

  it('laisse la créance d’une facture saisie directement, d’un mode inconnu ou à crédit', async () => {
    preparer({}, { recolte: false })
    expect(await lire()).toEqual([])
    preparer({ modePaiement: 'troc' })
    expect(await lire()).toEqual([])
  })

  it('s’efface dès qu’un règlement est détaillé', async () => {
    preparer({}, { cible: true })
    expect(await lire()).toEqual([])
    expect(mocks.cibles).toHaveBeenCalledWith({ where: { userId: 'u1', cle: { in: ['facture:42'] } }, select: { cle: true } })
  })

  it('retire les avoirs émis, et disparaît quand la facture est entièrement créditée', async () => {
    avoirs = [{ factureOrigineId: 42, totalTTC: 4.5 }]
    preparer()
    expect((await lire())[0].montant).toBe(7.5)
    avoirs = [{ factureOrigineId: 42, totalTTC: 4.5 }, { factureOrigineId: 42, totalTTC: 7.5 }]
    preparer()
    expect(await lire()).toEqual([])
  })

  it('sans date de paiement, prend celle de la facture', async () => {
    preparer({ datePaiement: null })
    expect((await lire())[0].date).toEqual(facture.date)
  })
})

describe('numéro d’une écriture enregistrée sans pièce', () => {
  it('une vente et une dépense portent le même numéro dans Règlements et au FEC', async () => {
    const ecriture = { ...vente, id: 12, numeroPiece: null }
    const ligne = { ...ecriture, auto: false, sourceType: null, sourceId: null, sourceRef: null, comptable: true, fournisseurNom: null }
    const db = {
      exploitation: { findUnique: async () => ({ territoire: 'METROPOLE' }) }, cibleReglement: { findMany: async () => [] },
      venteManuelle: { findFirst: async () => ligne }, depenseManuelle: { findFirst: async () => ligne },
    } as unknown as Prisma.TransactionClient
    const fec = (nature: 'ventes' | 'depenses') => genererFec({ ventes: [], depenses: [], factures: [], [nature]: [ecriture] })[0].PieceRef
    expect([(await resoudreCibleReglement(db, 'u1', { type: 'VenteManuelle', id: 12 })).piece, fec('ventes')]).toEqual(['VM-12', 'VM-12'])
    expect([(await resoudreCibleReglement(db, 'u1', { type: 'DepenseManuelle', id: 12 })).piece, fec('depenses')]).toEqual(['DM-12', 'DM-12'])
  })

  it('un versement déjà enregistré sous « V-12 » sort avec le numéro de sa vente, jamais un numéro saisi', async () => {
    mocks.factures.mockReset().mockResolvedValue([])
    const versement = (referencePiece: string, type: string, reference: string, cle = `${type === 'VenteManuelle' ? 'vente' : 'depense'}:manuel:${reference}`) => ({
      id: referencePiece + reference, date: new Date('2026-06-02'), montantCentimes: BigInt(1000), modeReglement: 'Virement', reference: null, annuleLe: null,
      partieBancaire: 'principal', operationBancaire: null,
      dossier: { devise: 'EUR', sens: 'encaissement', libelle: 'Vente fictive', referencePiece, historiqueDeclarePaye: false, cibles: [{ type, reference, cle }], _count: { cibles: 1 } },
    })
    mocks.reglements.mockResolvedValueOnce([
      versement('V-12', 'VenteManuelle', '12'), versement('D-7', 'DepenseManuelle', '7'), versement('V-12', 'VenteManuelle', '40'), versement('VM-12', 'VenteManuelle', '12'),
      // Le FEC reprend une récolte vendue sous le numéro de la récolte, pas de son écriture.
      versement('V-48', 'VenteManuelle', '48', '["vente","recolte","id","7"]'),
    ])
    const { reglements } = await chargerFecReglements('u1', new Date('2026-01-01'), new Date('2026-12-31'))
    expect(reglements.map((r) => r.piece)).toEqual(['VM-12', 'DM-7', 'V-12', 'VM-12', 'RECOLTE-7'])
    // Une vente n° 12 n'est pas la facture n° 12.
    expect(mocks.factures.mock.calls.filter(([demande]) => demande.where.id)).toEqual([])
  })
})
