import { describe, expect, it } from "vitest"
import { injectionsHorsSoinsListes } from "../soins-a-faire"

const injection = (soinId: number, extra: Record<string, unknown> = {}) => ({ soinId, nombreInjections: 1, ...extra })

describe("injectionsHorsSoinsListes", () => {
  it("garde toutes les injections d'un vrai protocole", () => {
    expect(injectionsHorsSoinsListes([injection(1, { nombreInjections: 3 })], [1])).toHaveLength(1)
  })

  it("écarte l'injection unique d'un soin déjà listé", () => {
    expect(injectionsHorsSoinsListes([injection(1)], [1])).toEqual([])
  })

  it("écarte l'injection unique d'un soin à faire reporté hors de la période : son rappel le représente (D118, D298)", () => {
    const reportee = injection(7, { soinFait: false, soinDatePrevue: new Date("2026-12-07T00:00:00Z") })
    expect(injectionsHorsSoinsListes([reportee], [])).toEqual([])
  })

  it("garde l'injection unique d'un soin sans rappel ou déjà fait, faute d'autre ligne", () => {
    const sansRappel = injection(8, { soinFait: false, soinDatePrevue: null })
    const fait = injection(9, { soinFait: true, soinDatePrevue: new Date("2026-12-07T00:00:00Z") })
    const ancienneRequete = injection(10)
    expect(injectionsHorsSoinsListes([sansRappel, fait, ancienneRequete], [])).toHaveLength(3)
  })
})
