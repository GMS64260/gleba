/**
 * Cave de fromage : unité de vente, stock restant et valorisation.
 * QA 2026-10-19 — 2 pièces vendues à 2 €/pièce sur un lot de 4 pièces pour
 * 0,30 kg : la cave affichait « 2 pc · 0,3 kg » valorisés 0,60 €.
 */
import { describe, expect, it } from 'vitest'
import {
  joursAvantEcheanceCave,
  messageLotEntame,
  poidsPiecesSansPeseeKg,
  prixConstateFromage,
  sortieCaveDepuisVente,
  stockLotFromage,
  uniteVenteFromage,
  valoriserStockFromage,
} from './cave-fromage'

const crottins = { nbPieces: 4, poidsTotalKg: 0.3 }

describe('unité de vente du fromage', () => {
  it('reconnaît le poids et la pièce, casse et accents ignorés', () => {
    expect(uniteVenteFromage('kg')).toEqual({ unite: 'kg', facteurKg: 1 })
    expect(uniteVenteFromage('g')).toEqual({ unite: 'kg', facteurKg: 0.001 })
    expect(uniteVenteFromage('pièce')?.unite).toBe('piece')
    expect(uniteVenteFromage('Piece')?.unite).toBe('piece')
    expect(uniteVenteFromage('unite')?.unite).toBe('piece')
    expect(uniteVenteFromage('Unité')?.unite).toBe('piece')
  })

  it("n'invente pas d'unité pour une douzaine, un litre ou une saisie vide", () => {
    expect(uniteVenteFromage('douzaine')).toBeNull()
    expect(uniteVenteFromage('L')).toBeNull()
    expect(uniteVenteFromage('')).toBeNull()
    expect(uniteVenteFromage(null)).toBeNull()
  })

  it('dérive la sortie de cave de la vente : pièces ou poids, jamais les deux', () => {
    expect(sortieCaveDepuisVente(2, 'pièce')).toEqual({ ok: true, nbPieces: 2, poidsKg: 0 })
    expect(sortieCaveDepuisVente(0.15, 'kg')).toEqual({ ok: true, nbPieces: 0, poidsKg: 0.15 })
    expect(sortieCaveDepuisVente(250, 'g')).toEqual({ ok: true, nbPieces: 0, poidsKg: 0.25 })
  })

  it('refuse en nommant le champ une unité inconnue ou des pièces fractionnaires', () => {
    expect(sortieCaveDepuisVente(2, 'douzaine')).toMatchObject({ ok: false, champ: 'unite' })
    expect(sortieCaveDepuisVente(1.5, 'pièce')).toMatchObject({ ok: false, champ: 'quantite' })
  })
})

describe('stock restant d’un lot de fromage', () => {
  it('une vente à la pièce sans pesée retire le poids moyen des pièces', () => {
    const stock = stockLotFromage(crottins, [{ nbPieces: 2, poidsKg: 0 }])
    expect(stock.restantPieces).toBe(2)
    expect(stock.restantKg).toBe(0.15)
    expect(stock.epuise).toBe(false)
  })

  it('une sortie pesée retire son poids réel', () => {
    const stock = stockLotFromage(crottins, [{ nbPieces: 2, poidsKg: 0.16 }])
    expect(stock.restantPieces).toBe(2)
    expect(stock.restantKg).toBe(0.14)
  })

  it('les pièces suivent le compte, sans plafond par le poids', () => {
    // Vente au poids seul : le poids baisse, le compte de pièces ne bouge pas.
    expect(stockLotFromage(crottins, [{ nbPieces: 0, poidsKg: 0.15 }])).toMatchObject({
      restantPieces: 4,
      restantKg: 0.15,
      epuise: false,
    })
    // 10 pièces pour 1,5 kg : 5 pièces données pesées 0,9 kg, puis 4 vendues
    // sans pesée. Le poids tombe à 0 mais la 5e pièce reste en cave.
    const lot = { nbPieces: 10, poidsTotalKg: 1.5 }
    expect(stockLotFromage(lot, [{ nbPieces: 5, poidsKg: 0.9 }])).toMatchObject({ restantPieces: 5, restantKg: 0.6 })
    expect(
      stockLotFromage(lot, [
        { nbPieces: 5, poidsKg: 0.9 },
        { nbPieces: 4, poidsKg: 0 },
      ]),
    ).toMatchObject({ restantPieces: 1, restantKg: 0, epuise: false })
    // Une tomme coupée reste une pièce tant qu'il en reste.
    const tomme = stockLotFromage({ nbPieces: 1, poidsTotalKg: 2 }, [{ nbPieces: 0, poidsKg: 0.5 }])
    expect(tomme).toMatchObject({ restantPieces: 1, restantKg: 1.5, epuise: false })
  })

  it('le lot est épuisé sans pièce restante, et son poids restant tombe à 0', () => {
    const stock = stockLotFromage(crottins, [{ nbPieces: 4, poidsKg: 0.28 }])
    expect(stock).toMatchObject({ restantPieces: 0, restantKg: 0, epuise: true })
    // Vendu au poids seul jusqu'au dernier gramme : épuisé, 0 pièce affichée.
    expect(stockLotFromage(crottins, [{ nbPieces: 0, poidsKg: 0.3 }])).toMatchObject({
      restantPieces: 0,
      restantKg: 0,
      epuise: true,
    })
  })

  it('un lot sans poids de fabrication se suit en pièces seulement', () => {
    const stock = stockLotFromage({ nbPieces: 6, poidsTotalKg: 0 }, [{ nbPieces: 2, poidsKg: 0 }])
    expect(stock).toMatchObject({ restantPieces: 4, restantKg: 0, suiviPoids: false, epuise: false })
  })
})

// Revue du 2026-12-19 : 290 g vendus à la coupe sur une tomme de 300 g
// laissaient « 1 pièce », vendue et livrée en ligne pour les 10 g restants.
describe('pièces encore entières d’un lot', () => {
  const coupe = (poidsKg: number, type = 'sortie_vente') => ({ nbPieces: 0, poidsKg, type })
  const pieces = (nbPieces: number, poidsKg = 0, type = 'sortie_vente') => ({ nbPieces, poidsKg, type })
  const entieres = (lot: { nbPieces: number; poidsTotalKg: number }, ...sorties: Array<{ nbPieces: number; poidsKg: number; type?: string }>) => {
    const { piecesEntieres, entame } = stockLotFromage(lot, sorties)
    return [piecesEntieres, entame]
  }

  it('sans sortie au poids seul, le compte fait foi', () => {
    expect(entieres({ nbPieces: 4, poidsTotalKg: 1.2 })).toEqual([4, false])
    expect(entieres({ nbPieces: 4, poidsTotalKg: 1.2 }, pieces(1), pieces(1, 0.35))).toEqual([2, false])
    // Pièces données pesées : le poids ne les plafonne pas.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 1.5 }, pieces(5, 0.9, 'sortie_don'))).toEqual([5, false])
  })

  it('le reste d’une pièce coupée n’est pas une pièce entière', () => {
    // Le cas du signalement : 1 tomme de 300 g, 290 g vendus.
    expect(entieres({ nbPieces: 1, poidsTotalKg: 0.3 }, coupe(0.29))).toEqual([0, true])
    expect(entieres({ nbPieces: 4, poidsTotalKg: 1.2 }, coupe(0.29))).toEqual([3, true])
    expect(entieres({ nbPieces: 10, poidsTotalKg: 1.5 }, coupe(0.4))).toEqual([7, true])
    // Une tranche suffit à entamer une tomme, don et perte compris.
    expect(entieres({ nbPieces: 1, poidsTotalKg: 2 }, coupe(0.15))).toEqual([0, true])
    expect(entieres({ nbPieces: 2, poidsTotalKg: 4 }, coupe(0.1, 'sortie_don'))).toEqual([1, true])
    // Plusieurs tranches d'une même tomme n'en entament qu'une.
    expect(entieres({ nbPieces: 3, poidsTotalKg: 6 }, coupe(0.5), coupe(0.5), coupe(0.6))).toEqual([2, true])
  })

  it('une pièce déjà ôtée du compte n’est pas retirée deux fois', () => {
    // Le bout d'une tomme coupée, jeté « 1 pièce, 10 g ».
    expect(entieres({ nbPieces: 4, poidsTotalKg: 1.2 }, coupe(0.29), pieces(1, 0.01, 'sortie_perte'))).toEqual([3, true])
    expect(entieres({ nbPieces: 3, poidsTotalKg: 6 }, coupe(0.9), coupe(0.95), pieces(1, 0.2, 'sortie_don'))).toEqual([2, true])
    // Trois tommes vendues entières au kilo, puis ôtées du compte par un ajustement.
    const vendues = [coupe(2.1), coupe(2.1), coupe(2.1)]
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...vendues)).toEqual([7, true])
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...vendues, pieces(3, 0.001, 'ajustement'))).toEqual([7, true])
    // Avec leur poids, ce sont d'autres pièces, comme une perte ou une vente à la pièce.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...vendues, pieces(1, 2, 'ajustement'))).toEqual([6, true])
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...vendues, pieces(1, 0, 'sortie_perte'))).toEqual([6, true])
    // Rendue, elle revient comme elle était partie.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...vendues, pieces(1, 0.001), pieces(-1, -0.001, 'retour_commercial'))).toEqual([7, true])
  })

  // Contre-revue du 2026-12-22 : la cave comptait une tomme coupée de moins que de
  // bouts ôtés, et la boutique vendait la tomme partie entière au kilo.
  it('le poids des bouts jetés ou donnés complète les parts vendues', () => {
    const tommes = (n: number, bout: number, type: string, ...parts: number[]) =>
      Array.from({ length: n }, () => [...parts.map((kg) => coupe(kg)), pieces(1, bout, type)]).flat()
    // Quatre tommes coupées, une vendue entière au kilo : il en reste cinq.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...tommes(4, 0.6, 'sortie_perte', 0.7, 0.7), coupe(2))).toEqual([5, true])
    // Dix coupées, quatre vendues entières au kilo : seize.
    expect(entieres({ nbPieces: 30, poidsTotalKg: 60 }, ...tommes(10, 0.9, 'sortie_don', 1.1), coupe(2), coupe(2), coupe(2), coupe(2))).toEqual([16, true])
    // La première finie, la deuxième entamée : huit.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...tommes(1, 0.8, 'sortie_perte', 1.2), coupe(0.5))).toEqual([8, true])
  })

  it('le gramme gardé par pièce ne passe pas pour de petits fromages', () => {
    // Cent bouchées de 15 g, la moitié au kilo, l'autre à la pièce : la cave est vide.
    const lot = { nbPieces: 100, poidsTotalKg: 1.5 }
    const sorties = Array.from({ length: 5 }, () => coupe(0.15))
    for (let i = 0; i < 10; i++) sorties.push(pieces(5, poidsPiecesSansPeseeKg(stockLotFromage(lot, sorties), 5)))
    expect(stockLotFromage(lot, sorties)).toMatchObject({ restantPieces: 50, restantKg: 0.05, piecesEntieres: 0 })
    // Les trois dernières bouchées, elles, restent annoncées.
    const fin = Array.from({ length: 4 }, () => coupe(0.15))
    for (const n of [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 2]) fin.push(pieces(n, poidsPiecesSansPeseeKg(stockLotFromage(lot, fin), n)))
    expect(stockLotFromage(lot, fin)).toMatchObject({ restantPieces: 43, restantKg: 0.045, piecesEntieres: 3 })
  })

  it('une pièce sortie pour une autre raison n’efface pas une vente au kilo', () => {
    // Ajustée avant la première vente au kilo : une tomme manquait en cave.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, pieces(1, 0, 'ajustement'), coupe(2))).toEqual([8, true])
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, pieces(2, 0, 'ajustement'), coupe(2.1), coupe(2.1), coupe(2.1))).toEqual([5, true])
    // Vente notée à une part du poids restant, comme le faisaient d'anciens bons.
    expect(entieres({ nbPieces: 15, poidsTotalKg: 30 }, ...Array.from({ length: 10 }, () => coupe(2.2)), pieces(3, 1.6))).toEqual([3, true])
    // Ancien ajustement sans poids, après des ventes au kilo : le doute retient.
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, coupe(2.1), coupe(2.1), coupe(2.1), pieces(3, 0, 'ajustement'))).toEqual([4, true])
  })

  it('une tomme vendue entière au kilo, plus lourde que la moyenne, n’en retire qu’une', () => {
    expect(entieres({ nbPieces: 3, poidsTotalKg: 6 }, coupe(2.08))).toEqual([2, true])
    // Deux tommes de 2,1 kg : il reste 1,8 kg, et la troisième tomme est bien là.
    expect(entieres({ nbPieces: 3, poidsTotalKg: 6 }, coupe(2.1), coupe(2.1))).toEqual([1, true])
    expect(entieres({ nbPieces: 3, poidsTotalKg: 6 }, coupe(4.2))).toEqual([1, true])
    expect(entieres({ nbPieces: 10, poidsTotalKg: 20 }, ...Array.from({ length: 5 }, () => coupe(2.03)))).toEqual([5, true])
  })

  it('sous la moitié du poids d’une pièce, il n’en reste aucune', () => {
    expect(entieres({ nbPieces: 10, poidsTotalKg: 3 }, ...Array.from({ length: 9 }, () => coupe(0.33)))).toEqual([0, true])
  })

  it('sans poids de fabrication, rien ne permet de les compter', () => {
    expect(entieres({ nbPieces: 4, poidsTotalKg: 0 }, coupe(0.2))).toEqual([0, true])
  })

  it('un ajustement de pesée n’entame pas le lot et allège ses pièces', () => {
    const seche = coupe(0.225, 'ajustement')
    expect(entieres({ nbPieces: 10, poidsTotalKg: 1.5 }, seche)).toEqual([10, false])
    expect(stockLotFromage({ nbPieces: 10, poidsTotalKg: 1.5 }, [seche, coupe(0.1275)])).toMatchObject({ piecesEntieres: 9, entame: true, poidsPieceEntiereKg: 0.1275 })
  })

  it('un lot épuisé n’a plus de pièce entière ni d’estimation', () => {
    expect(stockLotFromage({ nbPieces: 1, poidsTotalKg: 0.3 }, [coupe(0.3)])).toMatchObject({ epuise: true, piecesEntieres: 0, entame: false, poidsPieceEntiereKg: null })
  })
})

describe('poids de pièces sorties sans pesée', () => {
  it('lot jamais sorti au poids : leur part du poids restant', () => {
    const stock = stockLotFromage({ nbPieces: 4, poidsTotalKg: 0.91 }, [])
    expect(poidsPiecesSansPeseeKg(stock, 1)).toBeCloseTo(0.2275, 6)
    expect(poidsPiecesSansPeseeKg(stock, 4)).toBeCloseTo(0.91, 6)
  })

  it('lot entamé : le poids moyen d’une pièce entière, jamais plus que sa part', () => {
    const stock = stockLotFromage({ nbPieces: 4, poidsTotalKg: 1.2 }, [{ nbPieces: 0, poidsKg: 0.29, type: 'sortie_vente' }])
    expect(poidsPiecesSansPeseeKg(stock, 1)).toBeCloseTo(0.3, 6)
    expect(poidsPiecesSansPeseeKg(stock, 3)).toBeCloseTo(0.9, 6)
    // Deux tommes de 2,1 kg vendues au kilo : la dernière emporte le 1,8 kg
    // restant, à un gramme près pour chaque pièce encore au compte.
    const tommes = stockLotFromage({ nbPieces: 3, poidsTotalKg: 6 }, [{ nbPieces: 0, poidsKg: 4.2, type: 'sortie_vente' }])
    expect(poidsPiecesSansPeseeKg(tommes, 1)).toBeCloseTo(1.798, 6)
    expect(poidsPiecesSansPeseeKg(tommes, 3)).toBeCloseTo(1.8, 6)
  })

  it.each([
    ['grosses tommes parties au kilo', 15, 30, Array.from({ length: 10 }, () => 2.2), 5],
    ['tommes trop lourdes pour être reconnues entières', 15, 30, Array.from({ length: 10 }, () => 2.3), 5],
    ['grosse tomme vendue en deux moitiés', 3, 6, [2.1, 2.1], 2],
  ])('lot entamé, %s : chaque pièce encore en cave peut sortir, une à une', (_cas, nbPieces, poidsTotalKg, auKilo, enCave) => {
    const sorties = auKilo.map((poidsKg) => ({ nbPieces: 0, poidsKg, type: 'sortie_vente' }))
    for (let i = 0; i < enCave; i++) {
      const stock = stockLotFromage({ nbPieces, poidsTotalKg }, sorties)
      expect(stock.epuise).toBe(false)
      expect(stock.restantPieces).toBeGreaterThan(0)
      const poidsKg = poidsPiecesSansPeseeKg(stock, 1)
      expect(poidsKg).toBeGreaterThan(0)
      expect(poidsKg).toBeLessThanOrEqual(stock.restantKg)
      sorties.push({ nbPieces: 1, poidsKg, type: 'sortie_vente' })
    }
    // Vide en vrai : le compte garde ses pièces vendues au kilo, plus aucune n'est entière.
    expect(stockLotFromage({ nbPieces, poidsTotalKg }, sorties)).toMatchObject({ epuise: false, piecesEntieres: 0 })
  })

  it('lot vide : rien', () => {
    expect(poidsPiecesSansPeseeKg({ restantPieces: 0, restantKg: 0, poidsPieceEntiereKg: null, piecesEntieres: 0 }, 1)).toBe(0)
  })
})

describe('texte d’un lot entamé', () => {
  it('annonce une estimation, au singulier comme au pluriel', () => {
    expect(messageLotEntame(3)).toBe('Lot sorti en partie au poids : il reste environ 3 pièces entières. Vérifiez avant de l’ajouter.')
    expect(messageLotEntame(1)).toContain('il reste environ une pièce entière')
    expect(messageLotEntame(0)).toContain('il ne reste sans doute aucune pièce entière')
  })
})

describe('valorisation du stock de cave', () => {
  it('prix à la pièce : pièces restantes × prix constaté (cas du signalement)', () => {
    const ventes = [{ quantite: 2, unite: 'pièce', prixTotal: 4 }]
    const stock = stockLotFromage(crottins, [{ nbPieces: 2, poidsKg: 0 }])
    expect(valoriserStockFromage(crottins, stock, ventes)).toEqual({
      valorisation: 4,
      prix: { montant: 2, unite: 'piece' },
    })
  })

  it('prix au kg : poids restant × prix constaté', () => {
    const tomme = { nbPieces: 1, poidsTotalKg: 2 }
    const ventes = [{ quantite: 0.5, unite: 'kg', prixTotal: 10 }]
    const stock = stockLotFromage(tomme, [{ nbPieces: 0, poidsKg: 0.5 }])
    expect(valoriserStockFromage(tomme, stock, ventes)).toEqual({
      valorisation: 30,
      prix: { montant: 20, unite: 'kg' },
    })
  })

  it('vente au gramme : prix ramené au kg', () => {
    expect(prixConstateFromage(crottins, [{ quantite: 250, unite: 'g', prixTotal: 5 }])).toEqual({
      montant: 20,
      unite: 'kg',
    })
  })

  it('poids absent : un lot sans poids se valorise à la pièce', () => {
    const lot = { nbPieces: 6, poidsTotalKg: 0 }
    const stock = stockLotFromage(lot, [{ nbPieces: 2, poidsKg: 0 }])
    expect(valoriserStockFromage(lot, stock, [{ quantite: 2, unite: 'pièce', prixTotal: 6 }]).valorisation).toBe(12)
  })

  it('mélange pièce et kg : tout est ramené au kg par le poids moyen d’une pièce', () => {
    // 2 pièces à 2 € (0,15 kg au poids moyen) + 0,075 kg à 1,5 € : 5,5 € pour 0,225 kg.
    const ventes = [
      { quantite: 2, unite: 'pièce', prixTotal: 4 },
      { quantite: 0.075, unite: 'kg', prixTotal: 1.5 },
    ]
    const stock = stockLotFromage(crottins, [
      { nbPieces: 2, poidsKg: 0 },
      { nbPieces: 0, poidsKg: 0.075 },
    ])
    expect(stock).toMatchObject({ restantPieces: 2, restantKg: 0.075 })
    const { valorisation, prix } = valoriserStockFromage(crottins, stock, ventes)
    expect(prix?.unite).toBe('kg')
    expect(prix?.montant).toBeCloseTo(24.44, 2)
    expect(valorisation).toBe(1.83)
  })

  it('lot sorti en partie au poids : les pièces parties au kilo ne valent plus rien', () => {
    const lot = { nbPieces: 10, poidsTotalKg: 20 }
    const don = (poidsKg: number) => ({ nbPieces: 0, poidsKg, type: 'sortie_don' })
    // Trois tommes données au poids, sept vendues à la pièce : la cave est vide,
    // elle affichait 90 €.
    const sorties = [don(2.1), don(2.1), don(2.1)]
    sorties.push({ nbPieces: 7, poidsKg: poidsPiecesSansPeseeKg(stockLotFromage(lot, sorties), 7), type: 'sortie_vente' })
    expect(stockLotFromage(lot, sorties)).toMatchObject({ restantPieces: 3, restantKg: 0.003 })
    expect(valoriserStockFromage(lot, stockLotFromage(lot, sorties), [{ quantite: 7, unite: 'pièce', prixTotal: 210 }]).valorisation).toBe(0.05)
    // Cinq données au poids, une vendue : quatre restent, à 30 € l'une.
    const cours = stockLotFromage(lot, [...Array.from({ length: 5 }, () => don(2)), { nbPieces: 1, poidsKg: 2, type: 'sortie_vente' }])
    expect(valoriserStockFromage(lot, cours, [{ quantite: 1, unite: 'pièce', prixTotal: 30 }]).valorisation).toBe(120)
  })

  it('sans vente payante, pas de prix : la valorisation reste vide', () => {
    const stock = stockLotFromage(crottins, [])
    expect(valoriserStockFromage(crottins, stock, [])).toEqual({ valorisation: null, prix: null })
    expect(valoriserStockFromage(crottins, stock, [{ quantite: 1, unite: 'pièce', prixTotal: 0 }]).valorisation).toBeNull()
    // Une vente d'unité inconnue (historique) ne fixe pas de prix.
    expect(valoriserStockFromage(crottins, stock, [{ quantite: 1, unite: 'douzaine', prixTotal: 9 }]).prix).toBeNull()
  })
})

// D37 (2026-11-24) : la cave annonçait « DLUO dépassée » dès le matin du jour
// de la DLUO. Jours calendaires à Paris, quelle que soit l'heure du serveur.
describe("joursAvantEcheanceCave", () => {
  const dluo = new Date("2026-11-24T00:00:00Z")
  it.each([
    ["la veille au soir", "2026-11-23T20:00:00Z", 1],
    ["le jour même, à 00:30 à Paris", "2026-11-23T23:30:00Z", 0],
    ["le jour même, le matin", "2026-11-24T09:00:00Z", 0],
    ["le jour même, à 23:30 à Paris", "2026-11-24T22:30:00Z", 0],
    ["le lendemain", "2026-11-25T08:00:00Z", -1],
  ])("%s", (_cas, maintenant, attendu) => {
    expect(joursAvantEcheanceCave(dluo, new Date(maintenant))).toBe(attendu)
  })
})

