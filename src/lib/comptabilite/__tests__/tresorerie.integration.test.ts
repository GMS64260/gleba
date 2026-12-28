/** Trésorerie prévisionnelle (évolution E61), sur PostgreSQL : solde relevé, pièces, emprunts et prévisions, sans rien compter deux fois. */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { POST as creerPret } from '@/app/api/comptabilite/emprunts/route'
import { GET as lire } from '@/app/api/comptabilite/tresorerie/route'
import { PUT as attendre } from '@/app/api/comptabilite/tresorerie/attendues/route'
import { GET as candidats, PUT as traiter } from '@/app/api/comptabilite/tresorerie/occurrences/route'
import { POST as prevoir } from '@/app/api/comptabilite/tresorerie/previsions/route'
import { DELETE as supprimerPrevision, PUT as modifierPrevision } from '@/app/api/comptabilite/tresorerie/previsions/[id]/route'
import { POST as relever } from '@/app/api/comptabilite/tresorerie/soldes/route'
import { DELETE as retirer } from '@/app/api/comptabilite/tresorerie/soldes/[id]/route'
import { POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { mois, projeter, type Tresorerie } from '@/lib/comptabilite/tresorerie'
import { appeler, BASE_JETABLE, creerFerme } from './fixtures/ferme-comptable'

const T = 'comptabilite/tresorerie'
const au = (jour: string) => vi.setSystemTime(new Date(`${jour}T10:00:00.000Z`))
const tresorerie = async (): Promise<Tresorerie> => (await appeler(lire, T)).data
const projection = (t: Tresorerie) => projeter(t.depart.total ?? 0, t.flux, mois(t.jour))
const solde = (montant: number, jour: string, poche: object = { type: 'nouveau', nom: 'Compte fictif' }) => appeler(relever, `${T}/soldes`, 'POST', { poche, jour, montant })
const prevision = async (plus: object): Promise<string> => (await appeler(prevoir, `${T}/previsions`, 'POST', { libelle: 'Plants', nature: 'plants', montant: 1600, jour: '2027-02-10', rythme: 'unique', jusquAu: null, engagee: false, atelier: 'potager', notes: null, ...plus })).data.id
const geste = (corps: object) => appeler(traiter, `${T}/occurrences`, 'PUT', corps)
const depenser = async (corps: object = {}) => {
  await appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', { date: '2027-02-10', categorie: 'plants', description: 'Plants livrés', montant: 1600, fournisseurNom: null, module: 'potager', paye: true, tauxTVA: 0, journal: 'AC', modeReglement: 'Virement', numeroPiece: null, pjUrl: null, ...corps })
  return prisma.depenseManuelle.findFirstOrThrow({ orderBy: { id: 'desc' } })
}
const vendre = async (corps: object = {}) => {
  await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date: '2027-01-05', categorie: 'fruits', description: 'Pommes', quantite: null, unite: null, prixUnitaire: null, montant: 300, clientNom: null, module: 'verger', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps })
  return prisma.venteManuelle.findFirstOrThrow({ orderBy: { id: 'desc' } })
}
const operation = (userId: string, compteId: string, jour: string, montant: number, plus: object = {}) => prisma.operationBancaire.create({ data: { userId, compteId, referenceExterne: randomUUID(), date: new Date(`${jour}T00:00:00.000Z`), libelle: 'Ligne du relevé', montantCentimes: BigInt(montant), brutCentimes: BigInt(montant), ...plus } })

describe.skipIf(!BASE_JETABLE)('trésorerie prévisionnelle', () => {
  let userId: string
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T10:00:00.000Z') }); userId = await creerFerme('franchise-293b') })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('2 000 € en janvier, 2 600 € en février, 4 000 € en septembre : il manque 600 € dès février, et payer février ne change pas septembre', async () => {
    await solde(2000, '2027-01-05')
    const plants = await prevision({}), aliments = await prevision({ libelle: 'Aliment', nature: 'aliments', montant: 1000, jour: '2027-02-15', atelier: 'elevage' })
    await prevision({ libelle: 'Pommes', nature: 'recolte', montant: 4000, jour: '2027-09-20', atelier: 'verger' })
    const avant = projection(await tresorerie())
    expect(avant.premierDecouvert).toEqual({ jour: '2027-02-15', manque: 60_000 })
    const septembre = (p: typeof avant) => p.periodes.find((x) => x.au === '2027-09-30')

    au('2027-02-16')
    // Rien n'est encore relié : les deux sorties attendent, comptées aujourd'hui.
    expect((await tresorerie()).aTraiter.map((f) => [f.libelle, f.enRetardDepuis])).toEqual([['Plants', '2027-02-10'], ['Aliment', '2027-02-15']])
    const [a, b] = [await depenser(), await depenser({ date: '2027-02-15', categorie: 'aliments', description: 'Aliment livré', montant: 1000, module: 'elevage' })]
    expect((await appeler(candidats, `${T}/occurrences?previsionId=${plants}&occurrence=2027-02-10`)).data[0]).toMatchObject({ type: 'DepenseManuelle', reference: String(a.id), montant: 160_000 })
    await geste({ geste: 'relier', previsionId: plants, occurrence: '2027-02-10', type: 'DepenseManuelle', reference: String(a.id) })
    await expect(geste({ geste: 'relier', previsionId: aliments, occurrence: '2027-02-15', type: 'DepenseManuelle', reference: String(a.id) })).rejects.toThrow(/remplace déjà une échéance de « Plants »/)
    await geste({ geste: 'relier', previsionId: aliments, occurrence: '2027-02-15', type: 'DepenseManuelle', reference: String(b.id) })
    const apres = await tresorerie()
    expect([apres.depart.total, apres.aTraiter]).toEqual([-60_000, []])
    expect(septembre(projection(apres))).toEqual(septembre(avant))

    // La pièce supprimée, la prévision reprend sa place et le dit.
    await prisma.depenseManuelle.delete({ where: { id: a.id } })
    const rendue = await tresorerie()
    expect([rendue.depart.total, rendue.aTraiter.map((f) => f.libelle), rendue.manques.some((m) => m.cle === 'pieces-supprimees')]).toEqual([100_000, ['Plants'], true])
  })

  it('le relevé fait foi jusqu’à sa dernière ligne, les règlements notés ensuite, une seule fois', async () => {
    await solde(1000, '2027-01-01')
    const { id: compteId } = await prisma.compteBancaire.findFirstOrThrow({ where: { userId } })
    au('2027-01-20')
    const reglee = await vendre(), oubliee = await vendre({ montant: 50 }), recente = await vendre({ montant: 80 })
    const regler = (id: number, montant: string, jour: string) => enregistrerReglement(userId, userId, { type: 'VenteManuelle', id, montant, devise: 'EUR', date: new Date(`${jour}T00:00:00.000Z`), modeReglement: 'Virement', cleIdempotence: randomUUID() } as Parameters<typeof enregistrerReglement>[2])
    await regler(reglee.id, '300.00', '2027-01-08'); await regler(oubliee.id, '50.00', '2027-01-09'); await regler(recente.id, '80.00', '2027-01-15')
    const ligne = await operation(userId, compteId, '2027-01-08', 30_000)
    await prisma.reglement.updateMany({ where: { userId, montantCentimes: BigInt(30_000) }, data: { operationBancaireId: ligne.id } })
    // Exclue du rapprochement, cette dépense privée est bien sortie du compte.
    await operation(userId, compteId, '2027-01-10', -4_000, { statut: 'ignoree', motifExclusion: 'Achat personnel' })
    const t = await tresorerie()
    expect(t.depart).toMatchObject({ total: 100_000 + 30_000 - 4_000 + 8_000, horsReleve: 8_000 })
    expect(t.manques.find((m) => m.cle === 'orphelins')).toMatchObject({ montant: 5_000 })
    // Et le bilan reprend ce solde.
    expect((await appeler(bilanRoute, 'comptabilite/bilan?year=2027')).actif.disponibilites).toBe(1340)
  })

  it('la caisse suit les espèces, et un dépôt en banque ne crée pas d’argent', async () => {
    await solde(500, '2027-01-05')
    await solde(200, '2027-01-05', { type: 'caisse' })
    const { id: compteId } = await prisma.compteBancaire.findFirstOrThrow({ where: { userId } })
    au('2027-01-20')
    await vendre({ date: '2027-01-10', montant: 100, paye: true, modeReglement: 'Espèces' })
    await depenser({ date: '2027-01-11', montant: 30, modeReglement: 'Espèces' })
    await operation(userId, compteId, '2027-01-12', 15_000, { famille: 'especes' })
    const { depart } = await tresorerie()
    expect(depart.poches.map((p) => [p.type, p.actuel])).toEqual([['banque', 65_000], ['caisse', 12_000]])
    expect(depart.total).toBe(77_000)
  })

  it('une créance en retard ne compte plus tant qu’elle n’a pas de jour ; une dette en retard se paie aujourd’hui', async () => {
    await solde(100, '2027-01-05')
    const vente = await vendre()
    await depenser({ date: '2027-01-02', montant: 40, paye: false, modeReglement: null })
    expect((await tresorerie()).flux.map((f) => [f.jour, f.montant, f.statut])).toEqual([['2027-01-05', -4_000, 'engage'], ['2027-02-04', 30_000, 'engage']])
    au('2027-02-10')
    const t = await tresorerie()
    expect([t.flux.map((f) => f.montant), t.aTraiter.map((f) => f.piece)]).toEqual([[-4_000], [{ type: 'VenteManuelle', id: vente.id }]])
    await appeler(attendre, `${T}/attendues`, 'PUT', { type: 'VenteManuelle', id: vente.id, jour: '2027-03-01' })
    expect((await tresorerie()).flux.map((f) => [f.jour, f.montant])).toEqual([['2027-02-10', -4_000], ['2027-03-01', 30_000]])
  })

  it('une échéance de prêt compte entière une seule fois, et le prêt à recevoir entre à son jour', async () => {
    await solde(100, '2027-01-05')
    await appeler(creerPret, 'comptabilite/emprunts', 'POST', { libelle: 'Prêt', preteur: null, capital: 400, dateDeblocage: '2027-01-04', tauxAnnuel: null, reprise: null, immobilisationId: null, ateliers: [{ atelier: 'autre', part: 100 }], notes: null, echeances: [{ id: null, date: '2027-01-05', capital: 200, interets: 20, assurance: 0 }, { id: null, date: '2027-02-05', capital: 200, interets: 10, assurance: 5 }] })
    const t = await tresorerie()
    // Les intérêts du 5 janvier sont déjà une dépense impayée : ils ne s'ajoutent pas à l'échéance.
    expect(t.flux.map((f) => [f.jour, f.montant])).toEqual([['2027-01-05', -22_000], ['2027-02-05', -21_500]])
    expect(t.aTraiter.map((f) => [f.montant, f.enRetardDepuis])).toEqual([[40_000, '2027-01-04']])
  })

  it('une charge mensuelle se déplace, s’abandonne et se rétablit, échéance par échéance', async () => {
    await solde(1000, '2027-01-05')
    const id = await prevision({ libelle: 'Loyer', nature: 'charges', montant: 100, jour: '2027-01-31', rythme: 'mois', jusquAu: '2027-04-30' })
    const jours = async () => (await tresorerie()).flux.map((f) => f.jour)
    expect(await jours()).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
    await geste({ geste: 'deplacer', previsionId: id, occurrence: '2027-02-28', jour: '2027-03-05', montant: 120 })
    await geste({ geste: 'abandonner', previsionId: id, occurrence: '2027-03-31' })
    expect((await tresorerie()).flux.map((f) => [f.jour, f.montant])).toEqual([['2027-01-31', -10_000], ['2027-03-05', -12_000], ['2027-04-30', -10_000]])
    await geste({ geste: 'retablir', previsionId: id, occurrence: '2027-03-31' })
    expect(await jours()).toContain('2027-03-31')
    await expect(geste({ geste: 'abandonner', previsionId: id, occurrence: '2027-03-30' })).rejects.toThrow(/n’existe plus/)
    const corps = { libelle: 'Loyer', nature: 'charges', montant: 90, jour: '2027-01-31', rythme: 'mois', jusquAu: '2027-04-30', engagee: true, atelier: 'autre', notes: null, versionLue: 1 }
    await appeler(modifierPrevision, `${T}/previsions/x`, 'PUT', corps, id)
    await expect(appeler(modifierPrevision, `${T}/previsions/x`, 'PUT', corps, id)).rejects.toThrow(/modifiée depuis son ouverture/)
    await appeler(supprimerPrevision, `${T}/previsions/x`, 'DELETE', undefined, id)
    expect([await jours(), await prisma.occurrencePrevision.count({ where: { userId } })]).toEqual([[], 0])
  })

  it('un solde corrigé le même jour remplace l’ancien, un solde retiré rend le précédent', async () => {
    await solde(1000, '2027-01-02')
    const { id: compteId } = await prisma.compteBancaire.findFirstOrThrow({ where: { userId } }), poche = { type: 'banque', id: compteId }
    await solde(900, '2027-01-04', poche); await solde(950, '2027-01-04', poche)
    const t = await tresorerie()
    expect([t.depart.total, await prisma.soldeTresorerie.count({ where: { userId } })]).toEqual([95_000, 3])
    await appeler(retirer, `${T}/soldes/x`, 'DELETE', undefined, t.depart.poches[0].solde!.id!)
    expect((await tresorerie()).depart.total).toBe(100_000)
    await expect(solde(1, '2027-01-06', poche)).rejects.toThrow(/au plus tard aujourd’hui/)
  })
})
