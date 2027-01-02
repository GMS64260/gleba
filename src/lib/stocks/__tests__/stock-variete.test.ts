/**
 * Ticket cmv29j6q7 — le stock d'une variété est celui de l'utilisateur, jamais
 * une colonne de la variété partagée par tous les comptes.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  datesDeComptage,
  enregistrerStockVariete,
  porteUnStockVariete,
  separerStockVariete,
  serialiserVariete,
  stockVarieteSchema,
} from '../stock-variete'

function fauxDb(existant: Record<string, unknown> | null = null) {
  const findUnique = vi.fn().mockResolvedValue(existant)
  const create = vi.fn().mockImplementation(async ({ data }) => ({ id: 1, ...data }))
  const update = vi.fn().mockImplementation(async ({ data }) => ({ ...(existant ?? {}), ...data }))
  const updateMany = vi.fn().mockResolvedValue({ count: 1 })
  return { db: { userStockVariete: { findUnique, create, update, updateMany } } as never, findUnique, create, update, updateMany }
}

describe('separerStockVariete / porteUnStockVariete', () => {
  it('retire les champs de stock du corps catalogue', () => {
    const { catalogue, stock } = separerStockVariete({
      especeId: 'Tomate',
      nbGrainesG: 300,
      stockGraines: 80,
      stockPlants: null,
      dateStock: undefined,
    })
    expect(catalogue).toEqual({ especeId: 'Tomate', nbGrainesG: 300 })
    expect(stock).toEqual({ stockGraines: 80, stockNbGraines: undefined, stockPlants: null, dateStock: undefined })
    expect(porteUnStockVariete(stock)).toBe(true)
    expect(porteUnStockVariete({})).toBe(false)
    expect(porteUnStockVariete({ dateStock: new Date() })).toBe(true)
  })

  it('refuse une quantité négative ou des plants non entiers', () => {
    expect(stockVarieteSchema.safeParse({ stockPlants: -5 }).success).toBe(false)
    expect(stockVarieteSchema.safeParse({ stockPlants: 12.7 }).success).toBe(false)
    expect(stockVarieteSchema.safeParse({ stockGraines: 12.7, stockPlants: 12 }).success).toBe(true)
  })
})

describe('nombre de graines', () => {
  it('le schéma accepte un entier >= 0 ou null, refuse un négatif et un décimal', () => {
    expect(stockVarieteSchema.safeParse({ stockNbGraines: 15 }).success).toBe(true)
    expect(stockVarieteSchema.safeParse({ stockNbGraines: 0 }).success).toBe(true)
    expect(stockVarieteSchema.safeParse({ stockNbGraines: null }).success).toBe(true)
    expect(stockVarieteSchema.safeParse({ stockNbGraines: -1 }).success).toBe(false)
    expect(stockVarieteSchema.safeParse({ stockNbGraines: 12.5 }).success).toBe(false)
  })

  it('une saisie du seul nombre de graines compte comme un stock saisi', () => {
    expect(porteUnStockVariete({ stockNbGraines: 15 })).toBe(true)
    expect(porteUnStockVariete({ stockNbGraines: null })).toBe(true)
  })

  it('separerStockVariete retire le nombre de graines du corps catalogue', () => {
    const { catalogue, stock } = separerStockVariete({ especeId: 'Tomate', stockNbGraines: 35 })
    expect(catalogue).toEqual({ especeId: 'Tomate' })
    expect(stock.stockNbGraines).toBe(35)
  })

  it('crée la ligne avec le nombre de graines seul, sans poids', async () => {
    const { db, create } = fauxDb(null)
    await enregistrerStockVariete(db, 'u1', 'v', { stockNbGraines: 15 })
    expect(create.mock.calls[0][0].data).toMatchObject({ stockNbGraines: 15, stockGraines: null, stockPlants: null })
  })

  it('deux quantités vides plus un nombre de graines vide : pas de ligne créée', async () => {
    const { db, create } = fauxDb(null)
    await expect(
      enregistrerStockVariete(db, 'u1', 'v', { stockGraines: null, stockPlants: null, stockNbGraines: null }),
    ).resolves.toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('écrire le nombre de graines ne touche pas le poids, et inversement', async () => {
    const existant = { stockGraines: 80, stockNbGraines: 15, stockPlants: null, dateStock: new Date('2026-09-01') }
    const { db, update } = fauxDb(existant)
    await enregistrerStockVariete(db, 'u1', 'v', { stockNbGraines: 35 })
    expect(update.mock.calls[0][0].data).toMatchObject({ stockNbGraines: 35 })
    expect(update.mock.calls[0][0].data).not.toHaveProperty('stockGraines')
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 90 })
    expect(update.mock.calls[1][0].data).toMatchObject({ stockGraines: 90 })
    expect(update.mock.calls[1][0].data).not.toHaveProperty('stockNbGraines')
  })

  it('serialiserVariete expose userStockNbGraines', () => {
    const sortie = serialiserVariete({ id: 'v' }, { stockGraines: 20, stockNbGraines: 15, stockPlants: null, dateStock: null })
    expect(sortie.userStockNbGraines).toBe(15)
    expect(sortie.userStockGraines).toBe(20)
    expect(serialiserVariete({ id: 'v' }, null).userStockNbGraines).toBeNull()
  })
})

describe('enregistrerStockVariete', () => {
  it("rend la ligne existante sans écrire quand aucun stock n'est saisi", async () => {
    const ligne = { stockGraines: 80, stockPlants: null, dateStock: new Date('2026-09-01') }
    const { db, create, update } = fauxDb(ligne)
    await expect(enregistrerStockVariete(db, 'u1', 'Tomate Cerise', {})).resolves.toBe(ligne)
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it("ne crée pas de ligne vide quand les deux quantités sont null et qu'aucune ligne n'existe", async () => {
    const { db, create, update } = fauxDb(null)
    await expect(
      enregistrerStockVariete(db, 'u1', 'Tomate Cerise', { stockGraines: null, stockPlants: null }),
    ).resolves.toBeNull()
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it("crée la ligne de l'utilisateur, par (userId, varieteId)", async () => {
    const { db, create } = fauxDb(null)
    await enregistrerStockVariete(db, 'u1', 'Tomate Cerise', { stockGraines: 80 })
    expect(create).toHaveBeenCalledTimes(1)
    const { data } = create.mock.calls[0][0]
    expect(data).toMatchObject({ userId: 'u1', varieteId: 'Tomate Cerise', stockGraines: 80, stockPlants: null })
    expect(data.dateStock).toBeInstanceOf(Date)
  })

  it("met à jour une quantité sans toucher l'autre, et vide celle explicitement null", async () => {
    const { db, update } = fauxDb({ stockGraines: 80, stockPlants: 12, dateStock: new Date('2026-09-01') })
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: null })
    const { where, data } = update.mock.calls[0][0]
    expect(where).toEqual({ userId_varieteId: { userId: 'u1', varieteId: 'v' } })
    expect(data).toMatchObject({ stockGraines: null })
    expect(data).not.toHaveProperty('stockPlants')
    expect(data.dateStock).toBeInstanceOf(Date)
  })

  // Fiches du 2026-12-31 : une correction de texte renvoyait les mêmes quantités, et redatait l'inventaire.
  it("des quantités inchangées, sans date, ne sont pas un comptage : rien n'est écrit, la date reste", async () => {
    const ligne = { stockGraines: 5, stockNbGraines: null, stockPlants: 12, dateStock: new Date('2026-09-01') }
    const { db, update } = fauxDb(ligne)
    await expect(enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 5, stockNbGraines: null, stockPlants: 12 })).resolves.toBe(ligne)
    await expect(enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 5 })).resolves.toBe(ligne)
    expect(update).not.toHaveBeenCalled()
  })

  it("recompté à quantité égale avec sa date (Stocks), l'inventaire est bien redaté", async () => {
    const date = new Date('2026-12-31T10:00:00Z')
    const { db, update } = fauxDb({ stockGraines: 5, stockNbGraines: null, stockPlants: null, dateStock: new Date('2026-09-01') })
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 5, dateStock: date })
    expect(update.mock.calls[0][0].data).toEqual({ stockGraines: 5, dateStock: date })
  })

  it("une quantité qui change, même sans date, reste un comptage daté d'aujourd'hui", async () => {
    const { db, update } = fauxDb({ stockGraines: 20, stockNbGraines: null, stockPlants: null, dateStock: new Date('2026-09-01') })
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 5 })
    const { data } = update.mock.calls[0][0]
    expect(data).toMatchObject({ stockGraines: 5 })
    expect((data.dateStock as Date).getTime()).toBeGreaterThan(new Date('2026-09-01').getTime())
  })

  it("une date seule corrige la date d'une ligne existante", async () => {
    const date = new Date('2026-09-01')
    const { db, update } = fauxDb({ stockGraines: 80, stockPlants: null, dateStock: new Date() })
    await enregistrerStockVariete(db, 'u1', 'v', { dateStock: date })
    expect(update.mock.calls[0][0].data).toEqual({ dateStock: date })
  })
})

// Fiche du 2027-01-02 : peser 4 g de graines datait du même jour les 70 plants comptés la veille.
describe('une date par quantité', () => {
  const hier = new Date('2027-01-01T16:17:00Z'), ce_jour = new Date('2027-01-02T08:25:00Z')
  it.each([
    ['le poids', { stockGraines: 4 }, { stockGraines: 4, dateStock: ce_jour }],
    ['le nombre de graines', { stockNbGraines: 40 }, { stockNbGraines: 40, dateStockNbGraines: ce_jour }],
    ['les plants', { stockPlants: 65 }, { stockPlants: 65, dateStockPlants: ce_jour }],
    ['tout effacé du poids', { stockGraines: null }, { stockGraines: null, dateStock: ce_jour }],
  ])('compter %s ne date rien d’autre', async (_nom, saisie, attendu) => {
    const { db, update } = fauxDb({ stockGraines: 3, stockNbGraines: 30, stockPlants: 70, dateStock: hier, dateStockNbGraines: hier, dateStockPlants: hier })
    await enregistrerStockVariete(db, 'u1', 'v', { ...saisie, dateStock: ce_jour })
    expect(update.mock.calls[0][0].data).toEqual(attendu)
  })

  it('plusieurs quantités renvoyées sans date : seule celle qui a changé est datée', async () => {
    const { db, update } = fauxDb({ stockGraines: 3, stockNbGraines: 30, stockPlants: 70, dateStock: hier, dateStockNbGraines: hier, dateStockPlants: hier })
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 3, stockNbGraines: 30, stockPlants: 65 })
    expect(update.mock.calls[0][0].data).toEqual({ stockGraines: 3, stockNbGraines: 30, stockPlants: 65, dateStockPlants: expect.any(Date) })
  })

  it('une ligne d’avant les deux colonnes garde sa date commune, et la transmet avant que celle du poids bouge', async () => {
    const ancienne = { stockGraines: null, stockNbGraines: null, stockPlants: 70, dateStock: hier, dateStockNbGraines: null, dateStockPlants: null }
    expect(datesDeComptage(ancienne)).toEqual({ graines: null, nbGraines: null, plants: hier })
    const { db, update, updateMany } = fauxDb(ancienne)
    await enregistrerStockVariete(db, 'u1', 'v', { stockGraines: 4, dateStock: ce_jour })
    // Seulement si la colonne est encore vide : des plants comptés au même moment ailleurs gardent leur jour.
    expect(updateMany.mock.calls).toEqual([[{ where: { userId: 'u1', varieteId: 'v', dateStockPlants: null }, data: { dateStockPlants: hier } }]])
    expect(update.mock.calls[0][0].data).toEqual({ stockGraines: 4, dateStock: ce_jour })
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0])
  })

  it('compter les plants d’une telle ligne ne touche pas à la date commune', async () => {
    const { db, update, updateMany } = fauxDb({ stockGraines: 3, stockNbGraines: null, stockPlants: 70, dateStock: hier, dateStockNbGraines: null, dateStockPlants: null })
    await enregistrerStockVariete(db, 'u1', 'v', { stockPlants: 65, dateStock: ce_jour })
    expect(updateMany).not.toHaveBeenCalled()
    expect(update.mock.calls[0][0].data).toEqual({ stockPlants: 65, dateStockPlants: ce_jour })
  })

  it('première saisie : seule la quantité comptée est datée', async () => {
    const { db, create } = fauxDb(null)
    await enregistrerStockVariete(db, 'u1', 'v', { stockPlants: 70, dateStock: hier })
    expect(create.mock.calls[0][0].data).toEqual({ userId: 'u1', varieteId: 'v', stockGraines: null, stockNbGraines: null, stockPlants: 70, dateStockPlants: hier })
  })
})

describe('serialiserVariete', () => {
  it("retire les colonnes de stock de la variété et expose le stock de l'appelant", () => {
    const sortie = serialiserVariete(
      { id: 'Tomate Cerise', nbGrainesG: 300, stockGraines: 80, stockPlants: 3, dateStock: new Date() },
      { stockGraines: 20, stockNbGraines: null, stockPlants: null, dateStock: null },
    )
    expect(sortie).toEqual({ id: 'Tomate Cerise', nbGrainesG: 300, userStockGraines: 20, userStockNbGraines: null, userStockPlants: null, userStockDate: null })
    expect(serialiserVariete({ id: 'v' }, null).userStockGraines).toBeNull()
  })
})
