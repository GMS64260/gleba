import { describe, expect, it } from "vitest"

import { detaillerGenantes, LIBELLE_STATUT_AGRO, nommerGenantes, statutAgro, type CultureGenante } from "./statut-agro"

const semaines = { semaineSemis: 10, semainePlantation: null, semaineRecolte: 20 }
const sansDate = { semaineSemis: null, semainePlantation: null, semaineRecolte: null }
const ail: CultureGenante = { especeId: "ail", especeNom: "Ail", saison: 2026, du: "2026-11-09T00:00:00.000Z", au: "2027-09-06T00:00:00.000Z" }

describe("statut agronomique par planche", () => {
  it("distingue chevauchement, dates vides, à créer et cohérent", () => {
    expect(statutAgro({ ...semaines, existante: true, chevauche: [ail] })).toBe("overlap")
    // Une suggestion de rotation dont la planche est prise le dit avant d'être créée.
    expect(statutAgro({ ...semaines, existante: false, chevauche: [ail] })).toBe("overlap")
    expect(statutAgro({ ...sansDate, existante: true, chevauche: [] })).toBe("empty")
    expect(statutAgro({ ...sansDate, existante: false })).toBe("todo")
    expect(statutAgro({ ...semaines, existante: false })).toBe("todo")
    expect(statutAgro({ ...semaines, existante: true })).toBe("ok")
  })

  // D363 — l'export CSV écrit le libellé de l'écran.
  it("nomme chaque statut comme la colonne de l'écran", () => {
    expect(LIBELLE_STATUT_AGRO).toEqual({ overlap: "Chevauchement", empty: "Dates vides", todo: "À créer", ok: "OK" })
  })

  it("nomme la culture gênante, avec sa saison quand le tableau ne la montre pas", () => {
    const laitue: CultureGenante = { ...ail, especeId: "laitue", especeNom: "Laitue", saison: 2027 }
    expect(nommerGenantes([ail, laitue, laitue], 2027)).toBe("Ail (saison 2026), Laitue")
    expect(detaillerGenantes([ail], 2027)).toBe("Planche prise en même temps par : Ail (saison 2026), du 09/11/2026 au 06/09/2027")
    expect(detaillerGenantes([{ ...ail, au: null }], 2026)).toBe("Planche prise en même temps par : Ail, en place depuis le 09/11/2026")
  })
})
