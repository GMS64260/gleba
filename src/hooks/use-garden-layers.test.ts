// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const contexte = vi.hoisted(() => ({ tenantId: "ferme-a" as string | null }))
vi.mock("@/hooks/use-exploitation", () => ({
  useExploitation: () => ({ contexte: contexte.tenantId ? { tenantId: contexte.tenantId } : null }),
}))

import { gardenLayersKey, useGardenLayers } from "./use-garden-layers"

const cle = (ferme = "ferme-a") => gardenLayersKey(ferme)
const memoire = (ferme?: string) => JSON.parse(localStorage.getItem(cle(ferme)) ?? "{}")
const ouvrir = (demande = false) => renderHook(() => useGardenLayers(demande))
type Page = ReturnType<typeof ouvrir>
const arrosage = ({ result }: Page) => {
  const { allume, choisi, clique } = result.current[2]
  return { allume, choisi, clique }
}
const choisir = (page: Page, allume: boolean) => act(() => page.result.current[2].choisir(allume))
const basculerGrille = (page: Page) => act(() => page.result.current[1](l => ({ ...l, grille: !l.grille })))

beforeEach(() => { localStorage.clear(); contexte.tenantId = "ferme-a" })
afterEach(cleanup)

describe("réglage « Arrosage » des plans", () => {
  it("est allumé d'office, sans se faire passer pour un choix, même quand un autre calque change", () => {
    const page = ouvrir()
    expect(arrosage(page)).toEqual({ allume: true, choisi: false, clique: false })
    basculerGrille(page)
    expect(memoire()).toMatchObject({ grille: false })
    expect(memoire()).not.toHaveProperty("arrosage")
    page.unmount()
    expect(arrosage(ouvrir())).toEqual({ allume: true, choisi: false, clique: false })
  })

  it("attend de connaître l'exploitation : une préférence éteinte ne s'allume pas un instant", () => {
    localStorage.setItem(cle(), JSON.stringify({ arrosage: false }))
    contexte.tenantId = null
    const page = ouvrir()
    expect(arrosage(page).allume).toBe(false)
    contexte.tenantId = "ferme-a"
    page.rerender()
    expect(arrosage(page)).toEqual({ allume: false, choisi: true, clique: false })
  })

  it("reste éteint d'une visite à l'autre une fois éteint, dans cette exploitation seulement", () => {
    const page = ouvrir()
    choisir(page, false)
    basculerGrille(page)
    expect(memoire().arrosage).toBe(false)
    page.unmount()
    expect(arrosage(ouvrir())).toEqual({ allume: false, choisi: true, clique: false })
    cleanup()
    contexte.tenantId = "ferme-b"
    expect(arrosage(ouvrir()).allume).toBe(true)
  })

  it("s'allume pour la visite d'un lien « arrosage=1 », sans effacer la préférence éteinte", () => {
    localStorage.setItem(cle(), JSON.stringify({ arrosage: false }))
    const page = ouvrir(true)
    expect(arrosage(page)).toEqual({ allume: true, choisi: true, clique: false })
    basculerGrille(page)
    expect(arrosage(page).allume).toBe(true)
    expect(memoire()).toMatchObject({ arrosage: false, grille: false })
    // Un autre onglet change un autre calque : ce lien reste allumé.
    localStorage.setItem(cle(), JSON.stringify({ ...memoire(), fond: false }))
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: cle() })) })
    expect(page.result.current[0]).toMatchObject({ fond: false, arrosage: true })
    choisir(page, false)
    expect(arrosage(page).allume).toBe(false)
  })

  it("distingue un clic d'un réglage retrouvé, et suit l'autre onglet", () => {
    const page = ouvrir()
    choisir(page, true)
    expect(arrosage(page)).toEqual({ allume: true, choisi: true, clique: true })
    page.unmount()
    const suivante = ouvrir()
    expect(arrosage(suivante)).toEqual({ allume: true, choisi: true, clique: false })
    localStorage.setItem(cle(), JSON.stringify({ ...memoire(), arrosage: false }))
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: cle() })) })
    expect(arrosage(suivante).allume).toBe(false)
  })
})
