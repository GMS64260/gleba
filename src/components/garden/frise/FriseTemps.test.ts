// @vitest-environment jsdom
import { createElement, useState } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { decalerJoursCivils, ecartJoursCivils } from "@/lib/dates/jours-civils"
import { DELAI_ANNONCE_MS, FriseTemps, type FriseTempsProps } from "./FriseTemps"
import { abscisse } from "./PisteAnnee"

const AUJOURDHUI = new Date(2026, 3, 15, 12)
const ARRET = { active: false, enAttente: false }
const EN_LECTURE = { active: true, enAttente: false }

/** La page en réduction : elle garde le jour que la carte demande. */
function Page({ depart, ...props }: { depart: Date } & Partial<FriseTempsProps>) {
  const [decalage, setDecalage] = useState(() => ecartJoursCivils(AUJOURDHUI, depart))
  const [ouvert, onOuvrir] = useState(false)
  const rien = () => {}
  return createElement(FriseTemps, {
    date: decalerJoursCivils(AUJOURDHUI, decalage), aujourdhui: AUJOURDHUI, lecture: ARRET, campagne: "prete", heureSolaire: 14,
    onDecalage: setDecalage, onLecture: rien, onInteraction: rien, onHeureSolaire: rien, ouvert, onOuvrir, ...props,
  })
}
const page = (depart: Date, props: Partial<FriseTempsProps> = {}) => createElement(Page, { depart, ...props })

const bouton = (name: string) => screen.getByRole("button", { name })
const cliquer = (name: string) => fireEvent.click(bouton(name))
const curseur = () => screen.getByLabelText<HTMLInputElement>("Faire défiler le temps")
const champ = () => screen.getByLabelText<HTMLInputElement>("Choisir la date du plan")
const taper = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } })
const annonce = () => screen.getByRole("status").textContent
/** Horloge simulée requise. */
const annonceApres = (ms = DELAI_ANNONCE_MS) => { act(() => { vi.advanceTimersByTime(ms) }); return annonce() }
const eteint = (name: string) => bouton(name).getAttribute("aria-disabled") === "true"

afterEach(() => { cleanup(); vi.useRealTimers() })

describe("FriseTemps", () => {
  it("le curseur compte un cran par jour et lit la date entière, 29 février compris", () => {
    render(page(new Date(2028, 0, 1)))
    expect([curseur().min, curseur().max, curseur().step]).toEqual(["0", "365", "1"])

    taper(curseur(), "59")
    expect(curseur().getAttribute("aria-valuetext")).toBe("29 février 2028")
    expect(screen.getByText("29 février 2028")).toBeTruthy()

    cliquer("Année suivante")
    expect(screen.getByText("1er mars 2029")).toBeTruthy()
    expect(curseur().max).toBe("364")
  })

  it("un mois mène au 15, une semaine avance de 7 jours, « Aujourd'hui » revient puis s'éteint", () => {
    render(page(AUJOURDHUI))
    expect(eteint("Aujourd'hui")).toBe(true)

    cliquer("Septembre")
    expect(screen.getByText("15 septembre 2026")).toBeTruthy()
    expect(bouton("Septembre").getAttribute("aria-current")).toBe("true")
    expect(screen.getByText("Automne")).toBeTruthy()

    cliquer("Semaine suivante")
    cliquer("Semaine suivante")
    cliquer("Semaine précédente")
    expect(screen.getByText("22 septembre 2026")).toBeTruthy()
    expect(screen.getByText("dans 5 mois")).toBeTruthy()

    cliquer("Aujourd'hui")
    expect(screen.getByText("15 avril 2026")).toBeTruthy()
    expect(eteint("Aujourd'hui")).toBe(true)
  })

  it("aux limites de 2000 et 2200, le bouton s'éteint sans perdre le focus", () => {
    const { unmount } = render(page(new Date(2000, 0, 10)))
    bouton("Semaine précédente").focus()
    cliquer("Semaine précédente")
    expect(screen.getByText("3 janvier 2000")).toBeTruthy()
    expect(eteint("Semaine précédente") && eteint("Année précédente")).toBe(true)
    expect(document.activeElement).toBe(bouton("Semaine précédente"))
    cliquer("Semaine précédente")
    expect(screen.getByText("3 janvier 2000")).toBeTruthy()
    unmount()

    const onLecture = vi.fn()
    render(page(new Date(2200, 11, 28), { onLecture }))
    expect(["Semaine suivante", "Année suivante", "Lecture"].every(eteint)).toBe(true)
    cliquer("Lecture")
    expect(onLecture).not.toHaveBeenCalled()
  })

  it("l'année se tape au clavier : le champ garde la date incomplète sans déplacer le plan", () => {
    render(page(AUJOURDHUI))
    taper(champ(), "0002-04-15")
    expect(champ().value).toBe("0002-04-15")
    expect(screen.getByText("15 avril 2026")).toBeTruthy()

    taper(champ(), "2031-04-15")
    expect(screen.getByText("15 avril 2031")).toBeTruthy()

    taper(champ(), "2201-04-15")
    fireEvent.blur(champ())
    expect(champ().value).toBe("2031-04-15")
  })

  it("tout geste met en pause, sauf sur Lecture et sauf passer d'un bouton à l'autre", () => {
    const onInteraction = vi.fn(), onLecture = vi.fn()
    render(page(AUJOURDHUI, { onInteraction, onLecture, evenement: createElement("button", null, "Prochain événement") }))
    const compter = (geste: () => void) => { onInteraction.mockClear(); geste(); return onInteraction.mock.calls.length }

    // Saisir le curseur sans le déplacer suffit.
    expect(compter(() => fireEvent.pointerDown(curseur()))).toBeGreaterThan(0)
    expect(compter(() => fireEvent.keyDown(curseur(), { key: "ArrowRight" }))).toBeGreaterThan(0)
    // Une aide technique change la valeur ou active un bouton sans appui ni touche.
    expect(compter(() => taper(curseur(), "10"))).toBeGreaterThan(0)
    expect(compter(() => taper(screen.getByLabelText("Heure solaire"), "9"))).toBeGreaterThan(0)
    expect(compter(() => cliquer("Prochain événement"))).toBeGreaterThan(0)

    expect(compter(() => fireEvent.keyDown(curseur(), { key: "Tab" }))).toBe(0)
    expect(compter(() => {
      fireEvent.pointerDown(bouton("Lecture"))
      fireEvent.keyDown(bouton("Lecture"), { key: "Enter" })
      cliquer("Lecture")
    })).toBe(0)
    expect(onLecture).toHaveBeenCalledTimes(1)
  })

  it("Lecture et Pause sont le même bouton : il garde le focus, et dit ce qu'il attend", () => {
    const { rerender } = render(page(new Date(2027, 0, 1)))
    const lecture = bouton("Lecture")
    lecture.focus()

    rerender(page(new Date(2027, 0, 1), { lecture: { active: true, enAttente: true }, campagne: "chargement" }))
    expect(bouton("Pause")).toBe(lecture)
    expect(document.activeElement).toBe(lecture)
    expect(lecture.title).toBe("En attente des cultures de 2027")
    // Un dessin lent : les cultures sont là.
    rerender(page(new Date(2027, 0, 1), { lecture: { active: true, enAttente: true } }))
    expect(lecture.title).toBe("Mettre en pause")

    rerender(page(new Date(2027, 0, 1), { campagne: "echec" }))
    expect(document.activeElement).toBe(lecture)
    expect(eteint("Lecture")).toBe(true)
    expect(lecture.title).toBe("Les cultures de 2027 ne sont pas chargées")
  })

  it("annonce la date et la saison à la pause et après une action, jamais pendant la lecture ni en double du curseur", () => {
    vi.useFakeTimers()
    const suivante = decalerJoursCivils(AUJOURDHUI, 7)
    const carte = (date: Date, lecture: FriseTempsProps["lecture"]) => page(AUJOURDHUI, { date, lecture })
    const { rerender, unmount } = render(carte(AUJOURDHUI, ARRET))
    expect(annonce()).toBe("")
    rerender(carte(AUJOURDHUI, EN_LECTURE))
    rerender(carte(suivante, EN_LECTURE))
    expect(annonceApres()).toBe("")
    rerender(carte(suivante, ARRET))
    expect(annonceApres()).toBe("22 avril 2026, printemps")
    unmount()

    render(page(AUJOURDHUI))
    cliquer("Juillet")
    expect(annonceApres()).toBe("15 juillet 2026, été")
    taper(curseur(), "0")
    expect(annonceApres()).toBe("")
    cliquer("Semaine suivante")
    expect(annonceApres()).toBe("8 janvier 2026, hiver")
  })

  it("un geste pendant la lecture ne dit que la date d'arrivée, pas celle de la pause", () => {
    vi.useFakeTimers()
    function EnLecture() {
      const [active, setActive] = useState(true)
      return page(AUJOURDHUI, { lecture: { active, enAttente: false }, onInteraction: () => setActive(false) })
    }
    const { unmount } = render(createElement(EnLecture))
    fireEvent.pointerDown(bouton("Semaine suivante"))
    expect(bouton("Lecture")).toBeTruthy()
    expect(annonceApres(110)).toBe("")
    cliquer("Semaine suivante")
    expect(annonceApres(DELAI_ANNONCE_MS - 1)).toBe("")
    expect(annonceApres(1)).toBe("22 avril 2026, printemps")
    unmount()

    // Le curseur dit lui-même où il arrive.
    render(createElement(EnLecture))
    fireEvent.keyDown(curseur(), { key: "ArrowRight" })
    taper(curseur(), "105")
    expect(annonceApres(5_000)).toBe("")
  })

  it("dit l'historique incomplet quand il change, même après le curseur", () => {
    vi.useFakeTimers()
    const { rerender } = render(page(AUJOURDHUI))
    cliquer("Semaine précédente")
    rerender(page(AUJOURDHUI, { remarque: "Historique incomplet sur 2 planches" }))
    expect(annonceApres()).toBe("8 avril 2026, printemps. Historique incomplet sur 2 planches")
    cliquer("Semaine précédente")
    expect(annonceApres()).toBe("1er avril 2026, printemps")
    taper(curseur(), "0")
    rerender(page(AUJOURDHUI, { remarque: "Historique incomplet sur 1 planche" }))
    expect(annonceApres()).toBe("Historique incomplet sur 1 planche")
    taper(curseur(), "1")
    expect(annonceApres()).toBe("")
  })

  it("choisir un mois ou appuyer sur Échap replie la carte et rend le focus à son bouton", () => {
    render(page(AUJOURDHUI))
    const reglages = bouton("Mois, année et heure")
    const deplie = () => reglages.getAttribute("aria-expanded") === "true"

    fireEvent.click(reglages)
    cliquer("Année suivante")
    expect(deplie()).toBe(true)
    bouton("Mai").focus()
    cliquer("Mai")
    expect(screen.getByText("15 mai 2027")).toBeTruthy()
    expect(deplie()).toBe(false)
    expect(document.activeElement).toBe(reglages)

    fireEvent.click(reglages)
    screen.getByLabelText("Heure solaire").focus()
    fireEvent.keyDown(screen.getByLabelText("Heure solaire"), { key: "Escape" })
    expect(deplie()).toBe(false)
    expect(document.activeElement).toBe(reglages)
  })

  it("place le repère d'aujourd'hui dans son année seulement, et les saisons du sud au sud", () => {
    const { container } = render(page(new Date(2026, 9, 15), { hemisphere: "sud" }))
    const repere = () => container.querySelector("[data-repere=aujourdhui]")
    expect(repere()).toBeTruthy()
    expect(screen.getByText("Printemps")).toBeTruthy()
    cliquer("Année suivante")
    expect(repere()).toBeNull()
  })

  it("sans hémisphère, ou entre les tropiques, ne nomme ni ne colore aucune saison", () => {
    vi.useFakeTimers()
    const { container } = render(page(AUJOURDHUI, { hemisphere: null }))
    cliquer("Janvier")
    expect(screen.queryByText(/^(Hiver|Printemps|Été|Automne)$/)).toBeNull()
    expect(annonceApres()).toBe("15 janvier 2026")
    expect(container.querySelector("[style*=gradient]")).toBeNull()
  })

  it("cale la piste sur le centre du bouton du curseur, et chaque mois sur ses jours", () => {
    // Le navigateur arrête ce centre à un rayon de chaque bord.
    const x = (rang: number, jours: number, largeur: number, bouton: number) =>
      Number(new Function(`return ${abscisse(rang, jours).replace("calc", "").replaceAll("var(--curseur)", `${bouton}`).replace("100%", `${largeur}`)}`)())
    expect([x(0, 365, 500, 20), x(182, 365, 500, 20), x(364, 365, 500, 20)]).toEqual([10, 250, 490])

    render(page(new Date(2028, 1, 1)))
    expect(["Janvier", "Février", "Avril"].map(mois => bouton(mois).style.flexGrow)).toEqual(["31", "29", "30"])
  })
})
