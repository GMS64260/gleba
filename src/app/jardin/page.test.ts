// @vitest-environment jsdom

import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const contexte = vi.hoisted(() => ({ tenantId: "ferme-a", confirme: true, peutEcrire: true }))
vi.mock("@/hooks/use-exploitation", () => ({
  useExploitation: () => ({ contexte: { tenantId: contexte.tenantId, peutEcrire: contexte.peutEcrire }, contexteConfirme: contexte.confirme }),
}))
vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react")
  const abonnement = (fn: () => void) => {
    window.addEventListener("test:navigation", fn)
    return () => window.removeEventListener("test:navigation", fn)
  }
  return {
    usePathname: () => "/jardin",
    useSearchParams: () => {
      const query = useSyncExternalStore(abonnement, () => window.location.search)
      return useMemo(() => new URLSearchParams(query), [query])
    },
  }
})
vi.mock("next/dynamic", () => ({ default: () => () => null }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
const fondMock = vi.hoisted(() => ({ valeur: { fond: null } as Record<string, unknown> }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => fondMock.valeur }))
// Le plan dessine un SVG que l'export PNG recopie : jsdom n'en calcule pas la
// taille, donnée ici en pixels.
const tailleSvg = (svg: SVGSVGElement | null) => {
  if (svg) Object.defineProperties(svg, {
    width: { configurable: true, value: { baseVal: { value: 320 } } },
    height: { configurable: true, value: { baseVal: { value: 200 } } },
  })
}
vi.mock("@/components/garden/GardenView", () => ({
  DEFAULT_LAYERS: { fond: true, grille: true, etiquettes: true, associations: false },
  GardenView: ({ planches, arbres, objets, onSelectionChange, onPlancheMove, onArbreMove, recadrage, eau, editable }: {
    planches: { id: string; posX: number; cultures: { espece: { nom: string } }[] }[]
    arbres: { id: number; nom: string }[]
    objets: { id: number; nom: string }[]
    onSelectionChange: (selection: { type: "objet"; id: number }[]) => void
    onPlancheMove?: (id: string, x: number, y: number) => void
    onArbreMove?: (id: number, x: number, y: number) => void
    editable?: boolean
    recadrage?: number
    eau?: Map<string, { niveau: string | null }>
  }) => React.createElement("div", {
    "data-testid": "plan", "data-parcourable": String(Boolean(editable)), "data-recadrage": recadrage ?? 0, "data-eau": eau ? [...eau.values()].map(e => e.niveau).join(",") : "",
  },
    // La famille que le plan hérite de `body` dans l'application (jsdom ne
    // calcule pas l'héritage de font-family).
    React.createElement("svg", { ref: tailleSvg, viewBox: "-1 -1 20 12", style: { fontFamily: '"__geist_essai", sans-serif' } }),
    [...arbres, ...objets].map(e => React.createElement("span", { key: e.nom }, e.nom)),
    arbres.map(a => React.createElement("button", { key: a.id, onClick: () => onArbreMove?.(a.id, 9, 9) }, `Déplacer ${a.nom}`)),
    objets.map(o => React.createElement("button", { key: o.id, onClick: () => onSelectionChange([{ type: "objet", id: o.id }]) }, `Sélectionner ${o.nom}`)),
    planches.map(p =>
    React.createElement("div", { key: p.id },
      React.createElement("span", null, p.cultures.map(c => c.espece.nom).join(", ")),
      React.createElement("span", { "data-testid": "position" }, String(p.posX)),
      React.createElement("button", { onClick: () => onPlancheMove?.(p.id, 17, 8) }, "Déplacer la planche"),
    ))),
}))
// Les menus sont simplifiés ; le sélecteur d'année, la page, ses chargements
// et sa fusion des éditions locales sont ceux de l'application.
vi.mock("@/components/ui/select", async () => {
  const r = await import("react")
  const contenu = ({ children }: { children: React.ReactNode }) => r.createElement(r.Fragment, null, children)
  return {
    Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) =>
      r.createElement("select", { "aria-label": "Parcelle de test", value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onValueChange(e.target.value) }, children),
    SelectTrigger: () => null, SelectValue: () => null,
    SelectContent: contenu, SelectGroup: contenu, SelectLabel: () => null,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => r.createElement("option", { value }, children),
  }
})
vi.mock("@/components/ui/dropdown-menu", async () => {
  const r = await import("react")
  const contenu = ({ children }: { children: React.ReactNode }) => r.createElement(r.Fragment, null, children)
  return {
    DropdownMenu: contenu, DropdownMenuTrigger: contenu, DropdownMenuContent: contenu,
    DropdownMenuLabel: contenu, DropdownMenuSeparator: () => null,
    DropdownMenuCheckboxItem: () => null,
    DropdownMenuItem: ({ children, onSelect, onClick }: { children: React.ReactNode; onSelect?: () => void; onClick?: () => void }) =>
      r.createElement("button", { onClick: onSelect ?? onClick }, children),
  }
})

import { conseil, culture, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"
import JardinPage from "./page"
import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import { Toaster } from "@/components/ui/toaster"
import { anneeAMemoriser } from "@/lib/annee-memorisee"

const N = new Date().getFullYear()
const fetchMock = vi.fn<typeof fetch>()
const planche = (annee: number, tenant = "ferme-a") => ({
  id: "planche-fictive", nom: "Planche témoin", largeur: 1, longueur: 4,
  posX: 2, posY: 3, rotation2D: 0, ilot: null, type: null, parcelleGeoId: "a",
  cultures: [{ id: 1, nbRangs: 1, espacement: 1, dateSemis: null, datePlantation: null,
    dateRecolte: null, finRecolte: null, itp: null,
    espece: { id: `espece-${annee}`, nom: `Culture ${tenant} ${annee}`, couleur: "#22c55e", etalement: 1, vivace: false, famille: null },
  }],
})
function differee<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
const appelsPlan = () => fetchMock.mock.calls.filter(([url]) => new URL(String(url), "http://localhost").pathname === "/api/jardin")
function repondre(url: string | URL | Request, options?: RequestInit) {
  const u = new URL(String(url), "http://localhost")
  if (options?.method) return Response.json({ id: "nouvelle-planche" })
  if (u.pathname === "/api/jardin") {
    return Response.json(u.searchParams.get("parcelle") === "none" ? [] : [planche(Number(u.searchParams.get("annee")), contexte.tenantId)])
  }
  if (u.pathname === "/api/carte") return Response.json([
    { id: "a", nom: "Parcelle A", usage: "culture", geometry: "", _count: { planches: 1 } },
    { id: "b", nom: "Parcelle B", usage: "culture", geometry: "", _count: { planches: 1 } },
  ])
  return Response.json([])
}
function choisir(annee: number) { fireEvent.change(screen.getByRole("combobox", { name: "Saison" }), { target: { value: String(annee) } }) }
const cultureAffichee = () => screen.getByTestId("plan").textContent

beforeEach(() => {
  fondMock.valeur = { fond: null }
  contexte.tenantId = "ferme-a"
  contexte.confirme = true
  contexte.peutEcrire = true
  window.localStorage.clear()
  window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a`)
  const remplacer = window.history.replaceState.bind(window.history)
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    remplacer(...args)
    window.dispatchEvent(new Event("test:navigation"))
  })
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  fetchMock.mockReset().mockImplementation(async (url, options) => repondre(url, options))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe("Plan 2D : année dans l'URL et dans chaque lecture", () => {
  it("N → N+1 → N change les données ; un rechargement conserve année et parcelle", async () => {
    const page = render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    choisir(N + 1)
    expect(window.location.search).toContain(`annee=${N + 1}`)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    choisir(N)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    fireEvent.change(screen.getByRole("combobox", { name: "Parcelle de test" }), { target: { value: "b" } })
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    expect(window.location.search).toContain("parcelle=b")
    choisir(N + 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    page.unmount()
    const debut = fetchMock.mock.calls.length
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect((screen.getByRole("combobox", { name: "Saison" }) as HTMLSelectElement).value).toBe(String(N + 1))
    expect(fetchMock.mock.calls.slice(debut).some(([url]) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=b`)).toBe(true)
    for (const [url, options] of appelsPlan()) {
      expect([String(N), String(N + 1)]).toContain(new URL(String(url), "http://localhost").searchParams.get("annee"))
      expect(options?.method).toBeUndefined()
    }
    expect(appelsPlan().some(([url]) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=none`)).toBe(true)
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })

  it("ignore N tardif après N+1, y compris après le retour à N", async () => {
    const ancienne = differee<Response>()
    fetchMock.mockImplementation(async (url, options) => String(url) === `/api/jardin?annee=${N}&parcelle=a` ? ancienne.promise : repondre(url, options))
    render(React.createElement(JardinPage))
    choisir(N + 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    await act(async () => ancienne.resolve(Response.json([planche(N)])))
    expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`)
    expect(cultureAffichee()).not.toContain(`Culture ferme-a ${N}`)
    fetchMock.mockImplementation(async (url, options) => repondre(url, options))
    choisir(N)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
  })

  it("conserve un déplacement non enregistré pendant le changement d'année", async () => {
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la planche" }))
    expect(screen.getByTestId("position").textContent).toBe("17")
    choisir(N + 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(screen.getByTestId("position").textContent).toBe("17")
    choisir(N)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    expect(screen.getByTestId("position").textContent).toBe("17")
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })

  it("sur échec de N+1 masque N, propose de réessayer et garde le déplacement local", async () => {
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la planche" }))
    fetchMock.mockImplementation(async (url, options) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=a`
      ? Response.json({ error: "Échec fictif" }, { status: 500 }) : repondre(url, options))
    choisir(N + 1)
    await screen.findByRole("alert")
    expect(screen.queryByTestId("plan")).toBeNull()
    expect(screen.queryByText(`Culture ferme-a ${N}`)).toBeNull()
    fetchMock.mockImplementation(async (url, options) => repondre(url, options))
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(screen.getByTestId("position").textContent).toBe("17")
  })

  it.each(["invalide", "1999", "9999", "2026oops"])("corrige l'année URL %s sans requête invalide", async (valeur) => {
    window.localStorage.setItem("gleba_dashboard_year", anneeAMemoriser(N + 1))
    window.history.replaceState(null, "", `/jardin?annee=${valeur}&parcelle=a`)
    render(React.createElement(JardinPage))
    await waitFor(() => expect(window.location.search).toMatch(/annee=\d{4}/))
    await screen.findByTestId("plan")
    for (const [url] of appelsPlan()) {
      expect([String(N), String(N + 1)]).toContain(new URL(String(url), "http://localhost").searchParams.get("annee"))
    }
  })

  it("restaure la préférence du module sans charger d'abord l'année courante", async () => {
    window.history.replaceState(null, "", "/jardin?parcelle=a")
    window.localStorage.setItem("gleba_dashboard_year", anneeAMemoriser(N + 1))
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(appelsPlan().every(([url]) => new URL(String(url), "http://localhost").searchParams.get("annee") === String(N + 1))).toBe(true)
    expect(window.location.search).toContain(`annee=${N + 1}`)
  })

  it("un changement d'exploitation détruit les données et éditions précédentes, et ignore leurs réponses tardives", async () => {
    const page = render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la planche" }))
    const retard = differee<Response>()
    fetchMock.mockImplementation(async (url, options) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=a` ? retard.promise : repondre(url, options))
    choisir(N + 1)
    contexte.confirme = false
    page.rerender(React.createElement(JardinPage))
    expect(screen.queryByTestId("plan")).toBeNull()
    contexte.tenantId = "ferme-b"
    contexte.confirme = true
    fetchMock.mockImplementation(async (url, options) => repondre(url, options))
    page.rerender(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-b ${N + 1}`))
    expect(screen.getByTestId("position").textContent).toBe("2")
    await act(async () => retard.resolve(Response.json([planche(N + 1, "ferme-a")])))
    expect(screen.queryByText(/Culture ferme-a/)).toBeNull()
    expect(cultureAffichee()).toContain(`Culture ferme-b ${N + 1}`)
  })

  it("la création sur une autre parcelle relit cette parcelle avec la même année", async () => {
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    choisir(N + 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    fireEvent.click(screen.getAllByRole("button", { name: "Nouvelle planche" })[0])
    fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Planche créée" } })
    const selects = screen.getAllByRole("combobox", { name: "Parcelle de test" })
    fireEvent.change(selects[selects.length - 1], { target: { value: "b" } })
    fireEvent.click(screen.getByRole("button", { name: /^Créer$/ }))
    await waitFor(() => expect(appelsPlan().some(([url]) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=b`)).toBe(true))
  })

  it("le rattachement des orphelines recharge le plan et leur liste avec l'année choisie", async () => {
    fetchMock.mockImplementation(async (url, options) => {
      const u = new URL(String(url), "http://localhost")
      if (u.pathname === "/api/jardin") return Response.json(u.searchParams.get("parcelle") === "none" ? [{ id: "orpheline", nom: "Orpheline fictive" }] : [])
      return repondre(url, options)
    })
    render(React.createElement(JardinPage))
    choisir(N + 1)
    fireEvent.click(await screen.findByRole("button", { name: "Rattacher à Parcelle A" }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, options]) => String(url) === "/api/planches/orpheline" && options?.method === "PUT")).toBe(true))
    await waitFor(() => expect(appelsPlan().filter(([url]) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=none`).length).toBeGreaterThanOrEqual(2))
    expect(appelsPlan().filter(([url]) => String(url) === `/api/jardin?annee=${N + 1}&parcelle=a`).length).toBeGreaterThanOrEqual(2)
  })
})

// Contre-revue du 2026-12-26 — verrouiller le plan (`editable` faux) empêchait
// aussi de le parcourir, et le clic de souris n'y gardait pas la sélection.
describe("Plan 2D : accès en consultation (FB-MEN7W7)", () => {
  it("le plan se parcourt et se sélectionne ; déplacer un élément ne change rien et n'envoie rien", async () => {
    contexte.peutEcrire = false
    render(React.createElement(JardinPage))
    const plan = await screen.findByTestId("plan")
    expect(plan.dataset.parcourable).toBe("true")
    const avant = screen.getByTestId("position").textContent
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la planche" }))
    expect(screen.getByTestId("position").textContent).toBe(avant)
    await new Promise(r => setTimeout(r, 1_200))
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })

  it("ni « Réorg. » ni l'outil de l'image de fond, qui ne changeraient que l'écran", async () => {
    const gestes = () => ["Réorg.", "Déplacer l'image de fond"].flatMap((name) => screen.queryAllByRole("button", { name }))
    const page = render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    expect(gestes().length).toBeGreaterThanOrEqual(2)
    page.unmount()
    contexte.peutEcrire = false
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    expect(gestes()).toEqual([])
  })

  it("les détails d'un élément s'ouvrent verrouillés, et se referment", async () => {
    contexte.peutEcrire = false
    fetchMock.mockImplementation(async (url, options) => !options?.method && String(url).startsWith("/api/objets-jardin")
      ? Response.json(objetsFictifs) : repondre(url, options))
    render(React.createElement(ContexteDroitEcriture.Provider, { value: false }, React.createElement(JardinPage)))
    fireEvent.click(await screen.findByRole("button", { name: "Sélectionner Cabanon fictif" }))
    const details = within(screen.getByRole("region", { name: "Détails de la sélection du plan" }))
    expect(details.getByRole("status").textContent).toContain("en consultation")
    expect(details.getAllByRole("textbox").every(champ => champ.matches(":disabled"))).toBe(true)
    const fermer = details.getByRole("button", { name: "Désélectionner cet élément" })
    expect(fermer.matches(":disabled")).toBe(false)
    fireEvent.click(fermer)
    await waitFor(() => expect(screen.queryByRole("button", { name: "Désélectionner cet élément" })).toBeNull())
  })
})

describe("Plan 2D : recadrage et export", () => {
  it("« Recentrer » demande au plan de remettre aussi son défilement (D384)", async () => {
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    const plan = screen.getByTestId("plan")
    const avant = Number(plan.dataset.recadrage)
    fireEvent.click(screen.getByRole("button", { name: "Recentrer le plan" }))
    expect(Number(screen.getByTestId("plan").dataset.recadrage)).toBe(avant + 1)
  })

  it("l'image exportée emporte la police du plan, sinon ses noms prennent celle du navigateur (D357)", async () => {
    const feuille = document.createElement("style")
    feuille.textContent = '@font-face { font-family: "__geist_essai"; src: url("/_next/static/media/geist-essai.woff") format("woff"); font-weight: 100 900; }'
    document.head.appendChild(feuille)
    const serialiser = vi.spyOn(XMLSerializer.prototype, "serializeToString")
    // jsdom n'a ni URL d'objet ni chargement d'image : l'export s'arrête après la sérialisation.
    URL.createObjectURL = vi.fn(() => "blob:plan-fictif")
    URL.revokeObjectURL = vi.fn()
    try {
      render(React.createElement(JardinPage))
      await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
      fireEvent.click(screen.getByRole("button", { name: "Exporter le plan en PNG" }))
      await waitFor(() => expect(serialiser).toHaveBeenCalled())
      const xml = String(serialiser.mock.results[0]?.value)
      expect(xml).toMatch(/@font-face\{font-family:"__geist_essai";src:url\("data:[^"]+"\)/)
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/_next/static/media/geist-essai.woff"))).toBe(true)
    } finally {
      feuille.remove()
      Reflect.deleteProperty(URL, "createObjectURL")
      Reflect.deleteProperty(URL, "revokeObjectURL")
    }
  })

  it("l'image garde la taille du plan au clic, même s'il change pendant le chargement de la police (D357)", async () => {
    const feuille = document.createElement("style")
    feuille.textContent = '@font-face { font-family: "__geist_essai"; src: url("/_next/static/media/geist-essai.woff") format("woff"); font-weight: 100 900; }'
    document.head.appendChild(feuille)
    URL.createObjectURL = vi.fn(() => "blob:plan-fictif")
    URL.revokeObjectURL = vi.fn()
    // jsdom ne charge pas d'image et n'a pas de contexte 2D : l'image « se
    // charge » aussitôt, et la taille du canevas est relevée au dessin.
    const imageOrigine = Object.getOwnPropertyDescriptor(window, "Image")!
    Object.defineProperty(window, "Image", {
      configurable: true, writable: true,
      value: class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        set src(_adresse: string) { setTimeout(() => this.onload?.()) }
      },
    })
    const canevas: Array<[number, number]> = []
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      canevas.push([this.width, this.height])
      return null
    })
    let libererPolice: (() => void) | undefined
    fetchMock.mockImplementation(async (url, options) => {
      if (!String(url).endsWith("/_next/static/media/geist-essai.woff")) return repondre(url, options)
      await new Promise<void>(resoudre => { libererPolice = resoudre })
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "font/woff" } })
    })
    try {
      render(React.createElement(JardinPage))
      await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
      fireEvent.click(screen.getByRole("button", { name: "Exporter le plan en PNG" }))
      await waitFor(() => expect(libererPolice).toBeDefined())
      // Zoom pendant le chargement de la police : le plan affiché double.
      const svg = screen.getByTestId("plan").querySelector("svg")!
      Object.defineProperty(svg, "width", { configurable: true, value: { baseVal: { value: 640 } } })
      Object.defineProperty(svg, "height", { configurable: true, value: { baseVal: { value: 400 } } })
      libererPolice!()
      await waitFor(() => expect(canevas).toHaveLength(1))
      // 320 × 200 px au clic, agrandis deux fois pour l'image.
      expect(canevas[0]).toEqual([640, 400])
    } finally {
      feuille.remove()
      Object.defineProperty(window, "Image", imageOrigine)
      Reflect.deleteProperty(URL, "createObjectURL")
      Reflect.deleteProperty(URL, "revokeObjectURL")
    }
  })
})

/** Trois parcelles fictives, une mâche en place de juillet à octobre et une vivace. */
const mache = { ...planche(N).cultures[0], datePlantation: `${N}-07-01`, dateRecolte: `${N}-09-01`, finRecolte: `${N}-10-01`, espece: { ...planche(N).cultures[0].espece, id: "mache", nom: "Mâche" } }
const planchesFictives = [
  { ...planche(N), id: "p-a1", nom: "Planche A1", parcelleGeoId: "a", cultures: [mache] },
  { ...planche(N), id: "p-a2", nom: "Planche A2", parcelleGeoId: "a", cultures: [] },
  { ...planche(N), id: "p-b1", nom: "Planche B1", parcelleGeoId: "b", cultures: [{ ...mache, id: 2 }] },
]
const arbresFictifs = [{ id: 1, nom: "Pommier fictif", type: "fruitier", posX: 1, posY: 1, envergure: 2, gpsLat: null, gpsLng: null, parcelleGeoId: "a" }]
const objetsFictifs = [{ id: 7, nom: "Cabanon fictif", type: "cabanon", posX: 1, posY: 1, largeur: 2, longueur: 2, rotation2D: 0, couleur: null, parcelleGeoId: "a" }]
/** `panne` : parcelles dont les couches arbres et objets répondent `status`. */
function serveur(panne: string[] = [], status = 503) {
  fetchMock.mockImplementation(async (url, options) => {
    const u = new URL(String(url), "http://localhost")
    const parcelle = u.searchParams.get("parcelle") ?? "all"
    const filtrer = <T extends { parcelleGeoId: string }>(rows: T[]) => Response.json(rows.filter(r => parcelle === "all" || r.parcelleGeoId === parcelle))
    if (options?.method || u.pathname === "/api/carte") return repondre(url, options)
    if (u.pathname === "/api/jardin") return filtrer(planchesFictives)
    if (u.pathname === "/api/arbres" || u.pathname === "/api/objets-jardin") {
      if (panne.includes(parcelle)) return Response.json({ error: "Panne fictive" }, { status })
      return u.pathname === "/api/arbres" ? filtrer(arbresFictifs) : filtrer(objetsFictifs)
    }
    return Response.json([])
  })
}
const choisirParcelle = (id: string) => fireEvent.change(screen.getByRole("combobox", { name: "Parcelle de test" }), { target: { value: id } })
const choisirJour = (rang: number) => fireEvent.change(screen.getByLabelText("Date affichée sur le plan"), { target: { value: String(rang) } })
const saison = () => (screen.getByRole("combobox", { name: "Saison" }) as HTMLSelectElement).value
const statistique = (nom: string | RegExp) => screen.getByText(nom).nextElementSibling?.textContent

describe("Plan 2D : saison, date et adresse (FB-USFJJD)", () => {
  it("ouvre la date de l'adresse, et sa saison l'emporte ; la vue 3D reçoit les trois paramètres", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a&date=${N + 1}-07-14`)
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(saison()).toBe(String(N + 1))
    expect(screen.getByText(new RegExp(`14 juil\\. ${N + 1}`))).toBeTruthy()
    expect(appelsPlan().every(([url]) => String(url).includes(`annee=${N + 1}&`))).toBe(true)
    expect(screen.getByRole("link", { name: "Ouvrir la vue 3D" }).getAttribute("href"))
      .toBe(`/jardin/3d?annee=${N + 1}&parcelle=a&date=${N + 1}-07-14`)
  })

  it("« +1 an » fait suivre la saison, la requête et l'adresse ; la saison garde le jour et le mois", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a&date=${N}-07-14`)
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getByRole("button", { name: "+1 an" }))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(saison()).toBe(String(N + 1))
    expect(window.location.search).toBe(`?annee=${N + 1}&parcelle=a&date=${N + 1}-07-14`)
    choisir(N - 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N - 1}`))
    expect(window.location.search).toContain(`date=${N - 1}-07-14`)
    fireEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    expect(window.location.search).toBe(`?annee=${N}&parcelle=a`)
  })

  it("projette au-delà des saisons du module sans perdre la saison", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N + 5}&parcelle=a&date=${N + 5}-07-14`)
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getByRole("button", { name: "+1 an" }))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 6}`))
    expect(saison()).toBe(String(N + 6))
  })
})

describe("Plan 2D : couches arbres et objets par parcelle (FB-UVVOEE)", () => {
  it("n'affiche jamais les couches d'une autre parcelle, nomme l'échec et réessaie", async () => {
    serveur(["b"])
    render(React.createElement(JardinPage))
    await screen.findByText("Pommier fictif")
    choisirParcelle("b")
    const alerte = await screen.findByRole("alert")
    await waitFor(() => expect(alerte.textContent).toContain("les arbres et les objets"))
    expect(await screen.findByTestId("plan")).toBeTruthy()
    expect(screen.queryByText("Pommier fictif")).toBeNull()
    expect(screen.queryByText("Cabanon fictif")).toBeNull()
    expect(screen.queryByText("Surface canopée")).toBeNull()
    serveur()
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })

  it("un membre sans accès au verger n'a pas d'arbres à relire", async () => {
    serveur(["a"], 403)
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    const alerte = await screen.findByRole("alert")
    expect(alerte.textContent).toContain("les objets")
    expect(alerte.textContent).not.toContain("les arbres")
  })

  it("enregistre le seul arbre déplacé quand sa couche est vidée puis en échec", async () => {
    serveur(["b"])
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer Pommier fictif" }))
    choisirParcelle("b")
    await screen.findByRole("alert")
    const ecritures = () => fetchMock.mock.calls.filter(([, options]) => options?.method)
    await waitFor(() => expect(ecritures()).toHaveLength(1), { timeout: 3000 })
    expect(ecritures()[0][0]).toBe("/api/arbres/1")
    expect(ecritures()[0][1]?.method).toBe("PUT")
    expect(JSON.parse(String(ecritures()[0][1]?.body))).toMatchObject({ posX: 9, posY: 9 })
  })
})

describe("Plan 2D : légende, compteurs et sélection de la vue", () => {
  it("légende et « Cultivées » suivent la date affichée (FB-FUFTFD)", async () => {
    serveur()
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=all&date=${N}-08-01`)
    render(React.createElement(JardinPage))
    expect(await screen.findByRole("button", { name: /Mâche/ })).toBeTruthy()
    expect(statistique(/^Cultivées/)).toBe("2")
    choisirJour(0)
    expect(screen.queryByRole("button", { name: /Mâche/ })).toBeNull()
    expect(statistique(/^Cultivées/)).toBe("0")
  })

  it("la sélection de groupe se limite à la parcelle affichée et ne revient pas (FB-10CE71)", async () => {
    serveur()
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=all&date=${N}-08-01`)
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: /Mâche/ }))
    expect(screen.getByText("Glissez pour déplacer le groupe")).toBeTruthy()
    choisirParcelle("b")
    expect(await screen.findByDisplayValue("Planche B1")).toBeTruthy()
    expect(screen.queryByText("Glissez pour déplacer le groupe")).toBeNull()
    choisirParcelle("none")
    expect(await screen.findByText("Cliquez sur un élément pour voir ses détails")).toBeTruthy()
    await screen.findByText("Aucun élément sur cette parcelle")
    choisirParcelle("all")
    await screen.findByRole("button", { name: /Mâche/ })
    expect(screen.getByText("Cliquez sur un élément pour voir ses détails")).toBeTruthy()
  })
})

describe("Plan 2D : rien ne se perd à l'enregistrement", () => {
  const ecritures = (chemin: string) => fetchMock.mock.calls.filter(([url, options]) => String(url) === chemin && options?.method === "PUT")
  const attendre = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)) })
  // Le bandeau du plan : les messages passagers d'un test peuvent survivre au suivant.
  const bandeau = async () => (await screen.findByRole("alert", {}, { timeout: 3000 })).textContent
  /** Les lectures passent ; chaque écriture suit `ecrire`. */
  function ecrire(reponse: (url: string) => Response | Promise<Response>) {
    fetchMock.mockImplementation(async (url, options) => {
      if (options?.method) return reponse(String(url))
      const u = new URL(String(url), "http://localhost")
      return u.pathname === "/api/arbres" && u.searchParams.get("parcelle") !== "none" ? Response.json(arbresFictifs) : repondre(url, options)
    })
  }

  it("un refus nomme l'élément et sa raison, garde les autres et ne repart qu'à la modification suivante", async () => {
    ecrire(url => url === "/api/planches/planche-fictive"
      ? Response.json({ error: "La largeur d'une planche ne peut pas dépasser 10 m" }, { status: 400 })
      : Response.json({ id: 1 }))
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer Pommier fictif" }))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    expect(await bandeau()).toBe("Non enregistré : planche « Planche témoin »La largeur d'une planche ne peut pas dépasser 10 m")
    // Le même envoi serait refusé chaque seconde.
    await attendre(2600)
    expect(ecritures("/api/planches/planche-fictive")).toHaveLength(1)
    expect(await bandeau()).toContain("Planche témoin")
    fireEvent.click(screen.getByRole("button", { name: "Déplacer la planche" }))
    await waitFor(() => expect(ecritures("/api/planches/planche-fictive")).toHaveLength(2), { timeout: 3000 })
    // L'arbre, accepté la première fois, n'est pas renvoyé.
    expect(ecritures("/api/arbres/1")).toHaveLength(1)
  }, 12_000)

  it("supprimer l'élément refusé efface aussi le message", async () => {
    let supprimee = false
    fetchMock.mockImplementation(async (url, options) => {
      if (options?.method === "DELETE") { supprimee = true; return Response.json({ success: true }) }
      if (options?.method) return Response.json({ error: "La largeur d'une planche ne peut pas dépasser 10 m" }, { status: 400 })
      return supprimee && String(url).startsWith("/api/jardin") ? Response.json([]) : repondre(url, options)
    })
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    expect(await bandeau()).toContain("Non enregistré : planche « Planche témoin »")
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Culture ferme-a ${N}`) }))
    fireEvent.click(await screen.findByRole("button", { name: "Supprimer la planche" }))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull(), { timeout: 4000 })
  }, 12_000)

  it("sans réseau, le dit, garde la modification et la renvoie au retour de la connexion", async () => {
    let coupe = true
    ecrire(() => { if (coupe) throw new TypeError("Pas de connexion au serveur. Réessayez."); return Response.json({ id: "planche-fictive" }) })
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    expect(await bandeau()).toContain("Vos modifications restent affichées")
    // Nouvel essai espacé, et non chaque seconde.
    await attendre(2500)
    expect(ecritures("/api/planches/planche-fictive")).toHaveLength(1)
    coupe = false
    await waitFor(() => expect(ecritures("/api/planches/planche-fictive")).toHaveLength(2), { timeout: 8000 })
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(screen.getByTestId("position").textContent).toBe("17")
  }, 14_000)

  it("quitter le plan aussitôt après un geste enregistre ce geste", async () => {
    const page = render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    page.unmount()
    expect(ecritures("/api/planches/planche-fictive")).toHaveLength(1)
    expect(JSON.parse(String(ecritures("/api/planches/planche-fictive")[0][1]?.body))).toMatchObject({ posX: 17, posY: 8 })
  })

  it("quitter le plan sans réseau : la perte est dite sur l'écran suivant", async () => {
    ecrire(() => { throw new TypeError("Pas de connexion au serveur. Réessayez.") })
    render(React.createElement(Toaster))
    const page = render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    page.unmount()
    expect(await screen.findByText(/vos dernières modifications sont à refaire/)).toBeTruthy()
  })

  it("fermer l'onglet aussi, par un envoi qui survit à la page", async () => {
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    act(() => { window.dispatchEvent(new Event("pagehide")) })
    expect(ecritures("/api/planches/planche-fictive")[0]?.[1]?.keepalive).toBe(true)
  })

  it("changer d'exploitation n'envoie jamais le geste en attente", async () => {
    const page = render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Déplacer la planche" }))
    contexte.confirme = false
    page.rerender(React.createElement(JardinPage))
    contexte.tenantId = "ferme-b"
    contexte.confirme = true
    page.rerender(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-b ${N}`))
    page.unmount()
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })
})

describe("Plan 2D : fond et parcelles illisibles", () => {
  it("une image de fond ou des parcelles non lues ne passent pas pour absentes", async () => {
    let panne = true
    const relire = vi.fn()
    fondMock.valeur = { fond: null, erreur: true, recharger: relire }
    fetchMock.mockImplementation(async (url, options) => String(url) === "/api/carte" && panne
      ? Response.json({ error: "Panne fictive" }, { status: 503 }) : repondre(url, options))
    render(React.createElement(JardinPage))
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("les parcelles et l'image de fond"))
    panne = false
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Réessayer" }))
    expect(relire).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByRole("alert").textContent).not.toContain("les parcelles"))
    expect(screen.getByRole("combobox", { name: "Parcelle de test" })).toBeTruthy()
  })

  it("un envoi d'image coupé par le réseau est dit", async () => {
    fondMock.valeur = { fond: null, televerserImage: async () => { throw new TypeError("Pas de connexion au serveur. Réessayez.") } }
    const { baseElement } = render(React.createElement(React.Fragment, null, React.createElement(JardinPage), React.createElement(Toaster)))
    await screen.findByTestId("plan")
    fireEvent.click(screen.getAllByRole("button", { name: "Image de fond" })[0])
    const champ = baseElement.querySelector('input[type="file"]')!
    fireEvent.change(champ, { target: { files: [new File(["x"], "drone.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByText("Pas de connexion au serveur. Réessayez.")).toBeTruthy()
  })
})

describe("Plan 2D : parcelle d'un objet", () => {
  const comboboxes = (zone: HTMLElement) => within(zone).getAllByRole("combobox") as HTMLSelectElement[]
  const envois = (methode: string) => fetchMock.mock.calls.filter(([url, options]) => String(url).startsWith("/api/objets-jardin") && options?.method === methode)

  it("depuis « Toutes les parcelles », la création demande la parcelle au lieu de l'oublier", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=all`)
    serveur()
    render(React.createElement(React.Fragment, null, React.createElement(JardinPage), React.createElement(Toaster)))
    await screen.findByText("Pommier fictif")
    expect(await screen.findByRole("combobox", { name: "Parcelle de test" })).toBeTruthy()
    fireEvent.click(screen.getAllByRole("button", { name: "Objet" })[0])
    const fenetre = await screen.findByRole("dialog")
    fireEvent.click(within(fenetre).getByRole("button", { name: "Créer" }))
    expect(await screen.findByText("Parcelle à choisir")).toBeTruthy()
    expect(envois("POST")).toHaveLength(0)
    fireEvent.change(comboboxes(fenetre).at(-1)!, { target: { value: "b" } })
    fireEvent.click(within(fenetre).getByRole("button", { name: "Créer" }))
    await waitFor(() => expect(envois("POST")).toHaveLength(1))
    expect(JSON.parse(String(envois("POST")[0][1]?.body))).toMatchObject({ type: "allee", parcelleGeoId: "b" })
  })

  it("un objet sans parcelle se rattache depuis son panneau", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=all`)
    fetchMock.mockImplementation(async (url, options) => !options?.method && String(url).startsWith("/api/objets-jardin")
      ? Response.json([{ ...objetsFictifs[0], parcelleGeoId: null }]) : repondre(url, options))
    render(React.createElement(JardinPage))
    fireEvent.click(await screen.findByRole("button", { name: "Sélectionner Cabanon fictif" }))
    const panneau = await screen.findByRole("region", { name: "Détails de la sélection du plan" })
    await waitFor(() => expect(comboboxes(panneau)).toHaveLength(2))
    fireEvent.change(comboboxes(panneau)[1], { target: { value: "b" } })
    await waitFor(() => expect(envois("PUT")).toHaveLength(1), { timeout: 3000 })
    const corps = JSON.parse(String(envois("PUT")[0][1]?.body))
    expect(corps).toMatchObject({ parcelleGeoId: "b" })
    // Seul ce qui change part : la place, déplacée ailleurs entre-temps, n'est pas remise.
    expect(corps).not.toHaveProperty("posX")
  })
})

describe("Plan 2D : bâtiment à dessiner, demandé par l'élevage", () => {
  const envois = () => fetchMock.mock.calls.filter(([url, options]) => String(url).startsWith("/api/objets-jardin") && options?.method === "POST").map(([, options]) => JSON.parse(String(options!.body)))

  it("ouvre la fenêtre sur ce type, une seule fois", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a&ajouter=batiment`)
    const page = render(React.createElement(JardinPage))
    const fenetre = await screen.findByRole("dialog")
    expect((within(fenetre).getAllByRole("combobox")[0] as HTMLSelectElement).value).toBe("batiment")
    expect(window.location.search).toBe(`?annee=${N}&parcelle=a`)
    fireEvent.change(within(fenetre).getByLabelText(/^Nom/), { target: { value: "Chèvrerie fictive" } })
    fireEvent.click(within(fenetre).getByRole("button", { name: "Créer" }))
    await waitFor(() => expect(envois()).toHaveLength(1))
    expect(envois()[0]).toMatchObject({ type: "batiment", nom: "Chèvrerie fictive", parcelleGeoId: "a" })
    // Revenir sur la page ne rouvre pas la fenêtre.
    page.unmount()
    render(React.createElement(JardinPage))
    await screen.findByTestId("plan")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("prend la seule parcelle du compte, même lue après l'ouverture", async () => {
    window.history.replaceState(null, "", "/jardin?parcelle=all&ajouter=batiment")
    const carte = differee<Response>()
    fetchMock.mockImplementation(async (url, options) => String(url) === "/api/carte" ? carte.promise : repondre(url, options))
    render(React.createElement(JardinPage))
    const fenetre = await screen.findByRole("dialog")
    await act(async () => carte.resolve(Response.json([{ id: "seule", nom: "Parcelle seule", usage: "culture", geometry: "", _count: { planches: 1 } }])))
    fireEvent.click(within(fenetre).getByRole("button", { name: "Créer" }))
    await waitFor(() => expect(envois()).toHaveLength(1))
    expect(envois()[0]).toMatchObject({ type: "batiment", parcelleGeoId: "seule" })
  })

  it("en consultation, n'ouvre rien", async () => {
    contexte.peutEcrire = false
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a&ajouter=batiment`)
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("Plan 2D : place d'une nouvelle planche", () => {
  /** Crée une planche de 0,8 × `longueur` m sur la parcelle A et rend sa position envoyée. */
  async function creer(existantes: { posX: number; posY: number; longueur: number }[], longueur: string) {
    fetchMock.mockImplementation(async (url, options) => !options?.method && String(url).startsWith("/api/jardin") && String(url).endsWith("parcelle=a")
      ? Response.json(existantes.map((p, i) => ({ ...planche(N), id: `p${i}`, nom: `Rang ${i}`, largeur: 0.8, ...p })))
      : repondre(url, options))
    render(React.createElement(JardinPage))
    await waitFor(() => expect(screen.getAllByTestId("position")).toHaveLength(existantes.length))
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Parcelle de test" })).toBeTruthy())
    fireEvent.click(screen.getAllByRole("button", { name: "Nouvelle planche" })[0])
    fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Rang neuf" } })
    fireEvent.change(document.getElementById("planche-largeur")!, { target: { value: "0,8" } })
    fireEvent.change(document.getElementById("planche-longueur")!, { target: { value: longueur } })
    fireEvent.click(screen.getByRole("button", { name: /^Créer$/ }))
    const envoi = () => fetchMock.mock.calls.find(([url, options]) => String(url) === "/api/planches" && options?.method === "POST")
    await waitFor(() => expect(envoi()).toBeTruthy())
    return JSON.parse(String(envoi()![1]?.body)) as { posX: number; posY: number; longueur: number }
  }

  it("la troisième planche de 50 m ne recouvre pas la deuxième", async () => {
    const existantes = [{ posX: 0, posY: 0, longueur: 50 }, { posX: 0, posY: 50, longueur: 50 }]
    const neuve = await creer(existantes, "50")
    expect(neuve.longueur).toBe(50)
    const recouvre = existantes.some(p => Math.abs(p.posX - neuve.posX) < 0.8 && neuve.posY < p.posY + p.longueur && neuve.posY + 50 > p.posY)
    expect(recouvre).toBe(false)
    expect(Math.max(neuve.posX, neuve.posY)).toBeLessThanOrEqual(100)
  })

  it("une planche courte se pose toujours sous les autres", async () => {
    expect(await creer([{ posX: 0, posY: 0, longueur: 10 }], "10")).toMatchObject({ posX: 0, posY: 10.5 })
  })
})

describe("Plan 2D : manque d'arrosage", () => {
  // La culture que `planche()` montre, sans date : elle est déjà en place.
  const seche = culture("planche-fictive", reserve(40), { id: 1, datePlantation: null })
  const conseils = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith("/api/cultures/irriguer"))
  const eau = () => screen.getByTestId("plan").dataset.eau
  const boutonArrosage = () => screen.getAllByRole("button", { name: "Arrosage" })[0]
  const basculer = () => fireEvent.click(boutonArrosage())
  beforeEach(() => {
    fetchMock.mockImplementation(async (url, options) =>
      String(url).startsWith("/api/cultures/irriguer") ? Response.json(conseil([seche])) : repondre(url, options))
  })

  it("se voit dès l'ouverture : les planches, le total et la même action qu'ailleurs", async () => {
    render(React.createElement(JardinPage))
    await waitFor(() => expect(eau()).toBe("critique"))
    expect(conseils().map(([url]) => url)).toEqual([`/api/cultures/irriguer?annee=${N}`])
    expect(boutonArrosage().getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("status").textContent).toBe("1 planche à arroser\u00a0· 200\u00a0L")
    expect(window.location.search).toBe(`?annee=${N}&parcelle=a`)

    fireEvent.click(within(screen.getAllByRole("list", { name: "Planches à arroser" })[0]).getByRole("button"))
    const fiche = screen.getByRole("region", { name: "Arrosage de la planche" })
    expect(fiche.textContent).toContain("Apporter 200\u00a0L")
    expect(within(fiche).getByRole("link", { name: /Ouvrir Irriguer/ })).toBeTruthy()
    expect(within(fiche).getByRole("button", { name: "Noter un arrosage" })).toBeTruthy()

    basculer()
    expect(eau()).toBe("")
    expect(boutonArrosage().getAttribute("aria-pressed")).toBe("false")
    expect(screen.getByRole("status").textContent).toBe("")
    expect(screen.queryByRole("region", { name: "Arrosage de la planche" })).toBeNull()

    // Rallumé d'un clic : ce choix suit dans l'adresse et vers la vue 3D.
    basculer()
    await waitFor(() => expect(eau()).toBe("critique"))
    expect(screen.getByRole("link", { name: "Ouvrir la vue 3D" }).getAttribute("href")).toMatch(/&arrosage=1$/)
    await waitFor(() => expect(window.location.search).toBe(`?annee=${N}&parcelle=a&arrosage=1`))
  })

  it("sans droit d'écriture, se lit sans rien à noter", async () => {
    contexte.peutEcrire = false
    render(React.createElement(JardinPage))
    await waitFor(() => expect(eau()).toBe("critique"))
    fireEvent.click(within(screen.getAllByRole("list", { name: "Planches à arroser" })[0]).getByRole("button"))
    const fiche = screen.getByRole("region", { name: "Arrosage de la planche" })
    expect(fiche.textContent).toContain("Apporter 200\u00a0L")
    expect(within(fiche).queryByRole("button", { name: "Noter un arrosage" })).toBeNull()
  })

  it("reste éteint à la visite suivante une fois éteint", async () => {
    const page = render(React.createElement(JardinPage))
    await waitFor(() => expect(eau()).toBe("critique"))
    basculer()
    page.unmount()
    render(React.createElement(JardinPage))
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N}`))
    expect(eau()).toBe("")
    expect(boutonArrosage().getAttribute("aria-pressed")).toBe("false")
    expect(conseils()).toHaveLength(1)
  })

  it("tait un accès refusé tant qu'on n'appuie pas sur le bouton", async () => {
    fetchMock.mockImplementation(async (url, options) => String(url).startsWith("/api/cultures/irriguer")
      ? Response.json({ error: "La météo demande une autre formule.", code: "FORMULE_INSUFFISANTE" }, { status: 403 }) : repondre(url, options))
    render(React.createElement(JardinPage))
    await waitFor(() => expect(conseils()).toHaveLength(1))
    await act(async () => {})
    expect(boutonArrosage().getAttribute("aria-pressed")).toBe("false")
    expect(screen.queryByText("La météo demande une autre formule.")).toBeNull()
    basculer()
    expect((await screen.findAllByText("La météo demande une autre formule.")).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link", { name: "Voir l'abonnement" })[0].getAttribute("href")).toBe("/parametres?section=abonnement")
    expect(boutonArrosage().getAttribute("aria-pressed")).toBe("true")
  })

  it("rouvre le réglage de l'adresse et s'efface à une autre date, en le disant", async () => {
    window.history.replaceState(null, "", `/jardin?annee=${N}&parcelle=a&arrosage=1`)
    render(React.createElement(JardinPage))
    await waitFor(() => expect(eau()).toBe("critique"))
    choisir(N + 1)
    await waitFor(() => expect(cultureAffichee()).toContain(`Culture ferme-a ${N + 1}`))
    expect(eau()).toBe("")
    expect(screen.getByRole("status").textContent).toBe("L'arrosage est calculé pour aujourd'hui seulement.")
    expect(window.location.search).toContain("arrosage=1")
    expect(conseils()).toHaveLength(1)
    fireEvent.click(screen.getAllByRole("button", { name: "Revenir à aujourd'hui" })[0])
    await waitFor(() => expect(eau()).toBe("critique"))
  })
})
