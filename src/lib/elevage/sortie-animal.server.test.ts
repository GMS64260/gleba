import { describe, expect, it, vi } from 'vitest'
import { garantirAttenteViandeFiche, refusRemiseActif } from './sortie-animal.server'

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
