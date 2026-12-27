// @vitest-environment jsdom
import * as React from "react"
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { decalerJoursCivils } from "@/lib/dates/jours-civils"
import { decalageSemaines } from "@/lib/jardin/frise"
import { jourLocalISO } from "@/lib/jour-civil"
import { LENTEUR_DITE_MS, RYTHME_LECTURE_MS, useLecturePlan } from "./use-lecture-plan"

const IMAGE = 16
/** Du geste à la première étape : trois images, puis un rythme entier. */
const PREMIERE = 3 * IMAGE + RYTHME_LECTURE_MS
const ancre = new Date(2026, 0, 1, 12)

/** Une page réduite à sa date, en mode strict ; `lus` : chaque jour où elle est passée. */
function ouvrir({ pret = true, echec = false, etapesPossibles = Infinity, toile }: {
  pret?: boolean; echec?: boolean; etapesPossibles?: number; toile?: () => HTMLCanvasElement
} = {}) {
  const lus: string[] = []
  const vue = renderHook((etat: { pret: boolean; echec: boolean }) => {
    const [decalage, setDecalage] = React.useState(0)
    const avancer = () => {
      const suivant = decalageSemaines(ancre, decalage, 1)
      if (suivant === null || lus.length >= etapesPossibles) return false
      lus.push(jourLocalISO(decalerJoursCivils(ancre, suivant)))
      setDecalage(suivant)
      return true
    }
    return useLecturePlan({ ...etat, avancer, toile })
  }, { initialProps: { pret, echec }, reactStrictMode: true })
  const etat = { pret, echec }
  return {
    lus,
    lecture: () => vue.result.current,
    lire: () => act(() => vue.result.current.lire()),
    arreter: () => act(() => vue.result.current.arreter()),
    devenir: (suite: Partial<typeof etat>) => vue.rerender(Object.assign(etat, suite)),
    fermer: vue.unmount,
  }
}
/** Image par image : React rend entre deux, comme dans un navigateur. */
function attendre(ms: number) {
  for (let t = 0; t < ms; t += IMAGE) act(() => { vi.advanceTimersByTime(IMAGE) })
}

beforeEach(() => vi.useFakeTimers({
  toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
}))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("lecture du plan, semaine par semaine", () => {
  it("lit l'année entière au même pas, sans sauter ni répéter un jour", () => {
    const page = ouvrir()
    page.lire()
    attendre(PREMIERE - IMAGE)
    expect(page.lus).toEqual([])
    attendre(IMAGE)
    expect(page.lus).toEqual(["2026-01-08"])
    attendre(51 * RYTHME_LECTURE_MS)
    expect(page.lus).toEqual(Array.from({ length: 52 }, (_, i) =>
      new Date(Date.UTC(2026, 0, 8 + 7 * i)).toISOString().slice(0, 10)))
    expect(page.lus.at(-1)).toBe("2026-12-31")
    expect(page.lecture().enAttente).toBe(false)
  })

  it("attend que l'étape soit à l'écran pour programmer la suivante", () => {
    let images: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (rappel: FrameRequestCallback) => images.push(rappel))
    const dessiner = () => act(() => { const pretes = images; images = []; pretes.forEach(f => f(0)) })
    const page = ouvrir()
    page.lire()
    for (let i = 0; i < 3; i++) {
      attendre(10_000)
      expect(page.lus).toHaveLength(0)
      dessiner()
    }
    attendre(RYTHME_LECTURE_MS)
    expect(page.lus).toHaveLength(1)
    // Trois secondes de travail : une seule étape ensuite, après une courte pause.
    attendre(3_000)
    for (let i = 0; i < 3; i++) dessiner()
    attendre(RYTHME_LECTURE_MS / 4 - IMAGE)
    expect(page.lus).toHaveLength(1)
    attendre(IMAGE)
    expect(page.lus).toHaveLength(2)
    attendre(10_000)
    expect(page.lus).toHaveLength(2)
  })

  it("attend aussi la carte graphique, le montre après deux secondes et lui rend ses repères", () => {
    const reperes: { fini: boolean }[] = []
    const rendus: unknown[] = []
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_FLUSH_COMMANDS_BIT: 2, TIMEOUT_EXPIRED: 3,
      fenceSync: () => reperes[reperes.push({ fini: false }) - 1],
      clientWaitSync: (repere: { fini: boolean }) => repere.fini ? 4 : 3,
      deleteSync: (repere: unknown) => { rendus.push(repere) },
    }
    const page = ouvrir({ toile: () => ({ getContext: () => gl }) as unknown as HTMLCanvasElement })
    page.lire()
    for (let etape = 1; etape <= 3; etape++) {
      attendre(LENTEUR_DITE_MS / 2)
      expect(page.lecture().enAttente).toBe(false)
      attendre(5_000)
      expect(page.lecture().enAttente).toBe(true)
      expect(page.lus).toHaveLength(etape - 1)
      expect(reperes).toHaveLength(etape)
      expect(rendus).toHaveLength(etape - 1)
      reperes[etape - 1].fini = true
      attendre(RYTHME_LECTURE_MS + IMAGE)
      expect(page.lus).toHaveLength(etape)
    }
    attendre(5_000)
    page.arreter()
    expect(rendus).toEqual(reperes)
    expect(page.lecture().enAttente).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("s'arrête à la limite du plan", () => {
    const page = ouvrir({ etapesPossibles: 2 })
    page.lire()
    attendre(5_000)
    expect(page.lus).toHaveLength(2)
    expect(page.lecture().active).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("cultures de l'année suivante", () => {
  it("se font attendre, puis se voient un rythme entier", () => {
    const page = ouvrir()
    page.lire()
    attendre(PREMIERE)
    page.devenir({ pret: false })
    attendre(10_000)
    expect(page.lus).toHaveLength(1)
    expect(page.lecture()).toMatchObject({ active: true, enAttente: true })
    page.devenir({ pret: true })
    expect(page.lecture()).toMatchObject({ active: true, enAttente: false })
    attendre(PREMIERE - IMAGE)
    expect(page.lus).toHaveLength(1)
    attendre(IMAGE)
    expect(page.lus).toHaveLength(2)
  })

  it("n'arrivent plus à rien relancer après une pause", () => {
    const page = ouvrir({ pret: false })
    page.lire()
    expect(page.lecture().enAttente).toBe(true)
    page.arreter()
    expect(page.lecture()).toMatchObject({ active: false, enAttente: false })
    page.devenir({ pret: true })
    attendre(5_000)
    expect(page.lus).toEqual([])
  })

  it.each([["pendant l'attente", false], ["après une pause", true]])("en échec %s : arrêt, sans reprise après « Réessayer »", (_, pause) => {
    const page = ouvrir({ pret: false })
    page.lire()
    if (pause) page.arreter()
    page.devenir({ echec: true })
    expect(page.lecture()).toMatchObject({ active: false, enAttente: false })
    page.lire()
    expect(page.lecture().active).toBe(false)
    page.devenir({ echec: false })
    page.devenir({ pret: true })
    attendre(5_000)
    expect(page.lus).toEqual([])
    expect(page.lecture().active).toBe(false)
  })
})

describe("arrêts, sans pas de trop", () => {
  it("oublie l'étape programmée dès l'appel, avant même le rendu", () => {
    const page = ouvrir()
    page.lire()
    attendre(PREMIERE - IMAGE)
    act(() => {
      page.lecture().arreter()
      vi.advanceTimersByTime(5_000)
    })
    expect(page.lus).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it("ne joue qu'une lecture pour deux appuis rapides, et aucune pour lecture puis pause", () => {
    const page = ouvrir()
    act(() => { page.lecture().lire(); page.lecture().lire() })
    page.lire()
    attendre(PREMIERE + RYTHME_LECTURE_MS)
    expect(page.lus).toEqual(["2026-01-08", "2026-01-15"])
    act(() => { page.lecture().arreter(); page.lecture().lire(); page.lecture().arreter() })
    attendre(5_000)
    expect(page.lus).toHaveLength(2)
  })

  it("repart après une pause et une lecture dans le même geste", () => {
    const page = ouvrir()
    page.lire()
    act(() => { page.lecture().arreter(); page.lecture().lire() })
    attendre(PREMIERE)
    expect(page.lus).toHaveLength(1)
  })

  it.each([
    ["l'onglet se masque", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true)
      document.dispatchEvent(new Event("visibilitychange"))
    }],
    ["on quitte la page", () => window.dispatchEvent(new Event("pagehide"))],
  ])("s'arrête quand %s, et ne reprend pas au retour", (_, partir) => {
    const page = ouvrir()
    page.lire()
    attendre(PREMIERE - IMAGE)
    act(() => {
      partir()
      vi.advanceTimersByTime(5_000)
    })
    vi.restoreAllMocks()
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })
    attendre(5_000)
    expect(page.lus).toEqual([])
    expect(page.lecture().active).toBe(false)
  })

  it("est déjà en pause quand un lien suivi reçoit le clic : la page a pu écrire sa date", () => {
    const page = ouvrir()
    page.lire()
    const lien = document.body.appendChild(document.createElement("a"))
    const texte = lien.appendChild(document.createElement("span"))
    let active = true
    lien.addEventListener("click", () => { active = page.lecture().active })
    act(() => texte.click())
    expect(active).toBe(false)
    lien.remove()
  })

  it.each([0, 2 * IMAGE, 3 * IMAGE, PREMIERE])("ne laisse aucun minuteur en fermant la page %i ms après l'appui", ms => {
    const page = ouvrir()
    page.lire()
    attendre(ms)
    page.fermer()
    expect(vi.getTimerCount()).toBe(0)
  })
})
