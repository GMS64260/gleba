/** Règles pures du suivi de terrain (demandes du 2026-12-27) : chaque nom dit le cas vécu. */
import { describe, expect, it } from 'vitest'
import { saisonAPreparer } from '../annee-calendrier'
import { detailArbre, libelleArbreChoix } from '../choix-arbre'
import { chronologieGreffes, controleConseille, peutRegreffer } from '../greffes'
import { horsDeCesLots, lireLignesCampagne, plantsCorriges, plantsDeDepart, plantsEnInventaire, resteAInventorier, totalLignes } from '../lignes-campagne'
import { bilanMateriel, jourDeSoldeNegatif, MOTIF_PORTE_GREFFES, phraseSolde, prochainControleApres, sortieJumelle } from '../materiel-vegetal'
import { bilanLot, nomsIndividuels, phraseBilanLot } from '../mouvements-lot'
import { arbresDeLaPortee, aUnePosition, libellePortee, planches } from '../portee-action'
import { libellePorteGreffe, situationPorteGreffe } from '../porte-greffe-situation'
import { clePlace, lireRepere, placesEnDouble, placesEnSerie, placesVacantes, refusSerie, repereCourt } from '../repere'
import { stockVendable, type LotAVendre } from '../stock-vendable'

const jourPasse = (jours: number) => { const d = new Date(); d.setDate(d.getDate() - jours); return d.toLocaleDateString('sv-SE') }

describe('repère de terrain', () => {
  it('se lit « B-08 » et trie les places d’un même rang', () => {
    expect(repereCourt({ rang: 'B', place: 8 })).toBe('B-08')
    expect(repereCourt({ rang: 'B', place: null })).toBe('rang B')
    expect(repereCourt({ rang: null, place: null })).toBeNull()
  })
  it('numérote un rang en montant ou en descendant, sans place zéro', () => {
    expect(placesEnSerie(3, 12, -1)).toEqual([12, 11, 10])
    expect(refusSerie(3, 2, -1)).toContain('commencez au moins à 3')
    expect(refusSerie(3, 3, -1)).toBeNull()
  })
  it('un corps absent, vidé et saisi sont trois choses', () => {
    expect(lireRepere({})).toEqual({ rang: undefined, place: undefined })
    expect(lireRepere({ rang: ' ', place: '' })).toEqual({ rang: null, place: null })
    expect(lireRepere({ rang: ' B ', place: '8' })).toEqual({ rang: 'B', place: 8 })
    expect(() => lireRepere({ place: '8,5' })).toThrow(/nombre entier/)
  })
  it('deux vivants sur une place se signalent ; un mort la laisse vacante, sauf si elle est reprise', () => {
    const p = { parcelleGeoId: 'p', rang: 'B', place: 8 }
    const mort = { id: 1, ...p, etat: 'mort' }, jeune = { id: 2, ...p, rang: 'b', etat: 'bon' }, autre = { id: 3, ...p, etat: null }
    expect(placesVacantes([mort]).map((a) => a.id)).toEqual([1])
    expect(placesVacantes([mort, jeune])).toEqual([])
    // Deux morts à la suite : la place porte le dernier, et se retrouve aussi depuis la fiche du premier.
    expect(placesVacantes([{ ...jeune, etat: 'mort' }, mort]).map((a) => [a.id, [...a.anciens].sort()])).toEqual([[2, [1, 2]]])
    expect([...placesEnDouble([mort, jeune]).values()]).toEqual([])
    expect([...placesEnDouble([mort, jeune, autre]).values()][0].map((a) => a.id)).toEqual([2, 3])
    expect(clePlace({ ...p, parcelleGeoId: 'q' })).not.toBe(clePlace(p))
  })
})

describe('actions sur la liste des arbres', () => {
  const arbres = Array.from({ length: 130 }, (_, i) => ({ id: 130 - i }))
  it('cochés ou affichés, dans l’ordre visible ; rien de coché retombe sur l’affiché', () => {
    expect(arbresDeLaPortee('coches', [arbres[4], arbres[1]], arbres)).toEqual([arbres[4], arbres[1]])
    expect(arbresDeLaPortee('coches', [], arbres)).toBe(arbres)
    expect(libellePortee('coches', 1)).toBe('L’arbre coché')
    expect(libellePortee('affiches', 16)).toBe('Les 16 affichés')
  })
  it('130 étiquettes font trois planches, sans perte ni doublon', () => {
    const p = planches(arbres)
    expect(p.map((x) => [x.de, x.a])).toEqual([[1, 60], [61, 120], [121, 130]])
    expect(p.flatMap((x) => x.arbres)).toEqual(arbres)
    expect(planches([])).toEqual([])
  })
  it('un point à 0° est une position', () => {
    expect(aUnePosition({ gpsLat: 0, gpsLng: 0 })).toBe(true)
    expect(aUnePosition({ gpsLat: 43.3, gpsLng: null })).toBe(false)
  })
  it('deux homonymes ne se confondent jamais', () => {
    const base = { nom: 'Reine des Reinettes', variete: 'Reine des Reinettes', parcelleGeo: { nom: 'Verger du haut' } }
    expect(detailArbre({ ...base, id: 7, rang: 'B', place: 8 })).toBe('B-08, Verger du haut, n° 7')
    expect(libelleArbreChoix({ ...base, id: 7 })).not.toBe(libelleArbreChoix({ ...base, id: 8 }))
  })
})

describe('lot d’arbres', () => {
  it('vingt plants, trois perdus, dix-sept passés en fiches : le lot est vide et son départ reste vingt', () => {
    const b = bilanLot(0, [{ type: 'perte', quantite: 3 }, { type: 'individualisation', quantite: 17 }])
    expect(b).toMatchObject({ depart: 20, pertes: 3, individualises: 17, solde: 0 })
    expect(phraseBilanLot(b)).toBe('20 au départ, 3 perdus, 17 passés en fiches, 0 en lot')
  })
  it('les noms sautent ceux qui existent, casse ignorée', () => {
    expect(nomsIndividuels('Rang B', 3, ['rang b 2', 'Rang B 4 '])).toEqual(['Rang B 1', 'Rang B 3', 'Rang B 5'])
  })
})

describe('réserve et pépinière', () => {
  const le = (jour: number) => `2026-02-${String(jour).padStart(2, '0')}`
  it('quinze greffons, huit posés, deux écartés : cinq disponibles', () => {
    const b = bilanMateriel('greffon', 15, [{ type: 'utilisation', quantite: 8, date: le(3) }, { type: 'perte', quantite: 2, date: le(4) }])
    expect(b.disponible).toBe(5)
    expect(phraseSolde('greffon', b)).toBe('5 disponibles')
  })
  it('trente boutures : 20 enracinées, 6 perdues, 4 en attente, puis 12 repiquées', () => {
    const b = bilanMateriel('bouture', 30, [
      { type: 'enracinement', quantite: 20, date: le(10) }, { type: 'perte', quantite: 6, etat: 'attente', date: le(10) }, { type: 'repiquage', quantite: 12, date: le(20) },
    ])
    expect(b).toMatchObject({ disponible: 8, attente: 4, enracinees: 20, pertes: 6, repiques: 12 })
    expect(phraseSolde('bouture', b)).toBe('8 enracinées et 4 en attente')
  })
  it('un geste antidaté ne consomme pas ce qui n’était pas encore là ; le même jour, l’entrée compte d’abord', () => {
    const enracinees = { type: 'enracinement', quantite: 5, date: le(10) }
    expect(jourDeSoldeNegatif('bouture', 10, [enracinees, { type: 'repiquage', quantite: 5, date: le(9) }])).toBe(le(9))
    expect(jourDeSoldeNegatif('bouture', 10, [{ type: 'repiquage', quantite: 5, date: le(10) }, enracinees])).toBeNull()
  })
})

describe('gestes de la réserve', () => {
  it('un contrôle à venir tient ; échu, le geste l’honore et le suivant n’attend que des boutures sans racines', () => {
    expect(prochainControleApres('2026-04-20', '2026-04-10', 4)).toBe('2026-04-20')
    expect(prochainControleApres('2026-04-10', '2026-04-10', 0)).toBe('')
    expect(prochainControleApres('2026-04-10', '2026-04-10', 4)).toBe(controleConseille('2026-04-10'))
    expect(prochainControleApres(null, '2026-04-10', 4)).toBe('')
  })
  it('greffe sur table : les deux sorties d’une même saisie se retrouvent, pas deux sorties voisines', () => {
    const sortie = (o: object) => ({ id: 1, materielId: 1, type: 'utilisation', quantite: 8, date: '2026-03-01', motif: null, greffeId: null, createdAt: '2026-03-01T10:00:00.000Z', ...o })
    const greffons = sortie({}), porteGreffes = sortie({ id: 2, materielId: 2, motif: `${MOTIF_PORTE_GREFFES}Greffons 2026 »` })
    expect(sortieJumelle(greffons, [porteGreffes])?.id).toBe(2)
    expect(sortieJumelle(porteGreffes, [greffons])?.id).toBe(1)
    expect(sortieJumelle(greffons, [sortie({ id: 3, materielId: 3 })])).toBeNull()
    expect(sortieJumelle(greffons, [{ ...porteGreffes, createdAt: '2026-03-01T10:01:00.000Z' }])).toBeNull()
    expect(sortieJumelle(greffons, [{ ...porteGreffes, quantite: 7 }])).toBeNull()
    expect(sortieJumelle(sortie({ greffeId: 5 }), [porteGreffes])).toBeNull()
  })
})

describe('greffes', () => {
  const greffe = (id: number, date: string, precedenteId: number | null = null, resultat = 'a_controler') => ({ id, date, precedenteId, resultat, emplacement: null, varieteGreffon: 'Reinette' })
  it('une nouvelle tentative reste avec l’ancienne, la dernière d’abord ; une boucle ne bloque pas', () => {
    expect(chronologieGreffes([greffe(1, '2025-03-01', null, 'echouee'), greffe(2, '2026-03-01', 1), greffe(3, '2025-06-01')]).map((s) => s.map((g) => g.id))).toEqual([[2, 1], [3]])
    expect(chronologieGreffes([greffe(1, '2025-03-01', 2), greffe(2, '2026-03-01', 1)]).flat()).toHaveLength(2)
  })
  it('contrôle proposé six semaines plus tard ; on ne regreffe pas ce qui a pris', () => {
    expect(controleConseille('2026-03-01')).toBe('2026-04-12')
    expect(peutRegreffer({ resultat: 'reussie' })).toBe(false)
    expect(peutRegreffer({ resultat: 'partielle' })).toBe(true)
  })
  it('un figuier bouturé est sur ses racines, une fiche ancienne reste à renseigner', () => {
    expect(situationPorteGreffe({ modeObtention: 'bouture' })).toBe('propres_racines')
    expect(situationPorteGreffe({})).toBe('a_renseigner')
    expect(situationPorteGreffe({ modeObtention: 'greffe', situationPorteGreffe: 'inconnu' })).toBe('inconnu')
    expect(libellePorteGreffe({ modeObtention: 'semis', porteGreffeRef: { nom: 'M106' }, porteGreffeId: 'x' })).toBe('M106')
  })
})

describe('rangs d’une campagne', () => {
  it('douze poiriers de deux variétés ; un plant perdu ou passé en fiche reste planté', () => {
    const lignes = lireLignesCampagne([{ rang: 'A', variete: 'Williams', nombrePlants: 7 }, { rang: 'B', variete: 'Conférence', nombrePlants: '5' }])!
    expect(totalLignes(lignes)).toBe(12)
    expect(lireLignesCampagne(undefined)).toBeNull()
    expect(() => lireLignesCampagne([{ rang: 'A', nombrePlants: 0 }])).toThrow(/Plants du rang 1/)
    const inventorie = { arbres: 2, lots: [{ effectif: 1, mouvements: [{ type: 'perte', quantite: 1 }, { type: 'individualisation', quantite: 1 }] }] }
    expect(plantsEnInventaire(inventorie)).toBe(5)
    expect(resteAInventorier({ nombrePlants: 7, ...inventorie })).toBe(2)
    // Trois morts remplacés : dix plants viennent du rang, treize sont passés par le lot.
    const remplaces = { arbres: 0, lots: [{ effectif: 10, mouvements: [{ type: 'perte', quantite: 3 }, { type: 'ajout', quantite: 3 }] }] }
    expect([plantsEnInventaire(remplaces), plantsDeDepart(remplaces)]).toEqual([13, 10])
  })
})

describe('plants d’une campagne corrigés', () => {
  const [un, deux] = [{ id: 1, nombrePlants: 8 }, { id: 2, nombrePlants: 4 }]
  it('un seul rang suit le nombre de la campagne', () => {
    const r = plantsCorriges([un], { nombrePlants: 10 }, 10, 8)
    expect([...r.voulus]).toEqual([[1, 10]])
    expect(r.total).toBe(10)
    expect(() => plantsCorriges([un], { nombrePlants: null }, null, 8)).toThrow(/au moins 1 plant/)
  })
  it('plusieurs rangs se corrigent un par un, la campagne en porte la somme', () => {
    const r = plantsCorriges([un, deux], { lignes: [{ id: 2, nombrePlants: 6 }] }, undefined, 12)
    expect([...r.voulus]).toEqual([[2, 6]])
    expect(r.total).toBe(14)
    expect(() => plantsCorriges([un, deux], { nombrePlants: 20 }, 20, 12)).toThrow(/2 rangs/)
    // Un formulaire qui renvoie le nombre inchangé n'est pas une correction.
    expect(plantsCorriges([un, deux], { nombrePlants: 12 }, 12, 12)).toEqual({ voulus: new Map(), total: 12 })
    expect(() => plantsCorriges([un], { lignes: [{ id: 9, nombrePlants: 1 }] }, undefined, 8)).toThrow(/introuvable/)
  })
  it('un arbre passé en fiche ne se compte pas deux fois quand son lot est sur le même rang', () => {
    const arbres = [{ lotOrigineId: 5 }, { lotOrigineId: 6 }, { lotOrigineId: null }]
    expect(horsDeCesLots(arbres, [{ id: 5 }])).toEqual([arbres[1], arbres[2]])
  })
})

describe('saison à préparer', () => {
  it('l’an prochain dès octobre', () => {
    expect(saisonAPreparer(new Date(2026, 8, 30))).toBe(2026)
    expect(saisonAPreparer(new Date(2026, 9, 1))).toBe(2027)
  })
})

describe('kilos présents et kilos vendables', () => {
  const lot = (id: number, champs: Partial<LotAVendre> = {}): LotAVendre => ({ id, date: jourPasse(10 - id), quantite: 12, statut: 'en_stock', stockDisponibleCommercial: null, prixKg: 3, ...champs })
  it('douze kilos périmés à trois euros : 12 présents, 0 vendable, 0 euro', () => {
    const s = stockVendable([lot(1, { datePeremption: jourPasse(1) })])
    expect(s).toMatchObject({ present: 12, perime: 12, vendable: 0, valeur: 0 })
    expect(s.parLot.get(1)).toMatchObject({ motif: 'perime', vendable: 0 })
  })
  it('le jour de la péremption est encore vendable ; une récolte à venir ne compte pas', () => {
    expect(stockVendable([lot(1, { datePeremption: jourPasse(0) })]).vendable).toBe(12)
    expect(stockVendable([lot(1, { date: jourPasse(-3) })])).toMatchObject({ present: 0, vendable: 0 })
  })
  it('quinze kilos promis se prennent une seule fois, sur le lot vendable le plus ancien', () => {
    const promis = { groupeVente: 'pommier · golden', promisBoutique: 15 }
    const s = stockVendable([lot(3, { ...promis, prixKg: null }), lot(2, promis), lot(1, { ...promis, datePeremption: jourPasse(1) }), lot(4, { groupeVente: 'poirier' })])
    expect(s).toMatchObject({ present: 48, perime: 12, reserve: 15, vendable: 21, valeur: 36, lotsSansPrix: 1 })
    expect([1, 2, 3, 4].map((id) => s.parLot.get(id)!.reserve)).toEqual([0, 12, 3, 0])
  })
  it('partis au marché, des kilos sont présents mais plus à vendre ici ; une commande se sert sur le reste', () => {
    const s = stockVendable([lot(1, { quantite: 20, affecteMarche: 15, groupeVente: 'pomme', promisBoutique: 8 }), lot(2, { quantite: 10, groupeVente: 'pomme', promisBoutique: 8 })])
    expect(s).toMatchObject({ present: 30, marche: 15, reserve: 8, vendable: 7 })
    expect(s.parLot.get(1)).toMatchObject({ marche: 15, reserve: 5, vendable: 0 })
    // Plus que le lot n'en porte : jamais de disponible négatif.
    expect(stockVendable([lot(1, { quantite: 3, affecteMarche: 5 })])).toMatchObject({ marche: 3, vendable: 0 })
  })
  it('un lot entamé par un bon de livraison ne compte que son reste', () => {
    expect(stockVendable([lot(1, { stockDisponibleCommercial: 4.5 })])).toMatchObject({ present: 4.5, vendable: 4.5, valeur: 13.5 })
    expect(stockVendable([lot(1, { delaiAvantRecolte: true })])).toMatchObject({ sousDelai: 12, vendable: 0 })
  })
})
