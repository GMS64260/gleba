import { describe, expect, it } from 'vitest'
import { quantiteTrace, lignesExport, regrouperDestinataires, soldeLot, type LotTrace, type SortieTrace, type TraceLot } from './trace'

const lot = (champs: Partial<LotTrace> = {}): LotTrace => ({ type: 'fruit', id: '1', nom: 'Pommes, lot A', date: '2026-12-01', unite: 'kg', produit: 20, restant: 5, enCaisse: 0, utilise: null, ...champs })
const sortie = (champs: Partial<SortieTrace> = {}): SortieTrace => ({ cle: String(Math.random()), lot: 'fruit:1', genre: 'vente', canal: 'Bon de livraison', reference: 'BL-1', href: null, date: '2026-12-10', quantite: 4, unite: 'kg', client: { nom: 'Épicerie fictive', email: 'epicerie@example.invalid', telephone: null }, lien: 'certain', aRemettre: false, ...champs })

it('accorde les unités écrites en toutes lettres, pas les symboles', () => {
  expect([[1, 'œufs'], [5, 'œufs'], [1.5, 'pièces'], [26, 'pot'], [3, 'bocal'], [1, 'bocal'], [2, 'kg'], [12, 'L']].map(([q, u]) => quantiteTrace(q as number, u as string)))
    .toEqual(['1 œuf', '5 œufs', '1,5 pièce', '26 pots', '3 bocaux', '1 bocal', '2 kg', '12 L'])
})

describe('solde d’un lot', () => {
  it('sépare ventes, transformation et autres sorties, et nomme ce que rien n’explique', () => {
    const sorties = [sortie(), sortie({ client: null, canal: 'Caisse du marché', quantite: 3 }), sortie({ genre: 'autre', quantite: 1 }), sortie({ lot: 'transforme:9', quantite: 50 })]
    expect(soldeLot(lot(), sorties, 6)).toEqual({ vendu: 7, autres: 1, transforme: 6, inexplique: 1 })
  })
  it('un retour rend sa quantité', () => {
    expect(soldeLot(lot({ restant: 18 }), [sortie(), sortie({ quantite: -2 })])).toMatchObject({ vendu: 2, inexplique: 0 })
  })
})

describe('destinataires', () => {
  const sorties = [sortie(), sortie({ client: { nom: 'épicerie fictive', email: 'EPICERIE@example.invalid', telephone: null } }), sortie({ client: { nom: 'Épicerie fictive', email: 'autre@example.invalid', telephone: null } }), sortie({ client: null })]
  it('regroupe un même client, garde deux homonymes séparés, et met à part les ventes sans nom', () => {
    const { connus, anonymes } = regrouperDestinataires(sorties)
    expect(connus.map((c) => c.sorties.length)).toEqual([2, 1])
    expect(anonymes).toHaveLength(1)
  })
  it('le tableur nomme les liens à vérifier et les ventes anonymes à part', () => {
    const trace: TraceLot = { lot: lot(), sources: [], derives: [], sorties: [sortie({ lien: 'a_verifier' }), sortie({ client: null, canal: 'Caisse du marché', reference: null })], preparations: [], blocages: [], retenus: {}, inconnus: ['1 kg sans sortie enregistrée'], clientsVisibles: true }
    const texte = lignesExport(trace).map((l) => l.join(';'))
    expect(texte).toContain('Épicerie fictive;epicerie@example.invalid;;10/12/2026;Pommes, lot A;Bon de livraison;BL-1;4;kg;remis;à vérifier')
    expect(texte.indexOf(';10/12/2026;Pommes, lot A;Caisse du marché;;4;kg;remis;certain')).toBeGreaterThan(texte.findIndex((l) => l.startsWith('Ventes sans nom')))
    expect(texte).toContain('1 kg sans sortie enregistrée')
  })
})
