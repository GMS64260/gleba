import { beforeEach, describe, expect, it, vi } from 'vitest'

const alertDialog = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/lib/global-dialog', () => ({ alertDialog }))

import { messageFromagesTouches, type LotFromageTouche } from './message-fromages-ecartes'
import { signalerFromagesEcartes } from './signalement-fromages'

/**
 * Revue du 2026-12-19 : une traite écartée après coup nomme les fromages déjà
 * faits. Un import ou « Tout fait » en touche plusieurs fois les mêmes lots :
 * une seule alerte, avec leur dernier état.
 */
const lot = (id: string, collectes: number, plus: Partial<LotFromageTouche> = {}): LotFromageTouche => ({
  lotFromageId: id, nom: `Tomme · ${id}`, laitEcarte: { collectes, litres: collectes * 10 }, piecesRestantes: 3, sorties: [], ...plus,
})
const reponse = (...lots: LotFromageTouche[]) => ({ data: {}, fromagesEcartes: { message: messageFromagesTouches(lots), lots } })

beforeEach(() => alertDialog.mockClear())

describe('alerte des fromages au lait écarté', () => {
  it('sans fromage touché, aucune alerte', () => {
    signalerFromagesEcartes({ data: {} }, null, { fromagesEcartes: null })
    signalerFromagesEcartes()
    expect(alertDialog).not.toHaveBeenCalled()
  })

  it('cite toutes les sorties, une par ligne quand elles sont nombreuses (FB-2IIGEK)', () => {
    const sorties = Array.from({ length: 7 }, (_, i) => ({ origine: `boutique:${i}`, libelle: `commande CMD-${i + 1} de la boutique`, pieces: 1, kg: 0 }))
    signalerFromagesEcartes(reponse(lot('A', 1, { sorties, piecesRestantes: 0 })))
    const [message] = alertDialog.mock.calls[0] as unknown as [string]
    expect(message.split('\n').filter((l) => l.startsWith('• '))).toEqual(sorties.map((s) => `• 1 pièce (${s.libelle})`))
    expect(message).not.toContain('autre sortie')
    expect(message).toContain('La liste reste consultable dans Élevage > Production > Lait > Cave')
  })

  it('une réponse : une alerte au singulier', () => {
    signalerFromagesEcartes(reponse(lot('A', 1)))
    expect(alertDialog).toHaveBeenCalledWith(messageFromagesTouches([lot('A', 1)]), { title: 'Fromage à vérifier' })
  })

  it('plusieurs réponses : une alerte, chaque lot une fois dans son dernier état', () => {
    signalerFromagesEcartes(reponse(lot('A', 1)), { data: {} }, reponse(lot('B', 1), lot('A', 2)))
    expect(alertDialog).toHaveBeenCalledTimes(1)
    const [message, options] = alertDialog.mock.calls[0] as unknown as [string, { title: string }]
    expect(options).toEqual({ title: 'Fromages à vérifier' })
    expect(message.match(/Tomme · A/g)).toHaveLength(1)
    expect(message).toContain('Tomme · A : 2 traites écartées (20 L)')
    expect(message).toContain('Tomme · B : une traite écartée (10 L)')
    expect(message).toContain('Vérifiez ces fromages avant toute nouvelle vente')
  })
})
