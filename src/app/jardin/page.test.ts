// @vitest-environment jsdom

import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const contexte = vi.hoisted(() => ({ tenantId: "ferme-a", confirme: true }))
vi.mock("@/hooks/use-exploitation", () => ({
  useExploitation: () => ({ contexte: { tenantId: contexte.tenantId }, contexteConfirme: contexte.confirme }),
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
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => ({ fond: null }) }))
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
  GardenView: ({ planches, arbres, objets, onPlancheMove, onArbreMove, recadrage, eau }: {
    planches: { id: string; posX: number; cultures: { espece: { nom: string } }[] }[]
    arbres: { id: number; nom: string }[]
    objets: { id: number; nom: string }[]
    onPlancheMove: (id: string, x: number, y: number) => void
    onArbreMove: (id: number, x: number, y: number) => void
    recadrage?: number
    eau?: Map<string, { niveau: string | null }>
  }) => React.createElement("div", {
    "data-testid": "plan", "data-recadrage": recadrage ?? 0, "data-eau": eau ? [...eau.values()].map(e => e.niveau).join(",") : "",
  },
    // La famille que le plan hérite de `body` dans l'application (jsdom ne
    // calcule pas l'héritage de font-family).
    React.createElement("svg", { ref: tailleSvg, viewBox: "-1 -1 20 12", style: { fontFamily: '"__geist_essai", sans-serif' } }),
    [...arbres, ...objets].map(e => React.createElement("span", { key: e.nom }, e.nom)),
    arbres.map(a => React.createElement("button", { key: a.id, onClick: () => onArbreMove(a.id, 9, 9) }, `Déplacer ${a.nom}`)),
    planches.map(p =>
    React.createElement("div", { key: p.id },
      React.createElement("span", null, p.cultures.map(c => c.espece.nom).join(", ")),
      React.createElement("span", { "data-testid": "position" }, String(p.posX)),
      React.createElement("button", { onClick: () => onPlancheMove(p.id, 17, 8) }, "Déplacer la planche"),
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
  contexte.tenantId = "ferme-a"
  contexte.confirme = true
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
    window.localStorage.setItem("gleba_dashboard_year", String(N + 1))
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
    window.localStorage.setItem("gleba_dashboard_year", String(N + 1))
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
/** `panne` : parcelles dont les couches arbres et objets répondent 503. */
function serveur(panne: string[] = []) {
  fetchMock.mockImplementation(async (url, options) => {
    const u = new URL(String(url), "http://localhost")
    const parcelle = u.searchParams.get("parcelle") ?? "all"
    const filtrer = <T extends { parcelleGeoId: string }>(rows: T[]) => Response.json(rows.filter(r => parcelle === "all" || r.parcelleGeoId === parcelle))
    if (options?.method || u.pathname === "/api/carte") return repondre(url, options)
    if (u.pathname === "/api/jardin") return filtrer(planchesFictives)
    if (u.pathname === "/api/arbres" || u.pathname === "/api/objets-jardin") {
      if (panne.includes(parcelle)) return Response.json({ error: "Panne fictive" }, { status: 503 })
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
    // Sans droit d'écriture, rien à noter.
    expect(within(fiche).queryByRole("button", { name: "Noter un arrosage" })).toBeNull()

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
