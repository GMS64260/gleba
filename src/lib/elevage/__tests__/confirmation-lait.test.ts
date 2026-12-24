import { beforeEach, describe, expect, it, vi } from 'vitest'

const confirmDialog = vi.hoisted(() => vi.fn())
vi.mock('@/lib/global-dialog', () => ({ confirmDialog }))

import { envoyerAvecConfirmationLait } from '../confirmation-lait'

const reponse = (status: number, corps: object) => new Response(JSON.stringify(corps), { status })
const refusLait = () => reponse(422, { code: 'LAIT_INDISPONIBLE', error: 'Plus de lait sorti que collecté.' })
const refusEcarte = () => reponse(422, { code: 'FROMAGE_LAIT_ECARTE', error: 'Lait écarté dans ce lot.' })

beforeEach(() => {
  vi.clearAllMocks()
  confirmDialog.mockResolvedValue(true)
})

describe('envoyerAvecConfirmationLait', () => {
  it('sans refus, envoie une seule fois et ne pose aucune question', async () => {
    const envoyer = vi.fn(async () => reponse(201, { data: { id: 1 } }))
    const envoi = await envoyerAvecConfirmationLait(envoyer)
    expect(envoi?.res.status).toBe(201)
    expect(envoyer).toHaveBeenCalledTimes(1)
    expect(confirmDialog).not.toHaveBeenCalled()
  })

  it('lait indisponible : une question, puis le même envoi confirmé', async () => {
    const envoyer = vi.fn(async (confirmer: boolean) => (confirmer ? reponse(201, {}) : refusLait()))
    const envoi = await envoyerAvecConfirmationLait(envoyer)
    expect(envoi?.res.status).toBe(201)
    expect(envoyer.mock.calls.map((a) => a[0])).toEqual([false, true])
    expect(confirmDialog).toHaveBeenCalledTimes(1)
  })

  // Revue du 2026-12-19 : vente d'un fromage dont le lot contient du lait écarté.
  it('fromage au lait écarté : la confirmation part dans le second envoi', async () => {
    const envoyer = vi.fn(async (_confirmer: boolean, confirmations: { laitEcarte: boolean }) =>
      confirmations.laitEcarte ? reponse(201, {}) : refusEcarte())
    const envoi = await envoyerAvecConfirmationLait(envoyer)
    expect(envoi?.res.status).toBe(201)
    expect(envoyer).toHaveBeenCalledTimes(2)
    expect(envoyer.mock.calls[1][1]).toEqual({ laitEcarte: true, piecesEntieres: false })
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ title: 'Fromage fabriqué avec du lait écarté' })
  })

  // Revue du 2026-12-24 : récolte périmée entre la commande et la remise.
  it('récolte périmée : la question nomme le fait déclaré, puis la confirmation part', async () => {
    const envoyer = vi.fn(async (_confirmer: boolean, confirmations: { recoltePerimee?: boolean }) =>
      confirmations.recoltePerimee ? reponse(200, {}) : reponse(422, { code: 'RECOLTE_PERIMEE', error: 'Livraison refusée : date de péremption dépassée.' }))
    const envoi = await envoyerAvecConfirmationLait(envoyer, { libelleConfirmerRecoltePerimee: 'Servi à temps ou lot remplacé' })
    expect(envoi?.res.status).toBe(200)
    expect(envoyer).toHaveBeenCalledTimes(2)
    expect(confirmDialog.mock.calls).toEqual([[expect.stringContaining('péremption'), expect.objectContaining({ title: 'Récolte périmée', confirmLabel: 'Servi à temps ou lot remplacé' })]])
    confirmDialog.mockResolvedValue(false)
    expect(await envoyerAvecConfirmationLait(envoyer)).toBeNull()
  })

  // Livraison d'une commande : lait écarté, puis lot sorti en partie au poids.
  it('pose une question par refus, et garde les confirmations déjà données', async () => {
    const refusPieces = () => reponse(422, { code: 'FROMAGE_PIECES_ENTIERES', error: 'Vérifiez en cave que vous avez bien ces pièces.' })
    const envois: Array<{ laitEcarte: boolean; piecesEntieres: boolean }> = []
    const envoyer = vi.fn(async (_confirmer: boolean, confirmations: { laitEcarte: boolean; piecesEntieres: boolean }) => {
      envois.push({ ...confirmations })
      return !confirmations.laitEcarte ? refusEcarte() : !confirmations.piecesEntieres ? refusPieces() : reponse(200, {})
    })
    const envoi = await envoyerAvecConfirmationLait(envoyer, { libelleConfirmerLaitEcarte: 'Livrer quand même' })
    expect(envoi?.res.status).toBe(200)
    expect(envois).toEqual([
      { laitEcarte: false, piecesEntieres: false },
      { laitEcarte: true, piecesEntieres: false },
      { laitEcarte: true, piecesEntieres: true },
    ])
    expect(confirmDialog.mock.calls.map((a) => (a[1] as { title: string }).title)).toEqual(['Fromage fabriqué avec du lait écarté', 'Pièces entières à vérifier'])
  })

  it('renoncer rend null sans second envoi', async () => {
    confirmDialog.mockResolvedValue(false)
    const envoyer = vi.fn(async () => refusEcarte())
    expect(await envoyerAvecConfirmationLait(envoyer)).toBeNull()
    expect(envoyer).toHaveBeenCalledTimes(1)
  })

  it('un refus répété après confirmation ne boucle pas : la réponse est rendue telle quelle', async () => {
    const envoyer = vi.fn(async () => refusEcarte())
    const envoi = await envoyerAvecConfirmationLait(envoyer)
    expect(envoi?.res.status).toBe(422)
    expect(envoyer).toHaveBeenCalledTimes(2)
    expect(confirmDialog).toHaveBeenCalledTimes(1)
  })
})

// Revue du 2026-12-19 : livraison d'un bon, d'une commande ou facture d'un
// fromage au lait écarté ; une DLC dépassée est refusée sans question.
describe('envoyerAvecConfirmationLait, libellé et refus définitif', () => {
  it('nomme le geste confirmé', async () => {
    const envoyer = vi.fn(async (_c: boolean, confirmations: { laitEcarte: boolean }) => (confirmations.laitEcarte ? reponse(200, {}) : refusEcarte()))
    const envoi = await envoyerAvecConfirmationLait(envoyer, { libelleConfirmerLaitEcarte: 'Livrer quand même' })
    expect(envoi?.res.status).toBe(200)
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ confirmLabel: 'Livrer quand même' })
    expect(envoyer.mock.calls[1][1]).toEqual({ laitEcarte: true, piecesEntieres: false })
  })

  it('une DLC dépassée (409) ne pose aucune question et n’est envoyée qu’une fois', async () => {
    const envoyer = vi.fn(async () => reponse(409, { code: 'FROMAGE_DLC_DEPASSEE', error: 'Livraison refusée : la date limite de consommation est dépassée.' }))
    const envoi = await envoyerAvecConfirmationLait(envoyer, { libelleConfirmerLaitEcarte: 'Livrer quand même' })
    expect(envoi?.res.status).toBe(409)
    expect(envoi?.json.code).toBe('FROMAGE_DLC_DEPASSEE')
    expect(envoyer).toHaveBeenCalledTimes(1)
    expect(confirmDialog).not.toHaveBeenCalled()
  })
})
