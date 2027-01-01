// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { annulerArrosage, noterArrosage } from '../noter-arrosage'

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
})
