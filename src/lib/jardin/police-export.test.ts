// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { embarquerPolicePlan } from "./police-export"

// D357 : l'image SVG du PNG ne voit pas les polices de la page. La police du
// plan doit y être recopiée, sans quoi ses noms prennent celle du navigateur.
const NS = "http://www.w3.org/2000/svg"
let feuille: HTMLStyleElement
const fetchMock = vi.fn<(adresse: string | URL, init?: RequestInit) => Promise<Response>>(async () => new Response(new Uint8Array([1, 2, 3, 250]), { headers: { "content-type": "font/woff" } }))

beforeEach(() => {
  feuille = document.createElement("style")
  feuille.textContent = '@font-face { font-family: "__geist_essai"; src: url("/_next/static/media/geist-essai.woff") format("woff"); font-weight: 100 900; font-display: swap; }'
  document.head.appendChild(feuille)
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  feuille.remove()
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
})

function plan() {
  const svg = document.createElementNS(NS, "svg") as SVGSVGElement
  // Ce que le plan hérite de `body` (font-sans) dans l'application.
  svg.style.fontFamily = '"__geist_essai", "__geist_Fallback_essai", ui-sans-serif, sans-serif'
  document.body.appendChild(svg)
  return svg
}

describe("export PNG du plan — police", () => {
  it("recopie la police du plan en data URL dans l'image exportée", async () => {
    const source = plan()
    const clone = source.cloneNode(true) as SVGSVGElement
    expect(await embarquerPolicePlan(source, clone)).toBe(true)
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/_next\/static\/media\/geist-essai\.woff$/)
    const xml = new XMLSerializer().serializeToString(clone)
    expect(xml).toContain('@font-face{font-family:"__geist_essai";src:url("data:font/woff;base64,AQID+g==");font-weight:100 900')
    expect(clone.style.fontFamily).toContain("__geist_essai")
  })

  it("laisse l'export tel quel quand la police est introuvable", async () => {
    feuille.remove()
    const source = plan()
    const clone = source.cloneNode(true) as SVGSVGElement
    expect(await embarquerPolicePlan(source, clone)).toBe(false)
    expect(clone.querySelector("style")).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("renonce à une police qui tarde : l'export ne reste pas bloqué", async () => {
    vi.useFakeTimers()
    try {
      // Réseau lent : la police ne répond jamais, sauf à être abandonnée.
      fetchMock.mockImplementationOnce((_adresse, init) => new Promise((_resoudre, rejeter) => {
        init?.signal?.addEventListener("abort", () => rejeter(new DOMException("Police abandonnée", "AbortError")))
      }))
      const source = plan()
      const clone = source.cloneNode(true) as SVGSVGElement
      const issue = expect(embarquerPolicePlan(source, clone)).rejects.toThrow("Police abandonnée")
      await vi.advanceTimersByTimeAsync(5000)
      await issue
      expect(clone.querySelector("style")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
