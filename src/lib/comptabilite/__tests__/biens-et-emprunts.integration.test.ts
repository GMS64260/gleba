/**
 * Biens durables et emprunts (évolution E66), sur PostgreSQL : un bien pèse par
 * son usure, une échéance se partage entre dette et charges, et rien ne compte
 * deux fois du bilan au FEC et aux coûts des ateliers.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { DELETE as supprimerDepense, PATCH as modifierDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as lirePrets, POST as creerPret } from '@/app/api/comptabilite/emprunts/route'
import { DELETE as supprimerPret, PUT as modifierPret } from '@/app/api/comptabilite/emprunts/[id]/route'
import { DELETE as annulerPaiement, POST as payer } from '@/app/api/comptabilite/emprunts/echeances/[id]/paiement/route'
import { GET as lireBiens, POST as creerBien } from '@/app/api/comptabilite/immobilisations/route'
import { DELETE as supprimerBien, PUT as modifierBien } from '@/app/api/comptabilite/immobilisations/[id]/route'
import { DELETE as annulerSortie, PUT as sortir } from '@/app/api/comptabilite/immobilisations/[id]/sortie/route'
import { PATCH as modifierVente, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { GET as lireCibles } from '@/app/api/comptabilite/reglements/cibles/route'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { ecrireChargesEchues } from '@/lib/comptabilite/emprunts.server'
import { chargerJournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const B = 'comptabilite/immobilisations', P = 'comptabilite/emprunts'
const acheter = async (corps: object = {}) => {
  const { id } = await appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', { date: '2026-01-01', categorie: 'materiel', description: 'Tracteur fictif', montant: 6000, fournisseurNom: null, module: 'autre', paye: false, tauxTVA: 0, journal: 'AC', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps })
  return prisma.depenseManuelle.findUniqueOrThrow({ where: { id } })
}
const bien = (depenseId: number | null, plus: object = {}) => ({ libelle: 'Tracteur', nature: 'materiel', depenseId, montant: 6000, dateAcquisition: '2026-01-01', miseEnService: '2026-01-01', dureeMois: 60, reprise: null, ateliers: [{ atelier: 'potager', part: 50 }, { atelier: 'verger', part: 30 }, { atelier: 'elevage', part: 20 }], notes: null, ...plus })
const suivre = async (depenseId: number | null, plus: object = {}): Promise<number> => (await appeler(creerBien, B, 'POST', bien(depenseId, plus))).data.id
const echeance = (date: string, capital: number, interets: number, assurance = 0) => ({ id: null as number | null, date, capital, interets, assurance })
const pret = (plus: object = {}) => ({ libelle: 'Prêt tracteur', preteur: 'Banque fictive', capital: 1000, dateDeblocage: '2026-01-05', tauxAnnuel: 2, reprise: null, immobilisationId: null, ateliers: [{ atelier: 'potager', part: 100 }], notes: null, echeances: [1, 2, 3, 4, 5].map((m) => echeance(`2026-0${m + 1}-05`, 200, 20)), ...plus })
const emprunter = async (plus: object = {}): Promise<number> => (await appeler(creerPret, P, 'POST', pret(plus))).data.id
const prets = async () => (await appeler(lirePrets, P)).data
const regler = (id: number, corps: object = {}) => appeler(payer, `${P}/echeances/x/paiement`, 'POST', { date: '2026-02-05', modeReglement: 'Prélèvement', cleIdempotence: randomUUID(), ...corps }, String(id))
const bilan = (annee = 2026) => appeler(bilanRoute, `comptabilite/bilan?year=${annee}`)
const vendre = async (corps: object = {}) => {
  const { id } = await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date: '2026-06-30', categorie: 'cession_materiel', description: 'Vente du tracteur', quantite: null, unite: null, prixUnitaire: null, montant: 3500, clientNom: null, module: 'verger', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps })
  return prisma.venteManuelle.findUniqueOrThrow({ where: { id } })
}
const au = (jour: string) => vi.setSystemTime(new Date(`${jour}T10:00:00.000Z`))
const refuse = async (geste: Promise<unknown>, texte: RegExp) => expect(geste).rejects.toThrow(texte)

describe.skipIf(!BASE_JETABLE)('biens durables et emprunts', () => {
  let userId: string
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') }); userId = await creerFerme('franchise-293b') })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('6 000 € sur cinq ans : 1 200 € d’usure la première année, 4 800 € de valeur, partout pareil', async () => {
    const achat = await acheter()
    expect((await appeler(lireBiens, `${B}?annee=2026`)).data.aCompleter).toMatchObject([{ id: achat.id, montant: 6000, montantRetenu: 6000 }])
    await suivre(achat.id)

    const b = await bilan()
    expect(b.actif.immobilisations).toBe(4800)
    expect(b.passif).toMatchObject({ resultatExercice: -1200, dettesFournisseurs: 6000, ecartEquilibrage: 0 })
    expect(b.biens).toMatchObject({ achats: 6000, amortissements: 1200, valeurDesSorties: 0, sansFiche: 0 })

    const { parModule, totaux, detail } = await computeCoutsProduction(userId, 2026)
    expect([parModule.potager.couts, parModule.verger.couts, parModule.elevage.couts, parModule.general.couts]).toEqual([600, 360, 240, 0])
    expect([totaux.coutTotal, totaux.depensesComptables, totaux.biens]).toEqual([1200, 6000, { achats: 6000, usure: 1200, sorties: 0 }])
    expect(detail.potager).toMatchObject([{ type: 'bien', montant: 600, total: 1200 }])

    expect(await soldesFec()).toEqual({ '215400': 6000, '281540': -1200, '401000': -6000, '681100': 1200 })
    expect((await appeler(lireBiens, `${B}?annee=2027`)).data).toMatchObject({ aCompleter: [], totaux: { brut: 6000, amorti: 2400, net: 3600, dotation: 1200 } })
  })

  it('au réel, le bien se compte hors taxe et le reste de la facture en petit équipement', async () => {
    await creerFerme('reel-normal')
    const achat = await acheter({ montant: 1200, tauxTVA: 20 })
    await suivre(achat.id, { montant: 900, ateliers: [{ atelier: 'potager', part: 100 }] })
    const b = await bilan()
    expect(b.actif).toMatchObject({ immobilisations: 720, creditTVA: 200 })
    expect(b.passif).toMatchObject({ resultatExercice: -280, ecartEquilibrage: 0 })
    expect(await soldesFec()).toEqual({ '215400': 900, '281540': -180, '401000': -1200, '445620': 200, '606300': 100, '681100': 180 })
    const { totaux } = await computeCoutsProduction((await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: achat.id } })).userId, 2026)
    expect(totaux.biens).toEqual({ achats: 1080, usure: 180, sorties: 0 })
    expect(totaux.coutTotal).toBe(300)
  })

  it('un bien d’avant Gleba reprend ses comptes d’alors ; vendu, il laisse sa valeur en charge', async () => {
    const id = await suivre(null, { dateAcquisition: '2024-01-01', miseEnService: '2024-01-01', reprise: { au: '2025-12-31', amorti: 2400 }, ateliers: [{ atelier: 'verger', part: 100 }] })
    expect((await bilan()).actif.immobilisations).toBe(2400)
    await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date: '2026-06-30', categorie: 'cession_materiel', description: 'Vente du tracteur', quantite: null, unite: null, prixUnitaire: null, montant: 3500, clientNom: null, module: 'verger', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null })
    const vente = await prisma.venteManuelle.findFirstOrThrow({ where: { userId } })
    await appeler(sortir, `${B}/x/sortie`, 'PUT', { cedeLe: '2026-06-30', motif: 'vente', venteId: vente.id }, String(id))

    const [fiche] = (await appeler(lireBiens, `${B}?annee=2026`)).data.biens
    expect(fiche).toMatchObject({ net: 0, dotationAnnee: 600, sortie: { net: 3000, prix: 3500, ecart: 500 } })
    const b = await bilan()
    expect(b.actif).toMatchObject({ immobilisations: 0, creances: 3500 })
    expect([b.biens, b.passif.resultatExercice]).toMatchObject([{ amortissements: 600, valeurDesSorties: 3000 }, -100])
    expect(await soldesFec()).toMatchObject({ '411000': 3500, '657000': 3000, '681100': 600, '757000': -3500, '215400': -6000, '281540': 3000 - 600 })
    expect((await computeCoutsProduction(userId, 2026)).parModule.verger).toMatchObject({ revenus: 3500, couts: 3600, marge: -100 })

    await refuse(appeler(supprimerBien, `${B}/x`, 'DELETE', undefined, String(id)), /Annulez d’abord sa sortie/)
    await appeler(annulerSortie, `${B}/x/sortie`, 'DELETE', undefined, String(id))
    expect((await bilan()).actif.immobilisations).toBe(2400)
  })

  it('un achat suivi garde sa catégorie, son existence et une fiche à sa mesure', async () => {
    const achat = await acheter()
    await refuse(suivre(achat.id, { montant: 6000.01 }), /dépasse celui de l’achat/)
    const id = await suivre(achat.id, { montant: 4000 })
    await refuse(suivre(achat.id, { montant: 2000.01 }), /Avec les autres biens/)
    await refuse(appeler(modifierDepense, 'comptabilite/depenses-manuelles', 'PATCH', { id: achat.id, categorie: 'carburant' }), /Matériel agricole/)
    await refuse(appeler(supprimerDepense, `comptabilite/depenses-manuelles?id=${achat.id}`, 'DELETE'), /porte la fiche du bien/)
    const { version } = (await appeler(lireBiens, B)).data.biens[0]
    await appeler(modifierBien, `${B}/x`, 'PUT', { ...bien(achat.id, { dureeMois: 48 }), versionLue: version }, String(id))
    await refuse(appeler(modifierBien, `${B}/x`, 'PUT', { ...bien(achat.id), versionLue: version }, String(id)), /modifiée depuis son ouverture/)
    expect((await appeler(lireBiens, B)).data.biens[0]).toMatchObject({ dotationAnnee: 1500, historique: [{ quoi: 'Avant : montant 4000,00, durée de 60 mois.' }] })
  })

  it('une facture peut porter plusieurs biens, et ne descend pas sous leur total', async () => {
    const achat = await acheter()
    await suivre(achat.id, { montant: 4000 })
    const reste = async () => (await appeler(lireBiens, `${B}?annee=2026`)).data.aCompleter
    expect(await reste()).toMatchObject([{ id: achat.id, entame: true, montantRetenu: 2000 }])
    await suivre(achat.id, { libelle: 'Remorque', montant: 2000 })
    expect(await reste()).toEqual([])
    const modifier = (corps: object) => appeler(modifierDepense, 'comptabilite/depenses-manuelles', 'PATCH', { id: achat.id, ...corps })
    await refuse(modifier({ montant: 5000 }), /valent 6000,00, et il n’en porterait plus que 5000,00/)
    await modifier({ montant: 6500 })
    expect(await bilan()).toMatchObject({ actif: { immobilisations: 4800 }, passif: { resultatExercice: -1700, ecartEquilibrage: 0 } })
  })

  it('la TVA de l’achat devenue récupérable, les fiches se partagent le hors taxe au bilan comme au FEC', async () => {
    const achat = await acheter({ montant: 6000, tauxTVA: 20 })
    await suivre(achat.id)
    // Régime corrigé après coup : l'achat ne vaut plus que 5 000 € hors taxe.
    await prisma.exploitation.update({ where: { userId }, data: { regimeTva: 'reel-normal' } })
    await prisma.regimeTvaPeriode.deleteMany({ where: { userId } })
    const b = await bilan()
    expect(b).toMatchObject({ actif: { immobilisations: 4000, creditTVA: 1000 }, passif: { resultatExercice: -1000, ecartEquilibrage: 0 } })
    expect(await soldesFec()).toEqual({ '215400': 5000, '281540': -1000, '401000': -6000, '445620': 1000, '681100': 1000 })
    expect((await appeler(lireBiens, `${B}?annee=2026`)).data.biens[0].alerte).toMatch(/ne vaut plus que 5000,00/)
  })

  it('le prix de sortie est celui des comptes, et la vente reste dans l’année de la sortie', async () => {
    const id = await suivre((await acheter()).id), sortirLe = (cedeLe: string, venteId: number | null) => appeler(sortir, `${B}/x/sortie`, 'PUT', { cedeLe, motif: 'vente', venteId }, String(id))
    // Franchise : pas de TVA facturée, même si la vente porte un taux ; tout le prix est un produit.
    const vente = await vendre({ montant: 3000, tauxTVA: 20 })
    expect((await appeler(lireBiens, `${B}?annee=2026`)).data.ventes).toMatchObject([{ id: vente.id, montant: 3000 }])
    au('2027-01-10')
    await refuse(sortirLe('2027-01-05', vente.id), /La vente est de 2026/)
    au('2026-12-31')
    await sortirLe('2026-06-30', vente.id)
    expect((await appeler(lireBiens, `${B}?annee=2026`)).data.biens[0].sortie).toMatchObject({ prix: 3000, net: 5400, ecart: -2400 })
    await refuse(appeler(modifierVente, 'comptabilite/ventes-manuelles', 'PATCH', { id: vente.id, date: '2025-12-31' }), /reste dans la même année/)
    await appeler(modifierVente, 'comptabilite/ventes-manuelles', 'PATCH', { id: vente.id, date: '2026-07-02' })
  })

  it('le bilan explique le passage du bénéfice au résultat, terme à terme', async () => {
    await suivre((await acheter()).id)
    const { passage, passif } = await bilan()
    expect(passage).toEqual({ benefice: -6000, taxe: 0, achats: 6000, usure: -1200, sorties: 0, stocks: 0 })
    expect(Object.values(passage as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(passif.resultatExercice)
  })

  it('un versement de prêt pas noté se dit au bilan ; en banque, l’échéance ouverte passe avant celle notée payée', async () => {
    au('2026-02-06')
    await emprunter()
    const compte = await prisma.compteBancaire.create({ data: { userId, nom: 'Compte fictif', devise: 'EUR' } })
    await prisma.soldeTresorerie.create({ data: { userId, compteId: compte.id, jour: new Date('2026-02-05T00:00:00.000Z'), montantCentimes: BigInt(10_000), devise: 'EUR' } })
    const b = await bilan()
    expect(b.passif.emprunts).toBe(1000)
    expect(b.diagnostic.reasons.join(' ')).toMatch(/Le versement du prêt « Prêt tracteur » n’est pas noté/)
    expect(b.diagnostic.reasons.join(' ')).not.toMatch(/viennent d’avant cette année/)
    await regler((await prets()).emprunts[0].echeances[0].id)
    const cibles = (await appeler(lireCibles, 'comptabilite/reglements/cibles?q=tracteur')).data.filter((c: { type: string }) => c.type === 'EcheanceEmprunt')
    expect(cibles.map((c: { libelle: string }) => c.libelle)).toEqual(['Prêt · Prêt tracteur, échéance du 05/03/2026', 'Prêt · Prêt tracteur, échéance du 05/04/2026', 'Prêt · Prêt tracteur, échéance du 05/02/2026, notée payée'])
  })

  it('une échéance de 220 € rend 200 € de dette, coûte 20 €, et sort 220 € d’un coup', async () => {
    au('2026-02-06')
    const id = await emprunter()
    await enregistrerReglement(userId, userId, { type: 'Emprunt', id, montant: '1000.00', devise: 'EUR', date: new Date('2026-01-05T00:00:00.000Z'), modeReglement: 'Virement', cleIdempotence: randomUUID() } as Parameters<typeof enregistrerReglement>[2])
    let [lu] = (await prets()).emprunts
    expect(lu).toMatchObject({ restantDu: 1000, enRetard: 1, verse: { recu: 1000, attendu: 1000 }, prochaine: { date: '2026-02-05', total: 220 } })
    // Tombée, elle a déjà ses intérêts en charge, impayés ; les suivantes n'en ont pas.
    expect(await prisma.depenseManuelle.findMany({ where: { userId }, select: { montant: true, categorie: true, paye: true, module: true } })).toEqual([{ montant: 20, categorie: 'interets', paye: false, module: 'potager' }])

    await regler(lu.echeances[0].id)
    ;[lu] = (await prets()).emprunts
    expect(lu).toMatchObject({ restantDu: 800, enRetard: 0, prochaine: { date: '2026-03-05' } })
    expect(lu.echeances[0]).toMatchObject({ etat: 'payee', reste: 0, payeLe: '2026-02-05', mode: 'Prélèvement' })
    const b = await bilan()
    expect(b.passif).toMatchObject({ emprunts: 800, resultatExercice: -20, dettesFournisseurs: 0 })
    expect(await soldesFec()).toEqual({ '164000': -800, '401000': 0, '512100': 780, '661100': 20 })
    // Le prêt versé n'est pas une recette.
    const journal = await chargerJournalEncaissements(userId, new Date('2026-01-01'), new Date('2026-12-31'))
    expect([journal.mouvements, journal.transferts.map((t) => t.montant)]).toEqual([[], [100_000]])
    expect((await computeCoutsProduction(userId, 2026)).parModule.potager.couts).toBe(20)
  })

  it('payée, l’échéance ne se corrige plus ; annulée, elle redevient due', async () => {
    au('2026-02-06')
    const id = await emprunter({ echeances: [echeance('2026-02-05', 400, 20, 5), echeance('2026-03-05', 600, 12, 5)] })
    const [lu] = (await prets()).emprunts, [premiere, seconde] = lu.echeances
    await regler(premiere.id)
    await refuse(regler(premiere.id), /déjà payée/)
    const lignes = [{ ...echeance('2026-02-05', 400, 20, 5), id: premiere.id }, { ...echeance('2026-03-05', 600, 10, 5), id: seconde.id }]
    await appeler(modifierPret, `${P}/x`, 'PUT', pret({ echeances: lignes }), String(id))
    await refuse(appeler(modifierPret, `${P}/x`, 'PUT', pret({ echeances: [{ ...lignes[0], interets: 19 }, lignes[1]] }), String(id)), /déjà payée/)
    await refuse(appeler(supprimerPret, `${P}/x`, 'DELETE', undefined, String(id)), /déjà des paiements/)

    await appeler(annulerPaiement, `${P}/echeances/x/paiement`, 'DELETE', { motif: 'Prélèvement rejeté', nature: 'rejet' }, String(premiere.id))
    expect((await prets()).emprunts[0]).toMatchObject({ restantDu: 1000, enRetard: 1 })
    expect(await prisma.depenseManuelle.count({ where: { userId, paye: true } })).toBe(0)
    await appeler(supprimerPret, `${P}/x`, 'DELETE', undefined, String(id))
    expect([await prisma.depenseManuelle.count({ where: { userId } }), await prisma.echeanceEmprunt.count({ where: { userId } })]).toEqual([0, 0])
  })

  // Fiches du 2026-12-31 : confirmations d'emprunt et d'investissement restées ouvertes pendant une correction ailleurs.
  describe('confirmation restée ouverte pendant qu’un autre poste corrige', () => {
    const CHANGE = /FICHE_CHANGEE.*a changé depuis son affichage|a changé depuis son affichage.*FICHE_CHANGEE/s
    const lireEcheance = async (n = 0) => (await prets()).emprunts[0].echeances[n]
    const paiements = () => prisma.reglement.findMany({ where: { userId, annuleLe: null }, orderBy: { date: 'asc' } })

    it('le paiement confirmé à 106,50 € n’en règle pas 113,50 € ; relu, il passe', async () => {
      au('2026-04-11')
      const id = await emprunter({ capital: 100, echeances: [echeance('2026-04-10', 100, 5, 1.5)] })
      const vue = await lireEcheance()
      expect(vue).toMatchObject({ reste: 106.5, vu: expect.stringMatching(/^[0-9a-f]{32}$/) })
      // Au bureau : les intérêts passent de 5 à 12 €.
      await appeler(modifierPret, `${P}/x`, 'PUT', pret({ capital: 100, echeances: [{ ...echeance('2026-04-10', 100, 12, 1.5), id: vue.id }] }), String(id))
      await refuse(regler(vue.id, { date: '2026-04-10', vu: vue.vu }), CHANGE)
      expect(await paiements()).toHaveLength(0)
      const relue = await lireEcheance()
      expect(relue.reste).toBe(113.5)
      await regler(relue.id, { date: '2026-04-10', vu: relue.vu })
      expect((await paiements()).reduce((s, r) => s + Number(r.montantCentimes), 0)).toBe(11350)
      // Sans empreinte (ancien écran, rapprochement bancaire), comme avant : déjà payée.
      await refuse(regler(relue.id, { date: '2026-04-10' }), /déjà payée/)
    })

    it('l’annulation du prélèvement du 10 ne retire pas le virement du 12 qui le remplace', async () => {
      au('2026-04-13')
      await emprunter({ capital: 100, echeances: [echeance('2026-04-10', 100, 5, 1.5)] })
      const due = await lireEcheance()
      await regler(due.id, { date: '2026-04-10', modeReglement: 'Prélèvement', vu: due.vu })
      const payee = await lireEcheance()
      expect(payee).toMatchObject({ etat: 'payee', payeLe: '2026-04-10', mode: 'Prélèvement' })
      const annuler = (vu?: string) => appeler(annulerPaiement, `${P}/echeances/x/paiement`, 'DELETE', { motif: 'Prélèvement rejeté', nature: 'rejet', ...(vu ? { vu } : {}) }, String(due.id))
      // Au bureau : le prélèvement est annulé, puis l'échéance est payée par virement le 12.
      await annuler(payee.vu)
      const redevenue = await lireEcheance()
      await regler(due.id, { date: '2026-04-12', modeReglement: 'Virement', vu: redevenue.vu })
      // Le téléphone confirme l'annulation qu'il montrait encore.
      await refuse(annuler(payee.vu), CHANGE)
      const actifs = await paiements()
      expect(actifs.length).toBeGreaterThan(0)
      expect(new Set(actifs.map((r) => r.modeReglement))).toEqual(new Set(['Virement']))
      expect((await lireEcheance()).etat).toBe('payee')
      // Relue, l'annulation du virement reste possible.
      await annuler((await lireEcheance()).vu)
      expect(await paiements()).toHaveLength(0)
    })

    it('la suppression ouverte avant la correction n’efface pas le prêt corrigé', async () => {
      const id = await emprunter()
      const [lu] = (await prets()).emprunts
      await appeler(modifierPret, `${P}/x`, 'PUT', { ...pret({ echeances: lu.echeances.map((l: { id: number; date: string; capital: number; interets: number; assurance: number }, i: number) => ({ id: l.id, date: l.date, capital: l.capital, interets: i === 0 ? 15 : l.interets, assurance: l.assurance })) }), versionLue: lu.version }, String(id))
      await refuse(appeler(supprimerPret, `${P}/x`, 'DELETE', { versionLue: lu.version }, String(id)), /MODIFIE_AILLEURS/)
      const [corrige] = (await prets()).emprunts
      expect([corrige.echeances.length, corrige.echeances[0].interets]).toEqual([lu.echeances.length, 15])
      await appeler(supprimerPret, `${P}/x`, 'DELETE', { versionLue: corrige.version }, String(id))
      expect(await prisma.emprunt.count({ where: { userId } })).toBe(0)
    })

    it('une ancienne annulation de mise au rebut ne remet pas en service le bien déclaré sinistré', async () => {
      const id = await suivre(null, { dateAcquisition: '2024-01-01', miseEnService: '2024-01-01', reprise: { au: '2025-12-31', amorti: 2400 }, ateliers: [{ atelier: 'verger', part: 100 }] })
      const fiche = async () => (await appeler(lireBiens, `${B}?annee=2026`)).data.biens[0]
      await appeler(sortir, `${B}/x/sortie`, 'PUT', { cedeLe: '2026-07-01', motif: 'rebut', venteId: null, versionLue: (await fiche()).version }, String(id))
      const auRebut = await fiche()
      // Au bureau : la mise au rebut est annulée, puis le bien est déclaré sinistré au 15 juin.
      await appeler(annulerSortie, `${B}/x/sortie`, 'DELETE', { versionLue: auRebut.version }, String(id))
      await appeler(sortir, `${B}/x/sortie`, 'PUT', { cedeLe: '2026-06-15', motif: 'sinistre', venteId: null, versionLue: (await fiche()).version }, String(id))
      const sinistre = await fiche()
      await refuse(appeler(annulerSortie, `${B}/x/sortie`, 'DELETE', { versionLue: auRebut.version }, String(id)), /MODIFIE_AILLEURS/)
      expect(await prisma.immobilisation.findUniqueOrThrow({ where: { id }, select: { motifSortie: true, version: true } })).toEqual({ motifSortie: 'sinistre', version: sinistre.version })
      await appeler(annulerSortie, `${B}/x/sortie`, 'DELETE', { versionLue: sinistre.version }, String(id))
      expect((await prisma.immobilisation.findUniqueOrThrow({ where: { id } })).cedeLe).toBeNull()
    })

    it('la suppression d’une fiche relue à 1 200 € n’efface pas le matériel corrigé à 1 500 €', async () => {
      const plus = { libelle: 'Semoir fictif', montant: 1200, dateAcquisition: '2024-01-01', miseEnService: '2024-01-01', reprise: { au: '2025-12-31', amorti: 240 }, ateliers: [{ atelier: 'potager', part: 100 }] }
      const id = await suivre(null, plus)
      const lue = (await appeler(lireBiens, `${B}?annee=2026`)).data.biens[0]
      await appeler(modifierBien, `${B}/x`, 'PUT', { ...bien(null, { ...plus, montant: 1500, reprise: { au: '2025-12-31', amorti: 300 } }), versionLue: lue.version }, String(id))
      await refuse(appeler(supprimerBien, `${B}/x`, 'DELETE', { versionLue: lue.version }, String(id)), /MODIFIE_AILLEURS/)
      const corrigee = (await appeler(lireBiens, `${B}?annee=2026`)).data.biens[0]
      expect([corrigee.montant, Number((await prisma.immobilisation.findUniqueOrThrow({ where: { id } })).montantCentimes)]).toEqual([1500, 150000])
      await appeler(supprimerBien, `${B}/x`, 'DELETE', { versionLue: corrigee.version }, String(id))
      expect(await prisma.immobilisation.count({ where: { userId } })).toBe(0)
    })
  })

  it('un prêt repris ne réclame ni versement ni échéances d’avant ; le jour venu, ses charges s’écrivent seules', async () => {
    au('2026-06-15')
    await emprunter({ dateDeblocage: '2024-01-05', reprise: { au: '2026-06-01', restant: 400 }, ateliers: [{ atelier: 'verger', part: 60 }, { atelier: 'elevage', part: 40 }], echeances: [echeance('2026-07-05', 200, 10), echeance('2026-08-05', 200, 5)] })
    expect((await prets()).emprunts[0]).toMatchObject({ restantDu: 400, verse: null, enRetard: 0 })
    expect(await prisma.depenseManuelle.count({ where: { userId } })).toBe(0)
    au('2026-07-05')
    expect(await ecrireChargesEchues()).toBeGreaterThanOrEqual(1)
    const { parModule } = await computeCoutsProduction(userId, 2026)
    expect([parModule.verger.couts, parModule.elevage.couts, parModule.general.couts]).toEqual([6, 4, 0])
    await ecrireChargesEchues()
    expect(await prisma.depenseManuelle.count({ where: { userId } })).toBe(1)
  })

  // Fiches du 2027-01-02 : le bilan ne connaît le prêt qu'à partir de son versement (ou de sa reprise), le journal
  // suit les dates des mouvements. Un mouvement de capital plus ancien que le prêt les faisait se contredire.
  describe('dates du capital et début du prêt', () => {
    const verser = (id: number, date: string, montant = '480.00') => enregistrerReglement(userId, userId, { type: 'Emprunt', id, montant, devise: 'EUR', date: new Date(`${date}T00:00:00.000Z`), modeReglement: 'Virement', cleIdempotence: randomUUID() } as Parameters<typeof enregistrerReglement>[2])
    const corriger = (id: number, corps: object) => appeler(modifierPret, `${P}/x`, 'PUT', corps, String(id))
    const serre = (plus: object = {}) => pret({ libelle: 'Serre', capital: 480, tauxAnnuel: 0, dateDeblocage: '2026-12-31', echeances: [echeance('2027-01-02', 125.5, 0), echeance('2027-02-02', 354.5, 0)], ...plus })
    const figer = async () => JSON.stringify([await prisma.reglement.findMany({ where: { userId } }), await prisma.emprunt.findMany({ where: { userId } }), await prisma.echeanceEmprunt.findMany({ where: { userId }, orderBy: { id: 'asc' } }), await prisma.depenseManuelle.findMany({ where: { userId } })], (_, v) => (typeof v === 'bigint' ? String(v) : v))

    it('une échéance ne se paie pas avant le versement du prêt ; dès ce jour, si', async () => {
      au('2027-01-02')
      const id = await emprunter({ libelle: 'Tunnel', capital: 320, tauxAnnuel: 0, dateDeblocage: '2027-01-01', echeances: [echeance('2027-01-02', 80.25, 3), echeance('2027-02-02', 239.75, 0)] })
      await refuse(verser(id, '2026-12-31', '320.00'), /Le prêt « Tunnel » est noté versé le 01\/01\/2027 : il ne peut pas être reçu avant\./)
      await verser(id, '2027-01-01', '320.00')
      const [l] = (await prets()).emprunts[0].echeances, avant = await figer()
      await refuse(regler(l.id, { date: '2026-12-31' }), /Le prêt « Tunnel » est versé le 01\/01\/2027 : il ne se rembourse pas avant\. Première date possible : le 01\/01\/2027/)
      expect(await figer()).toBe(avant)
      // Payée la veille de son échéance, le jour du versement : l'avance reste possible.
      await regler(l.id, { date: '2027-01-01' })
      expect((await prets()).emprunts[0]).toMatchObject({ restantDu: 239.75 })
      expect([(await bilan(2026)).passif.emprunts, (await bilan(2027)).passif.emprunts]).toEqual([0, 239.75])
    })

    it('un prêt repris ne se rembourse pas avant sa reprise', async () => {
      au('2026-07-06')
      await emprunter({ dateDeblocage: '2024-01-05', reprise: { au: '2026-06-01', restant: 400 }, echeances: [echeance('2026-07-05', 200, 10), echeance('2026-08-05', 200, 5)] })
      const [l] = (await prets()).emprunts[0].echeances
      await refuse(regler(l.id, { date: '2026-05-31' }), /repris dans Gleba au 01\/06\/2026 : ce qui a été remboursé avant est déjà déduit/)
      await regler(l.id, { date: '2026-06-01' })
      expect((await prets()).emprunts[0]).toMatchObject({ restantDu: 200 })
    })

    it('le versement noté, le prêt ne se décale pas après lui ; annulé puis ressaisi, si', async () => {
      au('2027-01-02')
      const id = (await appeler(creerPret, P, 'POST', serre())).data.id
      const versement = await verser(id, '2026-12-31')
      const lignes = (await prets()).emprunts[0].echeances.map((l: { id: number; date: string; capital: number }) => ({ ...echeance(l.date, l.capital, 0), id: l.id }))
      const avant = await figer()
      await refuse(corriger(id, serre({ dateDeblocage: '2027-01-01', echeances: lignes })), /Le versement de ce prêt est noté reçu le 31\/12\/2026 : il ne peut pas être versé après\. Gardez une date jusqu’au 31\/12\/2026/)
      expect(await figer()).toBe(avant)
      expect([(await bilan(2026)).passif.emprunts, (await bilan(2027)).passif.emprunts]).toEqual([480, 480])
      // Le reste du contrat se corrige, et la date vers l'arrière aussi.
      await corriger(id, serre({ notes: 'Posée', echeances: lignes }))
      await corriger(id, serre({ dateDeblocage: '2026-12-30', echeances: lignes }))
      await annulerReglement(userId, userId, versement.id, 'Date fausse')
      await corriger(id, serre({ dateDeblocage: '2027-01-01', echeances: lignes }))
      await verser(id, '2027-01-01')
      expect([(await bilan(2026)).passif.emprunts, (await bilan(2027)).passif.emprunts]).toEqual([0, 480])
    })

    it('une échéance payée d’avance retient aussi le début du prêt ; un ancien prêt contradictoire garde ses autres corrections', async () => {
      au('2027-01-20')
      const id = (await appeler(creerPret, P, 'POST', serre({ dateDeblocage: '2027-01-01', echeances: [echeance('2027-02-02', 480, 0)] }))).data.id
      const [l] = (await prets()).emprunts[0].echeances, lignes = [{ ...echeance('2027-02-02', 480, 0), id: l.id }]
      await regler(l.id, { date: '2027-01-05' })
      const contrat = (plus: object) => serre({ dateDeblocage: '2027-01-01', echeances: lignes, ...plus })
      await refuse(corriger(id, contrat({ dateDeblocage: '2027-01-10' })), /L’échéance du 02\/02\/2027 a été payée le 05\/01\/2027 : le prêt ne peut pas être versé après/)
      await refuse(corriger(id, contrat({ reprise: { au: '2027-01-10', restant: 480 } })), /la reprise du prêt ne peut pas être datée d’après/)
      await corriger(id, contrat({ dateDeblocage: '2027-01-05' }))
      await prisma.emprunt.update({ where: { id }, data: { dateDeblocage: new Date('2027-01-10T00:00:00.000Z') } })
      await corriger(id, contrat({ dateDeblocage: '2027-01-10', notes: 'Relu' }))
      await corriger(id, contrat({ dateDeblocage: '2027-01-02' }))
    })
  })
})
