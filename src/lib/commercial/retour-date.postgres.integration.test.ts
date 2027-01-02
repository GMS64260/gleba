/**
 * Jour choisi pour un retour en stock (fiche du 2027-01-02) : daté du 1er, il tombait le 2 dans les mouvements des
 * œufs, de la ruche et de la cave, et le 1er seulement au journal commercial. Rejoué par les services et la route
 * des écrans, sur PostgreSQL. Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { POST as retournerFacture } from '@/app/api/comptabilite/factures/[id]/stock/route'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { chargerCatalogueStock } from './catalogue-stock'
import { contenuDocumentSchema } from './regles'
import { agirSurDocument, creerDocument } from './service'

const jourDans = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const midi = (n: number) => new Date(`${jourDans(n)}T12:00:00.000Z`)

describe.skipIf(!BASE_JETABLE)('jour d’un retour en stock', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = await creerFerme('franchise-293b')
    const client = await prisma.client.create({ data: { userId, nom: 'Cantine fictive', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })
    await prisma.productionOeuf.create({ data: { userId, date: midi(-4), quantite: 48 } })
    await prisma.productionRuche.create({ data: { userId, date: midi(-4), produit: 'miel', quantite: 1, unite: 'kg' } })
    await prisma.lotFromage.create({ data: { userId, numeroLot: `QA-${randomUUID()}`, dateFabrication: midi(-9), typeFromage: 'Tomme', volumeLaitUtiliseL: 10, poidsTotalKg: 1, nbPieces: 3, etat: 'pret' } })
    const catalogue = await chargerCatalogueStock(userId, prisma)
    const lignes = ([['oeufs', 2, 0.35], ['ruche', 0.125, 16], ['fromage', 1, 4]] as const).map(([type, quantite, prixUnitaire]) => {
      const article = catalogue.find((a) => a.type === type)!
      return { description: type, quantite, unite: article.unite, prixUnitaire, tauxTVA: 0, articleStockType: type, articleStockId: article.id }
    })
    return { userId, client, lignes }
  }
  /** Jour de chaque mouvement, sortie puis retour, dans les quatre journaux ; et le jour de saisie du retour. */
  async function journaux(userId: string) {
    const lire = { where: { userId }, orderBy: { createdAt: 'asc' } } as const
    const jours = (lignes: Array<{ date: Date }>) => lignes.map((l) => l.date.toISOString().slice(0, 10))
    const oeufs = await prisma.mouvementStockOeuf.findMany(lire), ruche = await prisma.mouvementStockRuche.findMany(lire), cave = await prisma.mouvementFromage.findMany(lire)
    const commercial = await prisma.mouvementStockCommercial.findMany({ where: { userId }, orderBy: { id: 'asc' } })
    return {
      oeufs: jours(oeufs), ruche: jours(ruche), cave: jours(cave), commercial: jours(commercial),
      soldes: [oeufs, ruche].map((l) => l.reduce((s, m) => s + m.quantite, 0)).concat(cave.reduce((s, m) => s + (m.nbPieces ?? 0), 0)),
      saisiLe: [...new Set(jours([oeufs, ruche, cave].map((l) => ({ date: l[1].createdAt }))))],
    }
  }
  const attendus = (sortie: number, retour: number) => {
    const deux = [jourDans(sortie), jourDans(retour)]
    return { oeufs: deux, ruche: deux, cave: deux, commercial: [...Array(3).fill(deux[0]), ...Array(3).fill(deux[1])], soldes: [0, 0, 0], saisiLe: [jourDans(0)] }
  }

  it.each([['le lendemain de la livraison', -3, -2], ['le jour même de la livraison', -2, -2], ['aujourd’hui', -2, 0]])('bon repris %s : les quatre journaux disent le même jour', async (_cas, livraison, retour) => {
    const f = await ferme()
    const contenu = contenuDocumentSchema.parse({ type: 'livraison', clientId: f.client.id, date: jourDans(livraison), dateValidite: null, dateLivraison: null, objet: 'Panier', categorieOperation: 'biens', lignes: f.lignes })
    const { id } = await creerDocument(f.userId, randomUUID(), contenu)
    await agirSurDocument(f.userId, id, 'emettre')
    await agirSurDocument(f.userId, id, 'livrer', jourDans(livraison))
    // Un jour impossible ne rend rien.
    await expect(agirSurDocument(f.userId, id, 'retourner', undefined, { dateRetour: jourDans(livraison - 1) })).rejects.toThrow(/ne peut pas le précéder/)
    await expect(agirSurDocument(f.userId, id, 'retourner', undefined, { dateRetour: jourDans(1) })).rejects.toThrow(/aujourd’hui ou avant/)
    await agirSurDocument(f.userId, id, 'retourner', undefined, { dateRetour: jourDans(retour) })
    expect(await journaux(f.userId)).toEqual(attendus(livraison, retour))
  })

  it('facture directe reprise un autre jour : même règle', async () => {
    const f = await ferme()
    const lignes = f.lignes.map((l) => ({ ...l, montantHT: l.quantite * l.prixUnitaire, montantTVA: 0, montantTTC: l.quantite * l.prixUnitaire }))
    const { data } = await appeler(creerPiece, 'comptabilite/factures', 'POST', { type: 'facture', cleCreationStock: randomUUID(), statut: 'emise', clientId: f.client.id, clientNom: 'Cantine fictive', clientAdresse: '2 rue fictive', date: jourDans(-3), dateLivraison: jourDans(-3), objet: 'Panier', totalHT: 6.7, totalTVA: 0, totalTTC: 6.7, lignes })
    await appeler(retournerFacture, `comptabilite/factures/${data.id}/stock`, 'POST', { action: 'retourner', dateRetour: jourDans(-1) }, String(data.id))
    expect(await journaux(f.userId)).toEqual(attendus(-3, -1))
  })
})
