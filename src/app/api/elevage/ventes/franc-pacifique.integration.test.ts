/**
 * Le franc Pacifique n'a pas de centimes : le montant affiché au client est celui qui solde la vente (FB-GVJI13).
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`), sinon ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { POST as vendreManuel } from '@/app/api/comptabilite/ventes-manuelles/route'
import { PATCH as vendreRecolte } from '@/app/api/recoltes/[id]/route'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { modifierVenteVerger } from '@/lib/verger/vente'
import { PATCH, POST } from './route'

const V = 'elevage/ventes'
const lait = { date: '2026-06-10', type: 'lait', description: 'Lait cru', quantite: 2.75, unite: 'L', prixUnitaire: 350, client: 'Client fictif', paye: false, tauxTVA: 0, confirmerLaitIndisponible: true }

describe.skipIf(!BASE_JETABLE)('ventes en francs Pacifique', () => {
  afterAll(async () => { await prisma.$disconnect() })
  const ferme = async (devise: 'EUR' | 'XPF') => {
    const userId = await creerFerme('franchise-293b')
    if (devise === 'XPF') await prisma.exploitation.update({ where: { userId }, data: { territoire: 'NOUVELLE_CALEDONIE', devise } })
    return userId
  }
  const regler = (userId: string, id: number, montant: string, devise = 'XPF') =>
    enregistrerReglement(userId, userId, { type: 'VenteProduit', id, montant, devise, date: new Date('2026-06-11T00:00:00Z'), modeReglement: 'Espèces', cleIdempotence: randomUUID() })

  it('2,75 L à 350 F se paient 963 F, en une fois ou en deux, et deux ventes font 1 926 F', async () => {
    const userId = await ferme('XPF')
    const [a, b] = [(await appeler(POST, V, 'POST', lait)).data, (await appeler(POST, V, 'POST', lait)).data]
    expect([a.prixTotal, a.quantite, a.prixUnitaire]).toEqual([963, 2.75, 350])
    expect((await prisma.venteManuelle.aggregate({ where: { userId }, _sum: { montant: true } }))._sum.montant).toBe(1926)
    await regler(userId, a.id, '963')
    await expect(regler(userId, b.id, '0.50')).rejects.toThrow(/sans centimes/)
    await regler(userId, b.id, '962'); await regler(userId, b.id, '1')
    expect(await prisma.venteProduit.count({ where: { userId, paye: true } })).toBe(2)
  })

  it('une correction s’arrondit aussi ; en euros, les centimes restent', async () => {
    await ferme('XPF')
    const f = (await appeler(POST, V, 'POST', { ...lait, quantite: 2 })).data
    expect((await appeler(PATCH, V, 'PATCH', { id: f.id, quantite: 2.75 })).data.prixTotal).toBe(963)
    const userId = await ferme('EUR')
    const e = (await appeler(POST, V, 'POST', { ...lait, prixUnitaire: 3.5 })).data
    expect(e.prixTotal).toBe(9.63)
    await regler(userId, e.id, '9.63', 'EUR')
  })

  it('même règle pour une récolte, un lot de fruits et une vente saisie en comptabilité', async () => {
    const userId = await ferme('XPF')
    const espece = await prisma.espece.create({ data: { id: `Essai-${randomUUID()}`, userId } as never })
    const recolte = await prisma.recolte.create({ data: { userId, especeId: espece.id, date: new Date('2026-06-01T00:00:00Z'), quantite: 2.75, statut: 'en_stock' } as never })
    const vendue = await appeler(vendreRecolte, 'recoltes/x', 'PATCH', { statut: 'vendu', dateVente: '2026-06-10', prixKg: 350, prixTotal: 962.5, quantiteVendue: 2.75, clientNom: 'Client fictif', paye: false }, String(recolte.id))
    expect(vendue).toMatchObject({ prixTotal: 963, prixKg: 350 })
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Essai', type: 'fruitier', posX: 0, posY: 0 } as never })
    const fruit = await prisma.recolteArbre.create({ data: { userId, arbreId: arbre.id, date: new Date('2026-06-01T00:00:00Z'), quantite: 2.75, statut: 'en_stock' } as never })
    await modifierVenteVerger('fruit', userId, userId, fruit.id, { statut: 'vendu', dateVente: '2026-06-10', prixKg: 350, prixTotal: 962.5, quantiteLue: 2.75, clientNom: 'Client fictif', paye: false })
    expect(await prisma.recolteArbre.findUniqueOrThrow({ where: { id: fruit.id } })).toMatchObject({ prixTotal: 963, prixKg: 350 })
    // 1,365 kg à 363 F font 495,495 : le total reçu au centime (495,50) ne monte pas à 496.
    const pesee = await prisma.recolte.create({ data: { userId, especeId: espece.id, date: new Date('2026-06-01T00:00:00Z'), quantite: 1.365, statut: 'en_stock' } as never })
    expect(await appeler(vendreRecolte, 'recoltes/x', 'PATCH', { statut: 'vendu', dateVente: '2026-06-10', prixKg: 363, prixTotal: 495.5, quantiteVendue: 1.365, clientNom: 'Client fictif', paye: false }, String(pesee.id))).toMatchObject({ prixTotal: 495, prixKg: 363 })
    const cueilli = await prisma.recolteArbre.create({ data: { userId, arbreId: arbre.id, date: new Date('2026-06-01T00:00:00Z'), quantite: 1.365, statut: 'en_stock' } as never })
    await modifierVenteVerger('fruit', userId, userId, cueilli.id, { statut: 'vendu', dateVente: '2026-06-10', prixKg: 363, prixTotal: 495.5, quantiteLue: 1.365, clientNom: 'Client fictif', paye: false })
    expect(await prisma.recolteArbre.findUniqueOrThrow({ where: { id: cueilli.id } })).toMatchObject({ prixTotal: 495, prixKg: 363 })
    // Une note corrigée ne touche pas le montant, ni celui d'une vente d'avant la règle.
    for (const prixTotal of [963, 962.5]) {
      await prisma.recolte.update({ where: { id: recolte.id }, data: { prixTotal } })
      expect(await appeler(vendreRecolte, 'recoltes/x', 'PATCH', { notes: 'Livré' }, String(recolte.id))).toMatchObject({ prixTotal, prixKg: 350, notes: 'Livré' })
      await prisma.recolteArbre.update({ where: { id: fruit.id }, data: { prixTotal } })
      await modifierVenteVerger('fruit', userId, userId, fruit.id, { notes: 'Livré' })
      expect(await prisma.recolteArbre.findUniqueOrThrow({ where: { id: fruit.id } })).toMatchObject({ prixTotal, prixKg: 350, notes: 'Livré' })
    }
    for (const montant of [963, 962.5]) {
      const m = await appeler(vendreManuel, 'comptabilite/ventes-manuelles', 'POST', { date: '2026-06-10', categorie: 'autre_vente', description: 'Lait', quantite: 2.75, unite: 'L', prixUnitaire: 350, montant, tauxTVA: 0, clientNom: 'Client fictif', module: 'elevage', paye: false })
      expect(m).toMatchObject({ montant: 963, prixUnitaire: 350 })
    }
  })
})
