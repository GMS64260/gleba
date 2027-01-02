/**
 * Fiche du 2026-12-31 : dès qu'une vente d'élevage était facturée, la liste de l'atelier ne savait plus sa
 * monnaie, et le chiffre d'affaires comme le panier moyen devenaient « — », même dans une seule devise.
 * Base jetable uniquement.
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { totalDansDeviseCourante, type PieceAvecDevise } from '@/lib/comptabilite/devise-piece-affichage'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET, PATCH, POST } from './route'

const V = 'elevage/ventes'

describe.skipIf(!BASE_JETABLE)('ventes d’élevage : monnaie d’une vente facturée', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('deux ventes de miel, l’une facturée : chacune dit sa monnaie, et le total de l’atelier s’affiche', async () => {
    const userId = await creerFerme('franchise-293b')
    const client = await prisma.client.create({ data: { userId, nom: 'Client fictif' } })
    const vendre = async (prixUnitaire: number) => (await appeler(POST, V, 'POST', {
      date: '2026-11-10', type: 'autre', description: 'Pot fictif', quantite: 1, unite: 'unite', prixUnitaire, client: 'Client fictif', paye: false, modeReglement: 'À crédit', tauxTVA: 0,
    })).data as { id: number }
    const [premiere, seconde] = [await vendre(24.09), await vendre(5.48)]
    const facturee = await PATCH(new NextRequest(`http://localhost/api/${V}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: premiere.id, creerFacture: true, clientId: client.id }) }))
    expect(facturee.status, JSON.stringify(await facturee.clone().json())).toBe(200)
    expect((await prisma.venteProduit.findUniqueOrThrow({ where: { id: premiere.id } })).factureId).not.toBeNull()

    const liste = (await appeler(GET, `${V}?annee=2026`)).data as Array<PieceAvecDevise & { id: number; prixTotal: number }>
    expect(liste.map((v) => [v.id, v.monnaie]).sort()).toEqual([[premiere.id, 'EUR'], [seconde.id, 'EUR']].sort())
    // Ce que l'écran en fait : toutes en euros, le chiffre d'affaires s'additionne (29,57 €).
    expect(totalDansDeviseCourante(liste, 'EUR')).toBe(true)
    expect(Math.round(liste.reduce((s, v) => s + v.prixTotal, 0) * 100) / 100).toBe(29.57)

    // Contre-relecture du 2027-01-01 : la vente facturée créditée en entier, l'onglet affichait encore 29,57 €.
    const factureId = (await prisma.venteProduit.findUniqueOrThrow({ where: { id: premiere.id } })).factureId!
    await prisma.facture.create({ data: { userId, numero: `AV-FICTIF-${factureId}`, clientNom: 'Client fictif', type: 'avoir', statut: 'emise', factureOrigineId: factureId, date: new Date('2026-11-12T00:00:00Z'), totalHT: 24.09, totalTTC: 24.09 } })
    const apres = await appeler(GET, `${V}?annee=2026`) as unknown as { data: Array<{ id: number; avoirsTTC: number }>; stats: { totalVentes: number; avoirsTTC: number; nbVentes: number; nbVentesCreditees: number; parType: Array<{ type: string; total: number }> } }
    expect([apres.stats.totalVentes, apres.stats.avoirsTTC, apres.stats.nbVentes, apres.stats.nbVentesCreditees]).toEqual([5.48, 24.09, 2, 1])
    expect(apres.stats.parType.map((t) => [t.type, t.total])).toEqual([['autre', 5.48]])
    expect(apres.data.map((v) => [v.id, v.avoirsTTC]).sort()).toEqual([[premiere.id, 24.09], [seconde.id, 0]].sort())
  })
})
