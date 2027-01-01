import { describe, expect, it } from 'vitest'
import { valeurAncienArrondi, comparerInventaires, ecrituresStocks, fusionnerReleve, ligneInventaireSchema, manqueLigne, manquesInventaire, NOTES_GLEBA, proposerCout, saisieInventaireSchema, valeurInventaire, valeurLigne, variationsEntre, type LigneInventaire } from './inventaire-stocks'

const ligne = (plus: Partial<LigneInventaire> = {}): LigneInventaire => ({ cle: 'aliment-orge', categorie: 'Aliments', famille: 'approvisionnement', atelier: 'elevage', nom: 'Orge', unite: 'kg', releve: 400, compte: 400, cout: 0.5, methode: 'achat', accepte: false, traitement: 'stock', note: '', ...plus })

describe('valeur d’un inventaire', () => {
  it('400 kg d’aliment à 0,50 € valent 200 €', () => {
    expect(valeurLigne(ligne())).toBe(20_000)
    expect(valeurInventaire([ligne(), ligne({ cle: 'b', compte: 3, cout: 1.335 })])).toBe(20_401)
  })

  // Fiche du 2026-12-31 : 0,875 × 2,44 × 100 = 213,4999… en virgule flottante, et la ligne valait 2,13 €.
  it('875 g à 2,44 € le kilo valent 2,14 €, arrondis au centime le plus proche', () => {
    expect(valeurLigne(ligne({ compte: 0.875, cout: 2.44 }))).toBe(214)
    expect(valeurLigne(ligne({ compte: 1.005, cout: 1 }))).toBe(101)
    expect(valeurLigne(ligne({ compte: 0.875, cout: 2.43 }))).toBe(213)
  })

  // Contre-relecture du 2027-01-01 : corriger l'arrondi ne doit pas faire bouger un inventaire déjà validé.
  it('validée, une ligne vaut ce qui a été arrêté ; l’arrondi de l’époque reste celui des anciens inventaires', () => {
    expect(valeurLigne({ ...ligne({ compte: 0.875, cout: 2.44 }), valeurCentimes: 213 })).toBe(213)
    expect(valeurAncienArrondi(ligne({ compte: 0.875, cout: 2.44 }))).toBe(213)
    expect(valeurAncienArrondi(ligne({ compte: 2, cout: 2.5 }))).toBe(500)
  })

  it('ne compte ni un bien durable, ni ce qui est écarté, ni ce qui reste à compter', () => {
    expect(valeurInventaire([ligne({ traitement: 'durable' }), ligne({ traitement: 'exclu' }), ligne({ traitement: 'a_choisir' }), ligne({ compte: null }), ligne({ cout: null })])).toBe(0)
  })
})

describe('ce qui manque avant de valider', () => {
  it.each<[string, Partial<LigneInventaire>, RegExp | null]>([
    ['complète', {}, null],
    ['quantité non comptée', { compte: null }, /compter/],
    ['stock vide, sans coût', { compte: 0, cout: null }, null],
    ['coût inconnu', { cout: null }, /Coût/],
    ['estimation non acceptée', { methode: 'vente_decote' }, /accepter/],
    ['estimation acceptée', { methode: 'vente_decote', accepte: true }, null],
    ['prix du catalogue', { methode: 'catalogue' }, /accepter/],
    ['méthode libre sans explication', { methode: 'autre' }, /Expliquez/],
    ['méthode libre, sous la note écrite par Gleba', { methode: 'autre', note: NOTES_GLEBA.en_cours }, /Expliquez/],
    ['méthode libre expliquée', { methode: 'autre', note: 'Facture de mars' }, null],
    ['animaux sans choix', { traitement: 'a_choisir' }, /élevage/],
    ['écartée, donc jamais bloquante', { traitement: 'exclu', compte: null, cout: null }, null],
  ])('%s', (_, plus, attendu) => {
    const l = ligne(plus), quoi = manqueLigne(l)
    if (attendu) expect(quoi).toMatch(attendu)
    else expect(quoi).toBeNull()
    expect(manquesInventaire([l])).toHaveLength(attendu ? 1 : 0)
  })
})

describe('coût proposé', () => {
  it('garde le prix de la ferme, signale le catalogue et décote un prix de vente de 30 %', () => {
    expect(proposerCout(0.5, 'ferme')).toEqual({ cout: 0.5, methode: 'achat' })
    expect(proposerCout(0.42, 'catalogue')).toEqual({ cout: 0.42, methode: 'catalogue' })
    expect(proposerCout(2, 'vente')).toEqual({ cout: 1.4, methode: 'vente_decote' })
    expect(proposerCout(null, null)).toEqual({ cout: null, methode: 'autre' })
  })
})

describe('variation', () => {
  it('ouverture de 150 €, clôture de 200 € : 50 € de plus, expliqués', () => {
    const c = comparerInventaires([ligne({ compte: 300 })], [ligne()])
    expect(c).toMatchObject({ ouverture: 15_000, cloture: 20_000, variation: 5_000, groupes: [{ atelier: 'elevage', famille: 'approvisionnement', variation: 5_000 }] })
    expect(c.causes).toEqual([{ nom: 'Orge', categorie: 'Aliments', variation: 5_000, quantite: 5_000, cout: 0 }])
  })

  it('sépare ce qui vient des quantités de ce qui vient des coûts', () => {
    const [cause] = comparerInventaires([ligne({ compte: 300 })], [ligne({ cout: 0.6 })]).causes
    expect(cause).toMatchObject({ variation: 9_000, quantite: 5_000, cout: 4_000 })
  })

  it('un article entré ou sorti compte en quantité, et les causes redonnent toujours la variation', () => {
    const c = comparerInventaires([ligne(), ligne({ cle: 'x', nom: 'Foin', compte: 10, cout: 3 })], [ligne({ compte: 100, cout: 0.8 }), ligne({ cle: 'y', nom: 'Blé', compte: 7, cout: 2 })])
    expect(c.causes.map((x) => x.nom).sort()).toEqual(['Blé', 'Foin', 'Orge'])
    expect(c.causes.reduce((s, x) => s + x.variation, 0)).toBe(c.variation)
    expect(c.groupes.reduce((s, g) => s + g.variation, 0)).toBe(c.variation)
    expect(c.causes.every((x) => x.quantite + x.cout === x.variation)).toBe(true)
  })

  it('reconnaît par son nom un article dont le numéro a changé, sans le prendre deux fois', () => {
    const c = comparerInventaires([ligne({ cle: 'a' })], [ligne({ cle: 'b' }), ligne({ cle: 'c', compte: 10 })])
    expect(c.causes).toEqual([expect.objectContaining({ variation: 500 })])
  })

  const annee = [{ id: 1, date: '2025-12-31', lignes: [ligne({ compte: 300 })] }, { id: 2, date: '2026-12-31', lignes: [ligne()] }]
  it('le premier inventaire ouvre, le suivant porte la variation dans son année', () => {
    expect(variationsEntre(annee, '2025-01-01', '2025-12-31')).toEqual([])
    expect(variationsEntre([...annee].reverse(), '2026-01-01', '2026-12-31')).toMatchObject([{ id: 2, variation: 5_000 }])
    expect(variationsEntre(annee, '2026-01-01', '2026-12-30')).toEqual([])
  })

  it('écrit au FEC une hausse au débit du stock, une baisse au crédit, et rien si rien ne bouge', () => {
    const [hausse] = ecrituresStocks(variationsEntre(annee, '2026-01-01', '2026-12-31'))
    expect(hausse).toMatchObject({ pieceRef: 'INV-2', lignes: [{ compteNum: '311000', debitCentimes: 5_000, creditCentimes: 0 }, { compteNum: '603100', debitCentimes: 0, creditCentimes: 5_000 }] })
    const baisse = [{ ...annee[1], date: '2025-12-31' }, { ...annee[0], date: '2026-12-31' }]
    expect(ecrituresStocks(variationsEntre(baisse, '2026-01-01', '2026-12-31'))[0].lignes).toMatchObject([{ compteNum: '603100', debitCentimes: 5_000 }, { compteNum: '311000', creditCentimes: 5_000 }])
    expect(ecrituresStocks(variationsEntre([annee[0], { ...annee[0], id: 3, date: '2026-12-31' }], '2026-01-01', '2026-12-31'))).toEqual([])
  })
})

describe('homonymes', () => {
  it('la clé passe avant le nom : chaque lot retrouve le sien', () => {
    const c = comparerInventaires([ligne({ cle: 'a', compte: 10 }), ligne({ cle: 'b', compte: 20 })], [ligne({ cle: 'neuf', compte: 10 }), ligne({ cle: 'a', compte: 20 })])
    expect(c.causes.map((x) => x.variation)).toEqual([500, -500])
  })
})

describe('saisie', () => {
  it('relue dans une autre unité, une ligne se recompte ; le pluriel n’y change rien', () => {
    const [panier, graine] = fusionnerReleve([ligne({ cle: 'a', unite: 'panier', compte: 10, cout: 12, accepte: true }), ligne({ cle: 'b', unite: 'graines', compte: 5 })], [ligne({ cle: 'a', unite: 'kg', releve: 40, compte: null, cout: 2 }), ligne({ cle: 'b', unite: 'graine', releve: 1, compte: null })])
    expect(panier).toMatchObject({ unite: 'kg', releve: 40, compte: null, cout: 2, accepte: false })
    expect(graine).toMatchObject({ unite: 'graine', releve: 1, compte: 5 })
  })

  it('relit Gleba sans perdre le comptage', () => {
    const lues = fusionnerReleve(
      [ligne({ compte: 390 }), ligne({ cle: 'disparu', nom: 'Son', compte: 5 }), ligne({ cle: 'libre:1', nom: 'Gazole', releve: null })],
      [ligne({ releve: 380, compte: null, cout: 0.7 }), ligne({ cle: 'nouveau', nom: 'Blé', compte: null })])
    expect(lues.map((l) => [l.cle, l.releve, l.compte, l.cout])).toEqual([['aliment-orge', 380, 390, 0.5], ['disparu', 0, 5, 0.5], ['libre:1', null, 400, 0.5], ['nouveau', 400, null, 0.5]])
  })

  it('refuse une quantité négative et une ligne en double', () => {
    expect(ligneInventaireSchema.safeParse(ligne({ compte: -1 })).success).toBe(false)
    expect(saisieInventaireSchema.safeParse({ lignes: [ligne(), ligne()] }).error?.issues[0].message).toMatch(/deux fois/)
  })
})
