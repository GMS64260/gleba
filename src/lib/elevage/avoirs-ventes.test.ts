import { describe, expect, it, vi } from 'vitest'
import { avoirsParVenteElevage, netDAvoirs } from './avoirs-ventes'

const client = (avoirs: Array<{ factureOrigineId: number | null; totalTTC: number | null }>) => ({ facture: { findMany: vi.fn(async () => avoirs) } })

// Fiche du 2026-12-31 : 5,48 € de miel crédités en deux avoirs restaient dans le chiffre d'affaires du tableau de bord.
describe('avoirs des ventes d’élevage', () => {
  const ventes = [{ id: 1, factureId: 10, prixTotal: 24.09 }, { id: 2, factureId: 11, prixTotal: 5.48 }, { id: 3, factureId: null, prixTotal: 12 }]

  it('déduit de chaque vente les avoirs de sa facture : la vente créditée en entier vaut zéro', async () => {
    const c = client([{ factureOrigineId: 11, totalTTC: 1.83 }, { factureOrigineId: 11, totalTTC: 3.65 }])
    const avoirs = await avoirsParVenteElevage(c, 'ferme-fictive', ventes)
    expect([...avoirs]).toEqual([[2, 5.48]])
    expect(ventes.map((v) => netDAvoirs(v, avoirs))).toEqual([24.09, 0, 12])
    expect(c.facture.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'ferme-fictive', type: 'avoir', factureOrigineId: { in: [10, 11] } }) }))
  })

  it('jamais plus que la vente, et aucune lecture sans vente facturée', async () => {
    const trop = await avoirsParVenteElevage(client([{ factureOrigineId: 11, totalTTC: 9 }]), 'ferme-fictive', ventes)
    expect(netDAvoirs(ventes[1], trop)).toBe(0)
    const c = client([])
    expect((await avoirsParVenteElevage(c, 'ferme-fictive', [ventes[2]])).size).toBe(0)
    expect(c.facture.findMany).not.toHaveBeenCalled()
  })
})
