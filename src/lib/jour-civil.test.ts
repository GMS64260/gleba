import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { dateJourSeul, estMinuitUtc, jourCivilStocke } from "./jour-civil"

// Les instants locaux suivent le fuseau réel du processus, fixé au lancement.

describe("jourCivilStocke", () => {
  it("minuit UTC pile : le jour saisi", () => {
    expect(jourCivilStocke(new Date("2027-06-01T00:00:00.000Z"))).toBe("2027-06-01")
    expect(jourCivilStocke("2027-06-01T00:00:00.000Z")).toBe("2027-06-01")
  })

  it("minuit local : le jour local en été et en hiver (cmvnulry1)", () => {
    // Deux saisons : le décalage dépend du fuseau réel du processus.
    expect(jourCivilStocke(new Date(2027, 3, 12))).toBe("2027-04-12")
    expect(jourCivilStocke(new Date(2027, 0, 4))).toBe("2027-01-04")
  })

  it("instant d'une étape faite après minuit local : le jour local", () => {
    expect(jourCivilStocke(new Date(2026, 8, 24, 0, 30))).toBe("2026-09-24")
    expect(jourCivilStocke(new Date(2026, 8, 24, 17))).toBe("2026-09-24")
  })

  it("jour seul inchangé ; absent ou illisible : null", () => {
    expect(jourCivilStocke("2027-04-12")).toBe("2027-04-12")
    expect(jourCivilStocke(null)).toBeNull()
    expect(jourCivilStocke(undefined)).toBeNull()
    expect(jourCivilStocke("")).toBeNull()
    expect(jourCivilStocke("pas une date")).toBeNull()
    // Un jour inexistant n'est pas un jour (`new Date` le ferait glisser au 3 mars).
    expect(jourCivilStocke("2027-02-31")).toBeNull()
    expect(jourCivilStocke("2027-13-01")).toBeNull()
  })
})

describe("dateJourSeul", () => {
  it("minuit local → minuit UTC du même jour civil", () => {
    expect(dateJourSeul(new Date(2027, 3, 12)).toISOString()).toBe("2027-04-12T00:00:00.000Z")
    expect(dateJourSeul(new Date(2027, 0, 4)).toISOString()).toBe("2027-01-04T00:00:00.000Z")
    expect(dateJourSeul(null)).toBeNull()
  })

  it("instant reçu (minuit local) → minuit UTC de son jour", () => {
    expect(dateJourSeul(new Date(2027, 3, 12)).toISOString()).toBe("2027-04-12T00:00:00.000Z")
  })

  it("idempotent : un minuit UTC déjà écrit ne recule pas dans le fuseau du processus", () => {
    const ecrite = new Date("2027-04-12T00:00:00.000Z")
    expect(dateJourSeul(ecrite).toISOString()).toBe("2027-04-12T00:00:00.000Z")
    expect(dateJourSeul(dateJourSeul(new Date(2027, 3, 12))).toISOString()).toBe("2027-04-12T00:00:00.000Z")
  })

  it("date illisible : date invalide", () => {
    expect(Number.isNaN(dateJourSeul(new Date(Number.NaN)).getTime())).toBe(true)
  })

  it("aller-retour : ce qu'on écrit se relit au même jour", () => {
    const ecrite = dateJourSeul(new Date(2027, 3, 12))
    expect(estMinuitUtc(ecrite)).toBe(true)
    expect(jourCivilStocke(ecrite)).toBe("2027-04-12")
  })
})

describe("libelleJourCivil (D331)", () => {
  const options = { weekday: "long", day: "2-digit", month: "long" } as const

  it("rend le jour saisi pour un minuit UTC, quel que soit le fuseau du lecteur", async () => {
    const { libelleJourCivil } = await import("./jour-civil")
    const tzAvant = process.env.TZ
    try {
      for (const tz of ["Europe/Paris", "America/Toronto", "America/Guadeloupe", "Pacific/Tahiti"]) {
        process.env.TZ = tz
        expect(libelleJourCivil("2026-12-31T00:00:00.000Z", options)).toBe("jeudi 31 décembre")
        expect(libelleJourCivil(new Date("2027-01-01T00:00:00.000Z"), options)).toBe("vendredi 01 janvier")
        expect(libelleJourCivil("2026-12-31", options)).toBe("jeudi 31 décembre")
      }
    } finally {
      if (tzAvant === undefined) delete process.env.TZ
      else process.env.TZ = tzAvant
    }
  })

  it("rend null sans date", async () => {
    const { libelleJourCivil } = await import("./jour-civil")
    expect(libelleJourCivil(null, options)).toBeNull()
    expect(libelleJourCivil("", options)).toBeNull()
  })
})

describe("jourEnLettres", () => {
  it("écrit « 1er », et seulement pour le premier du mois", async () => {
    const { jourEnLettres } = await import("./jour-civil")
    const mois = { day: "numeric", month: "long" } as const
    expect(jourEnLettres("2027-01-01")).toBe("1er janvier 2027")
    expect(jourEnLettres("2027-01-11")).toBe("11 janvier 2027")
    expect(jourEnLettres("2027-05-01", mois)).toBe("1er mai")
    expect(jourEnLettres("2027-05-01", { day: "numeric" })).toBe("1er")
    expect(jourEnLettres(null)).toBeNull()
  })
})

describe("dates relues par les écrans", () => {
  // Une ancienne date stockée à minuit heure locale (22 h ou 23 h UTC la veille)
  // reculait d'un jour dans le formulaire, puis en base au premier enregistrement.
  it("aucun écran ne coupe lui-même le texte d'une date reçue", () => {
    const fautes: string[] = []
    const lire = (d: string) => readdirSync(d, { withFileTypes: true }).forEach((f) => {
      const p = path.join(d, f.name)
      if (f.isDirectory()) return lire(p)
      if (!f.name.endsWith(".tsx")) return
      readFileSync(p, "utf8").split("\n").forEach((l, i) => {
        if (/(?<!toISOString\(\))\??\.split\(["']T["']\)\[0\]|(?:\bdate|\.date\w*)\??\.slice\(0, ?10\)/.test(l) && !/T12:00:00Z/.test(l)) fautes.push(`${path.relative("src", p)}:${i + 1}`)
      })
    })
    lire("src")
    expect(fautes, "utilisez jourCivilStocke").toEqual([])
  })

  // Contre-revue du 2026-12-28 : l'instant du clic, relu à l'heure de Paris par le serveur, donnait
  // le lendemain à une ferme de Tahiti (et la veille avant 1 h du matin). Un geste daté d'un jour
  // envoie `todayLocalISO()` ; seuls restent les vrais instants, comptés ici un par un.
  it("aucun écran n'envoie l'instant du clic à la place d'un jour", () => {
    const INSTANTS: Record<string, [nombre: number, pourquoi: string]> = {
      "app/elevage/tournee/page.tsx": [1, "heure de passage d'une tâche, faite parfois hors connexion"],
      "components/CookieBanner.tsx": [1, "heure du choix, sur l'appareil"],
      "components/commercial/EnvoyerDocument.tsx": [1, "envoi affiché tout de suite dans l'historique"],
      "components/elevage/AlimentationTab.tsx": [1, "injection : la suivante se calcule en heures"],
      "components/elevage/DashboardTab.tsx": [1, "injection : la suivante se calcule en heures"],
      "components/guided-tour.tsx": [4, "visite guidée déjà vue, sur l'appareil"],
    }
    const trouves: Record<string, number> = {}
    const lire = (d: string) => readdirSync(d, { withFileTypes: true }).forEach((f) => {
      const p = path.join(d, f.name)
      if (f.isDirectory()) return lire(p)
      if (!f.name.endsWith(".tsx") || f.name.includes(".test.")) return
      const n = readFileSync(p, "utf8").match(/new Date\(\)\.toISOString\(\)/g)?.length ?? 0
      if (n) trouves[path.relative("src", p)] = n
    })
    lire("src")
    expect(trouves).toEqual(Object.fromEntries(Object.entries(INSTANTS).map(([f, [n]]) => [f, n])))
  })
})
