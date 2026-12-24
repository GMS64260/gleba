import { describe, expect, it } from "vitest"

import { distanceSemainesAvant, distanceSemainesDecalee } from "./distance-semaines"

describe("distanceSemainesAvant", () => {
  it("compte vers l'avant dans l'année", () => {
    expect(distanceSemainesAvant(10, 10, 52)).toBe(0)
    expect(distanceSemainesAvant(10, 13, 52)).toBe(3)
  })

  it("passe la fin d'une année à 52 semaines", () => {
    expect(distanceSemainesAvant(51, 2, 52)).toBe(3)
    expect(distanceSemainesAvant(52, 1, 52)).toBe(1)
  })

  it("compte la semaine 53 d'une année longue", () => {
    // Semaine 53 de 2026 (28/12/2026 → 03/01/2027) : la S1 est la SUIVANTE.
    expect(distanceSemainesAvant(53, 1, 53)).toBe(1)
    expect(distanceSemainesAvant(53, 3, 53)).toBe(3)
    // S51 de 2026 : S52, S53, puis S1 — trois semaines, pas deux.
    expect(distanceSemainesAvant(51, 1, 53)).toBe(3)
  })

  it("une semaine passée de peu est loin devant, pas derrière", () => {
    expect(distanceSemainesAvant(10, 9, 52)).toBe(51)
  })
})

describe("distanceSemainesDecalee", () => {
  it("compte un semis décalé jusqu'en semaine 53 sans le replier sur S1", () => {
    // 11 décembre 2026 : semaine 50 d'une année de 53 semaines.
    expect(distanceSemainesDecalee(50, 50, 3, 53)).toBe(3)
    expect(distanceSemainesDecalee(50, 50, 4, 53)).toBe(4)
  })

  it("garde le compte d'une année de 52 semaines", () => {
    expect(distanceSemainesDecalee(50, 50, 3, 52)).toBe(3)
    expect(distanceSemainesDecalee(10, 12, 1, 52)).toBe(3)
    expect(distanceSemainesDecalee(10, 12, -2, 52)).toBe(0)
  })

  it("reconnaît en janvier le semis décalé depuis la fin de l'année précédente", () => {
    expect(distanceSemainesDecalee(2, 51, 3, 53)).toBe(0)
    expect(distanceSemainesDecalee(1, 51, 3, 52)).toBe(1)
  })

  it("replie un décalage vers l'arrière depuis le début d'année", () => {
    expect(distanceSemainesDecalee(51, 1, -1, 52)).toBe(1)
    expect(distanceSemainesDecalee(2, 1, -1, 52)).toBe(50)
  })
})
