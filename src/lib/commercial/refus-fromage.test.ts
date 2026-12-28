import { describe, expect, it } from 'vitest'
import { controlerSortieFromages, corpsRefusFromage, ErreurFromageDlcDepassee, ErreurLaitEcarteAConfirmer, ErreurPiecesEntieresAConfirmer } from './refus-fromage'
import { erreurCommerciale } from './http'
import { ErreurCommerciale } from './regles'

// Revue du 2026-12-19 : DLC dépassée refusée sur tous les canaux ; lait
// écarté confirmé (#decision « confirmation partout »).
const perime = { lotFromageId: 'lot-a', nom: 'Tomme · L-2026-W50-01', dlcDepassee: '2026-12-18', laitEcarte: null, retrait: null }
const ecarte = { lotFromageId: 'lot-b', nom: 'Crottin · L-2026-W50-02', dlcDepassee: null, laitEcarte: { collectes: 2, litres: 12.5 }, retrait: null }
const sain = { lotFromageId: 'lot-c', nom: 'Bleu · L-2026-W50-03', dlcDepassee: null, laitEcarte: null, retrait: null }
const capter = (f: () => void) => { try { f(); return null } catch (e) { return e } }

describe('contrôle d’une sortie de fromage', () => {
  it('une DLC dépassée est refusée, même confirmée', () => {
    const e = capter(() => controlerSortieFromages([perime, ecarte], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: true }))
    expect(e).toBeInstanceOf(ErreurFromageDlcDepassee)
    const refus = e as ErreurFromageDlcDepassee
    expect([refus.status, refus.code]).toEqual([409, 'FROMAGE_DLC_DEPASSEE'])
    expect(refus.message).toBe('Livraison refusée : la date limite de consommation du lot Tomme · L-2026-W50-01 (18/12/2026) est dépassée. Ce lot ne peut plus être vendu : sortez-le de la cave en perte.')
  })

  it('le lait écarté demande une confirmation, qui la lève', () => {
    const e = capter(() => controlerSortieFromages([ecarte, sain], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: false }))
    expect(e).toBeInstanceOf(ErreurLaitEcarteAConfirmer)
    const question = e as ErreurLaitEcarteAConfirmer
    expect([question.status, question.code]).toEqual([422, 'FROMAGE_LAIT_ECARTE'])
    expect(question.message).toBe("Le lot Crottin · L-2026-W50-02 a été fabriqué avec 2 traites écartées (12,5 L), par exemple pour le temps d'attente d'un soin. Vérifiez ce lot avant de le livrer.")
    expect(question.lots).toEqual([{ lotFromageId: 'lot-b', nom: 'Crottin · L-2026-W50-02', collectes: 2, litres: 12.5 }])
    expect(capter(() => controlerSortieFromages([ecarte, sain], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: true }))).toBeNull()
    expect(capter(() => controlerSortieFromages([sain], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: false }))).toBeNull()
  })

  it('plusieurs lots sont nommés dans un seul message, sans tiret cadratin', () => {
    const autre = { ...ecarte, lotFromageId: 'lot-d', nom: 'Tomme · L-2026-W50-04', laitEcarte: { collectes: 1, litres: 10 }, retrait: null }
    const e = capter(() => controlerSortieFromages([ecarte, autre], { refus: 'Préparation refusée', verbe: 'emporter au marché', confirmerLaitEcarte: false })) as Error
    expect(e.message).toBe("Les lots Crottin · L-2026-W50-02 (2 traites écartées (12,5 L)), Tomme · L-2026-W50-04 (une traite écartée (10 L)) ont été fabriqués avec du lait écarté, par exemple pour le temps d'attente d'un soin. Vérifiez ces lots avant de les emporter au marché.")
    expect(e.message).not.toContain('—')
  })

  it('le corps HTTP porte le code et les lots ; les autres erreurs gardent leur forme', async () => {
    const e = capter(() => controlerSortieFromages([ecarte], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: false }))
    expect(corpsRefusFromage(e)).toMatchObject({ status: 422, corps: { code: 'FROMAGE_LAIT_ECARTE', details: { lots: [{ lotFromageId: 'lot-b' }] } } })
    expect(corpsRefusFromage(new Error('x'))).toBeNull()
    const reponse = erreurCommerciale(e)
    expect(reponse.status).toBe(422)
    expect(await reponse.json()).toMatchObject({ code: 'FROMAGE_LAIT_ECARTE', error: expect.stringContaining('Vérifiez ce lot avant de le livrer') })
    const simple = erreurCommerciale(new ErreurCommerciale('x'))
    expect([simple.status, await simple.json()]).toEqual([409, { error: 'x' }])
  })
})

// Livraison d'une commande : les pièces entières d'un lot sorti en partie au
// poids sont estimées, l'éleveur confirme celles qu'il a en main.
describe('pièces entières à confirmer', () => {
  it('nomme le lot, la demande et l’estimation ; le refus est confirmable', () => {
    const e = new ErreurPiecesEntieresAConfirmer([{ lotFromageId: 'lot-a', nom: 'Tomme · L-2026-W50-01' }], [{ nom: 'Tomme fermière', demande: 1, disponible: 0 }])
    expect(e).toBeInstanceOf(ErreurCommerciale)
    expect(e.message).toBe('Le lot Tomme · L-2026-W50-01 est sorti de cave en partie au poids. D’après les poids notés, il n’y a plus assez de pièces entières pour cette commande (Tomme fermière : 1 à livrer, aucune disponible). Vérifiez en cave que vous avez bien ces pièces avant de livrer.')
    expect(corpsRefusFromage(e)).toEqual({ status: 422, corps: { error: e.message, code: 'FROMAGE_PIECES_ENTIERES', details: { lots: [{ lotFromageId: 'lot-a', nom: 'Tomme · L-2026-W50-01' }] } } })
  })

  it('accorde le pluriel des lots et des pièces', () => {
    const lots = [{ lotFromageId: 'a', nom: 'Tomme · 1' }, { lotFromageId: 'b', nom: 'Tomme · 2' }]
    expect(new ErreurPiecesEntieresAConfirmer(lots, [{ nom: 'Tomme', demande: 3, disponible: 2 }]).message).toMatch(/^Les lots Tomme · 1, Tomme · 2 sont sortis de cave en partie au poids\. .*\(Tomme : 3 à livrer, environ 2 disponibles\)/)
  })
})

describe('textes du refus et de la question', () => {
  it('élide devant une voyelle et accepte un conseil propre au canal', () => {
    const e = capter(() => controlerSortieFromages([ecarte], { refus: 'Préparation refusée', verbe: 'emporter au marché', confirmerLaitEcarte: false })) as Error
    expect(e.message).toContain("Vérifiez ce lot avant de l'emporter au marché.")
    const dlc = capter(() => controlerSortieFromages([perime], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: true, suite: 'remboursez puis annulez la commande pour remettre ses pièces en cave, puis sortez le lot en perte.' })) as Error
    expect(dlc.message).toBe('Livraison refusée : la date limite de consommation du lot Tomme · L-2026-W50-01 (18/12/2026) est dépassée. Ce lot ne peut plus être vendu : remboursez puis annulez la commande pour remettre ses pièces en cave, puis sortez le lot en perte.')
  })
})
