import { describe, expect, it, vi } from 'vitest'
import { ecartIdentiteFruit } from '../identite-fruit'
import { figerIdentiteDesRecoltes } from '../identite-fruit.server'

type Tx = Parameters<typeof figerIdentiteDesRecoltes>[0]

/**
 * Revue du 2026-12-31 (CAISSE) : quand la fiche d'un arbre change, ses récoltes
 * d'avant le suivi de l'identité gardent ce qu'elle disait. Seule une
 * correction fige ; compléter une fiche profite aux anciennes récoltes.
 */
describe('gel de l’identité des anciennes récoltes', () => {
  const figer = async (avant: object, apres: object) => {
    const updateMany = vi.fn<(requete: { where: object; data: object }) => Promise<{ count: number }>>(async () => ({ count: 0 }))
    await figerIdentiteDesRecoltes({ recolteArbre: { updateMany } } as unknown as Tx, 'u1', { arbreId: 4 }, avant, apres)
    return updateMany.mock.calls[0]?.[0] ?? null
  }

  it('variété corrigée : figées sur l’ancienne, et seulement les récoltes sans rien de noté', async () => {
    expect(await figer({ espece: 'Pommier', variete: 'Golden' }, { espece: 'Pommier', variete: 'Gala' })).toEqual({
      where: { userId: 'u1', arbreId: 4, especeSnapshot: null, varieteSnapshot: null },
      data: { especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' },
    })
  })

  it('champ vide complété : rien n’est figé', async () => {
    expect(await figer({ espece: null, variete: 'Golden' }, { espece: 'Pommier', variete: 'Golden' })).toBeNull()
    expect(await figer({ espece: 'Pommier', variete: '' }, { espece: 'Pommier', variete: 'Golden' })).toBeNull()
    expect(await figer({}, { espece: 'Pommier', variete: 'Golden' })).toBeNull()
  })

  it('casse, espaces et accents ne sont pas une correction', async () => {
    expect(await figer({ espece: 'Pecher', variete: 'reine  des vergers' }, { espece: 'Pêcher', variete: 'Reine des Vergers' })).toBeNull()
  })

  it('variété corrigée et espèce complétée dans le même geste : l’espèce complétée est notée', async () => {
    expect((await figer({ espece: null, variete: 'Golden' }, { espece: 'Pommier', variete: 'Gala' }))?.data).toEqual({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' })
  })

  it('champ vidé : l’ancienne valeur est gardée', async () => {
    expect((await figer({ espece: 'Pommier', variete: 'Golden' }, { espece: 'Pommier', variete: null }))?.data).toEqual({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' })
  })
})

describe('écart entre l’étiquette et la fiche', () => {
  it('un accent ou une casse ne font pas un écart', () => {
    expect(ecartIdentiteFruit({ especeSnapshot: 'Pecher', varieteSnapshot: 'Sanguine' }, { espece: 'Pêcher', variete: 'sanguine' })).toBeNull()
    expect(ecartIdentiteFruit({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' }, { espece: 'Pommier', variete: 'Gala' })).not.toBeNull()
  })
})
