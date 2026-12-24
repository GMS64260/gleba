// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useFondPlan } from "./use-fond-plan"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("distingue l'absence de fond d'une lecture en échec (FB-CFQ9I9)", async () => {
  let reponse = () => new Response(null, { status: 503 })
  vi.stubGlobal("fetch", vi.fn(async () => reponse()))
  const { result } = renderHook(() => useFondPlan(null))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.fond).toBeNull()
  expect(result.current.erreur).toBe(true)

  reponse = () => Response.json({ exists: false })
  await act(async () => { await result.current.recharger() })
  expect(result.current.fond).toBeNull()
  expect(result.current.erreur).toBe(false)
})
