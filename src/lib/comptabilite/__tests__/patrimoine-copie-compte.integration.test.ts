/** Biens, emprunts, trésorerie et inventaires, sauvegardés puis restaurés dans un autre compte : mêmes comptes, aux nouveaux numéros. */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { enregistrerEmprunt, lireEmprunts, payerEcheance } from '@/lib/comptabilite/emprunts.server'
import { enregistrerImmobilisation, lireImmobilisations } from '@/lib/comptabilite/immobilisations.server'
import { stocksAuxComptes } from '@/lib/comptabilite/inventaire-stocks.server'
import { enregistrerPrevision, enregistrerSolde, chargerTresorerie, fixerDateAttendue, traiterOccurrence } from '@/lib/comptabilite/tresorerie.server'
import { BASE_JETABLE, creerFerme } from './fixtures/ferme-comptable'

const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)

describe.skipIf(!BASE_JETABLE)('copie d’un compte avec son patrimoine', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-06T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('chaque fiche retrouve sa pièce, et les comptes ne bougent pas', async () => {
    const userId = await creerFerme('franchise-293b')
    const achat = await prisma.depenseManuelle.create({ data: { userId, date: jour('2027-01-01'), categorie: 'materiel', description: 'Tracteur fictif', montant: 6000, tauxTVA: 0, module: 'verger', paye: false } })
    const bienId = await enregistrerImmobilisation(userId, null, null, { libelle: 'Tracteur', nature: 'materiel', depenseId: achat.id, montant: 6000, dateAcquisition: '2027-01-01', miseEnService: '2027-01-01', dureeMois: 60, reprise: null, ateliers: [{ atelier: 'verger', part: 100 }], notes: null })
    const pretId = await enregistrerEmprunt(userId, null, null, { libelle: 'Prêt tracteur', preteur: null, capital: 400, dateDeblocage: '2027-01-05', tauxAnnuel: 2, reprise: null, immobilisationId: bienId, ateliers: [{ atelier: 'verger', part: 100 }], notes: null, echeances: [{ id: null, date: '2027-02-05', capital: 200, interets: 20, assurance: 5 }, { id: null, date: '2027-03-05', capital: 200, interets: 10, assurance: 5 }] })
    const premiere = (await lireEmprunts(userId)).emprunts[0].echeances[0]
    await payerEcheance(userId, userId, premiere.id, { date: jour('2027-02-05'), modeReglement: 'Prélèvement', cleIdempotence: randomUUID() })
    await enregistrerSolde(userId, null, { poche: { type: 'nouveau', nom: 'Compte fictif' }, jour: '2027-02-04', montant: 1000 })
    const vente = await prisma.venteManuelle.create({ data: { userId, date: jour('2027-01-20'), categorie: 'fruits', description: 'Pommes', montant: 300, tauxTVA: 0, module: 'verger', paye: false } })
    await fixerDateAttendue(userId, null, { type: 'VenteManuelle', id: vente.id, jour: '2027-04-01' })
    const previsionId = await enregistrerPrevision(userId, null, null, { libelle: 'Tracteur', nature: 'investissement', montant: 6000, jour: '2027-01-01', rythme: 'unique', jusquAu: null, engagee: true, atelier: 'verger', notes: null })
    await traiterOccurrence(userId, null, { geste: 'relier', previsionId, occurrence: '2027-01-01', type: 'DepenseManuelle', reference: String(achat.id) })
    const ligne = { cle: 'libre:foin', categorie: 'Ajouts', famille: 'approvisionnement', atelier: 'elevage', nom: 'Foin', unite: 't', releve: null, compte: 2, cout: 75, methode: 'autre', accepte: true, traitement: 'stock', note: 'Facture de mai' }
    await prisma.inventaireStock.create({ data: { userId, date: jour('2026-12-31'), statut: 'valide', lignes: [ligne] } })

    const photo = async (id: string) => {
      const [biens, prets, treso, stocks] = [await lireImmobilisations(id, '2027-02-06'), await lireEmprunts(id), await chargerTresorerie(id), await stocksAuxComptes(id, '2027-01-01', '2027-02-06')]
      return {
        biens: [biens.totaux, biens.aCompleter, biens.biens.map((b) => [b.libelle, b.net, b.achat?.description, b.emprunts.map((e) => e.libelle), b.alerte])],
        prets: prets.emprunts.map((e) => [e.libelle, e.restantDu, e.bien?.libelle, e.echeances.map((l) => [l.date, l.etat, l.reste, l.mode])]),
        treso: [treso.depart.total, treso.flux.map((f) => [f.jour, f.montant, f.libelle]), treso.aTraiter.length, treso.previsions.map((p) => p.occurrences.map((o) => [o.jour, o.etat]))],
        stocks: [stocks.valeur, stocks.date],
      }
    }
    const avant = await photo(userId)
    expect(avant.stocks).toEqual([15_000, '2026-12-31'])
    expect(avant.treso).toMatchObject([100_000 - 22_500, [['2027-02-06', -600_000, 'Tracteur fictif'], ['2027-03-05', -21_500, 'Échéance · Prêt tracteur'], ['2027-04-01', 30_000, 'Pommes']], 1, [[['2027-01-01', 'reliee']]]])

    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(userId)))
    await prisma.user.delete({ where: { id: userId } })
    // Des numéros déjà pris ailleurs : rien ne doit garder l'ancien.
    const voisin = await creerFerme('franchise-293b')
    await prisma.emprunt.create({ data: { userId: voisin, libelle: 'Autre prêt', capitalCentimes: BigInt(1), dateDeblocage: jour('2027-01-01'), ateliers: [] } })
    const autre = randomUUID()
    await prisma.user.create({ data: { id: autre, email: `${autre}@example.invalid` } })
    await importAccount(autre, sauvegarde)

    expect(await photo(autre)).toEqual(avant)
    const pret = await prisma.emprunt.findFirstOrThrow({ where: { userId: autre } })
    expect(pret.id).not.toBe(pretId)
    const charges = await prisma.depenseManuelle.findMany({ where: { userId: autre, sourceType: { startsWith: 'emprunt_' } }, select: { numeroPiece: true } })
    expect(charges).toEqual([{ numeroPiece: `EMP-${pret.id}` }, { numeroPiece: `EMP-${pret.id}` }])
    expect(new Set((await prisma.dossierReglement.findMany({ where: { userId: autre }, select: { referencePiece: true } })).map((d) => d.referencePiece))).toEqual(new Set([`EMP-${pret.id}`]))
  })
})
