/**
 * Une même vente, un même numéro. Sans pièce saisie, la vente, ses versements au
 * FEC et la liste à rapprocher de la banque portent le numéro que le FEC donne à
 * la vente : celui de sa source pour une récolte, des fruits, du bois ou un abattage.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId } } }),
}))

import prisma from '@/lib/prisma'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { createVenteFromAbattage, createVenteFromProductionBois, createVenteFromRecolte, createVenteFromRecolteArbre } from '@/lib/auto-compta'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { nouveauReglementSchema } from '@/lib/validations/reglements'
import { GET } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('numéro d’une vente enregistrée sans pièce', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('vendue à crédit puis réglée en partie : le même numéro partout, versements déjà enregistrés compris', async () => {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
      regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const jour = new Date('2026-09-10T00:00:00.000Z')
    const espece = await prisma.espece.create({ data: { userId, nom: 'Poireau fictif', uniteRendement: 'kg_m2' } })
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier fictif', type: 'fruitier', posX: 0, posY: 0 } })
    const vendu = { userId, date: jour, dateVente: jour, statut: 'vendu' }
    const recolte = await prisma.recolte.create({ data: { ...vendu, especeId: espece.id, quantite: 10, prixTotal: 30 } })
    const fruits = await prisma.recolteArbre.create({ data: { ...vendu, arbreId: arbre.id, quantite: 10, prixKg: 3, prixTotal: 30 } })
    const bois = await prisma.productionBois.create({ data: { ...vendu, arbreId: arbre.id, type: 'elagage', volumeStere: 2, prixVente: 80 } })
    const abattage = await prisma.abattage.create({ data: { userId, date: jour, destination: 'vente', prixVente: 50 } })
    await createVenteFromRecolte(userId, recolte)
    await createVenteFromRecolteArbre(userId, fruits)
    await createVenteFromProductionBois(userId, bois)
    await createVenteFromAbattage(userId, abattage)
    const saisie = await prisma.venteManuelle.create({ data: { userId, date: jour, categorie: 'legumes', description: 'Panier fictif', montant: 40, montantHT: 40, montantTVA: 0, tauxTVA: 0 } })
    await prisma.venteManuelle.updateMany({ where: { userId }, data: { paye: false } })
    for (const { id } of await prisma.venteManuelle.findMany({ where: { userId }, select: { id: true } }))
      await enregistrerReglement(userId, userId, nouveauReglementSchema.parse({ type: 'VenteManuelle', id, montant: 10, date: '2026-09-20', modeReglement: 'Virement', cleIdempotence: randomUUID() }))

    const compte = await prisma.compteBancaire.create({ data: { userId, nom: 'Compte fictif' } })
    const { id: operationId } = await prisma.operationBancaire.create({ data: { userId, compteId: compte.id, date: jour, libelle: 'Virement fictif', referenceExterne: 'op-1', montantCentimes: BigInt(5000), brutCentimes: BigInt(5000) } })
    const enBanque = async (q = '') => {
      const r = await GET(new NextRequest(`http://localhost/api/comptabilite/banque/candidats?${new URLSearchParams({ operationId, type: 'reglements', q })}`))
      return ((await r.json()).data as Array<{ piece: string }>).map((l) => l.piece).sort()
    }
    const auFec = async (journal: string) => {
      const texte = await (await fecRoute(new NextRequest('http://localhost/api/comptabilite/export/fec?exercice=2026'))).text()
      const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
      const colonne = (l: string[], nom: string) => l[entete.indexOf(nom)]
      return [...new Set(lignes.filter((l) => colonne(l, 'JournalCode') === journal).map((l) => colonne(l, 'PieceRef')))].sort()
    }

    const numeros = [`ABATT-${abattage.id}`, `BOIS-${bois.id}`, `FRUIT-${fruits.id}`, `RECOLTE-${recolte.id}`, `VM-${saisie.id}`]
    expect([await auFec('VE'), await auFec('BQ'), await enBanque()]).toEqual([numeros, numeros, numeros])

    // Dossiers ouverts avant ce numéro commun : « V- » et l'identifiant de l'écriture.
    for (const c of await prisma.cibleReglement.findMany({ where: { userId } }))
      await prisma.dossierReglement.update({ where: { id: c.dossierId }, data: { referencePiece: `V-${c.reference}` } })
    expect([await auFec('BQ'), await enBanque(), await enBanque(`VM-${saisie.id}`)]).toEqual([numeros, numeros, [`VM-${saisie.id}`]])
  })
})
