/**
 * Clôture d'un exercice (évolution E63), sur PostgreSQL : décembre ne bouge plus quand
 * janvier encaisse, l'année suivante s'ouvre sur ses soldes, une correction laisse deux éditions.
 * La base refuse d'après sa propre horloge : l'exercice clos des essais est une année vraiment passée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as lister, POST as clore } from '@/app/api/comptabilite/clotures/route'
import { GET as edition } from '@/app/api/comptabilite/clotures/[id]/route'
import { POST as rouvrir } from '@/app/api/comptabilite/clotures/[id]/reouverture/route'
import { PATCH as modifierDepense, POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { GET as statsRoute } from '@/app/api/comptabilite/stats/route'
import { GET as ca3Route } from '@/app/api/comptabilite/tva/ca3/route'
import { GET as tvaRoute } from '@/app/api/comptabilite/tva/route'
import { DELETE as supprimerVente, PATCH as modifierVente, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { PATCH as vendreRecolte } from '@/app/api/recoltes/[id]/route'
import { PUT as corrigerRegimes } from '@/app/api/exploitation/regimes-tva/route'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { abandonnerCloture, verrouillerExercice } from '@/lib/comptabilite/cloture.server'
import { enregistrerImmobilisation } from '@/lib/comptabilite/immobilisations.server'
import { refAnnulationVente } from '@/lib/comptabilite/cle-reglement'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'
import { annulerVente } from '@/lib/comptabilite/vente-commande'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const C = 'comptabilite/clotures', V = 'comptabilite/ventes-manuelles', D = 'comptabilite/depenses-manuelles'
const au = (jour: string) => vi.setSystemTime(new Date(`${jour}T10:00:00.000Z`))
const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)
const vendre = async (corps: object = {}) => {
  const { id } = await appeler(creerVente, V, 'POST', { date: '2025-12-10', categorie: 'legumes', description: 'Paniers', quantite: null, unite: null, prixUnitaire: null, montant: 120, clientNom: 'Client fictif', module: 'potager', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps })
  return prisma.venteManuelle.findUniqueOrThrow({ where: { id } })
}
const depenser = async (corps: object = {}) => {
  const { id } = await appeler(creerDepense, D, 'POST', { date: '2025-12-05', categorie: 'semences', description: 'Graines', montant: 50, fournisseurNom: null, module: 'potager', paye: true, tauxTVA: 0, journal: 'AC', modeReglement: 'Virement', numeroPiece: null, pjUrl: null, ...corps })
  return prisma.depenseManuelle.findUniqueOrThrow({ where: { id } })
}
const cloreAnnee = async (annee: number): Promise<number> => {
  const { controles } = (await appeler(lister, `${C}?controles=${annee}`)).data
  return (await appeler(clore, C, 'POST', { annee, vus: controles.map((c: { cle: string }) => c.cle), note: null })).data.id
}
const rouvrirAnnee = (id: number, motif = 'Facture oubliée') => appeler(rouvrir, `${C}/x/reouverture`, 'POST', { motif }, String(id))
const lireEditionDe = async (id: number) => (await appeler(edition, `${C}/x`, 'GET', undefined, String(id))).data
const fecTexte = async (annee: number) => {
  const r = await (fecRoute as unknown as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${annee}`))
  expect(r.status).toBe(200)
  const texte = await r.text()
  expect(texte).toContain('JournalCode')
  return texte
}
const etats = async (annee: number) => [await appeler(bilanRoute, `comptabilite/bilan?year=${annee}`), await appeler(statsRoute, `comptabilite/stats?year=${annee}`), await appeler(tvaRoute, `comptabilite/tva?year=${annee}`), await fecTexte(annee)]
const encaisser = (userId: string, id: number, date: string, montant = '120.00', plus: object = {}) => enregistrerReglement(userId, userId, { type: 'VenteManuelle', id, montant, devise: 'EUR', date: jour(date), modeReglement: 'Virement', cleIdempotence: randomUUID(), ...plus } as Parameters<typeof enregistrerReglement>[2])
const CLOS = /L’exercice 2025 est clos/

describe.skipIf(!BASE_JETABLE)('clôture d’un exercice', () => {
  let userId: string
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-15T10:00:00.000Z') }); userId = await creerFerme('franchise-293b') })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('décembre clos, la créance encaissée en janvier : 2025 ne bouge pas, 2026 s’ouvre dessus et ne compte aucune vente', async () => {
    const vente = await vendre(); await depenser()
    const id = await cloreAnnee(2025), avant = await etats(2025)
    expect(avant[1].stats.revenus).toBe(120)
    expect(avant[0]).toMatchObject({ passif: { resultatExercice: 70 }, actif: { creances: 120 }, cloture: { id, edition: 1 } })

    au('2026-01-20')
    await encaisser(userId, vente.id, '2026-01-18')
    expect(await etats(2025)).toEqual(avant)
    expect(await soldesFec(2026)).toMatchObject({ '120000': -70, '411000': 0, '512100': 70 })
    const [bilan, stats] = await etats(2026)
    expect([stats.stats.revenus, bilan.passif.resultatExercice, bilan.passif.reportANouveau, bilan.actif.creances]).toEqual([0, 0, 70, 0])
  })

  it('après clôture, corriger ou annuler une vente de récolte ne change ni les lots ni le FEC', async () => {
    const espece = await prisma.espece.create({ data: { userId, nom: 'Carotte fictive' } })
    const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, annee: 2025 } })
    const lot = await prisma.recolte.create({ data: {
      userId, especeId: espece.id, cultureId: culture.id, date: jour('2025-12-10'), quantite: 10, unite: 'kg',
    } })
    const modifier = (corps: object) => vendreRecolte(new NextRequest(`http://localhost/api/recoltes/${lot.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
    }), { params: Promise.resolve({ id: String(lot.id) }) })
    const vente = await modifier({ statut: 'vendu', prixKg: 2, quantiteVendue: 6, dateVente: '2025-12-20', clientNom: 'Marché fictif' })
    expect(vente.status).toBe(200)
    await cloreAnnee(2025)
    const fec = await fecTexte(2025)
    expect(fec).toContain(`RECOLTE-${lot.id}`)
    for (const corps of [
      { prixKg: 3 },
      { statut: 'en_stock', dateVente: null, prixKg: null, prixTotal: null, clientNom: null },
    ]) {
      const refus = await modifier(corps)
      expect(refus.status).toBe(409)
      expect(await refus.json()).toMatchObject({ code: 'EXERCICE_CLOS', exercice: 2025 })
      expect(await prisma.recolte.findMany({ where: { userId }, orderBy: { id: 'asc' } })).toMatchObject([
        { id: lot.id, quantite: 6, statut: 'vendu', prixTotal: 12 },
        { recolteOrigineId: lot.id, quantite: 4, statut: 'en_stock' },
      ])
      expect(await prisma.venteManuelle.findMany({ where: { userId } })).toMatchObject([
        { sourceType: 'recolte', sourceId: lot.id, montant: 12 },
      ])
      expect(await fecTexte(2025)).toEqual(fec)
    }
  })

  it('une autre ferme ne peut lire ni une édition ni les écritures de clôture', async () => {
    await vendre()
    const id = await cloreAnnee(2025)
    await creerFerme()
    for (const format of ['', '?format=fec']) {
      const r = await edition(new NextRequest(`http://localhost/api/${C}/${id}${format}`), { params: Promise.resolve({ id: String(id) }) })
      expect(r.status).toBe(404)
    }
  })

  it('rien de 2025 ne change plus : montant, date, suppression, écriture nouvelle, paiement antidaté', async () => {
    const vente = await vendre(), depense = await depenser()
    await cloreAnnee(2025)
    const refuse = (geste: Promise<unknown>) => expect(geste).rejects.toThrow(CLOS)
    await refuse(appeler(modifierVente, V, 'PATCH', { id: vente.id, montant: 130 }))
    await refuse(appeler(modifierVente, V, 'PATCH', { id: vente.id, date: '2026-01-02' }))
    await refuse(appeler(supprimerVente, `${V}?id=${vente.id}`, 'DELETE'))
    await refuse(vendre({ date: '2025-11-02' }))
    await refuse(depenser({ date: '2025-12-31' }))
    await refuse(appeler(modifierDepense, D, 'PATCH', { id: depense.id, categorie: 'carburant' }))
    await expect(encaisser(userId, vente.id, '2025-12-28')).rejects.toThrow(/EXERCICE_CLOS:2025/)
    expect(await prisma.venteManuelle.findMany({ where: { userId }, select: { montant: true } })).toEqual([{ montant: 120 }])
    // Une note ajoutée ne change pas les comptes, une vente de janvier non plus.
    await appeler(modifierDepense, D, 'PATCH', { id: depense.id, description: 'Graines de printemps' })
    await vendre({ date: '2026-01-10' })
  })

  // Fiche du 2026-12-31 : la confirmation préparée à 120 € figeait 200 €, une vente saisie entre-temps sur un autre écran.
  it('la clôture confirmée sur une préparation dépassée est refusée ; relue, elle passe', async () => {
    await vendre()
    const lue = (await appeler(lister, `${C}?controles=2025`)).data
    expect(lue).toMatchObject({ resultat: 120, empreinte: expect.stringMatching(/^[0-9a-f]{32}$/) })
    const confirmer = (preparation: { controles: { cle: string }[]; empreinte: string }) => (clore as unknown as (q: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${C}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ annee: 2025, vus: preparation.controles.map((c) => c.cle), note: null, empreinte: preparation.empreinte }),
    }))
    // Sur l'autre écran : une seconde vente du même exercice. Les catégories de contrôle ne changent pas.
    await vendre({ montant: 80, description: 'Paniers de décembre' })
    const refus = await confirmer(lue)
    expect([refus.status, await refus.json()]).toMatchObject([409, { code: 'CLOTURE_CHANGEE', error: expect.stringMatching(/ont changé depuis leur lecture .* Rien n’est clos/) }])
    // Rien n'est figé ni laissé à moitié : l'exercice se relit et se clôt sur ses nouveaux montants.
    const relue = (await appeler(lister, `${C}?controles=2025`)).data
    expect(relue.resultat).toBe(200)
    expect(relue.empreinte).not.toBe(lue.empreinte)
    expect((await confirmer(relue)).status).toBe(201)
    expect((await appeler(bilanRoute, 'comptabilite/bilan?year=2025')).passif.resultatExercice).toBe(200)
  })

  // Contre-relecture du 2026-12-31 : une vente et une dépense de même montant, payées, laissaient résultat et bilan inchangés.
  it('des écritures qui se compensent changent aussi la préparation : la clôture lue avant elles est refusée', async () => {
    await vendre()
    const lue = (await appeler(lister, `${C}?controles=2025`)).data
    await vendre({ montant: 50, description: 'Vente compensée', paye: true, modeReglement: 'Virement' })
    await depenser({ montant: 50, description: 'Dépense compensée' })
    const relue = (await appeler(lister, `${C}?controles=2025`)).data
    expect([relue.resultat, relue.totalBilan]).toEqual([lue.resultat, lue.totalBilan])
    expect(relue.empreinte).not.toBe(lue.empreinte)
    const refus = await (clore as unknown as (q: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${C}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ annee: 2025, vus: lue.controles.map((c: { cle: string }) => c.cle), note: null, empreinte: lue.empreinte }),
    }))
    expect([refus.status, (await refus.json()).code]).toEqual([409, 'CLOTURE_CHANGEE'])
  })

  it('le refus se dit en clair, sans rien laisser à moitié écrit', async () => {
    await vendre(); await cloreAnnee(2025)
    const r = await (creerVente as unknown as (q: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${V}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2025-12-30', categorie: 'legumes', description: 'Oubli', quantite: null, unite: null, prixUnitaire: null, montant: 10, clientNom: null, module: 'potager', paye: false, tauxTVA: 0, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null }) }))
    expect([r.status, await r.json()]).toMatchObject([409, { code: 'EXERCICE_CLOS', exercice: 2025 }])
    expect(await prisma.venteManuelle.count({ where: { userId } })).toBe(1)
  })

  it('un paiement de janvier annulé puis repris reste une affaire de janvier', async () => {
    const vente = await vendre(); await cloreAnnee(2025)
    au('2026-01-20')
    await encaisser(userId, vente.id, '2026-01-18')
    const { id } = await prisma.reglement.findFirstOrThrow({ where: { userId } })
    await annulerReglement(userId, userId, id, 'Mauvais montant')
    await encaisser(userId, vente.id, '2026-01-19', '100.00')
    expect((await soldesFec(2026))['411000']).toBe(20)
  })

  it('le mode d’une vente « payée sans détail » ne change plus : il décide de sa banque ou de sa caisse', async () => {
    const vente = await vendre({ paye: true, modeReglement: 'Virement' }), depense = await depenser()
    await cloreAnnee(2025)
    await expect(appeler(modifierVente, V, 'PATCH', { id: vente.id, modeReglement: 'Espèces' })).rejects.toThrow(CLOS)
    await expect(appeler(modifierDepense, D, 'PATCH', { id: depense.id, modeReglement: 'Espèces' })).rejects.toThrow(CLOS)
    // Inscrire au journal le règlement que le fichier des écritures lisait déjà n'y change rien ; un autre jour ou un autre mode, si.
    const detailler = (date: string, modeReglement: string) => encaisser(userId, vente.id, date, '120.00', { modeReglement, regularisationHistorique: true })
    await expect(detailler('2026-01-05', 'Virement')).rejects.toThrow(/EXERCICE_CLOS:2025/)
    await expect(detailler('2025-12-10', 'Espèces')).rejects.toThrow(/EXERCICE_CLOS:2025/)
    await detailler('2025-12-10', 'Virement')
  })

  it('l’acompte de décembre d’une vente annulée en janvier se rembourse en janvier', async () => {
    const { id } = await vendre({ montant: 100, paye: true, modeReglement: 'Virement' })
    await prisma.venteManuelle.update({ where: { id }, data: { auto: true, sourceType: 'reservation_elevage', sourceRef: `essai:${id}` } })
    await cloreAnnee(2025)
    const avant = await etats(2025)
    au('2026-01-20')
    const vente = await prisma.venteManuelle.findUniqueOrThrow({ where: { id } })
    const source = { userId, cle: `essai:${id}`, numero: `R-${id}`, refAnnulation: refAnnulationVente(vente)!, dejaRemboursee: 'Déjà remboursée.', sansEncaissement: 'Rien reçu.' }
    await prisma.$transaction((tx) => annulerVente(tx, userId, source, vente, { date: jour('2026-01-20'), modeReglement: 'Virement' }))
    expect(await etats(2025)).toEqual(avant)
    const soldes = await soldesFec(2026)
    expect([soldes['120000'], soldes['411000'] ?? 0, soldes['512100'] ?? 0]).toEqual([-100, 0, 0])
  })

  it('un bien ancien se reprend dans l’année ouverte, pas dans l’année close', async () => {
    await vendre(); await cloreAnnee(2025)
    const reprendre = (au: string) => enregistrerImmobilisation(userId, null, null, { libelle: 'Tracteur', nature: 'materiel', depenseId: null, montant: 20000, dateAcquisition: '2019-03-01', miseEnService: '2019-03-01', dureeMois: 120, reprise: { au, amorti: 13000 }, ateliers: [{ atelier: 'autre', part: 100 }], notes: null })
    await expect(reprendre('2025-12-31')).rejects.toThrow(/EXERCICE_CLOS:2025/)
    await reprendre('2026-01-01')
  })

  it('le régime de TVA se corrige pour l’année ouverte, pas pour l’année close', async () => {
    await vendre(); await cloreAnnee(2025)
    au('2026-02-10')
    const corriger = async (dateEffet: string) => {
      await prisma.exploitation.update({ where: { userId }, data: { regimeTva: 'reel-normal' } })
      return appeler(corrigerRegimes, 'exploitation/regimes-tva', 'PUT', { periodes: [{ regimeTva: 'franchise-293b', dateEffet: null }, { regimeTva: 'reel-normal', dateEffet }] })
    }
    await corriger('2026-02-01')
    await expect(corriger('2025-07-01')).rejects.toThrow(CLOS)
    await corriger('2026-01-01')
  })

  it('l’aide à la déclaration de TVA d’une année close se télécharge', async () => {
    await vendre()
    const ca3 = async (suite: string) => { const r = await (ca3Route as unknown as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/comptabilite/tva/ca3?year=2025&format=csv${suite}`)); return [r.status, (await r.text()).split('\n').filter((l) => !/genere|généré/i.test(l))] }
    const avant = [await ca3(''), await ca3('&trimestre=4')]
    await cloreAnnee(2025)
    expect([await ca3(''), await ca3('&trimestre=4')]).toEqual(avant)
    expect(avant.map(([statut]) => statut)).toEqual([200, 200])
  })

  it('rouvrir demande un motif et laisse deux éditions, avec leurs auteurs et leurs montants', async () => {
    const vente = await vendre(), premiere = await cloreAnnee(2025), fec = await fecTexte(2025)
    await expect(rouvrirAnnee(premiere, ' ')).rejects.toThrow(/Dites pourquoi/)
    await rouvrirAnnee(premiere)
    await appeler(modifierVente, V, 'PATCH', { id: vente.id, montant: 130 })
    const seconde = await cloreAnnee(2025), lue = await lireEditionDe(seconde)
    expect(lue).toMatchObject({ edition: 2, statut: 'close', resultat: 130, precedentes: [{ id: premiere, edition: 1, statut: 'rouverte', resultat: 120, rouverteMotif: 'Facture oubliée' }], etatsPrecedents: { edition: 1, bilan: { passif: { resultatExercice: 120 } } } })
    expect((await lireEditionDe(premiere)).etats.bilan.passif.resultatExercice).toBe(120)
    expect([fec.includes('120,00'), (await fecTexte(2025)).includes('130,00')]).toEqual([true, true])
  })

  it('une année qui n’a que des amortissements ou une variation de stock se clôt aussi (FB-65RVWU)', async () => {
    const aClore = async () => (await appeler(lister, C)).data.aClore
    const inventorier = (date: string, quantite: number) => prisma.inventaireStock.create({ data: { userId, date: jour(date), statut: 'valide', valideLe: jour(date), lignes: [{ cle: 'libre:foin', categorie: 'Fourrages', famille: 'approvisionnement', atelier: 'elevage', nom: 'Foin', unite: 'botte', releve: null, compte: quantite, cout: 1, methode: 'achat', accepte: false, traitement: 'stock', note: '' }] } })
    expect(await aClore()).toEqual([])
    // Premier inventaire : il ouvre les stocks, sans écriture.
    await inventorier('2024-12-31', 38)
    expect(await aClore()).toEqual([])
    await inventorier('2025-12-31', 35)
    expect(await aClore()).toEqual([2025])
    await prisma.inventaireStock.deleteMany({ where: { userId } })
    // Repris au soir du 31 décembre 2024 : l'usure de 2024 est déjà dans la reprise.
    await enregistrerImmobilisation(userId, null, null, { libelle: 'Matériel', nature: 'materiel', depenseId: null, montant: 4800, dateAcquisition: '2024-01-01', miseEnService: '2024-01-01', dureeMois: 60, reprise: { au: '2024-12-31', amorti: 960 }, ateliers: [{ atelier: 'autre', part: 100 }], notes: null })
    expect(await aClore()).toEqual([2025])
    // Un terrain ne s'use pas, et une serre achetée en 2023 ne s'use qu'une fois en service.
    await enregistrerImmobilisation(userId, null, null, { libelle: 'Pré', nature: 'terrain', depenseId: null, montant: 9000, dateAcquisition: '2010-03-01', miseEnService: '2010-03-01', dureeMois: null, reprise: null, ateliers: [{ atelier: 'autre', part: 100 }], notes: null })
    await enregistrerImmobilisation(userId, null, null, { libelle: 'Serre', nature: 'materiel', depenseId: null, montant: 1200, dateAcquisition: '2023-10-01', miseEnService: '2026-01-01', dureeMois: 60, reprise: null, ateliers: [{ atelier: 'autre', part: 100 }], notes: null })
    expect(await aClore()).toEqual([2025])
    await cloreAnnee(2025)
    expect((await appeler(lister, C)).data).toMatchObject({ aClore: [], clotures: [{ annee: 2025, resultat: -960 }] })
  })

  it('les années se closent dans l’ordre et se rouvrent à rebours', async () => {
    await vendre({ date: '2024-06-01', montant: 40 }); await vendre()
    expect((await appeler(lister, C)).data.aClore).toEqual([2025, 2024])
    const a = await cloreAnnee(2024), b = await cloreAnnee(2025)
    expect((await soldesFec(2025))).toMatchObject({ '120000': -40, '411000': 160 })
    expect((await soldesFec(2026))).toMatchObject({ '110000': -40, '120000': -120, '411000': 160 })
    await expect(rouvrirAnnee(a)).rejects.toThrow(/Rouvrez d’abord l’exercice 2025/)
    await rouvrirAnnee(b); await rouvrirAnnee(a)
    await expect(appeler(clore, C, 'POST', { annee: 2026, vus: [], note: null })).rejects.toThrow(/n’est pas terminé/)
  })

  it('une clôture interrompue se relâche, deux à la fois se refusent', async () => {
    await vendre()
    const id = await verrouillerExercice(userId, 2025, null, null)
    await expect(verrouillerExercice(userId, 2025, null, null)).rejects.toThrow(ErreurReglement)
    await expect(vendre({ date: '2025-12-20' })).rejects.toThrow(/en train d’être clos/)
    await abandonnerCloture(userId, id)
    await vendre({ date: '2025-12-20' })
    expect((await appeler(lister, C)).data).toMatchObject({ clotures: [], aClore: [2025] })
  })

  it('restauré dans un autre compte, l’exercice reste clos', async () => {
    const vente = await vendre(); await cloreAnnee(2025)
    const avant = await etats(2025), sauvegarde = JSON.parse(JSON.stringify(await exportAccount(userId)))
    await prisma.user.delete({ where: { id: userId } })
    const autre = await creerFerme('franchise-293b')
    await prisma.exploitation.deleteMany({ where: { userId: autre } })
    await importAccount(autre, sauvegarde)
    const apres = await etats(2025)
    expect([apres[0].passif, apres[3]]).toEqual([avant[0].passif, avant[3]])
    const copie = await prisma.venteManuelle.findFirstOrThrow({ where: { userId: autre } })
    expect(copie.id).not.toBe(vente.id)
    await expect(appeler(modifierVente, V, 'PATCH', { id: copie.id, montant: 130 })).rejects.toThrow(CLOS)
  })

  it('supprimer le compte emporte tout, clôture comprise', async () => {
    await vendre(); await cloreAnnee(2025)
    await prisma.user.delete({ where: { id: userId } })
    expect(await prisma.clotureExercice.count({ where: { userId } })).toBe(0)
  })
})
