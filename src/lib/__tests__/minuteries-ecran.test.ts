// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { toast } from '@/hooks/use-toast'
import { arreterMinuteries } from './minuteries-ecran'

it("la minuterie d'un toast démonté ne survit pas au fichier", async () => {
  const lectures = vi.spyOn(document, 'activeElement', 'get')
  const monter = () => {
    const { unmount } = render(createElement(Toaster))
    act(() => { toast({ title: 'Enregistré', duration: 60 } as Parameters<typeof toast>[0]) })
    expect(screen.getAllByText('Enregistré').length).toBeGreaterThan(0)
    unmount()
    lectures.mockClear()
  }
  const attendre = () => new Promise((suite) => setTimeout(suite, 150))

  // Le défaut de Radix : sa fermeture lit `document` après le démontage.
  monter()
  await attendre()
  expect(lectures).toHaveBeenCalled()

  monter()
  arreterMinuteries()
  await attendre()
  expect(lectures).not.toHaveBeenCalled()
  cleanup()
})
