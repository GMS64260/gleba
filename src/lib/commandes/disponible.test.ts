import { describe, expect, it } from 'vitest'
import { etalerRecolte, type Apport } from './couverture'
import { disponibleParJour, type DemandeDatee, type LotEnStock } from './disponible'

// Lundi 3 mai 2027 ; les récoltes se rangent par semaine.
const AUJOURDHUI = '2027-05-03', JEUDI = '2027-05-06', S2 = '2027-05-10', S3 = '2027-05-17'
const demande = (jour: string, quantite: number, plus: Partial<DemandeDatee> = {}): DemandeDatee => ({ especeId: 'Mâche', unite: 'kg', jour, quantite, confirmee: true, lots: [], ...plus })
const lot = (id: number, libre: number, jusquAu: string | null, plus: Partial<LotEnStock> = {}): LotEnStock => ({ id, especeId: 'Mâche', unite: 'kg', libre, jusquAu, ...plus })
const recolte = (lundi: string, quantite: number, plus: Partial<Apport> = {}): Apport => ({ especeId: 'Mâche', unite: 'kg', lundi, quantite, ...plus })
const calculer = (demandes: DemandeDatee[], lots: LotEnStock[] = [], apports: Apport[] = [], jour = AUJOURDHUI) => disponibleParJour(demandes, lots, apports, jour)

describe('disponible au jour promis', () => {
  // Recette du 2026-12-27 : 2 kg le 29, deux lots de 0,64 kg jusqu'au 28, 1,15 kg sans date.
  it('un lot périmé avant la livraison ne la sert pas, et se dit', () => {
    const r = calculer([demande('2026-12-29', 2)], [lot(1, 0.64, '2026-12-28'), lot(2, 0.64, '2026-12-28'), lot(3, 1.15, null)], [], '2026-12-27')
    expect(r).toMatchObject([{ jour: '2026-12-29', stock: 0, sansDate: 1.15, perime: { quantite: 1.28, jusquAu: '2026-12-28' }, manque: 0.85, verdict: 'manque' }])
  })
  it('un lot se vend jusqu’à son dernier jour compris', () => {
    expect(calculer([demande(JEUDI, 2)], [lot(1, 2, JEUDI)])[0]).toMatchObject({ stock: 2, perime: null, verdict: 'couvert' })
  })
  it('un lot sans date suffit aujourd’hui, reste à vérifier demain', () => {
    expect(calculer([demande(AUJOURDHUI, 2)], [lot(1, 2, null)])[0]).toMatchObject({ stock: 2, sansDate: 0, verdict: 'couvert' })
    expect(calculer([demande(JEUDI, 2)], [lot(1, 2, null)])[0]).toMatchObject({ stock: 0, sansDate: 2, manque: 0, verdict: 'verifier' })
  })
  it('les commandes confirmées se servent d’abord, même livrées plus tard', () => {
    const r = calculer([demande(JEUDI, 5, { confirmee: false }), demande(S2, 6)], [lot(1, 8, '2027-06-30')])
    expect(r).toMatchObject([
      { jour: JEUDI, confirme: 0, aConfirmer: 5, manque: 0, manqueSiConfirme: 3, verdict: 'hypothese' },
      { jour: S2, confirme: 6, stock: 6, manque: 0, verdict: 'couvert' },
    ])
  })
  it('le lot le plus proche de sa date part le premier', () => {
    const r = calculer([demande(JEUDI, 3), demande(S2, 3)], [lot(1, 3, '2027-06-30'), lot(2, 3, '2027-05-07')])
    expect(r.map((b) => b.verdict)).toEqual(['couvert', 'couvert'])
  })
  it('un lot mis de côté reste à sa commande', () => {
    const r = calculer([demande(JEUDI, 4), demande(S2, 4, { confirmee: false, lots: [{ id: 1, quantite: 4 }] })], [lot(1, 4, '2027-06-30')])
    expect(r).toMatchObject([{ jour: JEUDI, manque: 4 }, { jour: S2, stock: 4, manqueSiConfirme: 0 }])
    // Périmé avant la livraison, il ne la sert pas.
    expect(calculer([demande(S2, 4, { lots: [{ id: 1, quantite: 4 }] })], [lot(1, 4, JEUDI)])[0]).toMatchObject({ stock: 0, manque: 4, perime: { quantite: 4, jusquAu: JEUDI } })
  })
  it('un report ou une annulation rend la marchandise aux autres', () => {
    const lots = [lot(1, 5, '2027-05-12')]
    expect(calculer([demande(JEUDI, 5), demande(S2, 5)], lots).map((b) => b.manque)).toEqual([0, 5])
    expect(calculer([demande(S2, 5)], lots).map((b) => b.manque)).toEqual([0])
    expect(calculer([demande(S3, 5), demande(S2, 5)], lots).map((b) => [b.jour, b.manque])).toEqual([[S2, 0], [S3, 5]])
  })
})

describe('commandes contre récoltes', () => {
  it('une récolte sert sa semaine, puis se garde peut-être', () => {
    const r = calculer([demande(JEUDI, 8), demande(S2, 8)], [], [recolte(AUJOURDHUI, 10)])
    expect(r).toMatchObject([{ recolte: 8, manque: 0, verdict: 'couvert' }, { recolte: 0, garde: 2, manque: 6, verdict: 'manque' }])
  })
  it('une récolte à venir ne couvre pas une commande d’avant', () => {
    expect(calculer([demande(JEUDI, 5)], [], [recolte(S2, 50)])[0]).toMatchObject({ manque: 5 })
  })
  // Fiche du 2026-12-31 : le lundi était « Couvert » par 6 kg dont la seule récolte était prévue le vendredi.
  it('une récolte pas encore commencée ne couvre pas une livraison d’avant son jour, dans la même semaine', () => {
    const VENDREDI = '2027-05-07'
    const prevue = [recolte(AUJOURDHUI, 6, { debut: VENDREDI })]
    expect(calculer([demande(AUJOURDHUI, 6)], [], prevue)).toMatchObject([{ jour: AUJOURDHUI, recolte: 0, manque: 6, verdict: 'manque' }])
    expect(calculer([demande(JEUDI, 6)], [], prevue)).toMatchObject([{ recolte: 0, manque: 6, verdict: 'manque' }])
    // Le jour prévu, et après lui dans la semaine, elle couvre.
    expect(calculer([demande(VENDREDI, 6)], [], prevue)).toMatchObject([{ recolte: 6, manque: 0, verdict: 'couvert' }])
    expect(calculer([demande('2027-05-08', 6)], [], prevue)).toMatchObject([{ recolte: 6, manque: 0 }])
    // La semaine suivante, elle se garde peut-être, comme avant.
    expect(calculer([demande(S2, 6)], [], prevue)).toMatchObject([{ garde: 6, manque: 0, verdict: 'verifier' }])
    // Deux livraisons la même semaine : celle d'avant la récolte manque, celle d'après est servie.
    expect(calculer([demande(AUJOURDHUI, 2), demande(VENDREDI, 4)], [], prevue)).toMatchObject([{ jour: AUJOURDHUI, manque: 2 }, { jour: VENDREDI, recolte: 4, manque: 0 }])
    // Sans jour (récolte en cours), elle sert toute sa semaine, comme avant.
    expect(calculer([demande(AUJOURDHUI, 6)], [], [recolte(AUJOURDHUI, 6)])).toMatchObject([{ recolte: 6, manque: 0 }])
    // Une récolte longue, étalée : le jour prévu ne retient que la première semaine.
    expect(etalerRecolte(recolte(AUJOURDHUI, 6, { debut: VENDREDI }), '2027-05-12').map((a) => [a.lundi, a.debut])).toEqual([[AUJOURDHUI, VENDREDI], [S2, VENDREDI]])
  })

  // Fiche du 2026-12-31 : une livraison du 31 décembre était « Couverte » par six kilos pesés pour le 1er janvier.
  it('un lot daté d’après la livraison ne la sert pas, mis de côté ou non', () => {
    const demain = lot(1, 6, null, { recolteLe: '2027-05-04' })
    expect(calculer([demande(AUJOURDHUI, 6)], [demain])).toMatchObject([{ stock: 0, sansDate: 0, manque: 6, verdict: 'manque' }])
    expect(calculer([demande(AUJOURDHUI, 6, { lots: [{ id: 1, quantite: 6 }] })], [demain])).toMatchObject([{ stock: 0, manque: 6 }])
    expect(calculer([demande(AUJOURDHUI, 6)], [lot(2, 6, '2027-05-09', { recolteLe: '2027-05-04' })])).toMatchObject([{ stock: 0, manque: 6 }])
    // Le lendemain, le même lot sert ; et une livraison en retard se sert aujourd'hui, d'un lot d'aujourd'hui.
    expect(calculer([demande('2027-05-04', 6)], [lot(2, 6, '2027-05-09', { recolteLe: '2027-05-04' })])).toMatchObject([{ stock: 6, manque: 0 }])
    expect(calculer([demande('2027-05-01', 6)], [lot(3, 6, '2027-05-09', { recolteLe: AUJOURDHUI })])).toMatchObject([{ jour: AUJOURDHUI, stock: 6, manque: 0 }])
  })

  it('des bottes ne couvrent pas des kilos', () => {
    expect(calculer([demande(JEUDI, 5)], [lot(1, 9, null, { unite: 'botte' })], [recolte(AUJOURDHUI, 50, { unite: 'botte' })])).toMatchObject([{ unite: 'kg', recolte: 0, manque: 5 }])
  })
  it('une commande en retard pèse sur aujourd’hui, une récolte passée ne compte plus', () => {
    expect(calculer([demande(JEUDI, 5)], [], [recolte(AUJOURDHUI, 9)], S2)).toMatchObject([{ jour: S2, recolte: 0, manque: 5 }])
  })
  // Fiches du 2026-12-27 : 1,154 kg demandés sur 1,150 kg en stock s'annonçaient « Couvert ».
  it('un manque de quelques grammes se dit, des dixièmes n’en inventent pas', () => {
    expect(calculer([demande(AUJOURDHUI, 1.154)], [lot(1, 1.15, null)])[0]).toMatchObject({ confirme: 1.154, stock: 1.15, manque: 0.004, verdict: 'manque' })
    expect(calculer([demande(AUJOURDHUI, 1.15)], [lot(1, 1.15, null)])[0]).toMatchObject({ manque: 0, verdict: 'couvert' })
    expect(calculer([demande(JEUDI, 0.1), demande(JEUDI, 0.2)], [], [recolte(AUJOURDHUI, 0.3)])[0]).toMatchObject({ manque: 0, verdict: 'couvert' })
  })
  it('une demi-salade prévue n’en fait pas une', () => {
    const pieces = { unite: 'piece' as const }
    expect(calculer([demande(JEUDI, 34, pieces)], [], [recolte(AUJOURDHUI, 33.6, pieces)])[0]).toMatchObject({ recolte: 33, manque: 1, verdict: 'manque' })
    // Cent laitues sur trois semaines : la dernière est servie par le reste des deux premières.
    const etalee = etalerRecolte(recolte(AUJOURDHUI, 100, pieces), '2027-05-23')
    const r = calculer([demande(JEUDI, 33, pieces), demande(S2, 33, pieces), demande(S3, 34, pieces)], [], etalee)
    expect(r.at(-1)).toMatchObject({ manque: 0, verdict: 'verifier' })
  })
})
