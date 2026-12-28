// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { installerRefusDesJoursIncomplets, saisieInvalide } from './saisies-invalides'

const envoyee = vi.fn((e: Event) => e.preventDefault())
const poser = (html: string) => {
  document.body.innerHTML = html
  document.querySelector('form')?.addEventListener('submit', envoyee)
}
const envoyer = () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
const champ = (id: string) => document.getElementById(id) as HTMLInputElement

beforeAll(() => { HTMLInputElement.prototype.reportValidity = vi.fn(() => false); installerRefusDesJoursIncomplets() })
beforeEach(() => { envoyee.mockClear() })
afterEach(() => { document.body.innerHTML = '' })

describe('un jour vidé n’est pas « aujourd’hui » (fiche du 2026-12-27)', () => {
  it('arrête un formulaire noValidate, et rend la main au champ', () => {
    poser('<form novalidate><input id="note"><input id="jour" type="date" required value=""></form>')
    envoyer()
    expect(envoyee).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(champ('jour'))
    champ('jour').value = '2026-12-01'
    envoyer()
    expect(envoyee).toHaveBeenCalledTimes(1)
  })

  it('un jour facultatif reste facultatif, un jour à moitié écrit est refusé', () => {
    poser('<form novalidate><input id="jour" type="date" value=""></form>')
    envoyer()
    expect(envoyee).toHaveBeenCalledTimes(1)
    Object.defineProperty(champ('jour'), 'validity', { value: { badInput: true, valid: false } })
    envoyer()
    expect(envoyee).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(champ('jour'))
  })

  it('un champ désactivé ne retient personne', () => {
    poser('<form novalidate><input type="date" required disabled value=""></form>')
    envoyer()
    expect(envoyee).toHaveBeenCalledTimes(1)
  })

  it('le bandeau des cookies, affiché en bas de page, ne cache pas le champ fautif', () => {
    poser('<input id="kilos" aria-invalid="true"><div role="dialog" data-bandeau><button>Accepter</button></div>')
    expect(saisieInvalide()).toBe(true)
    expect(document.activeElement).toBe(champ('kilos'))
    // Une vraie fenêtre ouverte, elle, limite le contrôle à ce qu'elle contient.
    poser('<input id="kilos" aria-invalid="true"><div role="dialog"><input id="prix"></div><div role="dialog" data-bandeau></div>')
    expect(saisieInvalide()).toBe(false)
  })

  it('hors formulaire, le geste d’enregistrement voit le même défaut', () => {
    document.body.innerHTML = '<div role="dialog"><input id="jour" type="date" required value=""></div>'
    expect(saisieInvalide()).toBe(true)
    champ('jour').value = '2026-12-01'
    expect(saisieInvalide()).toBe(false)
  })
})
