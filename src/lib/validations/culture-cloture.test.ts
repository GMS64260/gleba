import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cultureUpdateFormSchemaPour, MESSAGE_CLOTURE_FUTURE } from "./culture"

describe("jour de clôture dans le formulaire d'une culture", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00.000Z") }) })
  afterEach(() => { vi.useRealTimers() })
  const lire = (saisie: object) => cultureUpdateFormSchemaPour(null).safeParse(saisie)

  it("refuse un jour futur pour une culture terminée, avec son message sous le champ", () => {
    const refus = lire({ terminee: "x", termineeLe: "2027-03-01" })
    expect(refus.success).toBe(false)
    expect(refus.error?.issues.map((i) => [i.path.join("."), i.message])).toEqual([["termineeLe", MESSAGE_CLOTURE_FUTURE]])
    expect(lire({ terminee: "x", termineeLe: "2026-12-31" }).success).toBe(true)
    expect(lire({ terminee: "x", termineeLe: null }).success).toBe(true)
  })

  it("ne bloque pas l'enregistrement pour une date restée dans le champ masqué d'une culture non terminée", () => {
    // Le champ ne s'affiche que pour « Terminée » : son refus serait invisible.
    expect(lire({ terminee: null, termineeLe: "2031-01-01" }).success).toBe(true)
    expect(lire({ terminee: "v", termineeLe: "2031-01-01" }).success).toBe(true)
  })
})
