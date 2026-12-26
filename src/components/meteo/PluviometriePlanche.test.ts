// @vitest-environment jsdom
/** Pluie d'une planche : le compteur « sans pluie » compte aujourd'hui, comme le conseil d'irrigation. */
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
import { PluviometriePlanche } from "./PluviometriePlanche"

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

async function afficher(joursSansPluie: number) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    plancheId: "pl1", plancheNom: "A1", parcelleId: "p1", parcelleNom: "Les Prés", typePlanche: "Plein champ", sousAbri: false,
    pluviometrie: { previsions: [], historique: [{ date: "2026-07-15", mm: 22 }], total7j: 22, total30j: 40, joursSansPluie, prochainePluie: null, prochaineQuantite: 0 },
  })))
  render(createElement(PluviometriePlanche, { plancheId: "pl1" }))
  await screen.findByText("22 mm")
}

/** Reçu le 25 décembre 2026 : 30 jours relevés, 7 jours prévus. */
const jourDeDecembre = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString().slice(0, 10)
const serie = {
  historique: Array.from({ length: 30 }, (_, i) => ({ date: jourDeDecembre(i - 5), mm: i === 16 ? 3.2 : 0 })),
  previsions: Array.from({ length: 7 }, (_, i) => ({ date: jourDeDecembre(25 + i), mm: i === 5 ? 12 : 0, proba: i === 5 ? 80 : 0 })),
  total7j: 1.5, total30j: 3.2, joursSansPluie: 13, prochainePluie: "2026-12-30", prochaineQuantite: 12,
}

async function ouvrir(jour?: string, reponse: Record<string, unknown> = {}, now = new Date(2026, 11, 25, 9)) {
  vi.useFakeTimers({ now, toFake: ["Date"] })
  const fetch = vi.fn(async () => Response.json({ plancheId: "pl1", parcelleNom: "Les Prés", sousAbri: false, pluviometrie: serie, ...reponse }))
  vi.stubGlobal("fetch", fetch)
  const montrer = (jour?: string) => createElement(PluviometriePlanche, { plancheId: "pl1", jour })
  const { container, rerender } = render(montrer(jour))
  await vi.waitFor(() => expect(container.textContent).not.toContain("Chargement"))
  return { fetch, container, texte: () => container.textContent!, aller: (jour?: string) => rerender(montrer(jour)) }
}

describe("PluviometriePlanche", () => {
  it("22 mm tombés hier : l'écran ne dit pas « pas de pluie hier »", async () => {
    await afficher(1)
    expect(screen.queryByText(/pluie significative hier|sans pluie significative/)).toBeNull()
  })

  it("compte les jours secs", async () => {
    await afficher(4)
    expect(screen.getByText("4 jours sans pluie significative")).toBeTruthy()
  })
})

describe("PluviometriePlanche à la date du plan", () => {
  const DU_JOUR = /derniers jours|Prochaine pluie|jours sans pluie|jours passés/

  it("reste la même aujourd'hui, avec ou sans date", async () => {
    const { container, aller } = await ouvrir()
    const actuel = container.innerHTML
    expect(actuel).toMatch(DU_JOUR)
    aller("2026-12-25")
    expect(container.innerHTML).toBe(actuel)
  })

  it("au 15 avril, ne donne aucun chiffre de décembre et dit la période connue", async () => {
    const { container, texte } = await ouvrir("2026-04-15")
    expect(texte()).toBe("La pluie n’est connue que du 25 novembre au 31 décembre 2026.")
    expect(container.querySelector("svg")).toBeNull()
  })

  it("dit la pluie relevée ou prévue ce jour-là, et rien du jour présent", async () => {
    const { container, texte, aller } = await ouvrir("2026-12-11")
    expect(texte()).toMatch(/^3,2 mmPluie relevée le 11 décembre 2026Pluie connue du 25 novembre au 31 décembre 2026\.Données météo/)
    aller("2026-12-01")
    expect(texte()).toContain("0 mmPluie relevée le 1er décembre 2026")
    aller("2026-12-30")
    expect(texte()).toMatch(/^12 mmPluie prévue le 30 décembre 2026Risque de pluie : 80 %/)
    expect(texte()).not.toMatch(DU_JOUR)
    expect(container.querySelector("svg")).toBeNull()
  })

  it("ne redemande rien quand la date change", async () => {
    const { fetch, aller } = await ouvrir("2026-12-11")
    for (const jour of ["2026-12-18", "2026-12-25", "2027-01-01", undefined]) aller(jour)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("dit la panne des relevés, sans perdre les prévisions", async () => {
    const { texte, aller } = await ouvrir("2026-12-11", { pluviometrie: { ...serie, historique: [], historiqueIndisponible: true } })
    expect(texte()).toBe("Relevés de pluie momentanément indisponibles. La pluie n’est connue que du 25 au 31 décembre 2026.")
    aller("2026-04-15")
    expect(texte()).toBe("La pluie n’est connue que du 25 au 31 décembre 2026.")
    aller("2026-12-30")
    expect(texte()).toContain("12 mm")
    aller("2027-03-01")
    expect(texte()).toBe("La pluie n’est connue que du 25 au 31 décembre 2026.")
  })

  it("pour un jour déjà passé chez la personne mais encore prévu au serveur, dit que le relevé manque", async () => {
    // À Nouméa, le 26 au matin ; le serveur en est au 25.
    const { texte } = await ouvrir("2026-12-25", {
      pluviometrie: { ...serie, previsions: serie.previsions.map(d => ({ ...d, mm: 2, proba: 96 })) },
    }, new Date(2026, 11, 26, 9))
    expect(texte()).toMatch(/^2 mmPluie prévue le 25 décembre 2026, relevé pas encore reçuPluie connue/)
  })

  it("garde les messages sous abri et sans coordonnées à toute date", async () => {
    expect((await ouvrir("2026-04-15", { sousAbri: true, pluviometrie: null })).texte()).toContain("Sous abri")
    cleanup()
    expect((await ouvrir("2026-04-15", { pluviometrie: null })).texte()).toContain("Coordonnées GPS non configurées")
  })
})
