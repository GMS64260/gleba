import { describe, expect, it, vi } from 'vitest'
import { chargerContexteCategorieFec } from '@/lib/comptabilite/categorie-fec-lecture'

type Lecteur = Parameters<typeof chargerContexteCategorieFec>[0]

function lecteur(reponses: { recoltes?: unknown[]; bois?: unknown[]; produits?: unknown[] } = {}) {
  const db = {
    recolte: { findMany: vi.fn().mockResolvedValue(reponses.recoltes ?? []) },
    productionBois: { findMany: vi.fn().mockResolvedValue(reponses.bois ?? []) },
    produitBoutique: { findMany: vi.fn().mockResolvedValue(reponses.produits ?? []) },
  }
  return { db, lecteur: db as unknown as Lecteur }
}

describe('lecture de ce qui classe les lignes de facture au FEC', () => {
  it('lit les récoltes, lots de bois et produits liés du seul compte, une fois chacun', async () => {
    const { db, lecteur: l } = lecteur({
      recoltes: [{ factureId: 1 }, { factureId: 1 }],
      bois: [{ id: 5, qualiteBois: 'BRF' }],
      produits: [{ id: 7, categorie: 'legumes', recolteId: null, stockLieType: null, laitCruLitres: null }],
    })
    const contexte = await chargerContexteCategorieFec(l, 'u1', [
      { id: 1, lignes: [
        { articleStockType: 'bois', articleStockId: '5' },
        { articleStockType: 'boutique', articleStockId: '7' },
        { articleStockType: 'boutique', articleStockId: '7' },
        { articleStockType: 'boutique', articleStockId: 'abc' },
        { articleStockType: 'boutique', articleStockId: '2147483648' },
        { articleStockType: 'boutique', articleStockId: '1234567890' },
        { articleStockType: 'recolte', articleStockId: '81' },
      ] },
      { id: 2, lignes: [] },
      { id: 1, lignes: [] },
    ])
    expect(db.recolte.findMany).toHaveBeenCalledWith({ where: { userId: 'u1', factureId: { in: [1, 2] } }, select: { factureId: true } })
    expect(db.productionBois.findMany).toHaveBeenCalledWith({ where: { userId: 'u1', id: { in: [5] } }, select: { id: true, qualiteBois: true } })
    expect(db.produitBoutique.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', id: { in: [7, 1234567890] } },
      select: { id: true, categorie: true, recolteId: true, stockLieType: true, laitCruLitres: true },
    })
    expect(contexte.recoltesParFacture.get(1)).toBe(2)
    expect(contexte.qualitesBois.get('5')).toBe('BRF')
    expect(contexte.produitsBoutique.get('7')).toEqual({ categorie: 'legumes', recolteId: null, stockLieType: null, laitCruLitres: null })
  })

  it('ne lit rien sans facture, et ni bois ni boutique sans ligne liée', async () => {
    const sans = lecteur()
    const vide = await chargerContexteCategorieFec(sans.lecteur, 'u1', [])
    expect(sans.db.recolte.findMany).not.toHaveBeenCalled()
    expect(sans.db.productionBois.findMany).not.toHaveBeenCalled()
    expect(sans.db.produitBoutique.findMany).not.toHaveBeenCalled()
    expect([vide.recoltesParFacture.size, vide.qualitesBois.size, vide.produitsBoutique.size]).toEqual([0, 0, 0])

    const recoltes = lecteur()
    await chargerContexteCategorieFec(recoltes.lecteur, 'u1', [{ id: 3, lignes: [{ articleStockType: 'recolte', articleStockId: '9' }] }])
    expect(recoltes.db.recolte.findMany).toHaveBeenCalledTimes(1)
    expect(recoltes.db.productionBois.findMany).not.toHaveBeenCalled()
    expect(recoltes.db.produitBoutique.findMany).not.toHaveBeenCalled()
  })
})
