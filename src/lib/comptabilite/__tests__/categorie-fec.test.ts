import { describe, expect, it } from 'vitest'
import {
  categorieFecBois,
  categorieFecLibelle,
  categorieFecLienStock,
  categorieFecLigneAvoir,
  categorieFecLigneFactureElevage,
  categorieFecMiroirDepense,
  categorieFecMiroirVente,
  lignesFacturePourFec,
  repartirAuProrata,
  type ContexteCategorieFec,
} from '@/lib/comptabilite/categorie-fec'
import { TYPES_STOCK_COMMERCIAL } from '@/lib/commercial/stock-types'
import { compteAchat, compteVente } from '@/lib/comptabilite/plan-comptable-agricole'

describe('classement FEC des écritures d’élevage', () => {
  it('l’achat d’un lot ou d’un animal va en 601300, pas en charges diverses', () => {
    expect(compteAchat('achats').num).toBe('658000') // catégorie d'affichage du miroir
    expect(compteAchat(categorieFecMiroirDepense('achat_animal', 'achats')).num).toBe('601300')
    expect(compteAchat(categorieFecMiroirDepense('achat_animal_individuel', 'achats')).num).toBe('601300')
    // Une dépense saisie à la main garde sa catégorie.
    expect(categorieFecMiroirDepense(null, 'veterinaire')).toBe('veterinaire')
  })

  it('la paie du lait rejoint le compte du lait vendu en direct, la réservation celui des animaux vivants', () => {
    expect(compteVente(categorieFecMiroirVente('paie_lait', 'lait')).num).toBe('701500')
    expect(compteVente(categorieFecMiroirVente('reservation_elevage', 'animal_vivant')).num).toBe('702100')
    expect(categorieFecMiroirVente('commande_boutique', 'legumes')).toBe('legumes')
  })

  it('la ligne d’une facture d’élevage est classée par sa source, pas par son libellé', () => {
    const ligne = [{ description: 'animal_vivant - Brebis 1234' }]
    expect(categorieFecLigneFactureElevage({ lignes: ligne, ventesProduits: [{ type: 'animal_vivant' }], abattages: [] })).toBe('animaux_vivants')
    expect(categorieFecLigneFactureElevage({ lignes: [{ description: 'Marguerite' }], ventesProduits: [], abattages: [{ id: 4 }] })).toBe('viande')
    // Facture libre, ou à plusieurs lignes : classement par libellé (null ici).
    expect(categorieFecLigneFactureElevage({ lignes: ligne, ventesProduits: [], abattages: [] })).toBeNull()
    expect(categorieFecLigneFactureElevage({ lignes: [...ligne, ...ligne], ventesProduits: [{ type: 'oeufs' }] })).toBeNull()
  })
})

// Revue du 2026-12-19 : la même vente de radis sortait au 701100 sans facture
// et au 708000 avec facture (« radis » absent des mots du classement par libellé).
describe('classement FEC d’une facture née d’une récolte, de fruits ou de bois', () => {
  const ligne = [{ description: 'Radis' }]

  it('une facture liée à une seule récolte du potager est classée en légumes, comme la vente sans facture', () => {
    expect(categorieFecLigneFactureElevage({ lignes: ligne }, 1)).toBe('legumes')
    expect(compteVente(categorieFecLigneFactureElevage({ lignes: [{ description: 'Pomme de terre' }] }, 1)).num).toBe('701100')
  })

  it('fruits du verger et bois sont classés par leur source', () => {
    expect(categorieFecLigneFactureElevage({ lignes: [{ description: 'Noyer 2 - Noyer' }], recoltesArbres: [{ id: 1 }] })).toBe('fruits')
    expect(categorieFecLigneFactureElevage({ lignes: [{ description: 'Élagage - Noyer 2' }], productionsBois: [{ qualiteBois: 'Bois de chauffage' }] })).toBe('bois_chauffage')
    expect(categorieFecLigneFactureElevage({ lignes: [{ description: 'Élagage' }], productionsBois: [{ qualiteBois: null }] })).toBe('bois')
    expect(categorieFecBois('BRF')).toBe('bois_brf')
  })

  it('une facture à plusieurs sources ou à plusieurs lignes n’est jamais forcée', () => {
    expect(categorieFecLigneFactureElevage({ lignes: ligne }, 2)).toBeNull()
    expect(categorieFecLigneFactureElevage({ lignes: ligne, recoltesArbres: [{ id: 1 }] }, 1)).toBeNull()
    expect(categorieFecLigneFactureElevage({ lignes: ligne, ventesProduits: [{ type: 'oeufs' }] }, 1)).toBeNull()
    expect(categorieFecLigneFactureElevage({ lignes: [...ligne, ...ligne] }, 1)).toBeNull()
  })
})

// Revue du 2026-12-19 : clés de catégorie de la boutique en ligne.
describe('catégories de la boutique face au plan comptable', () => {
  it.each([
    ['legumes', '701100'], ['fruits', '701200'], ['oeufs', '701300'], ['viande', '701400'],
    ['transformations', '701500'], ['miel', '701600'],
    // Pas de compte arrêté pour les fleurs : elles restent en activité annexe.
    ['fleurs', '708000'], ['autre', '708000'],
  ])('« %s » sort au compte %s', (cle, compte) => {
    expect(compteVente(cle).num).toBe(compte)
  })
})

describe('classement FEC des lignes d’avoir', () => {
  const origine = [
    { tauxTVA: 5.5, categorie: 'legumes' },
    { tauxTVA: 5.5, categorie: 'legumes' },
    { tauxTVA: 20, categorie: 'autre' },
  ]

  it('une ligne d’avoir reprend la catégorie des lignes d’origine au même taux', () => {
    expect(categorieFecLigneAvoir(5.5, origine)).toBe('legumes')
    expect(categorieFecLigneAvoir(20, origine)).toBe('autre')
  })

  it('ne tranche pas quand un taux couvre plusieurs comptes ou n’est pas dans l’origine', () => {
    expect(categorieFecLigneAvoir(5.5, [...origine, { tauxTVA: 5.5, categorie: 'fruits' }])).toBeNull()
    expect(categorieFecLigneAvoir(10, origine)).toBeNull()
    expect(categorieFecLigneAvoir(20, [])).toBeNull()
  })
})

// Revue du 2026-12-19 : un bon de livraison facturé ou une facture saisie
// depuis les stocks porte le lien de stock sur chaque ligne, sans
// `Recolte.factureId` ; ses radis et ses fromages partaient au 708000.
describe('classement FEC par le lien de stock de la ligne', () => {
  const vide: ContexteCategorieFec = { recoltesParFacture: new Map(), qualitesBois: new Map(), produitsBoutique: new Map() }

  it.each(TYPES_STOCK_COMMERCIAL.filter((t) => t !== 'boutique').map((t) => [t]))('le type de stock « %s » sort en production agricole (701)', (type) => {
    expect(compteVente(categorieFecLienStock({ articleStockType: type, articleStockId: '1' })).num).toMatch(/^701/)
  })

  it('chaque type a son compte', () => {
    const compte = (type: string) => compteVente(categorieFecLienStock({ articleStockType: type, articleStockId: '1' })).num
    expect(['recolte', 'fruit', 'bois', 'oeufs', 'ruche', 'fromage', 'transforme'].map(compte))
      .toEqual(['701100', '701200', '701820', '701300', '701600', '701500', '701500'])
  })

  it('un lot de bois se classe par sa qualité relue, et en 701820 s’il est introuvable', () => {
    const qualitesBois = new Map([['5', "Bois d'œuvre"]])
    expect(categorieFecLienStock({ articleStockType: 'bois', articleStockId: '5' }, { qualitesBois })).toBe('bois_oeuvre')
    expect(categorieFecLienStock({ articleStockType: 'bois', articleStockId: '6' }, { qualitesBois })).toBe('bois')
  })

  it('un produit de la boutique : son lait cru, puis sa catégorie, sa récolte, son stock relié', () => {
    const produitsBoutique = new Map([
      ['7', { categorie: 'miel', recolteId: null, stockLieType: 'ruche', laitCruLitres: null }],
      ['8', { categorie: null, recolteId: 81, stockLieType: null, laitCruLitres: null }],
      ['9', { categorie: '', recolteId: null, stockLieType: 'fromage', laitCruLitres: null }],
      ['10', { categorie: 'fleurs', recolteId: null, stockLieType: null, laitCruLitres: null }],
      ['11', { categorie: 'constructor', recolteId: null, stockLieType: null, laitCruLitres: null }],
      // Lait cru déclaré : même compte qu'une commande en ligne, même classé « Autre » (FB-BLXR5Y).
      ['12', { categorie: 'autre', recolteId: null, stockLieType: null, laitCruLitres: 0.5 }],
      ['13', { categorie: null, recolteId: null, stockLieType: null, laitCruLitres: null }],
    ])
    const cat = (id: string) => categorieFecLienStock({ articleStockType: 'boutique', articleStockId: id }, { produitsBoutique })
    expect(['7', '8', '9', '10', '11', '12', '13', '14'].map(cat))
      .toEqual(['miel', 'legumes', 'produits_transformes', 'autre', 'autre', 'transformations', null, null])
    expect(compteVente('transformations').num).toBe('701500')
  })

  it('sans lien, ou avec un type inconnu, rien n’est décidé', () => {
    expect(categorieFecLienStock({})).toBeNull()
    expect(categorieFecLienStock({ articleStockType: 'inconnu', articleStockId: '1' })).toBeNull()
    expect(categorieFecLienStock({ articleStockType: 'toString', articleStockId: '1' })).toBeNull()
  })

  it('le libellé, dernier recours : « pomme de terre » est un légume, quelle que soit l’espace', () => {
    expect(['Pomme de terre', 'Pommes de terre nouvelles', 'pomme-de-terre', 'Pomme\u00a0de terre', 'Pommes  de terre'].map(categorieFecLibelle))
      .toEqual(['legumes', 'legumes', 'legumes', 'legumes', 'legumes'])
    expect(categorieFecLibelle('Pommes Golden')).toBe('fruits')
    expect(categorieFecLibelle('Tomme de brebis')).toBe('produits_transformes')
    expect(categorieFecLibelle('Laitue batavia')).toBe('legumes')
    expect(categorieFecLibelle('Lait cru')).toBe('produits_transformes')
    expect(['Bois de chauffage', '3 stères de chêne', 'Stère'].map(categorieFecLibelle)).toEqual(['bois', 'bois', 'bois'])
    expect(['Lot mystère', 'Boisson pétillante'].map(categorieFecLibelle)).toEqual(['autre', 'autre'])
    expect([categorieFecLibelle('Radis'), categorieFecLibelle(''), categorieFecLibelle(null)]).toEqual(['autre', 'autre', 'autre'])
  })

  const ligne = (description: string, montantHT: number, tauxTVA = 5.5, lien?: [string, string]) => ({
    description, montantHT, montantTVA: Math.round(montantHT * tauxTVA) / 100, tauxTVA,
    articleStockType: lien?.[0] ?? null, articleStockId: lien?.[1] ?? null,
  })

  it('une facture de bon : chaque ligne suit son lien, là où le libellé disait 708000', () => {
    const facture = { id: 77, lignes: [
      ligne('BL-2026-0004 du 2026-06-02 : Radis rose', 12, 5.5, ['recolte', '81']),
      ligne('BL-2026-0004 du 2026-06-02 : Pélardon · L12', 15, 5.5, ['fromage', '12']),
      ligne('BL-2026-0004 du 2026-06-02 : Bleu · L13', 8, 5.5, ['fromage', '13']),
    ] }
    expect(lignesFacturePourFec(facture, vide).map((l) => l.categorie)).toEqual(['legumes', 'produits_transformes', 'produits_transformes'])
    expect(facture.lignes.map((l) => categorieFecLibelle(l.description))).toEqual(['autre', 'autre', 'autre'])
  })

  it('le lien prime sur la vente portée, qui prime sur le libellé', () => {
    const contexte = { ...vide, recoltesParFacture: new Map([[42, 1]]) }
    expect(lignesFacturePourFec({ id: 42, lignes: [ligne('Radis', 10)] }, contexte)[0].categorie).toBe('legumes')
    expect(lignesFacturePourFec({ id: 42, lignes: [ligne('Radis', 10, 5.5, ['fromage', '3'])] }, contexte)[0].categorie).toBe('produits_transformes')
    expect(lignesFacturePourFec({ id: 43, lignes: [ligne('Pommes de terre', 10)] }, vide)[0].categorie).toBe('legumes')
  })

  it('un avoir reprend le compte de sa facture d’origine au même taux, sinon son libellé', () => {
    const origine = lignesFacturePourFec({ id: 77, lignes: [
      ligne('Radis', 12, 5.5, ['recolte', '81']), ligne('Carottes', 8, 5.5, ['recolte', '82']), ligne('Consigne cagette', 2, 20),
    ] }, vide)
    expect(origine.map((l) => l.categorie)).toEqual(['legumes', 'legumes', 'autre'])
    const avoir = (montantHT: number, tauxTVA: number) => lignesFacturePourFec({ id: 90, lignes: [ligne('Radis abîmés', montantHT, tauxTVA)] }, vide, origine)
    expect(avoir(4, 5.5)).toEqual([{ description: 'Radis abîmés', categorie: 'legumes', montantHT: 4, montantTVA: 0.22, tauxTVA: 5.5 }])
    expect(avoir(2, 20)[0].categorie).toBe('autre')
    expect(avoir(3, 10)[0].categorie).toBe('autre') // taux absent de l'origine : le libellé
  })

  it('un avoir dont le taux couvre plusieurs comptes se répartit au prorata du TTC d’origine, sans changer ses montants', () => {
    const origine = lignesFacturePourFec({ id: 78, lignes: [
      ligne('Radis', 12, 5.5, ['recolte', '81']), ligne('Pélardon', 23, 5.5, ['fromage', '12']),
    ] }, vide)
    const lignes = lignesFacturePourFec({ id: 91, lignes: [
      { ...ligne('Geste commercial', 5), montantTVA: 0.28 }, { ...ligne('Geste commercial', 2), montantTVA: 0.11 },
    ] }, vide, origine)
    expect(lignes.map((l) => [l.categorie, l.montantHT, l.montantTVA])).toEqual([
      ['legumes', 2.4, 0.13],
      ['produits_transformes', 4.6, 0.26],
    ])
    // Un avoir total retrouve exactement les comptes de sa facture.
    const total = lignesFacturePourFec({ id: 92, lignes: [ligne('Radis', 12), ligne('Pélardon', 23)] }, vide, origine)
    expect(total.map((l) => [l.categorie, l.montantHT])).toEqual([['legumes', 12], ['produits_transformes', 23]])
  })

  it('un avoir total rend à chaque compte ses HT et TVA d’origine, en neuf lignes ou en une seule (FB-6D87VD)', () => {
    const huitLegumes = Array.from({ length: 8 }, () => ({ ...ligne('Légumes', 3.5), montantTVA: 0.19 }))
    const lignes = [...huitLegumes, { ...ligne('Fruits', 28), montantTVA: 1.54 }]
    const origine = lignesFacturePourFec({ id: 79, lignes }, vide)
    const parCompte = (avoir: typeof lignes) => {
      const totaux: Record<string, [number, number]> = {}
      for (const l of lignesFacturePourFec({ id: 93, lignes: avoir }, vide, origine)) {
        const t = totaux[l.categorie] ??= [0, 0]
        t[0] = Math.round((t[0] + l.montantHT) * 100) / 100; t[1] = Math.round((t[1] + l.montantTVA) * 100) / 100
      }
      return totaux
    }
    const attendu = { legumes: [28, 1.52], fruits: [28, 1.54] }
    expect(parCompte(lignes.map((l) => ({ ...l, description: 'Retour' })))).toEqual(attendu)
    expect(parCompte([{ ...ligne('Retour', 56), montantTVA: 3.06 }])).toEqual(attendu)
  })

  it('la répartition garde la somme exacte, sans part de signe opposé ; les centimes restants vont aux plus grands restes (FB-VSHR71)', () => {
    expect(repartirAuProrata(10, [1, 1, 1])).toEqual([3.34, 3.33, 3.33])
    expect(repartirAuProrata(-7, [12, 23])).toEqual([-2.4, -4.6])
    expect(repartirAuProrata(-0.1, Array(20).fill(2.11))).toEqual([...Array(10).fill(-0.01), ...Array(10).fill(0)])
    expect(repartirAuProrata(0, [12, 23])).toEqual([0, 0])
    // 0,5 / 1 / 0,5 centime : à restes égaux, la plus grosse part d'abord, puis l'ordre.
    expect(repartirAuProrata(0.02, [1, 2, 1])).toEqual([0.01, 0.01, 0])
    expect(repartirAuProrata(0.03, [1, 1, 4])).toEqual([0.01, 0, 0.02])
    expect(() => repartirAuProrata(1, [0])).toThrow()
    let graine = 7
    const tirer = (n: number) => { graine = (graine * 48271) % 2147483647; return graine % n }
    for (let essai = 0; essai < 300; essai++) {
      const poids = Array.from({ length: 1 + tirer(25) }, () => (1 + tirer(5000)) / 100)
      const somme = poids.reduce((s, p) => s + Math.round(p * 100), 0)
      expect(repartirAuProrata(somme / 100, poids)).toEqual(poids)
      const total = tirer(somme) * (tirer(2) ? 1 : -1)
      const parts = repartirAuProrata(total / 100, poids)
      expect(parts.reduce((s, p) => s + Math.round(p * 100), 0)).toBe(total || 0)
      expect(parts.every((p, i) => p * total >= 0 && Math.abs(p * 100 - (total * poids[i] * 100) / somme) < 1)).toBe(true)
    }
  })
})
