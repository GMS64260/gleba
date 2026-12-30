import { readFileSync } from "node:fs"
import path from "node:path"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import postcss, { type Root } from "postcss"
import tailwindcss from "tailwindcss"
import loadConfig from "tailwindcss/loadConfig"
import { beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof React>()
  return { ...actual, useState: vi.fn(actual.useState) }
})
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => ({ fond: null, loading: false }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: true }) }))
vi.mock("@/components/garden/garden3d", () => ({ Garden3DView: () => null }))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({ PluviometriePlanche: () => null }))
vi.mock("@/hooks/use-lecture-plan", () => ({ useLecturePlan: () => ({ active: false, enAttente: false, lire() {}, arreter() {} }) }))

import Jardin3DPage from "./page"

let css: Root
beforeAll(async () => {
  const config = loadConfig(path.resolve("tailwind.config.ts"))
  const sources = ["./page.tsx", "../../../components/garden/frise/FriseTemps.tsx"].map(f => readFileSync(new URL(f, import.meta.url), "utf8"))
  const result = await postcss([
    tailwindcss({ ...config, content: sources.map(raw => ({ raw, extension: "tsx" })) }),
  ]).process("@tailwind utilities;", { from: undefined })
  css = result.root
})

/** Dernière règle compilée de cette classe, et son rang dans la feuille : la suivante l'emporte. */
function declaration(classe: string, propriete: string) {
  const selector = `.${classe.replace(/[^\w-]/g, signe => signe === "," ? "\\2c " : `\\${signe}`)}`
  let trouvee: { valeur: string; media?: string; rang: number } | undefined
  let rang = 0
  css.walkRules((rule) => {
    rang++
    if (rule.selector !== selector) return
    rule.walkDecls(propriete, (decl) => {
      const media = rule.parent?.type === "atrule" && rule.parent.name === "media" ? rule.parent.params : undefined
      trouvee = { valeur: decl.value, media, rang }
    })
  })
  return trouvee
}

function rendreCarte() {
  // Seul le chargement initial est remplacé : la vraie page rend sa frise
  // avec un objet fictif, sans monter WebGL ni appeler le réseau.
  vi.mocked(React.useState).mockReturnValueOnce([
    { objets: [{ id: "objet-fictif", type: "serre" }], arbres: [], geometryParcelle: null, hemisphere: "nord", echecs: [] },
    vi.fn(),
  ])
  const html = renderToStaticMarkup(React.createElement(Jardin3DPage))
  expect(html).toContain("Année suivante")
  const carte = html.match(/<div data-panneau="" class="([^"]*)"><section aria-label="Frise de l&#x27;année" class="([^"]*)">/)
  expect(carte).not.toBeNull()
  return { conteneur: carte![1].split(" "), panneau: carte![2].split(" ") }
}

describe("frise de la vue 3D", () => {
  it("rend un fond blanc à 95 % dont la règle est réellement compilée", () => {
    const { panneau } = rendreCarte()
    const fond = panneau.find((classe) => classe.startsWith("bg-white/"))
    expect(fond).toBeDefined()
    expect(declaration(fond!, "background-color")?.valeur).toBe("rgb(255 255 255 / 0.95)")
  })

  it("réserve à droite 80 px pour la bulle d'assistance, qui ne grandit pas avec le texte, à toutes les tailles", () => {
    const { conteneur } = rendreCarte()
    expect(conteneur.filter(classe => /(^|:)!?p[rx]-/.test(classe))).toEqual(["pr-[80px]"])
    expect(declaration("pr-[80px]", "padding-right")).toMatchObject({ valeur: "80px", media: undefined })
  })

  it("en faible hauteur, garde cette place fiche ouverte : la carte passe sous la fiche au lieu de s'arrêter à côté", () => {
    for (const [propriete, large, bas] of [["padding-right", "md:pr-3", "pr-[80px]"], ["margin-right", "md:mr-[min(24rem,50%)]", "mr-0"]]) {
      const enFaibleHauteur = declaration(`[@media(max-height:500px)]:${bas}`, propriete)
      expect(enFaibleHauteur!.rang).toBeGreaterThan(declaration(large, propriete)!.rang)
    }
  })
})
