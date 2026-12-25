import { describe, expect, it } from 'vitest'
import { MODELES_FERME_SAISIE } from '@/lib/account-transfer'
import { messageCompteDejaRempli } from './compte-deja-rempli'

describe('refus de restaurer sur un compte déjà rempli', () => {
  it('propose de supprimer les cultures seulement quand cela suffit', () => {
    expect(messageCompteDejaRempli({ planche: 2, culture: 3, recolte: 1, arbre: 1 })).toContain("supprimez d'abord les données de culture")
    const vendue = messageCompteDejaRempli({ recolte: 1, venteManuelle: 1, depenseManuelle: 1 })
    expect(vendue).not.toContain("supprimez d'abord")
    expect(vendue).toContain('contient des ventes et des dépenses, que')
  })

  it('nomme en français chaque donnée qui bloque', () => {
    for (const modele of MODELES_FERME_SAISIE) expect(messageCompteDejaRempli({ [modele]: 1 })).toMatch(/compte vierge(, ou supprimez|.* contient des )/)
  })
})
