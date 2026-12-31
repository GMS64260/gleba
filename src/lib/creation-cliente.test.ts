// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { avecCleDeCreation, ENTETE_CLE_CREATION } from './creation-cliente'

afterEach(() => window.localStorage.clear())

/**
 * Contre-revue du 2026-12-31 : pendant un envoi lent, quitter la saisie puis la
 * rouvrir et repeser la même cagette tirait une clé neuve, donc un second lot.
 */
describe('clé d’une pesée encore sans réponse', () => {
  const cree = () => Response.json({ id: 7, unite: 'kg' }, { status: 201 })
  const banc = () => {
    const cles: string[] = []
    let terminer!: (reponse: Response) => void
    const premier = new Promise<Response>((resolve) => { terminer = resolve })
    const brut = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return cles.length === 1 ? premier : cree()
    })
    return { cles, terminer, envoyer: avecCleDeCreation(brut as typeof fetch) }
  }
  const pesee = (quantite: number) => ({ method: 'POST', body: JSON.stringify({ cultureId: 5, quantite }), porteePesee: 'portee-fictive' }) as RequestInit

  it('la même pesée renvoyée pendant l’envoi garde sa clé : le serveur n’en crée qu’une', async () => {
    const { cles, terminer, envoyer } = banc()
    const lente = envoyer('/api/recoltes', pesee(2.5))
    const reprise = envoyer('/api/recoltes', pesee(2.5))
    await vi.waitFor(() => expect(cles).toHaveLength(2))
    expect(cles[1]).toBe(cles[0])
    terminer(cree())
    expect((await lente).status).toBe(201)
    expect((await reprise).status).toBe(201)
  })

  it('une autre pesée pendant cet envoi reste une autre saisie', async () => {
    const { cles, terminer, envoyer } = banc()
    const lente = envoyer('/api/recoltes', pesee(2.5))
    const autre = envoyer('/api/recoltes', pesee(4))
    await vi.waitFor(() => expect(cles).toHaveLength(2))
    expect(cles[1]).not.toBe(cles[0])
    terminer(cree())
    await Promise.all([lente, autre])
  })
})

/**
 * Fiche du 2026-12-31 (irrigation) : 50 L notés, réponse perdue, page rechargée,
 * mêmes 50 L ressaisis. Sans clé retrouvée, le registre comptait 100 L.
 */
describe('clé d’un arrosage resté sans réponse, après rechargement', () => {
  const arrosage = (litres: number) => ({ method: 'POST', body: JSON.stringify({ cultureIds: [8], marquerArrosage: true, litres, notes: 'Sous abri' }), porteeArrosage: 'portee-arrosage-fictive' }) as RequestInit
  const note = () => Response.json({ success: true, interventionId: 41, version: 0 })

  it('la page rechargée reprend la clé du premier envoi, et ne la laisse pas partir sur le réseau', async () => {
    const cles: string[] = []
    const inits: RequestInit[] = []
    const reseau = (repondre: () => Promise<Response>) => vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      inits.push(init!)
      return repondre()
    })
    // Premier envoi : le serveur enregistre, la réponse se perd.
    const avant = avecCleDeCreation(reseau(async () => { throw new TypeError('Failed to fetch') }) as typeof fetch)
    await expect(avant('/api/cultures/irriguer', arrosage(50))).rejects.toThrow()
    // Rechargement : une nouvelle page, le même navigateur.
    const apres = avecCleDeCreation(reseau(async () => note()) as typeof fetch)
    expect((await apres('/api/cultures/irriguer', arrosage(50))).status).toBe(200)
    expect(cles).toHaveLength(2)
    expect(cles[1]).toBe(cles[0])
    expect(inits[0]).not.toHaveProperty('porteeArrosage')
    // Réponse reçue : l'arrosage suivant est une autre saisie.
    await apres('/api/cultures/irriguer', arrosage(50))
    expect(cles[2]).not.toBe(cles[0])
  })

  it('une réponse sans l’intervention créée ne vaut pas confirmation', async () => {
    const envoyer = avecCleDeCreation(vi.fn(async () => Response.json({ success: true })) as unknown as typeof fetch)
    await expect(envoyer('/api/cultures/irriguer', arrosage(50))).rejects.toThrow(/arrosage incomplète/)
  })

  it('sans portée (autre écran), rien ne reste dans le navigateur', async () => {
    const envoyer = avecCleDeCreation(vi.fn(async () => note()) as unknown as typeof fetch)
    await envoyer('/api/cultures/irriguer', { method: 'POST', body: '{}' })
    expect(window.localStorage.length).toBe(0)
  })
})

