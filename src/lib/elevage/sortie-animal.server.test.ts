import { describe, expect, it, vi } from 'vitest'
import { garantirAttenteViandeFiche, garantirRemiseActifPossible, refusRemiseActif } from './sortie-animal.server'

const verifierAttenteViande = vi.hoisted(() => vi.fn())
vi.mock('@/lib/elevage/attente-viande', () => ({ verifierAttenteViande }))

const db = (vente: object | null, abattage: object | null) => ({
  venteProduit: { findFirst: vi.fn().mockResolvedValue(vente) },
  abattage: { findFirst: vi.fn().mockResolvedValue(abattage) },
}) as unknown as Parameters<typeof refusRemiseActif>[0]

describe('refusRemiseActif', () => {
  it('laisse réactiver une fiche sans vente ni abattage actif', async () => {
    expect(await refusRemiseActif(db(null, null), 'u1', 7)).toBeNull()
  })

  it('refuse tant qu’une vente ou un abattage non annulé vise l’animal, en bornant par propriétaire', async () => {
    const avecVente = db({ id: 3 }, null)
    expect(await refusRemiseActif(avecVente, 'u1', 7)).toContain('annulez la vente')
    expect(avecVente.venteProduit.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', animalId: 7, type: 'animal_vivant', annule: { not: true } },
    }))
    expect(await refusRemiseActif(db(null, { id: 4 }), 'u1', 7)).toContain('annulez l’abattage')
  })
})

describe('une sortie enregistrée ne se remplace pas (QA-160)', () => {
  const j = (d: string) => new Date(`2027-01-${d}T00:00:00Z`)
  const vendue = { id: 7, statut: 'vendu', dateSortie: j('02') }
  const garder = (base: ReturnType<typeof db>, avant: { id: number; statut: string; dateSortie: Date | null }, statut: unknown, suite?: { dateSortie?: Date | null; statutLu?: unknown }) =>
    garantirRemiseActifPossible(base as unknown as Parameters<typeof garantirRemiseActifPossible>[0], 'u1', avant, statut, suite)

  it('refuse un décès, un autre statut ou un autre jour tant que la vente ou l’abattage est actif', async () => {
    const vente = db({ id: 3, date: j('02') }, null)
    await expect(garder(vente, vendue, 'mort', { dateSortie: j('02') })).rejects.toMatchObject({ status: 409, code: 'SORTIE_ACTIVE', message: expect.stringContaining('déjà sorti le 02/01/2027 par une vente') })
    await expect(garder(vente, vendue, undefined, { dateSortie: j('01') })).rejects.toMatchObject({ code: 'SORTIE_ACTIVE' })
    await expect(garder(vente, vendue, 'vendu', { dateSortie: null })).rejects.toMatchObject({ code: 'SORTIE_ACTIVE' })
    await expect(garder(db(null, { id: 4, date: j('02') }), { ...vendue, statut: 'abattu' }, 'mort')).rejects.toMatchObject({ message: expect.stringContaining('par un abattage') })
  })

  it('laisse la même sortie, le reste de la fiche, et le retour à l’acte d’une fiche déjà contredite', async () => {
    const vente = db({ id: 3, date: j('02') }, null)
    await garder(vente, vendue, 'vendu', { dateSortie: j('02') })
    await garder(vente, vendue, undefined)
    await garder(vente, { ...vendue, statut: 'mort', dateSortie: j('04') }, 'vendu', { dateSortie: j('02') })
  })

  it('un décès ouvert sur un animal actif n’écrase pas une sortie notée à la main depuis ; renvoyé, il passe', async () => {
    const mort = { id: 7, statut: 'mort', dateSortie: j('02') }
    await expect(garder(db(null, null), mort, 'mort', { dateSortie: j('05'), statutLu: 'actif' })).rejects.toMatchObject({ code: 'SORTIE_DEJA_ENREGISTREE', message: expect.stringContaining('« mort » le 02/01/2027') })
    await garder(db(null, null), mort, 'mort', { dateSortie: j('02'), statutLu: 'actif' })
    // Sans état lu (interface de programmation), la correction d'une sortie notée à la main reste permise.
    await garder(db(null, null), mort, 'mort', { dateSortie: j('05') })
    await garder(db(null, null), { ...mort, statut: 'actif', dateSortie: null }, 'mort', { dateSortie: j('05'), statutLu: 'actif' })
  })
})

describe('garantirAttenteViandeFiche', () => {
  const tx = (espece: object, statut = 'abattu') => ({
    animal: { findFirst: vi.fn().mockResolvedValue({ statut, dateSortie: null, dateArrivee: null, especeAnimale: espece }) },
  }) as unknown as Parameters<typeof garantirAttenteViandeFiche>[0]
  const avant = (statut: string) => ({ id: 7, statut, dateSortie: null, dateArrivee: null }) as unknown as Parameters<typeof garantirAttenteViandeFiche>[2]
  const ruche = { id: 'abeille_noire', nom: 'Abeille noire', production: 'miel' }

  it('une ruche ne passe pas à « abattu » par sa fiche, un mouton oui', async () => {
    await expect(garantirAttenteViandeFiche(tx(ruche), 'u1', avant('actif'))).rejects.toMatchObject({ status: 422, code: 'RUCHE_NON_ABATTABLE' })
    await garantirAttenteViandeFiche(tx({ id: 'mouton', nom: 'Mouton', production: 'viande' }), 'u1', avant('actif'))
    expect(verifierAttenteViande).toHaveBeenCalledTimes(1)
  })

  it('une ruche déjà notée ainsi reste corrigeable, une ruche morte ou cédée aussi', async () => {
    await expect(garantirAttenteViandeFiche(tx(ruche), 'u1', avant('abattu'))).resolves.toBeUndefined()
    await expect(garantirAttenteViandeFiche(tx(ruche, 'mort'), 'u1', avant('actif'))).resolves.toBeUndefined()
  })
})
