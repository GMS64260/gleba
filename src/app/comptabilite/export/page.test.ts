// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ExportPage from './page'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

beforeEach(() => {
  toast.mockReset()
  vi.spyOn(window, 'open').mockReturnValue(null)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { regimeTva: 'reel-normal' } })))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-04T11:00:00Z'))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function ouvrir() {
  render(createElement(ExportPage))
  const bouton = screen.getByRole('button', { name: 'Télécharger le FEC' }) as HTMLButtonElement
  await waitFor(() => expect(bouton.disabled).toBe(false))
  const select = screen.getByLabelText('Exercice') as HTMLSelectElement
  fireEvent.change(select, { target: { value: '2025' } })
  return { bouton, select }
}

describe('export comptable depuis le navigateur', () => {
  it('un rejet du serveur reste lisible sur la page, sans fenêtre vide ni faux fichier', async () => {
    const { bouton } = await ouvrir()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'SIREN invalide', details: 'Vérifiez les 9 chiffres.' }, { status: 422 }))
    fireEvent.click(bouton)
    expect((await screen.findByRole('alert')).textContent).toContain('Vérifiez les 9 chiffres.')
    expect(window.open).not.toHaveBeenCalled()
    expect(bouton.disabled).toBe(false)
  })

  // Contre-revue du 2026-12-31 : l'alerte disait seulement « Non authentifié ».
  it('session expirée : la page dit de se reconnecter', async () => {
    const { bouton } = await ouvrir()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'Non authentifié' }, { status: 401 }))
    fireEvent.click(bouton)
    expect((await screen.findByRole('alert')).textContent).toMatch(/session a expiré.*Reconnectez-vous/)
    expect(bouton.disabled).toBe(false)
  })

  it('refuse une page de connexion, un autre exercice et un fichier vide', async () => {
    const { bouton } = await ouvrir()
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    for (const reponse of [
      new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
      new Response('', { headers: { 'Content-Type': 'text/plain', 'Content-Disposition': 'attachment; filename="000000000FEC20251231.txt"' } }),
      new Response('JournalCode', { headers: { 'Content-Type': 'text/plain', 'Content-Disposition': 'attachment; filename="000000000FEC20241231.txt"' } }),
    ]) {
      vi.mocked(fetch).mockResolvedValueOnce(reponse)
      fireEvent.click(bouton)
      expect((await screen.findByRole('alert')).textContent).toContain('FEC')
      expect(clic).not.toHaveBeenCalled()
      expect(window.open).not.toHaveBeenCalled()
    }
  })

  it('ne mélange pas les exercices et permet un nouvel essai après coupure', async () => {
    const { bouton, select } = await ouvrir()
    let interrompre!: () => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise((_, rejeter) => {
      interrompre = () => rejeter(new TypeError('réseau'))
    }))
    fireEvent.click(bouton)
    expect(bouton.disabled).toBe(true)
    expect(select.disabled).toBe(true)
    fireEvent.click(bouton)
    interrompre()
    await screen.findByRole('alert')
    expect(bouton.disabled).toBe(false)
    expect(select.disabled).toBe(false)
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/comptabilite/export/fec?exercice=2025')).toHaveLength(1)
  })
})
