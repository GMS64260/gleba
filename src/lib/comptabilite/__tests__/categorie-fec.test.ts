import { describe, expect, it } from 'vitest'
import {
  categorieFecBois,
  categorieFecLigneAvoir,
  categorieFecLigneFactureElevage,
  categorieFecMiroirDepense,
  categorieFecMiroirVente,
} from '@/lib/comptabilite/categorie-fec'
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
