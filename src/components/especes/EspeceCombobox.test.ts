// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EspeceCombobox } from './EspeceCombobox'

const scrollInitial = HTMLElement.prototype.scrollIntoView
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  HTMLElement.prototype.scrollIntoView = scrollInitial
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

it('permet de choisir au clavier le radis personnel homonyme du radis du catalogue', async () => {
  const onChange = vi.fn()
  const champ = (value: string | null) => createElement(EspeceCombobox, {
    options: [
      { id: 'Radis', origine: null },
      { id: 'espece-locale', nom: 'Radis', origine: 'perso' },
      { id: 'Carotte', origine: null },
    ],
    value, onChange,
  })
  const { rerender } = render(champ(null))
  fireEvent.click(screen.getByRole('combobox'))
  const recherche = await screen.findByPlaceholderText('Rechercher une espèce…')
  fireEvent.change(recherche, { target: { value: 'Radis' } })
  await waitFor(() => expect(screen.queryByRole('option', { name: 'Carotte' })).toBeNull())
  await waitFor(() => expect(screen.getAllByRole('option', { selected: true })).toHaveLength(1))
  expect(screen.getByRole('option', { name: 'Radis', selected: true })).toBeTruthy()
  fireEvent.keyDown(recherche, { key: 'ArrowDown' })
  await screen.findByRole('option', { name: 'Radis Perso', selected: true })
  fireEvent.keyDown(recherche, { key: 'Enter' })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('espece-locale')
  rerender(champ('espece-locale'))
  const bouton = screen.getByRole('combobox', { name: /Radis Perso/ })
  fireEvent.click(bouton)
  const recents = await screen.findByRole('group', { name: 'Récemment utilisés' })
  expect(within(recents).getByRole('option', { name: 'Radis Perso' })).toBeTruthy()
  expect(screen.getAllByRole('option', { name: 'Radis Perso' })).toHaveLength(2)
  await waitFor(() => expect(screen.getAllByRole('option', { selected: true })).toHaveLength(1))
})
