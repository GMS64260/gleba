// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { annulerArrosage, noterArrosage, surPlanche } from '../noter-arrosage'

const m = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog: m.confirmDialog }))

/**
 * Fiches du 2026-12-31 : le trajet de l'écran. La version de l'intervention
 * créée revient avec l'annulation ; la portée ne part qu'avec des litres ;
 * un arrosage corrigé depuis fait relire les listes.
 */
describe('noter puis annuler un arrosage depuis un écran', () => {
  const appels: Array<{ method?: string; corps: Record<string, unknown>; porteeArrosage?: string }> = []
  let repondre: () => Response
  const signaux: string[] = []
  const ecouter = (e: Event) => signaux.push((e as CustomEvent<{ source: string }>).detail.source)

  beforeEach(() => {
    appels.length = 0
    signaux.length = 0
    repondre = () => Response.json({ success: true, interventionId: 501, version: 0 })
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit & { porteeArrosage?: string }) => {
      appels.push({ method: init.method, corps: JSON.parse(String(init.body)), porteeArrosage: init.porteeArrosage })
      return repondre()
    }))
    window.addEventListener('gleba:irrigation-updated', ecouter)
  })
  afterEach(() => { window.removeEventListener('gleba:irrigation-updated', ecouter); vi.unstubAllGlobals() })

  it('avec des litres : un POST sous la portée de la planche, et l’annulation renvoie la version créée', async () => {
    const note = await noterArrosage([7, 8], 'Sous abri', 12.5, 'taches', 'portee-planche-c2')
    expect(appels[0]).toEqual({ method: 'POST', corps: { cultureIds: [7, 8], marquerArrosage: true, notes: 'Sous abri', litres: 12.5 }, porteeArrosage: 'portee-planche-c2' })
    expect(note).toEqual({ ok: true, annulation: { interventionId: 501, versionLue: 0 } })
    if (!note.ok) return
    repondre = () => Response.json({ success: true })
    expect(await annulerArrosage(note.annulation)).toEqual({ ok: true })
    expect(appels[1]).toEqual({ method: 'PATCH', corps: { annulerArrosage: true, interventionId: 501, versionLue: 0 }, porteeArrosage: undefined })
  })

  it('sans litres : un PATCH, sans portée (rien n’est créé, rien à reprendre)', async () => {
    repondre = () => Response.json({ success: true, dateEffective: '2026-12-31T10:00:00.000Z', derniereIrrigationAvant: { 7: null } })
    await noterArrosage([7], null, null, 'irriguer', 'portee-planche-c2')
    expect(appels[0]).toMatchObject({ method: 'PATCH', porteeArrosage: undefined })
  })

  it('corrigé ailleurs depuis : l’annulation dit le refus, et les listes affichées se relisent', async () => {
    repondre = () => Response.json({ error: 'Cet arrosage a été corrigé depuis (15 L notés) : il n’est pas annulé.', code: 'ARROSAGE_CORRIGE' }, { status: 409 })
    expect(await annulerArrosage({ interventionId: 501, versionLue: 0 })).toEqual({ ok: false, erreur: 'Cet arrosage a été corrigé depuis (15 L notés) : il n’est pas annulé.' })
    expect(signaux).toEqual(['arrosage-corrige'])
  })

  it('réponse arrivée sans son corps : la consigne de renvoyer les mêmes valeurs se lit telle quelle', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Confirmation de l’arrosage incomplète. Réessayez avec les mêmes valeurs.') }))
    expect(await noterArrosage([7], null, 50, 'irriguer', 'portee-planche-c2')).toEqual({ ok: false, erreur: 'Confirmation de l’arrosage incomplète. Réessayez avec les mêmes valeurs.' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await noterArrosage([7], null, 50, 'irriguer')).toEqual({ ok: false, erreur: "Impossible de noter l'arrosage : pas de connexion au serveur." })
  })

  /** Fiche du 2027-01-01 : 35 L notés « sur la serre du levant » s'inscrivaient au couchant, où le bureau avait déplacé la culture. */
  describe('culture déplacée depuis l’affichage', () => {
    const deplacee = () => Response.json({
      error: '« Radis » n’est plus sur levant mais sur couchant : la culture a été déplacée depuis l’affichage. L’arrosage n’a pas été noté.', code: 'CULTURE_DEPLACEE',
      deplacees: [{ id: 7, nom: 'Radis', de: 'levant', vers: 'couchant' }], planchesActuelles: { 7: 'c-couchant' },
    }, { status: 409 })
    beforeEach(() => { m.confirmDialog.mockReset(); repondre = () => (appels.length === 1 ? deplacee() : Response.json({ success: true, interventionId: 502, version: 0 })) })

    it('la planche du moment est demandée ; confirmée, elle part avec les mêmes litres et se nomme au retour', async () => {
      m.confirmDialog.mockResolvedValue(true)
      const note = await noterArrosage([7], null, 35, 'irriguer', 'portee', surPlanche([7], 'c-levant'))
      const [question, options] = m.confirmDialog.mock.calls[0]
      expect(question).toContain('L’arrosage de 35 L a-t-il bien été fait sur couchant ?')
      expect(question).toContain('Si l’eau est allée sur levant, ne notez rien ici')
      expect(options).toMatchObject({ title: 'Culture déplacée', confirmLabel: 'Noter sur couchant', cancelLabel: 'Ne rien noter' })
      expect(appels.map((a) => [a.corps.litres, a.corps.planchesVues])).toEqual([[35, { 7: 'c-levant' }], [35, { 7: 'c-couchant' }]])
      expect(note).toEqual({ ok: true, plancheNom: 'couchant', annulation: { interventionId: 502, versionLue: 0 } })
    })

    it('refusée, rien ne part de plus et les listes se relisent', async () => {
      m.confirmDialog.mockResolvedValue(false)
      expect(await noterArrosage([7], null, 35, 'irriguer', 'portee', surPlanche([7], 'c-levant'))).toEqual({ ok: false, perimee: true, erreur: 'Rien n’est noté. Si l’eau est allée sur levant, notez les 35 L dans Interventions, sur cette planche.' })
      expect([appels.length, signaux]).toEqual([1, ['culture-deplacee']])
    })

    it.each([
      ['retirée de toute planche', [{ id: 7, nom: 'Radis', de: 'levant', vers: null }], 'a-t-il bien été fait pour cette culture ?', 'Noter quand même'],
      ['deux cultures parties chacune de son côté', [{ id: 7, nom: 'Radis', de: 'levant', vers: 'couchant' }, { id: 8, nom: 'Navet', de: 'midi', vers: null }], 'a-t-il bien été fait là où ces cultures sont maintenant ?', 'Noter quand même'],
      ['posée depuis', [{ id: 7, nom: 'Radis', de: null, vers: 'levant' }], 'a-t-il bien été fait sur levant ?', 'Noter sur levant'],
    ])('%s : la question garde un sens', async (_cas, deplacees, question, confirmLabel) => {
      repondre = () => Response.json({ error: 'La culture a été déplacée.', code: 'CULTURE_DEPLACEE', deplacees, planchesActuelles: {} }, { status: 409 })
      m.confirmDialog.mockResolvedValue(false)
      const retour = await noterArrosage(deplacees.map((c) => c.id), null, null, 'irriguer')
      expect(m.confirmDialog.mock.calls[0][0]).toContain(question)
      expect(m.confirmDialog.mock.calls[0][1]).toMatchObject({ confirmLabel })
      expect(retour).toMatchObject({ ok: false, perimee: true, erreur: expect.stringMatching(deplacees.length === 1 && deplacees[0].de ? /^Rien n’est noté\. Si l’eau est allée sur levant, notez cet arrosage dans Interventions/ : /^Rien n’est noté\.$/) })
    })
  })
})
