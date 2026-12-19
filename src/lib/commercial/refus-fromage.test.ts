import { describe, expect, it } from 'vitest'
import { controlerSortieFromages, corpsRefusFromage, ErreurFromageDlcDepassee, ErreurLaitEcarteAConfirmer } from './refus-fromage'
import { erreurCommerciale } from './http'
import { ErreurCommerciale } from './regles'

// Revue du 2026-12-19 : DLC dépassée refusée sur tous les canaux ; lait
// écarté confirmé (#decision « confirmation partout »).
const perime = { lotFromageId: 'lot-a', nom: 'Tomme · L-2026-W50-01', dlcDepassee: '2026-12-18', laitEcarte: null }
const ecarte = { lotFromageId: 'lot-b', nom: 'Crottin · L-2026-W50-02', dlcDepassee: null, laitEcarte: { collectes: 2, litres: 12.5 } }
const sain = { lotFromageId: 'lot-c', nom: 'Bleu · L-2026-W50-03', dlcDepassee: null, laitEcarte: null }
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
    const autre = { ...ecarte, lotFromageId: 'lot-d', nom: 'Tomme · L-2026-W50-04', laitEcarte: { collectes: 1, litres: 10 } }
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

describe('textes du refus et de la question', () => {
  it('élide devant une voyelle et accepte un conseil propre au canal', () => {
    const e = capter(() => controlerSortieFromages([ecarte], { refus: 'Préparation refusée', verbe: 'emporter au marché', confirmerLaitEcarte: false })) as Error
    expect(e.message).toContain("Vérifiez ce lot avant de l'emporter au marché.")
    const dlc = capter(() => controlerSortieFromages([perime], { refus: 'Livraison refusée', verbe: 'livrer', confirmerLaitEcarte: true, suite: 'remboursez puis annulez la commande pour remettre ses pièces en cave, puis sortez le lot en perte.' })) as Error
    expect(dlc.message).toBe('Livraison refusée : la date limite de consommation du lot Tomme · L-2026-W50-01 (18/12/2026) est dépassée. Ce lot ne peut plus être vendu : remboursez puis annulez la commande pour remettre ses pièces en cave, puis sortez le lot en perte.')
  })
})
