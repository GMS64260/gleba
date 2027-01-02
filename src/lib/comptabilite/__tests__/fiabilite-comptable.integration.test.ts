/**
 * Scénarios comptables de la revue du 2026-12-27, joués par les routes sur
 * PostgreSQL. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { PATCH as changerFacture, POST as avoirRoute } from '@/app/api/comptabilite/factures/route'
import { chargerJournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as sourcesRoute } from '@/app/api/comptabilite/depenses/route'
import { DELETE as supprimerVente, PATCH as corrigerVente, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { DELETE as annulerRoute, GET as suiviRoute, POST as reglerRoute } from '@/app/api/comptabilite/reglements/route'
import { PATCH as corrigerConsommation, POST as creerConsommation } from '@/app/api/elevage/consommations-aliments/route'
import { PATCH as modifierAbattage, POST as creerAbattage } from '@/app/api/elevage/abattages/route'
import { PATCH as modifierRecolte } from '@/app/api/recoltes/[id]/route'
import { deleteAutoEntry, createDepenseFromConsommationAliment, createDepenseFromLotAnimaux, upsertVenteFromReservationElevage } from '@/lib/auto-compta'
import { enregistrerReglement, annulerReglement } from '@/lib/comptabilite/reglements'
import { rattacherReglementsFacture } from '@/lib/comptabilite/suivi-reglement-source'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'
import { computeStocksUnifies } from '@/lib/comptabilite/stocks-unifies'
import { chargerRevenusCultures } from '@/lib/comptabilite/revenus-cultures'
import { annulerFactureLiee, creerFacture } from '@/lib/facture-utils'
import { invalidateKpi } from '@/lib/kpi/cache'
import { chargerFacturesRevenus } from '@/lib/kpi/compta'
import { modifierVenteVerger } from '@/lib/verger/vente'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)
const an = (a: number) => [new Date(a, 0, 1), new Date(a, 11, 31, 23, 59, 59, 999)] as const
const bilan = (annee: number) => appeler(bilanRoute, `comptabilite/bilan?year=${annee}`)
const graphique = async (userId: string, annee: number) => {
  invalidateKpi(userId)
  const s = await calculerStatsExercice(userId, annee)
  return { total: s.stats.revenus, parts: Object.fromEntries(s.charts.revenusParCategorie.map((c) => [c.categorie, c.montant])) }
}
const regler = (userId: string, type: 'Facture' | 'DepenseManuelle' | 'VenteManuelle', id: number, montant: number, date: string, remboursement = false) =>
  enregistrerReglement(userId, userId, { type, id, montant, date: jour(date), modeReglement: 'Virement', remboursement, cleIdempotence: randomUUID() })
const facture = (userId: string, date: string, lignes: Array<{ ttc: number; taux?: number; stock?: [string, string] }>, plus: object = {}) => {
  const l = lignes.map(({ ttc, taux = 5.5, stock }) => {
    const ht = Math.round((ttc / (1 + taux / 100)) * 100) / 100
    return { description: stock?.[0] ?? 'Légumes', quantite: 1, unite: 'kg', prixUnitaire: ht, tauxTVA: taux, montantHT: ht, montantTVA: Math.round((ttc - ht) * 100) / 100, montantTTC: ttc, articleStockType: stock?.[0], articleStockId: stock?.[1] }
  })
  const somme = (c: 'montantHT' | 'montantTVA' | 'montantTTC') => Math.round(l.reduce((s, x) => s + x[c], 0) * 100) / 100
  return prisma.$transaction((tx) => creerFacture(tx, { userId, type: 'facture', clientNom: 'Client fictif', date: jour(date), statut: 'emise', totalHT: somme('montantHT'), totalTVA: somme('montantTVA'), totalTTC: somme('montantTTC'), lignes: l, ...plus }))
}

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!BASE_JETABLE)('fiabilité comptable (revue du 2026-12-27)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('C09 : un virement reçu avant la facture est une avance à la clôture, puis s’impute une seule fois', async () => {
    const userId = await creerFerme()
    const f = await facture(userId, '2026-01-03', [{ ttc: 105.5 }])
    await regler(userId, 'Facture', f.id, 30, '2025-12-30')
    const avant = await bilan(2025), apres = await bilan(2026)
    expect([avant.passif.avancesClients, avant.actif.creances, avant.passif.clientsARembourser]).toEqual([30, 0, 0])
    expect((await soldesFec(2025))['411000']).toBe(-30)
    expect([apres.passif.avancesClients, apres.actif.creances]).toEqual([0, 75.5])
  })

  // Fiches du 2026-12-31 : l'ancienne fenêtre annulait un encaissement corrigé entre-temps sur un autre poste ;
  // deux annulations contradictoires du même versement étaient toutes deux annoncées réussies.
  it('l’annulation vaut pour le versement que la fenêtre montrait, et la seconde, contradictoire, est refusée', async () => {
    const userId = await creerFerme()
    const d = await prisma.depenseManuelle.create({ data: { userId, date: jour('2026-12-01'), categorie: 'semences', description: 'Semences', montant: 100, montantHT: 100, montantTVA: 0, tauxTVA: 0, paye: false, comptable: true } })
    const v = await regler(userId, 'DepenseManuelle', d.id, 100, '2026-12-02')
    const annuler = (corps: object) => appeler(annulerRoute, 'comptabilite/reglements', 'DELETE', { id: v.id, ...corps })
    // Sur un autre poste, la référence et la note sont corrigées.
    await prisma.reglement.update({ where: { id: v.id }, data: { reference: 'CHQ 2', notes: 'Reçu vérifié' } })
    await expect(annuler({ motif: 'Saisie en double', nature: 'erreur', referenceLue: null, notesLue: null }))
      .rejects.toThrow(/corrigé depuis l’ouverture de la fenêtre : référence « CHQ 2 », note « Reçu vérifié »\. Rien n’a été annulé.*"code":"FICHE_CHANGEE"/)
    expect((await prisma.reglement.findUniqueOrThrow({ where: { id: v.id } })).annuleLe).toBeNull()
    expect((await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: d.id } })).paye).toBe(true)
    // Confirmée sur le versement relu, l'annulation passe ; redemandée à l'identique, elle reste silencieuse.
    const vue = { referenceLue: 'CHQ 2', notesLue: 'Reçu vérifié' }
    await annuler({ motif: 'Saisie en double', nature: 'erreur', ...vue })
    await annuler({ motif: 'Saisie en double', nature: 'erreur', ...vue })
    // Une autre décision sur le même versement : refusée, le premier choix reste.
    await expect(annuler({ motif: 'Chèque revenu impayé', nature: 'rejet', ...vue }))
      .rejects.toThrow(/déjà annulé comme erreur de saisie, avec le motif « Saisie en double »\. Votre demande \(paiement rejeté\) n’a pas été enregistrée.*"code":"REGLEMENT_DEJA_ANNULE"/)
    expect(await prisma.reglement.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ natureAnnulation: 'erreur', motifAnnulation: 'Saisie en double' })
    // Un ancien écran, qui ne dit rien de ce qu'il montrait, annule comme avant.
    const autre = await regler(userId, 'DepenseManuelle', d.id, 40, '2026-12-05')
    await prisma.reglement.update({ where: { id: autre.id }, data: { reference: 'VIR 9' } })
    await appeler(annulerRoute, 'comptabilite/reglements', 'DELETE', { id: autre.id, motif: 'Saisie en double' })
    expect((await prisma.reglement.findUniqueOrThrow({ where: { id: autre.id } })).annuleLe).not.toBeNull()
  })

  // Fiche du 2027-01-02 : un règlement préparé sur une pièce déclarée payée s'écrivait sur la même ligne,
  // corrigée entre-temps (autre référence, autre montant, à payer).
  it('un règlement vaut pour la pièce que la fenêtre montrait : corrigée depuis, elle se relit', async () => {
    const userId = await creerFerme()
    const d = await prisma.depenseManuelle.create({ data: { userId, date: jour('2026-12-01'), categorie: 'semences', description: 'Graines de fève', numeroPiece: 'FEVES-68', montant: 26.85, montantHT: 26.85, montantTVA: 0, tauxTVA: 0, paye: true, comptable: true } })
    const suivi = () => appeler(suiviRoute, `comptabilite/reglements?type=DepenseManuelle&id=${d.id}`)
    const cle = randomUUID()
    const payer = (etatVu: string | undefined, montant: number, plus: object = {}) => appeler(reglerRoute, 'comptabilite/reglements', 'POST', { type: 'DepenseManuelle', id: d.id, montant, date: '2026-12-10', modeReglement: 'Virement', cleIdempotence: cle, ...(etatVu ? { etatVu } : {}), ...plus })
    const ancienne = await suivi()
    expect(ancienne).toMatchObject({ piece: 'FEVES-68', historiquePaye: true, resteAPayer: 0 })
    const changements = [{ paye: false }, { numeroPiece: 'FEVES-86' }, { montant: 36.85, montantHT: 36.85 }]
    for (const data of changements) {
      const avant = await suivi()
      await prisma.depenseManuelle.update({ where: { id: d.id }, data })
      await expect(payer(avant.etatPiece, 26.85, { regularisationHistorique: true })).rejects.toThrow(/Cette pièce a changé.*"code":"FICHE_CHANGEE"/)
    }
    expect(await prisma.reglement.count({ where: { userId } })).toBe(0)
    expect((await soldesFec(2026))['512100']).toBeUndefined()
    const relue = await suivi()
    expect(relue).toMatchObject({ piece: 'FEVES-86', montantTotal: 36.85, resteAPayer: 36.85, historiquePaye: false })
    // Sur la pièce relue, il passe ; renvoyé à l'identique après une réponse perdue, il ne compte qu'une fois.
    const premier = await payer(relue.etatPiece, 20)
    expect((await payer(relue.etatPiece, 20)).data.id).toBe(premier.data.id)
    // Un versement noté ailleurs change aussi ce qui reste à payer.
    await expect(payer(relue.etatPiece, 10, { cleIdempotence: randomUUID() })).rejects.toThrow(/FICHE_CHANGEE/)
    // Un ancien écran ne dit rien de ce qu'il montrait : rien n'est comparé.
    await payer(undefined, 16.85, { cleIdempotence: randomUUID() })
    expect(await suivi()).toMatchObject({ resteAPayer: 0, montantRegle: 36.85 })
  })

  // Fiche du 2026-12-31 : une vente de 2025, ses deux virements annulés en 2027, puis la vente supprimée :
  // 105,50 € restaient au crédit du client dans le journal de 2025, dont le bilan était vide.
  describe('versements annulés une autre année, puis pièce disparue', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T10:00:00Z') }) })
    afterEach(() => { vi.useRealTimers() })
    const vente = (date: string) => appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date, categorie: 'fruits', description: 'Pommes', quantite: 10, unite: 'kg', prixUnitaire: 10.55, montant: 105.5, module: 'verger', paye: false, tauxTVA: 0 })
    const supprimer = (id: number) => appeler(supprimerVente, `comptabilite/ventes-manuelles?id=${id}`, 'DELETE')
    const annulees = async (userId: string, nature: 'erreur' | 'rejet' = 'erreur') => {
      const v = await vente('2025-06-10')
      for (const [montant, date] of [[21.1, '2025-06-20'], [84.4, '2025-07-05']] as const)
        await annulerReglement(userId, userId, (await regler(userId, 'VenteManuelle', v.id, montant, date)).id, 'Erreur de saisie', nature)
      return v.id as number
    }

    it('la vente se supprime, et ni 2025 ni 2027 ne gardent une ligne que rien ne justifie', async () => {
      const userId = await creerFerme(), id = await annulees(userId)
      // Tant que la vente existe, ses versements et leurs extournes restent au journal.
      expect([(await soldesFec(2025))['411000'] ?? 0, (await soldesFec(2027))['411000'] ?? 0]).toEqual([0, 105.5])
      await supprimer(id)
      expect([await soldesFec(2025), await soldesFec(2027)]).toEqual([{}, {}])
      const b = await bilan(2025)
      expect([b.passif.avancesClients, b.actif.creances]).toEqual([0, 0])
      // La trace des saisies annulées reste, en base et au journal des encaissements.
      expect(await prisma.reglement.count({ where: { userId, annuleLe: { not: null } } })).toBe(2)
      expect((await chargerJournalEncaissements(userId, ...an(2025))).annulees.map((a) => a.montant).sort()).toEqual([2110, 8440])
    })

    it('ramenée à zéro, la pièce ne laisse pas non plus ses versements seuls', async () => {
      const userId = await creerFerme(), id = await annulees(userId)
      await appeler(corrigerVente, 'comptabilite/ventes-manuelles', 'PATCH', { id, montant: 0 })
      expect([(await soldesFec(2025))['411000'] ?? 0, (await soldesFec(2027))['411000'] ?? 0]).toEqual([0, 0])
    })

    it('un chèque rejeté a bien existé : la pièce est gardée', async () => {
      const userId = await creerFerme(), id = await annulees(userId, 'rejet')
      await expect(supprimer(id)).rejects.toThrow(/Un versement de cette vente a été rejeté par la banque/)
      expect(await prisma.venteManuelle.count({ where: { id } })).toBe(1)
      // La ramener à zéro laisserait le même trou : refusé de même, montant gardé.
      await expect(appeler(corrigerVente, 'comptabilite/ventes-manuelles', 'PATCH', { id, montant: 0 })).rejects.toThrow(/Un versement de cette vente a été rejeté par la banque/)
      expect((await prisma.venteManuelle.findUniqueOrThrow({ where: { id } })).montant).toBe(105.5)
    })

    it('versement noté sur la vente avant sa facture : la facture le justifie tant qu’elle existe, plus une fois annulée', async () => {
      const userId = await creerFerme()
      const miroir = await prisma.venteManuelle.create({ data: { userId, date: jour('2025-06-10'), categorie: 'recoltes', description: 'Radis', montant: 105.5, montantHT: 105.5, montantTVA: 0, tauxTVA: 0, module: 'potager', paye: false, auto: true, sourceType: 'recolte', sourceId: 900001 } })
      const v = await regler(userId, 'VenteManuelle', miroir.id, 105.5, '2025-06-20')
      const f = await facture(userId, '2025-06-21', [{ ttc: 105.5 }])
      await prisma.$transaction((tx) => rattacherReglementsFacture(tx, userId, 'vente', 'recolte', 900001, f.id))
      await annulerReglement(userId, userId, v.id, 'Erreur de saisie')
      const cibles = () => prisma.cibleReglement.count({ where: { userId } })
      // L'écriture de la vente part : la facture porte encore ces versements, rien n'est détaché.
      await deleteAutoEntry('recolte', 900001, 'vente', userId)
      expect(await cibles()).toBe(2)
      expect((await soldesFec(2027))['411000'] ?? 0).toBe(105.5)
      // La facture annulée à son tour, plus aucune pièce ne les justifie.
      await prisma.$transaction((tx) => annulerFactureLiee(tx, userId, f.id))
      expect(await cibles()).toBe(0)
      expect([(await soldesFec(2025))['411000'] ?? 0, (await soldesFec(2027))['411000'] ?? 0]).toEqual([0, 0])
    })

    it('une facture annulée ne laisse pas davantage son versement seul au journal', async () => {
      const userId = await creerFerme()
      const f = await facture(userId, '2025-06-10', [{ ttc: 105.5 }])
      await annulerReglement(userId, userId, (await regler(userId, 'Facture', f.id, 105.5, '2025-06-20')).id, 'Erreur de saisie')
      await appeler(changerFacture, 'comptabilite/factures', 'PATCH', { id: f.id, statut: 'annulee' })
      expect([(await soldesFec(2025))['411000'] ?? 0, (await soldesFec(2027))['411000'] ?? 0]).toEqual([0, 0])
    })

    it('récolte facturée, versement de la facture annulé, puis remise en stock depuis l’atelier : rien ne reste seul', async () => {
      const userId = await creerFerme()
      const espece = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId } })
      const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee: 2025, longueur: 1 } })
      // Facture émise et due : une vente déclarée payée d'emblée suit déjà son propre mécanisme.
      const f = await facture(userId, '2025-12-20', [{ ttc: 105.5 }])
      const r = await prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: culture.id, date: jour('2025-12-19'), quantite: 10, unite: 'kg', statut: 'vendu', dateVente: jour('2025-12-20'), prixTotal: 105.5, prixKg: 10.55, clientNom: 'Client fictif', factureId: f.id } })
      await annulerReglement(userId, userId, (await regler(userId, 'Facture', f.id, 105.5, '2025-12-20')).id, 'Erreur de saisie')
      expect((await soldesFec(2027))['411000'] ?? 0).toBe(105.5)
      await appeler(modifierRecolte, `recoltes/${r.id}`, 'PATCH', { statut: 'en_stock' }, String(r.id))
      expect((await prisma.facture.findUniqueOrThrow({ where: { id: f.id } })).statut).toBe('annulee')
      expect([(await soldesFec(2025))['411000'] ?? 0, (await soldesFec(2027))['411000'] ?? 0]).toEqual([0, 0])
    })

    it('achat d’animaux payé puis annulé, coût remis à zéro : la dépense part sans laisser son paiement', async () => {
      const userId = await creerFerme()
      const espece = await prisma.especeAnimale.create({ data: { id: `brebis-${userId}`, nom: 'Brebis fictive', type: 'mammifere_petit', production: 'viande' } })
      const lot = await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Lot fictif', quantiteInitiale: 4, quantiteActuelle: 4, dateArrivee: jour('2025-05-02'), prixAchatTotal: 200 } })
      await createDepenseFromLotAnimaux(userId, lot)
      const d = await prisma.depenseManuelle.findFirstOrThrow({ where: { userId, sourceType: 'achat_animal' } })
      await prisma.depenseManuelle.update({ where: { id: d.id }, data: { paye: false } })
      await annulerReglement(userId, userId, (await regler(userId, 'DepenseManuelle', d.id, 200, '2025-05-10')).id, 'Erreur de saisie')
      expect((await soldesFec(2027))['401000'] ?? 0).not.toBe(0)
      await createDepenseFromLotAnimaux(userId, { ...lot, prixAchatTotal: 0 })
      expect(await prisma.depenseManuelle.count({ where: { userId } })).toBe(0)
      expect([await soldesFec(2025), await soldesFec(2027)]).toEqual([{}, {}])
    })
  })

  // Fiche du 2026-12-31 : la conciliation des récoltes gardait « en stock » le kilo déjà vendu en boutique,
  // qui ne ressortait dans aucune sortie.
  // Édition publique seulement : dans l'édition complète, publier un lot en répartit le stock en base et la
  // fiche a son propre essai (publication suivie).
  it.skipIf('sourceStockSuivi' in prisma.produitBoutique.fields)('un lot dont le stock vit en boutique compte le reliquat de la boutique, et sa vente sort une seule fois', async () => {
    const userId = await creerFerme()
    const annee = new Date().getFullYear()
    const espece = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId } })
    const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee, longueur: 1 } })
    const lot = (quantite: number) => prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: culture.id, date: new Date(annee, 0, 1, 12), quantite, unite: 'kg', statut: 'en_stock' } })
    const enBoutique = await lot(10), aLaFerme = await lot(5), enBottes = await lot(4)
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    // 10 kg confiés à la boutique, 1 kg déjà vendu : il lui en reste 9.
    await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Radis', prix: 3, unite: 'kg', stockDispo: 9, recolteId: enBoutique.id } })
    // Vendu à la botte : le stock du produit ne dit rien des kilos du lot, qui reste compté comme avant.
    await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Botte de radis', prix: 2, unite: 'botte', stockDispo: 3, recolteId: enBottes.id } })
    const { reconciliationPotager } = await computeStocksUnifies(userId)
    expect(reconciliationPotager?.parStatut).toMatchObject({ en_stock: 9 + 5 + 4, 'livré': 1 })
    expect(aLaFerme.id).toBeGreaterThan(0)
  })

  it('C19 : un achat payé au-delà de son montant se voit au bilan, et ne se crée plus par annulation', async () => {
    const userId = await creerFerme()
    const d = await prisma.depenseManuelle.create({ data: { userId, date: jour('2026-12-01'), categorie: 'semences', description: 'Semences', montant: 100, montantHT: 100, montantTVA: 0, tauxTVA: 0, paye: false, comptable: true } })
    await regler(userId, 'DepenseManuelle', d.id, 100, '2026-12-02')
    const rendu = await regler(userId, 'DepenseManuelle', d.id, 20, '2026-12-03', true)
    await regler(userId, 'DepenseManuelle', d.id, 20, '2026-12-04')
    await expect(annulerReglement(userId, userId, rendu.id, 'Erreur')).rejects.toThrow('réglée de nouveau')
    // Dossier d'avant ce refus : le trop-versé est à l'actif, comme le 401 débiteur du FEC.
    await prisma.reglement.update({ where: { id: rendu.id }, data: { annuleLe: new Date(), annulePar: userId, motifAnnulation: 'Ancien' } })
    const b = await bilan(2026)
    expect([b.actif.avancesFournisseurs, b.passif.dettesFournisseurs]).toEqual([20, 0])
    expect((await soldesFec(2026))['401000']).toBe(20)
  })

  it('C35 : un remboursement ne précède pas l’argent reçu, et le garde', async () => {
    const userId = await creerFerme()
    vi.setSystemTime(new Date('2026-01-06T10:00:00.000Z'))
    const f = await facture(userId, '2025-12-20', [{ ttc: 105.5 }])
    const paiement = await regler(userId, 'Facture', f.id, 105.5, '2026-01-05')
    await expect(regler(userId, 'Facture', f.id, 50, '2025-12-22', true)).rejects.toThrow('pas encore reçu')
    expect((await bilan(2025)).actif.creances).toBe(105.5)
    await regler(userId, 'Facture', f.id, 50, '2026-01-05', true)
    await regler(userId, 'Facture', f.id, 50, '2026-01-06')
    await expect(annulerReglement(userId, userId, paiement.id, 'Erreur')).rejects.toThrow('Annulez d’abord')
  })

  it('C34 : un acompte à trois décimales garde un total de 120,00 €', async () => {
    const userId = await creerFerme()
    await prisma.$transaction((tx) => upsertVenteFromReservationElevage(tx, userId, { id: randomUUID(), statut: 'livree', acompte: 30.005, montant: 120, dateReservation: jour('2026-05-01'), dateLivraison: jour('2026-06-01') }))
    const ventes = await prisma.venteManuelle.findMany({ where: { userId }, orderBy: { date: 'asc' } })
    expect(ventes.map((v) => v.montant)).toEqual([30.01, 89.99])
    expect(await graphique(userId, 2026)).toEqual({ total: 120, parts: { Animaux: 120 } })
  })

  it('C40 : quantité, prix unitaire et total d’une vente se corrigent ensemble', async () => {
    await creerFerme()
    const data = await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date: '2026-12-10', categorie: 'fruits', description: 'Pommes', quantite: 10, unite: 'kg', prixUnitaire: 10.55, montant: 105.5, module: 'verger', paye: false, tauxTVA: 5.5 })
    const lue = async () => { const v = await prisma.venteManuelle.findUniqueOrThrow({ where: { id: data.id } }); return [v.quantite, v.unite, v.prixUnitaire, v.montant] }
    const corriger = (corps: object) => appeler(corrigerVente, 'comptabilite/ventes-manuelles', 'PATCH', { id: data.id, ...corps })
    await corriger({ quantite: 20, unite: 'pièce', prixUnitaire: 11, montant: 220 })
    expect(await lue()).toEqual([20, 'pièce', 11, 220])
    await corriger({ montant: 200 })
    expect(await lue()).toEqual([20, 'pièce', 10, 200])
    await expect(corriger({ prixUnitaire: 12 })).rejects.toThrow('20 × 12 font 240')
    await corriger({ description: 'Pommes tardives' })
    expect(await lue()).toEqual([20, 'pièce', 10, 200])
  })

  it('C08, C13 : une récolte de décembre facturée en janvier garde compte, atelier, culture et exercice', async () => {
    const userId = await creerFerme()
    vi.setSystemTime(new Date('2026-01-03T10:00:00.000Z'))
    const espece = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId } })
    const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee: 2025, longueur: 1 } })
    const r = await prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: culture.id, date: jour('2025-12-20'), quantite: 10, unite: 'kg', statut: 'en_stock' } })
    const patch = (corps: object) => appeler(modifierRecolte, `recoltes/${r.id}`, 'PATCH', corps, String(r.id))
    await patch({ statut: 'vendu', dateVente: '2025-12-30', prixTotal: 105.5, creerFacture: true, clientNom: 'Client fictif' })
    expect([await graphique(userId, 2025), await graphique(userId, 2026)]).toEqual([{ total: 0, parts: {} }, { total: 105.5, parts: { 'Légumes (récoltes)': 105.5 } }])

    const f = await prisma.facture.findFirstOrThrow({ where: { userId }, include: { lignes: true } })
    const photo = async () => ({
      fec: await soldesFec(2026),
      atelier: (await chargerFacturesRevenus(userId, ...an(2026))).map((x) => x.moduleSource),
      culture: (await chargerRevenusCultures(userId, ...an(2026))).get(culture.id)?.revenus,
    })
    const avant = await photo()
    expect(avant.fec['701100']).toBe(-100)
    expect(avant).toMatchObject({ atelier: ['potager'], culture: 105.5 })
    // Avoir intégral l'année suivante, puis remise en stock du lot.
    vi.setSystemTime(new Date('2027-01-03T10:00:00.000Z'))
    await appeler(avoirRoute, 'comptabilite/factures', 'POST', { type: 'avoir', factureOrigineId: f.id, statut: 'emise', date: '2027-01-03', objet: 'Retour', clientNom: 'Client fictif', totalHT: 100, totalTVA: 5.5, totalTTC: 105.5, lignes: [{ description: 'Retour', quantite: 1, unite: 'lot', prixUnitaire: 100, tauxTVA: 5.5, montantHT: 100, montantTVA: 5.5, montantTTC: 105.5 }] })
    await patch({ statut: 'en_stock' })
    expect(await photo()).toEqual(avant)
    expect((await soldesFec(2027))['701100']).toBe(100)
    expect(await graphique(userId, 2026)).toEqual({ total: 105.5, parts: { 'Légumes (récoltes)': 105.5 } })
  })

  it('C11 : une vente de bois annulée quitte le graphique, une revente y revient une fois', async () => {
    const userId = await creerFerme()
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Noyer fictif', type: 'fruitier', posX: 0, posY: 0 } })
    const bois = await prisma.productionBois.create({ data: { userId, arbreId: arbre.id, date: jour('2026-11-01'), type: 'elagage', volumeM3: 1, statut: 'en_stock' } })
    const lot = (corps: object) => modifierVenteVerger('bois', userId, userId, bois.id, corps)
    await lot({ statut: 'vendu', dateVente: '2026-12-01', prixVente: 100 })
    expect(await graphique(userId, 2026)).toEqual({ total: 100, parts: { Bois: 100 } })
    await lot({ statut: 'en_stock' })
    expect(await graphique(userId, 2026)).toEqual({ total: 0, parts: {} })
    await lot({ statut: 'vendu', dateVente: '2026-12-02', prixVente: 80 })
    expect(await graphique(userId, 2026)).toEqual({ total: 80, parts: { Bois: 80 } })
  })

  it('C12 : facturer une vente de viande la garde dans sa catégorie, avoir déduit', async () => {
    const userId = await creerFerme()
    const lot = await prisma.lotAnimaux.create({ data: { userId, nom: 'Agneaux', quantiteInitiale: 5, quantiteActuelle: 5, especeAnimaleId: (await prisma.especeAnimale.create({ data: { id: `ovin-${userId}`, nom: 'Ovin fictif', type: 'mammifere_petit', production: 'viande' } })).id } })
    const { data } = await appeler(creerAbattage, 'elevage/abattages', 'POST', { lotId: lot.id, date: '2026-12-01', quantite: 1, destination: 'vente', prixVente: 105.5 })
    const id = data?.id ?? (await prisma.abattage.findFirstOrThrow({ where: { userId } })).id
    expect(await graphique(userId, 2026)).toEqual({ total: 105.5, parts: { Viande: 105.5 } })
    await appeler(modifierAbattage, 'elevage/abattages', 'PATCH', { id, creerFacture: true })
    expect(await graphique(userId, 2026)).toEqual({ total: 105.5, parts: { Viande: 105.5 } })
    const f = await prisma.facture.findFirstOrThrow({ where: { userId } })
    await facture(userId, '2026-12-20', [{ ttc: 21.1 }], { type: 'avoir', factureOrigineId: f.id })
    expect(await graphique(userId, 2026)).toEqual({ total: 84.4, parts: { Viande: 84.4 } })
  })

  it('C14 : un nouveau tarif d’aliment ne réécrit pas les consommations passées', async () => {
    const userId = await creerFerme()
    const aliment = await prisma.aliment.create({ data: { id: `orge-${userId}`, nom: 'Orge', ownerUserId: userId, origine: 'prive' } })
    const stock = await prisma.userStockAliment.create({ data: { userId, alimentId: aliment.id, stock: 100, prix: 1 } })
    const c = await prisma.consommationAliment.create({ data: { userId, alimentId: aliment.id, date: jour('2026-06-01'), quantite: 40 }, include: { aliment: { include: { userStocks: true } } } })
    await createDepenseFromConsommationAliment(userId, c)
    await prisma.userStockAliment.update({ where: { id: stock.id }, data: { prix: 2 } })
    expect((await calculerStatsExercice(userId, 2026)).stats.depensesParModule.elevage).toBe(40)
    const lignes = (await appeler(sourcesRoute, 'comptabilite/depenses?year=2026')).data as Array<{ source: string; montant: number; prixUnitaire: number }>
    expect(lignes.filter((l) => l.source === 'ConsommationAliment').map((l) => [l.montant, l.prixUnitaire])).toEqual([[40, 1]])
  })

  // Contre-revue du 2026-12-28 : corriger la note d'une distribution de juin la passait au prix de décembre.
  it('une consommation corrigée garde le prix du jour où elle a été notée', async () => {
    const userId = await creerFerme()
    const [orge, ble] = await Promise.all(['Orge', 'Blé'].map((nom) => prisma.aliment.create({ data: { id: `${nom}-${userId}`, nom, ownerUserId: userId, origine: 'prive', userStocks: { create: { userId, stock: 100, prix: nom === 'Orge' ? 1 : 3 } } } })))
    const c = await prisma.consommationAliment.create({ data: { userId, alimentId: orge.id, date: jour('2026-06-01'), quantite: 40 } })
    await createDepenseFromConsommationAliment(userId, c)
    await prisma.userStockAliment.updateMany({ where: { userId, alimentId: orge.id }, data: { prix: 2 } })
    const montant = async () => (await prisma.depenseManuelle.findFirstOrThrow({ where: { userId, sourceId: c.id } })).montant
    const corriger = (corps: object) => appeler(corrigerConsommation, 'elevage/consommations-aliments', 'PATCH', { id: c.id, alimentId: orge.id, quantite: 40, date: '2026-06-01', ...corps })
    await corriger({ notes: 'Ration du matin' })
    expect(await montant()).toBe(40)
    await corriger({ quantite: 30 })
    expect(await montant()).toBe(30)
    await corriger({ alimentId: ble.id })
    expect(await montant()).toBe(120)
  })

  // QA cmy7s75wd (2026-12-28) : 0,12 kg à 0,46 €/kg vaut 0,06 €, et 0,06 / 0,12 donnait 0,50 €/kg à la correction.
  it('corriger une quantité donne le coût de la saisie directe, même après un nouveau tarif', async () => {
    const userId = await creerFerme()
    const granules = await prisma.aliment.create({ data: { id: `granules-${userId}`, nom: 'Granulés', ownerUserId: userId, origine: 'prive', userStocks: { create: { userId, stock: 25.5, prix: 0.46 } } } })
    const poser = async (quantite: number) => (await appeler(creerConsommation, 'elevage/consommations-aliments', 'POST', { alimentId: granules.id, quantite, date: '2026-12-20' })).data.id as number
    const corriger = (id: number, quantite: number) => appeler(corrigerConsommation, 'elevage/consommations-aliments', 'PATCH', { id, alimentId: granules.id, quantite, date: '2026-12-20' })
    const montant = async (id: number) => (await prisma.depenseManuelle.findFirst({ where: { userId, sourceType: 'consommation_aliment', sourceId: id } }))?.montant ?? 0
    const [directe, corrigee, minuscule] = [await poser(1.08), await poser(0.12), await poser(0.01)]
    // Une note d'avant la colonne n'a que son montant arrondi : le prix de la ferme, inchangé, le redonne.
    const ancienne = await poser(0.12)
    await prisma.consommationAliment.update({ where: { id: ancienne }, data: { prixUnitaire: null } })
    for (const id of [corrigee, ancienne]) { await corriger(id, 1.08); expect(await montant(id)).toBe(0.5) }
    expect(await montant(directe)).toBe(0.5)
    await prisma.userStockAliment.updateMany({ where: { userId }, data: { prix: 0.9 } })
    await corriger(corrigee, 1.35)
    expect(await montant(corrigee)).toBe(0.62)
    expect(await montant(minuscule)).toBe(0)
    await corriger(minuscule, 1.08)
    expect(await montant(minuscule)).toBe(0.5)
    const lignes = (await appeler(sourcesRoute, 'comptabilite/depenses?year=2026')).data as Array<{ sourceId: number; source: string; prixUnitaire: number }>
    expect(lignes.filter((l) => l.source === 'ConsommationAliment').map((l) => l.prixUnitaire)).toEqual([0.46, 0.46, 0.46, 0.46])
  })

  it('un aliment vaut le prix affiché, et un stock négatif ne vaut rien', async () => {
    const userId = await creerFerme()
    const creer = (nom: string, stock: object) => prisma.aliment.create({ data: { id: `${nom}-${userId}`, nom, ownerUserId: userId, origine: 'prive', userStocks: { create: { userId, ...stock } } } })
    // Coût unitaire rempli une fois par une migration, prix corrigé depuis à l'écran.
    await creer('Orge', { stock: 100, prix: 0.39, coutUnitaire: 390 })
    await creer('Foin', { stock: -5, stockMin: 10, prix: 2 })
    const { data } = await computeStocksUnifies(userId)
    expect(Object.fromEntries(data.filter((s) => s.categorie === 'Aliments').map((s) => [s.nom, s.valeur]))).toEqual({ Orge: 39, Foin: 0 })
  })

  // Livrée en décembre dernier : ce que la réservation a écrit dans ces comptes n'en sort plus par un formulaire.
  it.each([
    ['prix vidé', { montant: null }], ['acompte ramené à zéro', { acompte: 0 }], ['remise déplacée', { dateLivraison: jour('2026-01-04') }],
  ] as const)('réservation d’une année passée : %s, refusé', async (_cas, correction) => {
    const userId = await creerFerme()
    const reservation = { id: randomUUID(), statut: 'livree', acompte: 30, montant: 120, dateReservation: jour('2025-11-20'), dateLivraison: jour('2025-12-15') }
    const enregistrer = (r: object) => prisma.$transaction((tx) => upsertVenteFromReservationElevage(tx, userId, r as typeof reservation))
    const ecritures = async () => (await prisma.venteManuelle.findMany({ where: { userId }, orderBy: { montant: 'asc' }, select: { montant: true, date: true } })).map((v) => [v.montant, v.date.toISOString().slice(0, 10)])
    vi.setSystemTime(new Date('2025-12-15T10:00:00.000Z'))
    await enregistrer(reservation)
    vi.setSystemTime(new Date('2026-12-24T10:00:00.000Z'))
    await expect(enregistrer({ ...reservation, ...correction })).rejects.toThrow('dans vos comptes de 2025')
    await enregistrer({ ...reservation, acquereurNom: 'Ferme voisine' })
    expect(await ecritures()).toEqual([[30, '2025-11-20'], [90, '2025-12-15']])
  })

  it('C15 : un lot sans date d’arrivée garde son achat dans l’atelier Élevage', async () => {
    const userId = await creerFerme()
    const lot = await prisma.lotAnimaux.create({ data: { userId, nom: 'Poulettes', quantiteInitiale: 50, quantiteActuelle: 50, prixAchatTotal: 1000, dateArrivee: jour('2026-03-01'), especeAnimaleId: (await prisma.especeAnimale.create({ data: { id: `poule-${userId}`, nom: 'Poule fictive', type: 'volaille', production: 'oeufs' } })).id } })
    await createDepenseFromLotAnimaux(userId, lot)
    await createDepenseFromLotAnimaux(userId, await prisma.lotAnimaux.update({ where: { id: lot.id }, data: { dateArrivee: null } }))
    const { stats } = await calculerStatsExercice(userId, 2026)
    expect([stats.depenses, stats.depensesParModule.elevage]).toEqual([1000, 1000])
  })

  it('C51 à C53 : œufs à la douzaine, intrants au coût unitaire, jus au demi-centime', async () => {
    const userId = await creerFerme()
    const espece = await prisma.especeAnimale.create({ data: { id: `ponte-${userId}`, nom: 'Poule fictive', type: 'volaille', production: 'oeufs' } })
    const lot = await prisma.lotAnimaux.create({ data: { userId, nom: 'Pondeuses', quantiteInitiale: 500, quantiteActuelle: 500, especeAnimaleId: espece.id } })
    await prisma.productionOeuf.create({ data: { userId, lotId: lot.id, date: jour('2026-12-20'), quantite: 1200 } })
    await prisma.venteProduit.create({ data: { userId, date: jour('2026-12-21'), type: 'oeufs', quantite: 1, unite: 'douzaine', prixUnitaire: 5, prixTotal: 5 } })
    const creerAliment = (nom: string, stock: object, prix?: number) => prisma.aliment.create({ data: { id: `${nom}-${userId}`, nom, prix, ownerUserId: userId, origine: 'prive', userStocks: { create: { userId, ...stock } } } })
    await creerAliment('Orge', { stock: 40, coutUnitaire: 2 })
    await creerAliment('Donné', { stock: 10, coutUnitaire: 0 })
    await creerAliment('Inconnu', { stock: 10 })
    await prisma.fertilisant.create({ data: { ...ficheNommee(`compost-${userId}`), userStocks: { create: { userId, stock: 20, coutUnitaire: 2 } } } })
    await prisma.lotTransforme.create({ data: { userId, produit: 'Jus fictif', numLot: 'J1', unite: 'L', quantite: 0.5, cleIdempotence: randomUUID(), stockDisponibleCommercial: 0.5, prixUnitaire: 2.01, date: jour('2026-12-01') } })
    const { data } = await computeStocksUnifies(userId)
    const valeur = (nom: string) => data.find((s) => s.nom.startsWith(nom))?.valeur
    expect([valeur('Stock œufs'), valeur('Orge'), valeur('Donné'), valeur('Inconnu'), valeur('compost'), valeur('Jus')]).toEqual([500, 80, 0, null, 40, 1.01])
    expect(data.filter((s) => ['Aliments', 'Fertilisants'].includes(s.categorie)).map((s) => s.valeurMethode).sort()).toEqual(['coût unitaire de la ferme', 'coût unitaire de la ferme', 'coût unitaire de la ferme', 'sans prix d’achat'])
  })

  it('C18 : trois avoirs qui soldent deux ateliers les ramènent à zéro, au FEC aussi', async () => {
    const userId = await creerFerme()
    const f = await facture(userId, '2026-10-01', [{ ttc: 10.01, taux: 0, stock: ['recolte', '900001'] }, { ttc: 10, taux: 0, stock: ['fruit', '900002'] }])
    for (const date of ['2026-10-05', '2026-11-05', '2026-12-05']) await facture(userId, date, [{ ttc: 6.67, taux: 0 }], { type: 'avoir', factureOrigineId: f.id })
    const parts = (await chargerFacturesRevenus(userId, ...an(2026))).flatMap((x) => x.ateliers)
    const somme = (module: string) => Math.round(parts.filter((p) => p.module === module).reduce((s, p) => s + p.montant, 0) * 100)
    expect([somme('potager'), somme('verger')]).toEqual([0, 0])
    const fec = await soldesFec(2026)
    expect([fec['701100'], fec['701200']]).toEqual([0, 0])
  })
})
