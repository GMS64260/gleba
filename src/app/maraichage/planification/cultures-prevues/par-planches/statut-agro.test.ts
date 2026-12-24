import { describe, expect, it } from "vitest"

import { LIBELLE_STATUT_AGRO, statutsAgro, type CultureAStatuer } from "./statut-agro"

const culture = (extra: Partial<CultureAStatuer>): CultureAStatuer => ({
  plancheId: "A1",
  semaineSemis: 10,
  semainePlantation: null,
  semaineRecolte: 20,
  existante: true,
  ...extra,
})

describe("statut agronomique par planche", () => {
  it("deux cultures sans planche ne se chevauchent pas", () => {
    expect(statutsAgro([culture({ plancheId: "" }), culture({ plancheId: "" })])).toEqual(["ok", "ok"])
  })

  it("signale un chevauchement réel sur une même planche, pas entre deux planches", () => {
    expect(
      statutsAgro([
        culture({}),
        culture({ semaineSemis: 15, semaineRecolte: 30 }),
        culture({ plancheId: "B2", semaineSemis: 15, semaineRecolte: 30 }),
      ]),
    ).toEqual(["overlap", "overlap", "ok"])
  })

  // D364 — carotte en place des semaines 12 à 34 ; poireau semé en pépinière
  // semaine 25, planté semaine 37 : la planche est libre à la plantation.
  it("compte l'occupation à partir de la plantation, pas du semis en pépinière", () => {
    expect(
      statutsAgro([
        culture({ semaineSemis: 12, semaineRecolte: 34 }),
        culture({ semaineSemis: 25, semainePlantation: 37, semaineRecolte: 45 }),
      ]),
    ).toEqual(["ok", "ok"])
    // Plantée pendant que la carotte est encore là : chevauchement réel.
    expect(
      statutsAgro([
        culture({ semaineSemis: 12, semaineRecolte: 34 }),
        culture({ semaineSemis: 20, semainePlantation: 28, semaineRecolte: 45 }),
      ]),
    ).toEqual(["overlap", "overlap"])
  })

  // D363 — l'export CSV écrit le libellé de l'écran.
  it("nomme chaque statut comme la colonne de l'écran", () => {
    expect(LIBELLE_STATUT_AGRO).toEqual({ overlap: "Chevauchement", empty: "Dates vides", todo: "À créer", ok: "OK" })
  })

  it("tolère une passation de moins de deux semaines", () => {
    expect(statutsAgro([culture({}), culture({ semaineSemis: 19, semaineRecolte: 30 })])).toEqual(["ok", "ok"])
    expect(statutsAgro([culture({}), culture({ semaineSemis: 18, semaineRecolte: 30 })])).toEqual(["overlap", "overlap"])
  })

  it("distingue dates vides, à créer et cohérent", () => {
    const sansDate = { semaineSemis: null, semainePlantation: null, semaineRecolte: null }
    expect(
      statutsAgro([
        culture({ plancheId: "C1", ...sansDate }),
        culture({ plancheId: "C2", ...sansDate, existante: false }),
        culture({ plancheId: "C3", existante: false }),
        culture({ plancheId: "C4" }),
      ]),
    ).toEqual(["empty", "todo", "todo", "ok"])
  })

  it("une culture sans période exploitable n’entre dans aucun chevauchement", () => {
    expect(statutsAgro([culture({}), culture({ semaineRecolte: null })])).toEqual(["ok", "ok"])
  })

  // Haricot semé S16, récolté des semaines 28 à 35 ; laitue plantée S30.
  it("compte la planche occupée jusqu'à la fin de la récolte", () => {
    const haricot = culture({ semaineSemis: 16, semaineRecolte: 28, semaineFinRecolte: 35 })
    const laitue = culture({ semaineSemis: null, semainePlantation: 30, semaineRecolte: 36, semaineFinRecolte: 38 })
    expect(statutsAgro([haricot, laitue])).toEqual(["overlap", "overlap"])
    // Récolte finie semaine 29 : la laitue plantée semaine 30 ne gêne plus.
    expect(statutsAgro([{ ...haricot, semaineFinRecolte: 29 }, laitue])).toEqual(["ok", "ok"])
    // Sans fin de récolte connue : calcul d'avant, sur le début.
    expect(statutsAgro([{ ...haricot, semaineFinRecolte: null }, laitue])).toEqual(["ok", "ok"])
  })
})
