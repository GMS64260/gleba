/** Trésorerie prévisionnelle (évolution E61), sur PostgreSQL : solde relevé, pièces, emprunts et prévisions, sans rien compter deux fois. */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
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
  const { id } = await appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', { date: '2027-02-10', categorie: 'plants', description: 'Plants livrés', montant: 1600, fournisseurNom: null, module: 'potager', paye: true, tauxTVA: 0, journal: 'AC', modeReglement: 'Virement', numeroPiece: null, pjUrl: null, ...corps })
  return prisma.depenseManuelle.findUniqueOrThrow({ where: { id } })
}
const vendre = async (corps: object = {}) => {
  const { id } = await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { date: '2027-01-05', categorie: 'fruits', description: 'Pommes', quantite: null, unite: null, prixUnitaire: null, montant: 300, clientNom: null, module: 'verger', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps })
  return prisma.venteManuelle.findUniqueOrThrow({ where: { id } })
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
    expect((await appeler(candidats, `${T}/occurrences?previsionId=${plants}&occurrence=2027-02-10`)).data.candidats[0]).toMatchObject({ type: 'DepenseManuelle', reference: String(a.id), montant: 160_000 })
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
    expect([t.flux.map((f) => f.montant), t.aTraiter.map((f) => f.piece)]).toEqual([[-4_000], [{ type: 'VenteManuelle', id: vente.id, attendueLe: null }]])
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

  // Fiche du 2026-12-31 : la suppression demandée pour 35 € effaçait les trois échéances de 127,50 € saisies entre-temps.
  it('une prévision corrigée sur un autre poste ne se supprime pas depuis l’ancienne question', async () => {
    await solde(1000, '2027-01-05')
    const corps = { libelle: 'Solde de semences', nature: 'plants', montant: 35, jour: '2027-01-31', rythme: 'unique', jusquAu: null, engagee: false, atelier: 'potager', notes: null }
    const id = await prevision(corps)
    const lue = (await tresorerie()).previsions[0].version
    await appeler(modifierPrevision, `${T}/previsions/x`, 'PUT', { ...corps, libelle: 'Semences en trois fois', montant: 127.5, rythme: 'mois', jusquAu: '2027-03-31', engagee: true, versionLue: lue }, id)
    await expect(appeler(supprimerPrevision, `${T}/previsions/x?versionLue=${lue}`, 'DELETE', undefined, id)).rejects.toThrow(/modifiée depuis son ouverture/)
    expect((await tresorerie()).flux.map((f) => [f.jour, f.montant])).toEqual([['2027-01-31', -12_750], ['2027-02-28', -12_750], ['2027-03-31', -12_750]])
    // Version illisible : refusée. Sur la prévision du moment : supprimée avec ses échéances.
    await expect(appeler(supprimerPrevision, `${T}/previsions/x?versionLue=abc`, 'DELETE', undefined, id)).rejects.toThrow(/illisible/)
    await appeler(supprimerPrevision, `${T}/previsions/x?versionLue=${lue + 1}`, 'DELETE', undefined, id)
    expect((await tresorerie()).flux).toEqual([])
  })

  const manque = (t: Tresorerie, cle: string) => t.manques.find((m) => m.cle === cle)

  it('un paiement noté juste avant le solde se signale, un plus ancien ne dit rien', async () => {
    await depenser({ date: '2027-01-04', montant: 500 }); await depenser({ date: '2026-12-20', montant: 70 })
    await solde(2000, '2027-01-05')
    const t = await tresorerie()
    expect([t.depart.total, manque(t, 'avant-solde')?.montant, manque(t, 'orphelins')]).toEqual([200_000, -50_000, undefined])
    expect((await appeler(bilanRoute, 'comptabilite/bilan?year=2027')).diagnostic.reasons.join(' ')).toMatch(/dans les dix jours avant ce solde/)
  })

  it('une ligne de relevé reliée à rien se signale : sa facture encore due compterait deux fois', async () => {
    await solde(1000, '2027-01-01')
    const { id: compteId } = await prisma.compteBancaire.findFirstOrThrow({ where: { userId } })
    au('2027-01-20')
    await operation(userId, compteId, '2027-01-10', 30_000); await operation(userId, compteId, '2027-01-11', -10_000, { famille: 'payout' })
    expect(manque(await tresorerie(), 'a-rapprocher')?.texte).toMatch(/^Une ligne du relevé n’est reliée à aucune pièce/)
  })

  it('une carte déjà chez Stripe ne s’ajoute pas, et ce que Stripe retient encore se dit', async () => {
    await solde(1000, '2027-01-01')
    au('2027-01-20')
    const connexion = await prisma.connexionStripe.create({ data: { userId, compteStripeId: `acct_${randomUUID()}`, jetonChiffre: 'fictif', modeTest: false } })
    const stripe = await prisma.compteBancaire.create({ data: { userId, nom: 'Stripe', devise: 'EUR', connexionStripeId: connexion.id, soldeCentimes: BigInt(0), soldeAu: new Date('2027-01-15T10:00:00.000Z') } })
    await operation(userId, stripe.id, '2027-01-18', 10_000); await operation(userId, stripe.id, '2027-01-19', 2_500, { statut: 'en_attente' })
    await vendre({ date: '2027-01-18', montant: 100, paye: true, modeReglement: 'CB' })
    const t = await tresorerie()
    expect([t.depart.total, t.depart.horsReleve, manque(t, 'chez-stripe')?.montant, manque(t, 'stripe-en-attente')?.montant]).toEqual([110_000, 0, 10_000, 2_500])
  })

  it('cochée payée à une date à venir, une dépense compte ce jour-là', async () => {
    await solde(2000, '2027-01-05')
    // La saisie le refuse désormais (`paiement-futur.ts`) ; une dépense d'avant cette règle reste en base.
    const { id } = await depenser({ montant: 2600, description: 'Plants commandés', paye: false })
    await prisma.depenseManuelle.update({ where: { id }, data: { paye: true } })
    const t = await tresorerie()
    expect(t.flux.map((f) => [f.jour, f.montant])).toEqual([['2027-02-10', -260_000]])
    expect(projection(t).premierDecouvert).toEqual({ jour: '2027-02-10', manque: 60_000 })
    expect(manque(t, 'payees-plus-tard')).toBeDefined()
    au('2027-02-11')
    expect((await tresorerie()).depart.total).toBe(-60_000)
  })

  it('une prévision qui change de jour garde ses échéances reliées et abandonnées', async () => {
    await solde(1000, '2027-01-05')
    const corps = { libelle: 'Loyer', nature: 'charges', montant: 100, jour: '2027-01-05', rythme: 'mois', jusquAu: '2027-04-30', engagee: false, atelier: 'autre', notes: null }, id = await prevision(corps)
    const loyer = await depenser({ date: '2027-02-05', montant: 100, paye: false, modeReglement: null })
    await geste({ geste: 'relier', previsionId: id, occurrence: '2027-02-05', type: 'DepenseManuelle', reference: String(loyer.id) })
    await geste({ geste: 'abandonner', previsionId: id, occurrence: '2027-03-05' })
    await appeler(modifierPrevision, `${T}/previsions/x`, 'PUT', { ...corps, jour: '2027-01-10', versionLue: 1 }, id)
    const t = await tresorerie()
    expect(t.flux.map((f) => [f.jour, f.libelle])).toEqual([['2027-01-10', 'Loyer'], ['2027-02-05', 'Plants livrés'], ['2027-04-10', 'Loyer']])
    expect(t.previsions[0].occurrences.map((o) => [o.jour, o.etat])).toEqual([['2027-02-10', 'reliee'], ['2027-03-10', 'abandonnee']])
    // Reculée après février : la pièce se libère.
    await appeler(modifierPrevision, `${T}/previsions/x`, 'PUT', { ...corps, jour: '2027-04-10', versionLue: 2 }, id)
    expect(await prisma.occurrencePrevision.count({ where: { userId } })).toBe(0)
  })

  it('une échéance déplacée de trois mois retrouve sa pièce, et une sortie ne se relie pas à une vente', async () => {
    const id = await prevision({ libelle: 'Pommes', nature: 'recolte', montant: 300, atelier: 'verger' })
    await geste({ geste: 'deplacer', previsionId: id, occurrence: '2027-02-10', jour: '2027-05-20', montant: 450 })
    const vente = await vendre({ date: '2027-05-20', montant: 450 }), lus = (await appeler(candidats, `${T}/occurrences?previsionId=${id}&occurrence=2027-02-10`)).data
    expect(lus).toMatchObject({ autres: 0, candidats: [{ type: 'VenteManuelle', reference: String(vente.id) }] })
    const sortie = await prevision({})
    await expect(geste({ geste: 'relier', previsionId: sortie, occurrence: '2027-02-10', type: 'VenteManuelle', reference: String(vente.id) })).rejects.toThrow(/se relie à une dépense/)
  })

  // Fiche du 2026-12-31 : la fenêtre « Traiter » restée ouverte reportait une échéance qu'un autre poste venait
  // de relier à sa facture. Détachée, la prévision comptait de nouveau à côté de la dépense : 336,70 € au lieu de 168,35 €.
  it('un report resté ouvert ne détache pas l’échéance reliée entre-temps à sa pièce, et un rétablissement non plus', async () => {
    const id = await prevision({ libelle: 'Aliment', nature: 'charges', montant: 168.35, jour: '2027-01-10', engagee: true, atelier: 'elevage' })
    const flux = async () => (await tresorerie()).flux
    const ouverte = (await flux()).find((f) => f.prevision?.id === id)!.prevision!
    expect(ouverte.vu).toBeTruthy()
    // Sur un autre poste, la dépense arrive et l'échéance lui est reliée.
    const depense = await depenser({ date: '2027-01-10', montant: 168.35, paye: false, categorie: 'aliments', description: 'Aliment livré', module: 'elevage' })
    await geste({ geste: 'relier', previsionId: id, occurrence: '2027-01-10', type: 'DepenseManuelle', reference: String(depense.id), vu: ouverte.vu })
    const sorties = async () => (await flux()).filter((f) => f.montant < 0).map((f) => f.montant)
    expect(await sorties()).toEqual([-16_835])
    // Le report de l'ancienne fenêtre : refusé, le lien reste, une seule sortie.
    await expect(geste({ geste: 'deplacer', previsionId: id, occurrence: '2027-01-10', jour: '2027-01-12', montant: 168.35, vu: ouverte.vu })).rejects.toThrow(/elle est maintenant reliée à une pièce\. Rien n’a été enregistré\.","code":"FICHE_CHANGEE"/)
    await expect(geste({ geste: 'abandonner', previsionId: id, occurrence: '2027-01-10', vu: ouverte.vu })).rejects.toThrow(/Rien n’a été enregistré/)
    expect(await prisma.occurrencePrevision.findFirstOrThrow({ where: { userId, previsionId: id } })).toMatchObject({ nouveauJour: null, abandonnee: false, type: 'DepenseManuelle' })
    expect(await sorties()).toEqual([-16_835])
    // Rétablir depuis une liste qui montrait « déplacée » : l'échéance, reliée depuis, garde son lien.
    const autre = await prevision({ libelle: 'Paille', nature: 'charges', montant: 40, jour: '2027-01-20', atelier: 'elevage' })
    await geste({ geste: 'deplacer', previsionId: autre, occurrence: '2027-01-20', jour: '2027-01-25', montant: 40 })
    const montree = (await tresorerie()).previsions.find((p) => p.id === autre)!.occurrences[0]
    const paille = await depenser({ date: '2027-01-25', montant: 40, paye: false, description: 'Paille livrée', module: 'elevage' })
    await geste({ geste: 'relier', previsionId: autre, occurrence: '2027-01-20', type: 'DepenseManuelle', reference: String(paille.id) })
    const { vueOccurrence } = await import('@/lib/comptabilite/tresorerie')
    await expect(geste({ geste: 'retablir', previsionId: autre, occurrence: '2027-01-20', vu: vueOccurrence(montree) })).rejects.toThrow(/reliée à une pièce/)
    expect(await prisma.occurrencePrevision.count({ where: { userId, previsionId: autre, cle: { not: null } } })).toBe(1)
    // Sur l'échéance relue, le rétablissement passe ; sans rien dire de ce qu'il voyait, un ancien écran garde le geste d'avant.
    const relue = (await tresorerie()).previsions.find((p) => p.id === autre)!.occurrences[0]
    await geste({ geste: 'retablir', previsionId: autre, occurrence: '2027-01-20', vu: vueOccurrence(relue) })
    expect(await prisma.occurrencePrevision.count({ where: { userId, previsionId: autre } })).toBe(0)
    // Rétablie entre-temps sur un autre poste : la redemande, avec ce que la liste montrait, ne refuse rien.
    await geste({ geste: 'retablir', previsionId: autre, occurrence: '2027-01-20', vu: vueOccurrence(relue) })
    await geste({ geste: 'abandonner', previsionId: autre, occurrence: '2027-01-20' })
    expect(await prisma.occurrencePrevision.count({ where: { userId, previsionId: autre, abandonnee: true } })).toBe(1)
  })

  it('un découvert en banque ne se cache pas derrière la caisse', async () => {
    await solde(-800, '2027-01-05')
    await solde(1000, '2027-01-05', { type: 'caisse' })
    const t = await tresorerie(), b = await appeler(bilanRoute, 'comptabilite/bilan?year=2027')
    expect([t.depart.total, manque(t, 'banque-a-decouvert')?.montant]).toEqual([20_000, -80_000])
    expect([b.actif.disponibilites, b.passif.decouvert]).toEqual([1000, 800])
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

  // Fiches QA-190 et voisines : deux appareils ouverts sur la même page.
  const envoi = async (route: unknown, corps: object, cle?: string) => {
    const r = await (route as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${T}/soldes`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cle ? { 'x-cle-creation': cle } : {}) }, body: JSON.stringify(corps) }))
    return [r.status, await r.json()] as const
  }
  const caisse = (montant: number, plus: object = {}, jour = '2027-01-05') => ({ poche: { type: 'caisse' }, jour, montant, ...plus })
  const actifs = async () => (await prisma.soldeTresorerie.findMany({ where: { userId, remplaceLe: null }, orderBy: { jour: 'asc' } })).map((s) => Number(s.montantCentimes))

  it('QA-190 : un comptage corrigé au bureau ne se remplace pas depuis une fenêtre restée ouverte, sauf après l’avoir lu', async () => {
    const [, { data: { id: premier } }] = await envoi(relever, caisse(60.86, { vu: null }))
    expect((await envoi(relever, caisse(52.86, { vu: premier })))[0]).toBe(201)
    const [statut, refus] = await envoi(relever, caisse(72.86, { vu: premier }))
    expect([statut, refus.code]).toEqual([409, 'FICHE_CHANGEE'])
    expect(refus.error).toMatch(/^Un solde est déjà relevé, que cette fenêtre ne montrait pas : 52,86\s*€ au soir du 05\/01\/2027\. Rien n’a été enregistré\./)
    expect([await actifs(), (await tresorerie()).depart.total]).toEqual([[5286], 5286])
    // Lu, il se corrige ; et un même montant compté des deux côtés ne demande rien.
    expect((await envoi(relever, caisse(72.86, { vu: refus.actuel.id })))[0]).toBe(201)
    expect((await envoi(relever, caisse(72.86, { vu: premier })))[0]).toBe(201)
    expect(await actifs()).toEqual([7286])
  })

  it('un soir plus ancien que celui affiché : le relevé qu’il porte déjà se dit avant d’être remplacé', async () => {
    await envoi(relever, caisse(40, {}, '2027-01-03')); await envoi(relever, caisse(50))
    const [statut, refus] = await envoi(relever, caisse(45, { vu: null }, '2027-01-03'))
    expect([statut, refus.error]).toEqual([409, expect.stringMatching(/40,00\s*€ au soir du 03\/01\/2027/)])
    expect((await envoi(relever, caisse(41, { vu: null }, '2027-01-02')))[0]).toBe(201)
    expect(await actifs()).toEqual([4100, 4000, 5000])
  })

  it('deux comptages envoyés ensemble : un seul est gardé, l’autre se signale', async () => {
    const statuts = await Promise.all([10, 20, 30].map(async (montant) => (await envoi(relever, caisse(montant, { vu: null })))[0]))
    expect(statuts.sort()).toEqual([201, 409, 409])
    expect(await actifs()).toHaveLength(1)
  })

  it('renvoyé après une coupure, un relevé remplacé ou retiré depuis n’est pas annoncé relevé', async () => {
    const cle = randomUUID(), [, { data: { id } }] = await envoi(relever, caisse(72.86, { vu: null }), cle)
    expect((await envoi(relever, caisse(72.86, { vu: null }), cle))).toEqual([201, { data: { id } }])
    const [, { data: { id: recompte } }] = await envoi(relever, caisse(52.86, { vu: id }))
    const [statut, refus] = await envoi(relever, caisse(72.86, { vu: null }), cle)
    expect([statut, refus.code, refus.actuel]).toEqual([409, 'ENVOI_ANNULE', { id: recompte }])
    expect(refus.error).toMatch(/^Votre relevé de 72,86\s*€ avait bien été enregistré, puis il a été remplacé : 52,86\s*€ au soir du 05\/01\/2027\./)
    await appeler(retirer, `${T}/soldes/x`, 'DELETE', undefined, recompte)
    expect((await envoi(relever, caisse(72.86, { vu: null }), cle))[1]).toMatchObject({ code: 'ENVOI_ANNULE', error: expect.stringMatching(/annulé ou supprimé depuis/) })
    expect(await actifs()).toEqual([])
  })

  it('renvoyé après relecture de la page, le même relevé est reconnu, et non dit différent', async () => {
    const cle = randomUUID(), [, { data: { id } }] = await envoi(relever, caisse(50, { vu: null }), cle)
    expect(await envoi(relever, caisse(50, { vu: id }), cle)).toEqual([201, { data: { id } }])
  })

  it('un compte neuf créé par un envoi sans réponse n’est pas créé une seconde fois', async () => {
    const neuf = (montant: number, nom = 'Compte courant') => ({ poche: { type: 'nouveau', nom }, jour: '2027-01-05', montant, vu: null })
    const cle = randomUUID(), [, { data: { id } }] = await envoi(relever, neuf(72.86), cle)
    const compte = await prisma.compteBancaire.findFirstOrThrow({ where: { userId } }), designe = { id: compte.id, nom: 'Compte courant' }
    const [, { data: { id: corrige } }] = await envoi(relever, { ...neuf(52.86), poche: { type: 'banque', id: compte.id }, vu: id })
    expect(await envoi(relever, neuf(72.86), cle)).toEqual([409, expect.objectContaining({ code: 'ENVOI_ANNULE', actuel: { id: corrige, compte: designe } })])
    // Clé neuve, ou réponse oubliée : le nom suffit à reconnaître le compte, avec ou sans relevé ce soir-là.
    const [statut, refus] = await envoi(relever, neuf(72.86, ' compte COURANT '))
    expect([statut, refus.code, refus.actuel]).toEqual([409, 'FICHE_CHANGEE', { id: corrige, compte: designe }])
    expect(refus.error).toMatch(/^Le compte « Compte courant » existe déjà, avec 52,86\s*€ au soir du 05\/01\/2027\. Rien n’a été enregistré\./)
    expect((await envoi(relever, { ...neuf(40), jour: '2027-01-04' }))[1].actuel).toEqual({ id: null, compte: designe })
    expect((await envoi(relever, { ...neuf(72.86), poche: { type: 'banque', id: compte.id }, vu: corrige }))[0]).toBe(201)
    expect([await prisma.compteBancaire.count({ where: { userId } }), (await tresorerie()).depart.total]).toEqual([1, 7286])
    // Un autre nom, un compte du même nom dans une autre devise, ou archivé : c'est bien un nouveau compte.
    const francs = await prisma.compteBancaire.create({ data: { userId, nom: 'Compte suisse', devise: 'CHF' } })
    expect((await envoi(relever, neuf(5, 'Compte suisse')))[0]).toBe(201)
    expect(await prisma.soldeTresorerie.count({ where: { compteId: francs.id } })).toBe(0)
    expect((await envoi(relever, neuf(10, 'Livret')))[0]).toBe(201)
    await prisma.compteBancaire.update({ where: { id: compte.id }, data: { archive: true } })
    expect((await envoi(relever, neuf(20)))[0]).toBe(201)
  })

  it('le jour attendu d’une dépense, changé ailleurs, ne se remplace pas depuis une fenêtre ouverte avant', async () => {
    const { id } = await depenser({ paye: false, modeReglement: null })
    const piece = async () => (await tresorerie()).flux.find((f) => f.piece?.id === id)!.piece!
    const reporter = async (jour: string, attendueLe: string | null) => {
      const r = await attendre(new NextRequest(`http://localhost/api/${T}/attendues`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'DepenseManuelle', id, jour, attendueLe }) }))
      return [r.status, await r.json()] as const
    }
    expect(await piece()).toEqual({ type: 'DepenseManuelle', id, attendueLe: null })
    expect((await reporter('2027-03-01', null))[0]).toBe(200)
    const [statut, refus] = await reporter('2027-02-20', null)
    expect([statut, refus.code, refus.error]).toEqual([409, 'FICHE_CHANGEE', expect.stringContaining('elle est maintenant attendue le 01/03/2027')])
    expect((await piece()).attendueLe).toBe('2027-03-01')
    // Le même jour renvoyé, ou un autre après relecture, passe.
    expect([(await reporter('2027-03-01', null))[0], (await reporter('2027-02-20', '2027-03-01'))[0]]).toEqual([200, 200])
  })
})
