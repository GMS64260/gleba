/**
 * TVA d'un bon : celle du jour de sa livraison, pas celle du jour de la facture
 * (CGI, art. 269 ; revue du 2026-12-28). Base jetable uniquement :
 * DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/prisma'
import { facturationDocumentsSchema, type ContenuDocument } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument, facturerDocuments } from '@/lib/commercial/service'
import { dateIsoFacture } from '@/lib/facture-regles'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jourDans = (n: number) => dateIsoFacture(new Date(Date.now() + n * 86_400_000))

describe.skipIf(!active)('TVA d’un bon livré', () => {
  let userId: string, clientId: number
  beforeEach(async () => {
    userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    clientId = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive', type: 'particulier', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })).id
  })
  afterAll(async () => { await prisma.$disconnect() })

  const ferme = (regimeTva: string) => prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva, territoire: 'METROPOLE', devise: 'EUR', siret: '73282932000074', siren: '732829320', numeroTvaIntracom: 'FR44732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  /** Le régime change à la date donnée, noté aujourd'hui. */
  const changerRegime = async (avant: string, apres: string, le: string) => {
    await prisma.exploitation.update({ where: { userId }, data: { regimeTva: apres } })
    await prisma.regimeTvaPeriode.createMany({ data: [{ userId, regimeTva: avant, dateEffet: null }, { userId, regimeTva: apres, dateEffet: new Date(`${le}T00:00:00Z`) }] })
  }
  const contenu = (livraison: string, lignes: Array<{ description: string; prixUnitaire: number; tauxTVA: number }>) => ({
    type: 'livraison', date: livraison, dateLivraison: livraison, dateValidite: null, clientId, objet: 'Livraison', notes: null, categorieOperation: 'biens', adresseLivraison: null,
    lignes: lignes.map((l) => ({ quantite: 1, unite: 'piece', articleStockType: null, articleStockId: null, ...l })),
  }) as unknown as ContenuDocument
  const livrer = async (livraison: string, lignes = [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 5.5 }]) => {
    const { id } = await creerDocument(userId, randomUUID(), contenu(livraison, lignes))
    await agirSurDocument(userId, id, 'emettre')
    await agirSurDocument(userId, id, 'livrer', livraison)
    return id
  }
  const facturer = (ids: string[], confirmations: object = {}) => facturerDocuments(userId, ids, jourDans(30), confirmations)

  // Fiche du 2026-12-31 : la facture d'un devis du 31 décembre le citait « du 2027-01-03 » et disait la livraison faite ce jour-là.
  it('un devis facturé directement est cité à sa date, et sa livraison prévue ne devient pas une livraison faite', async () => {
    await ferme('reel-normal')
    const prevue = jourDans(3)
    const { id } = await creerDocument(userId, randomUUID(), { ...contenu(prevue, [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 5.5 }]), type: 'devis', date: jourDans(0), dateValidite: jourDans(10) } as unknown as ContenuDocument)
    await agirSurDocument(userId, id, 'emettre')
    await agirSurDocument(userId, id, 'accepter')
    const facture = await facturer([id])
    const lue = await prisma.facture.findUniqueOrThrow({ where: { id: facture.id }, include: { lignes: true } })
    const devis = await prisma.documentCommercial.findUniqueOrThrow({ where: { id } })
    expect(lue.dateLivraison).toBeNull()
    expect(lue.lignes[0].description).toBe(`${devis.numero} du ${jourDans(0)} : Miel`)
    expect(lue.lignes[0].description).not.toContain(prevue)
    // Le devis garde sa prévision : c'est la facture qui ne la présente plus comme faite.
    expect(dateIsoFacture(devis.dateLivraison!)).toBe(prevue)
  })

  it('livré au réel puis facturé en franchise : la TVA de la livraison reste due, sans confirmation', async () => {
    await ferme('reel-normal')
    const id = await livrer(jourDans(-10))
    await changerRegime('reel-normal', 'franchise', jourDans(-2))
    const facture = await facturer([id])
    expect(facture).toMatchObject({ totalHT: 100, totalTVA: 5.5, totalTTC: 105.5 })
    expect((await prisma.facture.findUniqueOrThrow({ where: { id: facture.id } })).emetteurSnapshot).toMatchObject({ regimeTva: 'reel-normal' })
  })

  it('livré en franchise puis facturé au réel : aucune TVA à ajouter', async () => {
    await ferme('franchise')
    const id = await livrer(jourDans(-10), [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 0 }])
    await changerRegime('franchise', 'reel-normal', jourDans(-2))
    expect(await facturer([id])).toMatchObject({ totalHT: 100, totalTVA: 0, totalTTC: 100 })
  })

  it('refuse une seule facture pour deux bons livrés de part et d’autre du changement', async () => {
    await ferme('franchise')
    const avant = await livrer(jourDans(-10), [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 0 }])
    await changerRegime('franchise', 'reel-normal', jourDans(-5))
    const apres = await livrer(jourDans(-3))
    await expect(facturer([avant, apres])).rejects.toThrow(/Facturez séparément/)
    await facturer([avant]); await facturer([apres])
    expect((await prisma.facture.findMany({ where: { userId }, orderBy: { id: 'asc' }, select: { totalTVA: true } })).map((f) => f.totalTVA)).toEqual([0, 5.5])
  })

  it('un bon établi sans TVA et livré au réel demande un taux par ligne', async () => {
    await ferme('franchise')
    const id = await livrer(jourDans(-3), [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 0 }, { description: 'Bougies', prixUnitaire: 10, tauxTVA: 0 }])
    // Changement noté après coup : ce jour-là, la vente était déjà taxable.
    await changerRegime('franchise', 'reel-normal', jourDans(-5))
    const refus = await facturer([id]).then(() => null, (e: { lignesSansTaux: Array<{ id: string; description: string }> }) => e)
    expect(refus?.lignesSansTaux.map((l) => l.description)).toEqual(['Miel', 'Bougies'])
    const [miel, bougies] = refus!.lignesSansTaux
    const { tauxParLigne } = facturationDocumentsSchema.parse({ ids: [id], dateEcheance: jourDans(30), tauxParLigne: { [miel.id]: 5.5, [bougies.id]: 20 } })
    expect(await facturer([id], { fiscalite: true, tauxParLigne })).toMatchObject({ totalHT: 110, totalTVA: 7.5, totalTTC: 117.5 })
  })

  it('ne prépare rien pour une fiche au SIRET contradictoire, et facture avec la fiche corrigée', async () => {
    await ferme('reel-normal')
    const id = await livrer(jourDans(-3))
    // Le bon a figé l'identité d'une fiche corrigée depuis.
    await prisma.documentCommercial.update({ where: { id }, data: { clientSiret: '73282932000074', clientSiren: '552100554' } })
    await prisma.client.update({ where: { id: clientId }, data: { type: 'professionnel', siret: '73282932000074', siren: '732829320' } })
    const facture = await facturer([id])
    expect(await prisma.facture.findUniqueOrThrow({ where: { id: facture.id } })).toMatchObject({ clientSiret: '73282932000074', clientSiren: '732829320' })

    await prisma.client.update({ where: { id: clientId }, data: { siren: '552100554' } })
    await expect(creerDocument(userId, randomUUID(), contenu(jourDans(1), [{ description: 'Miel', prixUnitaire: 100, tauxTVA: 5.5 }]))).rejects.toThrow(/fiche client « Épicerie fictive » est à corriger/)
  })
})
