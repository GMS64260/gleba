import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Revue du 2026-10-29 : pour corriger le montant d'une vente directe déclarée
 * payée, la garde se contentait d'un dossier de règlement, même vide, alors
 * que celle des dépenses exige des versements actifs. Un dossier dont tous
 * les versements sont annulés ne prouve plus le paiement historique.
 */

const mocks = vi.hoisted(() => ({
  lot: null as Record<string, unknown> | null,
  historique: null as Record<string, unknown> | null,
  dossier: null as { dossierId: string; regle: number; actifs: number } | null,
  mouvements: [] as Array<Record<string, unknown>>,
  client: null as Record<string, unknown> | null,
  blocages: [] as Array<Record<string, unknown>>,
  blocagesDemandes: vi.fn(),
  update: vi.fn(),
  territoire: null as string | null,
  marche: new Map<string, number>(),
}))

// Kilos emportés au marché : la caisse n'est pas distribuée, son module public ne réserve jamais rien.
vi.mock('@/lib/caisse/reservations', async (original) => ({ ...(await original<Record<string, unknown>>()), quantitesCaisse: vi.fn(async () => mocks.marche) }))

vi.mock('@/lib/stocks/verrou-commercial', () => ({ verrouillerStockCommercial: vi.fn() }))
vi.mock('@/lib/kpi/cache', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createVenteFromRecolteArbre: vi.fn(), createVenteFromProductionBois: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock('@/lib/facture-utils', () => ({ annulerFactureLiee: vi.fn(), creerFacture: vi.fn() }))
vi.mock('@/lib/comptabilite/reglements', () => ({ ajouterReglementTx: vi.fn() }))
vi.mock('@/lib/comptabilite/suivi-reglement-source', () => ({
  suiviReglementParCle: vi.fn(async () => mocks.dossier),
  suiviReglementActif: vi.fn(async () => (mocks.dossier?.actifs ? mocks.dossier : null)),
}))
vi.mock('@/lib/boutique/stock-promis', () => ({ lirePromessesBoutique: vi.fn(async () => null), controlerPromessesBoutique: vi.fn() }))
vi.mock('@/lib/verger/dar', () => ({ verdictDarFruit: vi.fn(async () => ({ niveau: 'rien', avertissements: [], blocages: [], rappels: [], traitements: [] })) }))
vi.mock('@/lib/prisma', () => {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    recolteArbre: { findUnique: vi.fn(async () => mocks.lot), update: mocks.update },
    productionBois: { findUnique: vi.fn(async () => null) },
    venteManuelle: { findFirst: vi.fn(async () => mocks.historique) },
    mouvementStockCommercial: { findMany: vi.fn(async () => mocks.mouvements), findUnique: vi.fn(async () => null) },
    genericCache: { count: vi.fn(async () => 0) },
    client: { findFirst: vi.fn(async () => mocks.client) },
    exploitation: { findUnique: vi.fn(async () => ({ territoire: mocks.territoire })) },
    // Comme en base : seuls les blocages posés au plus tard le jour demandé.
    blocageLot: { findMany: vi.fn(async (args: { where: { date?: { lte: Date } } }) => {
      mocks.blocagesDemandes(args)
      const limite = args.where.date?.lte
      return mocks.blocages.filter((b) => !limite || (b.date as Date) <= limite)
    }) },
  }
  return { default: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } }
})

vi.mock('@/lib/comptabilite/montant-exigible', () => ({ deviseDeLaVente: vi.fn(async () => 'EUR') }))

import { modifierVenteVerger } from '../vente'
import { vueVente } from '@/lib/api/etat-vu'

const SUITE = new Error('garde franchie')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.lot = {
    id: 3, userId: 'u1', arbreId: 1, parcelleId: null, quantite: 10, statut: 'vendu', factureId: null, stockDisponibleCommercial: null,
    date: new Date('2026-10-01T12:00:00Z'), dateVente: new Date('2026-10-02T12:00:00Z'), clientId: null, clientNom: null,
    datePeremption: null, arbre: { nom: 'Pommier', espece: 'Pommier' },
  }
  mocks.historique = { paye: true, modeReglement: 'Espèces', montant: 40 }
  mocks.dossier = null
  mocks.mouvements = []
  mocks.client = null
  mocks.blocages = []
  mocks.territoire = null
  mocks.marche = new Map()
  mocks.update.mockRejectedValue(SUITE)
})

describe('correction du montant d’une vente directe déclarée payée', () => {
  const corriger = () => modifierVenteVerger('fruit', 'u1', 'u1', 3, { prixTotal: 50 })

  it('refuse sans dossier de règlement', async () => {
    await expect(corriger()).rejects.toMatchObject({ status: 409, message: expect.stringContaining('versements historiques') })
  })

  it('refuse un dossier dont aucun versement n’est actif', async () => {
    mocks.dossier = { dossierId: 'dossier-1', regle: 0, actifs: 0 }
    await expect(corriger()).rejects.toMatchObject({ status: 409, message: expect.stringContaining('versements historiques') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('laisse corriger quand des versements actifs détaillent le paiement', async () => {
    mocks.dossier = { dossierId: 'dossier-1', regle: 4000, actifs: 1 }
    await expect(corriger()).rejects.toBe(SUITE)
  })
})

describe('vente directe d’un lot entamé par une perte', () => {
  it('oriente vers un BL ou l’annulation des sorties, sans parler de document commercial', async () => {
    mocks.lot = { ...mocks.lot!, statut: 'en_stock', stockDisponibleCommercial: 8 }
    mocks.mouvements = [{ id: 'perte-1', nature: 'perte', quantite: 2, unite: 'kg', date: new Date('2026-10-02T12:00:00Z') }]
    const vente = modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', prixTotal: 30 })
    await expect(vente).rejects.toMatchObject({ status: 409, message: expect.stringContaining('annulez ces sorties') })
  })
})

describe('vente annulée par une application', () => {
  it.each([[undefined, false], [true, true], ['oui', false]])('prudent %s : la facture émise entre-temps est traitée en conséquence', async (prudent, attendu) => {
    mocks.lot = { ...mocks.lot!, statut: 'vendu', factureId: 77 }
    const { annulerFactureLiee } = await import('@/lib/facture-utils')
    vi.mocked(annulerFactureLiee).mockResolvedValueOnce({ ok: false, raison: 'Facturée depuis.' })
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'en_stock', prudent })).rejects.toMatchObject({ status: 409, message: 'Facturée depuis.' })
    expect(annulerFactureLiee).toHaveBeenLastCalledWith(expect.anything(), 'u1', 77, attendu)
  })
})

describe('péremption d’une récolte de fruits corrigée par le PATCH', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock' } })

  it('refuse une péremption antérieure à la récolte', async () => {
    const correction = modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-09-30' })
    await expect(correction).rejects.toMatchObject({ status: 400, champ: 'datePeremption' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('accepte une péremption le jour de la récolte', async () => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-10-01' })).rejects.toBe(SUITE)
  })
})

describe('prix d’une vente de fruits (FB-3G3DKR)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock', quantite: 2.5, prixKg: 1.51 }; mocks.historique = null })
  const ecrit = async (saisie: Record<string, unknown>) => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', ...saisie })).rejects.toBe(SUITE)
    return mocks.update.mock.calls[0][0].data
  }

  it('2,5 kg à 1,51 €/kg : 3,78 € et le tarif saisi est gardé', async () => {
    expect(await ecrit({ prixKg: 1.51, prixTotal: 3.78 })).toMatchObject({ prixTotal: 3.78, prixKg: 1.51 })
  })

  it('un total saisi différent fait foi et donne son tarif', async () => {
    expect(await ecrit({ prixKg: 1.51, prixTotal: 5 })).toMatchObject({ prixTotal: 5, prixKg: 2 })
  })
})

/**
 * Revue du verger du 2026-12-31 : la question, la fenêtre de vente et la fiche
 * du client pouvaient porter sur un état remplacé entre-temps.
 */
describe('« Annuler cette vente ? » restée ouverte (ANNUL)', () => {
  const venteA = { statut: 'vendu', version: 2, clientId: 4, clientNom: 'Primeur A', dateVente: new Date('2026-09-12T12:00:00Z'), montant: 52.75, factureId: null }
  const annuler = (vu?: string) => modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'en_stock', ...(vu === undefined ? {} : { vu }) })

  it('refuse quand la vente affichée a été remplacée par une autre', async () => {
    mocks.lot = { ...mocks.lot!, version: 4, clientId: 5, clientNom: 'Coopérative B', dateVente: new Date('2026-09-17T12:00:00Z'), prixTotal: 105.5 }
    const { annulerFactureLiee } = await import('@/lib/facture-utils')
    await expect(annuler(vueVente(venteA))).rejects.toMatchObject({ status: 409, code: 'FICHE_CHANGEE', message: expect.stringContaining('rien n’a été annulé') })
    expect(annulerFactureLiee).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refuse quand une facture a été émise depuis la question', async () => {
    mocks.lot = { ...mocks.lot!, version: 2, clientId: 4, clientNom: 'Primeur A', dateVente: venteA.dateVente, prixTotal: 52.75, factureId: 77 }
    const { annulerFactureLiee } = await import('@/lib/facture-utils')
    await expect(annuler(vueVente(venteA))).rejects.toMatchObject({ status: 409, code: 'FICHE_CHANGEE' })
    expect(annulerFactureLiee).not.toHaveBeenCalled()
  })

  it('annule la vente quand elle est bien celle de la question', async () => {
    mocks.lot = { ...mocks.lot!, version: 2, clientId: 4, clientNom: 'Primeur A', dateVente: venteA.dateVente, prixTotal: 52.75 }
    await expect(annuler(vueVente(venteA))).rejects.toBe(SUITE)
  })

  it('sans empreinte (application, ancien onglet), comportement inchangé', async () => {
    await expect(annuler()).rejects.toBe(SUITE)
  })
})

describe('fenêtre de vente ouverte sur un lot corrigé depuis (ONGLET)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock', dateVente: null, version: 1, numLot: '20260911-Sud-Manguier-01', arbre: { nom: 'Manguier du Sud', espece: 'Manguier' } }; mocks.historique = null })
  const vendre = (versionLue?: unknown) => modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', quantiteLue: 10, prixTotal: 102.1, ...(versionLue === undefined ? {} : { versionLue }) })

  it('refuse à poids égal quand la version lue n’est plus celle du lot, et nomme le lot du moment', async () => {
    const { creerFacture } = await import('@/lib/facture-utils')
    await expect(vendre(0)).rejects.toMatchObject({ status: 409, code: 'LOT_CHANGE', details: { quantiteActuelle: 10, versionActuelle: 1 }, message: expect.stringContaining('Manguier du Sud') })
    expect(creerFacture).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('vend quand la version lue est celle du lot', async () => {
    await expect(vendre(1)).rejects.toBe(SUITE)
  })

  it('sans version lue, comportement inchangé', async () => {
    await expect(vendre()).rejects.toBe(SUITE)
  })

  // Voisine de la fiche du 2027-01-01 : « 10 kg en perte » confirmés sur les oranges se notaient sur les mangues.
  it('une perte ou un usage interne confirmé sur l’ancienne fiche ne sort rien', async () => {
    for (const statut of ['perte', 'consomme']) {
      await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut, quantite: 10, versionLue: 0, cleIdempotence: `cle-${statut}-0001` }))
        .rejects.toMatchObject({ status: 409, code: 'LOT_CHANGE', message: expect.stringMatching(/Manguier du Sud.*Rien n’est sorti du stock/) })
    }
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refuse une version illisible', async () => {
    await expect(vendre('abc')).rejects.toMatchObject({ status: 400, champ: 'versionLue' })
  })
})

describe('fiche client renommée pendant la saisie (CLIENT)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock', dateVente: null }; mocks.historique = null; mocks.client = { id: 4, nom: 'Épicerie B', exonererTVA: false } })
  const vendre = (saisie: Record<string, unknown>) => modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', prixTotal: 105.5, ...saisie })

  it('refuse le nom d’avant et donne le nom du moment', async () => {
    await expect(vendre({ clientId: 4, clientNom: 'Primeur A' })).rejects.toMatchObject({ status: 409, code: 'CLIENT_CHANGE', details: { clientNomActuel: 'Épicerie B' } })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('enregistre le nom de la fiche, à la casse près', async () => {
    await expect(vendre({ clientId: 4, clientNom: 'épicerie b' })).rejects.toBe(SUITE)
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ clientId: 4, clientNom: 'Épicerie B' })
  })

  it('une fiche choisie sans nom envoyé prend le nom de la fiche', async () => {
    await expect(vendre({ clientId: 4 })).rejects.toBe(SUITE)
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ clientNom: 'Épicerie B' })
  })

  it('un nom libre sans fiche reste tel quel', async () => {
    await expect(vendre({ clientId: null, clientNom: 'Voisin' })).rejects.toBe(SUITE)
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ clientId: null, clientNom: 'Voisin' })
  })

  it('une facture émise après coup donne à la vente le nom figé sur la pièce', async () => {
    mocks.lot = { ...mocks.lot!, statut: 'vendu', dateVente: new Date('2026-10-02T12:00:00Z'), clientId: 4, clientNom: 'Primeur A', prixTotal: 105.5 }
    mocks.historique = { paye: false, modeReglement: null, montant: 105.5, clientId: 4, clientExonere: false }
    const { creerFacture } = await import('@/lib/facture-utils')
    vi.mocked(creerFacture).mockResolvedValueOnce({ id: 77 } as never)
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { creerFacture: true })).rejects.toBe(SUITE)
    expect(vi.mocked(creerFacture).mock.calls[0][1]).toMatchObject({ clientId: 4, clientNom: 'Épicerie B' })
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ clientNom: 'Épicerie B', factureId: 77 })
  })
})

describe('facture émise après la vente : la TVA du client ne change pas (EXO)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'vendu', clientId: 4, clientNom: 'Primeur A', prixTotal: 105.5 } })
  const facturer = async () => {
    const { creerFacture } = await import('@/lib/facture-utils')
    vi.mocked(creerFacture).mockResolvedValueOnce({ id: 77 } as never)
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { creerFacture: true })).rejects.toBe(SUITE)
    return vi.mocked(creerFacture).mock.calls[0][1]
  }

  it('vente enregistrée non exonérée, fiche exonérée depuis : la facture garde la TVA', async () => {
    mocks.historique = { paye: false, modeReglement: null, montant: 105.5, clientId: 4, clientExonere: false }
    mocks.client = { id: 4, nom: 'Primeur A', exonererTVA: true }
    expect(await facturer()).toMatchObject({ clientExonere: false })
  })

  it('vente enregistrée exonérée, fiche qui ne l’est plus : la facture reste sans TVA', async () => {
    mocks.historique = { paye: false, modeReglement: null, montant: 105.5, clientId: 4, clientExonere: true }
    mocks.client = { id: 4, nom: 'Primeur A', exonererTVA: false }
    expect(await facturer()).toMatchObject({ clientExonere: true })
  })
})

describe('péremption jugée sur l’état qui sera enregistré (VENTE)', () => {
  it('refuse la vente du 5 quand la même saisie ramène la limite au 3', async () => {
    mocks.lot = { ...mocks.lot!, statut: 'en_stock', dateVente: null, datePeremption: new Date('2026-10-30T12:00:00Z') }
    mocks.historique = null
    const vente = modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', prixTotal: 30, dateVente: '2026-10-05', datePeremption: '2026-10-03' })
    await expect(vente).rejects.toMatchObject({ status: 409, champ: 'datePeremption', message: expect.stringContaining('périmé') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refuse de ramener la limite avant le jour d’une vente déjà notée', async () => {
    mocks.lot = { ...mocks.lot!, datePeremption: new Date('2026-10-30T12:00:00Z'), prixTotal: 40 }
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-10-01' })).rejects.toMatchObject({ status: 409, champ: 'datePeremption' })
  })

  it('accepte une limite au jour de la vente', async () => {
    mocks.lot = { ...mocks.lot!, datePeremption: new Date('2026-10-30T12:00:00Z'), prixTotal: 40 }
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { datePeremption: '2026-10-02' })).rejects.toBe(SUITE)
  })
})

describe('date d’une vente corrigée pendant un blocage (BLOC)', () => {
  beforeEach(() => {
    mocks.lot = { ...mocks.lot!, prixTotal: 40 }
    mocks.blocages = [{ date: new Date('2026-10-10'), motif: 'Tri en cours', fruitId: 3 }]
  })

  it('refuse de redater la vente après la pose du blocage', async () => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { dateVente: '2026-10-12' })).rejects.toMatchObject({ status: 409, champ: 'dateVente', message: expect.stringContaining('Date de vente refusée') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('laisse redater avant le blocage', async () => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { dateVente: '2026-10-05' })).rejects.toBe(SUITE)
  })

  it('ne relit pas le blocage quand le jour ne change pas', async () => {
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { notes: 'payé au marché' })).rejects.toBe(SUITE)
    expect(mocks.blocagesDemandes).not.toHaveBeenCalled()
  })
})

describe('kilos emportés au marché (MARCHÉ)', () => {
  beforeEach(() => { mocks.lot = { ...mocks.lot!, statut: 'en_stock', dateVente: null }; mocks.historique = null })
  const vendre = () => modifierVenteVerger('fruit', 'u1', 'u1', 3, { statut: 'vendu', prixTotal: 30 })

  // Revue du 2026-12-31 : la base refusait la vente sans message (erreur 500).
  it('refuse de vendre le lot dont une part est au marché, et dit ce qui reste libre', async () => {
    mocks.marche = new Map([['fruit:3:kg', 4]])
    await expect(vendre()).rejects.toMatchObject({ status: 409, champ: 'quantite', message: expect.stringContaining('seuls 6 kg restent libres') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refuse quand tout le lot est au marché', async () => {
    mocks.marche = new Map([['fruit:3:kg', 10]])
    await expect(vendre()).rejects.toMatchObject({ status: 409, message: expect.stringContaining('rien n’en reste libre') })
  })

  it('ne regarde que ce lot', async () => {
    mocks.marche = new Map([['fruit:4:kg', 4]])
    await expect(vendre()).rejects.toBe(SUITE)
  })
})

describe('taux de TVA des fruits facturés en vente directe (TVA)', () => {
  beforeEach(() => {
    mocks.lot = { ...mocks.lot!, statut: 'vendu', clientId: 4, clientNom: 'Primeur A', prixTotal: 102.1 }
    mocks.client = { id: 4, nom: 'Primeur A', exonererTVA: false }
    mocks.historique = { paye: false, modeReglement: null, montant: 102.1, clientId: 4, clientExonere: false }
  })
  const facturer = async () => {
    const { creerFacture } = await import('@/lib/facture-utils')
    vi.mocked(creerFacture).mockResolvedValueOnce({ id: 77 } as never)
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { creerFacture: true })).rejects.toBe(SUITE)
    return vi.mocked(creerFacture).mock.calls[0][1].lignes[0]
  }

  // Revue du 2026-12-31 : 102,10 € d'oranges en Guadeloupe facturés avec 5,32 € de TVA au lieu de 2,10 €.
  it.each([['GUADELOUPE', 2.1], ['MARTINIQUE', 2.1], ['REUNION', 2.1], ['METROPOLE', 5.5], [null, 5.5]])('territoire %s : %s %%', async (territoire, taux) => {
    mocks.territoire = territoire
    expect(await facturer()).toMatchObject({ tauxTVA: taux })
  })
})

describe('ligne de facture d’un lot dont l’arbre a changé de variété (CAISSE)', () => {
  it('décrit ce qui a été pesé, pas la fiche du jour', async () => {
    mocks.lot = { ...mocks.lot!, statut: 'vendu', clientId: 4, clientNom: 'Primeur A', prixTotal: 40, especeSnapshot: 'Pommier', varieteSnapshot: 'Golden', arbre: { nom: 'Rang 2', espece: 'Poirier', variete: 'Conférence' } }
    mocks.client = { id: 4, nom: 'Primeur A', exonererTVA: false }
    mocks.historique = { paye: false, modeReglement: null, montant: 40, clientId: 4, clientExonere: false }
    const { creerFacture } = await import('@/lib/facture-utils')
    vi.mocked(creerFacture).mockResolvedValueOnce({ id: 77 } as never)
    await expect(modifierVenteVerger('fruit', 'u1', 'u1', 3, { creerFacture: true })).rejects.toBe(SUITE)
    const description = vi.mocked(creerFacture).mock.calls[0][1].lignes[0].description
    expect(description).toContain('Pommier')
    expect(description).not.toContain('Poirier')
  })
})
