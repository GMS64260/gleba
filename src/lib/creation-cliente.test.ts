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
