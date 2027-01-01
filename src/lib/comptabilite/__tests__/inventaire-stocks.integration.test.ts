/**
 * Inventaire des stocks au coût (évolution E64), sur PostgreSQL : compté, validé,
 * porté au bilan et au FEC, et insensible à ce qui sort du stock ensuite.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { POST as transformer } from '@/app/api/arbres/transformations/route'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as lister, POST as ouvrir } from '@/app/api/comptabilite/inventaires/route'
import { DELETE as supprimer, GET as lire, PUT as enregistrer } from '@/app/api/comptabilite/inventaires/[id]/route'
import { POST as corriger } from '@/app/api/comptabilite/inventaires/[id]/correction/route'
import { PUT as relire } from '@/app/api/comptabilite/inventaires/[id]/releve/route'
import type { LigneInventaire } from '@/lib/comptabilite/inventaire-stocks'
import type { FicheInventaire } from '@/lib/comptabilite/inventaire-stocks.server'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const I = 'comptabilite/inventaires'
const au = (jour: string) => vi.setSystemTime(new Date(`${jour}T10:00:00.000Z`))
const commencer = async (jour: string, vide = false): Promise<number> => (await appeler(ouvrir, I, 'POST', { jour, vide })).data.id
const fiche = async (id: number): Promise<FicheInventaire> => (await appeler(lire, `${I}/${id}`, 'GET', undefined, String(id))).data
const ecrire = (id: number, lignes: LigneInventaire[], valider = false, versionLue?: number) => appeler(enregistrer, `${I}/${id}`, 'PUT', { lignes, notes: null, valider, ...(versionLue === undefined ? {} : { versionLue }) }, String(id))
const bilan = (annee: number) => appeler(bilanRoute, `comptabilite/bilan?year=${annee}`)
const libre = (nom: string, compte: number, cout: number): LigneInventaire => ({ cle: `libre:${randomUUID()}`, categorie: 'Ajouts', famille: 'approvisionnement', atelier: 'elevage', nom, unite: 'kg', releve: null, compte, cout, methode: 'autre', accepte: true, traitement: 'stock', note: 'Donné par le comptable' })

describe.skipIf(!BASE_JETABLE)('inventaire des stocks au coût', () => {
  let userId: string, alimentId: string
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') })
    userId = await creerFerme('franchise-293b')
    alimentId = `orge-${randomUUID()}`
    await prisma.aliment.create({ data: { id: alimentId, nom: 'Orge fictive', ownerUserId: userId, origine: 'prive', userStocks: { create: { userId, stock: 400, coutUnitaire: 0.5 } } } })
  })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  /** Ouverture de 150 € au 31 décembre 2025, clôture de 400 kg à 0,50 € au 31 décembre 2026. */
  async function deuxInventaires() {
    const ouverture = await commencer('2025-12-31', true)
    await ecrire(ouverture, [libre('Aliments', 1, 150)], true)
    const cloture = await commencer('2026-12-31')
    const lignes = (await fiche(cloture)).contenu.map((l) => ({ ...l, compte: l.releve }))
    await ecrire(cloture, lignes, true)
    return { ouverture, cloture }
  }

  it('400 kg à 0,50 € font 200 €, soit 50 € de plus que l’ouverture, au bilan comme au FEC', async () => {
    const { cloture } = await deuxInventaires()
    expect(await fiche(cloture)).toMatchObject({ statut: 'valide', valeur: 200, contenu: [{ nom: 'Orge fictive', cout: 0.5, methode: 'achat', famille: 'approvisionnement' }], comparaison: { ouverture: 15_000, cloture: 20_000, variation: 5_000 } })
    const b = await bilan(2026)
    expect([b.actif.stocks, b.passif.resultatExercice, b.stocks]).toEqual([200, 50, { date: '2026-12-31', variation: 50, premier: false }])
    expect(await soldesFec(2026)).toEqual({ '311000': 50, '603100': -50 })
    const avant = await bilan(2025)
    expect([avant.actif.stocks, avant.passif.resultatExercice, avant.stocks.premier]).toEqual([150, 0, true])
  })

  // Fiche du 2026-12-31 et contre-relecture du 2027-01-01 : l'arrondi corrigé vaut pour ce qui se valide ;
  // un inventaire validé avant garde la valeur qui a été rendue.
  it('875 g à 2,44 € valent 2,14 € à la validation ; validé avant la correction, un inventaire garde ses 2,13 €', async () => {
    const id = await commencer('2026-12-31', true)
    await ecrire(id, [libre('Semences fictives', 0.875, 2.44)], true)
    const validee = await fiche(id)
    expect([validee.valeur, validee.contenu[0].valeurCentimes]).toEqual([2.14, 214])
    // Tel qu'un inventaire validé avant la correction : ses lignes ne gardaient pas leur valeur.
    const gardees = (await prisma.inventaireStock.findUniqueOrThrow({ where: { id } })).lignes as unknown as Array<Record<string, unknown>>
    expect(gardees[0].valeurCentimes).toBe(214)
    await prisma.inventaireStock.update({ where: { id }, data: { lignes: gardees.map((l) => { const sans = { ...l }; delete sans.valeurCentimes; return sans }) as never } })
    const ancienne = await fiche(id)
    expect([ancienne.valeur, ancienne.contenu[0].valeurCentimes]).toEqual([2.13, 213])
    // Un brouillon, lui, se recalcule : aucune valeur arrêtée n'y reste.
    const brouillon = await commencer('2026-12-30', true)
    await ecrire(brouillon, [libre('Semences fictives', 0.875, 2.44)])
    const lu = await fiche(brouillon)
    expect([lu.valeur, lu.contenu[0].valeurCentimes]).toEqual([2.14, undefined])
  })

  it('une sortie de janvier ne change pas l’inventaire validé', async () => {
    const { cloture } = await deuxInventaires(), avant = await fiche(cloture), b = await bilan(2026)
    au('2027-01-10')
    await prisma.userStockAliment.updateMany({ where: { userId }, data: { stock: 120, coutUnitaire: 0.9 } })
    expect(await fiche(cloture)).toEqual(avant)
    const apres = await bilan(2026)
    expect([apres.actif.stocks, apres.passif.resultatExercice]).toEqual([b.actif.stocks, b.passif.resultatExercice])
    await expect(ecrire(cloture, avant.contenu)).rejects.toThrow(/validé/)
    await expect(appeler(supprimer, `${I}/${cloture}`, 'DELETE', undefined, String(cloture))).rejects.toThrow(/validé/)
    await expect(appeler(relire, `${I}/${cloture}/releve`, 'PUT', {}, String(cloture))).rejects.toThrow(/validé/)
  })

  it('des pommes devenues jus ne comptent plus en fruits', async () => {
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    const fruits = await prisma.recolteArbre.create({ data: { userId, arbreId: arbre.id, date: new Date('2026-10-01T12:00:00Z'), quantite: 10, prixKg: 2 } })
    await appeler(transformer, 'arbres/transformations', 'POST', { sources: [{ fruitId: fruits.id, quantite: 10 }], produit: 'Jus de pomme', quantite: 6, unite: 'bouteille', date: '2026-12-01', datePeremption: '2027-10-28', prixUnitaire: 5, tauxTVA: 5.5, cleIdempotence: randomUUID() })
    const { contenu } = await fiche(await commencer('2026-12-31')), produits = contenu.filter((l) => l.famille === 'produit' && l.traitement === 'stock')
    expect(produits).toMatchObject([{ categorie: 'Produits transformés', releve: 6, methode: 'vente_decote' }])
    expect(produits[0].cout).toBeLessThan(5)
    expect(contenu.find((l) => l.categorie === 'Arbres')).toMatchObject({ traitement: 'durable' })
  })

  it('ne valide ni un coût manquant ni une estimation non acceptée, et le dit', async () => {
    await prisma.userStockAliment.updateMany({ where: { userId }, data: { coutUnitaire: null } })
    const id = await commencer('2026-12-31'), [l] = (await fiche(id)).contenu
    expect(l).toMatchObject({ cout: null, compte: null })
    await expect(ecrire(id, [{ ...l, compte: 400 }], true)).rejects.toThrow(/Orge fictive.*Coût/)
    await expect(ecrire(id, [{ ...l, compte: 400, cout: 0.5, methode: 'catalogue' }], true)).rejects.toThrow(/accepter/)
    await ecrire(id, [{ ...l, compte: 400, cout: 0.5, methode: 'catalogue', accepte: true }], true)
    expect((await fiche(id)).valeur).toBe(200)
  })

  it('le prix d’une fiche variété reste à accepter, et les médicaments se comptent', async () => {
    const espece = `radis-${randomUUID()}`, variete = `rose-${randomUUID()}`, produit = await prisma.produitVeterinaire.create({ data: { nom: `Vermifuge fictif ${randomUUID()}` } })
    await prisma.espece.create({ data: { id: espece, nom: 'Radis fictif' } })
    await prisma.variete.create({ data: { id: variete, especeId: espece, nom: 'Rose fictive', nomNormalise: variete, prixGraine: 80, unitePrixGraine: 'kg' } })
    await prisma.userStockVariete.create({ data: { userId, varieteId: variete, stockGraines: 500 } })
    await prisma.stockMedicamentElevage.create({ data: { userId, produitId: produit.id, numeroLot: 'L1', quantite: 3, unite: 'flacon' } })
    const lignes = (await fiche(await commencer('2026-12-31'))).contenu
    expect(lignes.find((l) => l.categorie === 'Graines')).toMatchObject({ cout: 0.08, methode: 'catalogue', accepte: false })
    expect(lignes.find((l) => l.categorie === 'Médicaments')).toMatchObject({ releve: 3, unite: 'flacon', cout: null, traitement: 'stock', atelier: 'elevage' })
  })

  it('une correction laisse deux éditions, et l’ancienne compte jusqu’à la validation', async () => {
    const { cloture } = await deuxInventaires()
    const nouvelle = (await appeler(corriger, `${I}/${cloture}/correction`, 'POST', { motif: 'Sac oublié' }, String(cloture))).data.id
    await expect(appeler(corriger, `${I}/${cloture}/correction`, 'POST', { motif: 'Encore' }, String(cloture))).rejects.toThrow(/déjà commencée/)
    expect((await bilan(2026)).actif.stocks).toBe(200)
    const f = await fiche(nouvelle)
    await ecrire(nouvelle, f.contenu.map((l) => ({ ...l, compte: 420 })), true, f.version)
    expect((await bilan(2026)).actif.stocks).toBe(210)
    expect((await appeler(lister, I)).data).toMatchObject([{ id: nouvelle, statut: 'valide', edition: 2, motif: 'Sac oublié', valeur: 210 }, { id: cloture, statut: 'remplace', edition: 1, valeur: 200 }, { statut: 'valide', valeur: 150 }])
  })

  it('un seul inventaire par jour, jamais dans l’avenir, et l’onglet resté ouvert est refusé', async () => {
    const id = await commencer('2026-12-30')
    await expect(commencer('2026-12-30')).rejects.toThrow(/déjà commencé/)
    await expect(commencer('2027-01-01')).rejects.toThrow(/au plus tard/)
    const f = await fiche(id)
    await ecrire(id, f.contenu.map((l) => ({ ...l, compte: 390 })), false, f.version)
    await expect(ecrire(id, f.contenu, false, f.version)).rejects.toThrow(/modifié/)
    await prisma.userStockAliment.updateMany({ where: { userId }, data: { stock: 380 } })
    await appeler(relire, `${I}/${id}/releve`, 'PUT', { versionLue: f.version + 1 }, String(id))
    expect((await fiche(id)).contenu).toMatchObject([{ releve: 380, compte: 390 }])
    await appeler(supprimer, `${I}/${id}`, 'DELETE', undefined, String(id))
    expect((await appeler(lister, I)).data).toEqual([])
  })

  // Fiche du 2026-12-31 : « Abandonner » confirmé sur le téléphone supprimait le comptage que le bureau venait d'enregistrer.
  it('l’abandon confirmé sur l’ancienne version laisse le comptage enregistré depuis ; sur la version relue, il passe', async () => {
    const id = await commencer('2026-12-30')
    const f = await fiche(id)
    // Sur l'autre poste : 390 kg comptés et enregistrés.
    await ecrire(id, f.contenu.map((l) => ({ ...l, compte: 390 })), false, f.version)
    await expect(appeler(supprimer, `${I}/${id}`, 'DELETE', { versionLue: f.version }, String(id))).rejects.toThrow(/modifiée depuis son ouverture/)
    expect((await fiche(id)).contenu).toMatchObject([{ compte: 390 }])
    await appeler(supprimer, `${I}/${id}`, 'DELETE', { versionLue: f.version + 1 }, String(id))
    expect((await appeler(lister, I)).data).toEqual([])
  })

  it('un inventaire d’une autre ferme reste introuvable', async () => {
    const id = await commencer('2026-12-31')
    await creerFerme()
    await expect(fiche(id)).rejects.toThrow(/introuvable/)
    await expect(ecrire(id, [])).rejects.toThrow(/introuvable/)
  })
})
