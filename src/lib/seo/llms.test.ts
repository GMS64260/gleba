import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import PageAssistant from "@/app/(marketing)/assistant-ia-agricole/page"
import { FORMULES, GRATUIT, MOIS_ESSAI } from "@/lib/abonnement/catalogue"
import { estPageMesuree } from "@/lib/mesure-audience/pages"

import { presentation } from "./llms"
import { PAGES } from "./pages"

describe("présentation de Gleba pour les assistants (/llms.txt)", () => {
  const texte = presentation()

  it("cite chaque page de la vitrine une fois, avec son titre et son résumé", () => {
    for (const { href, titre, resume } of PAGES) {
      expect(texte.split(`(https://gleba.fr${href})`), href).toHaveLength(2)
      expect(texte).toContain(`[${titre}]`)
      expect(texte).toContain(resume)
    }
  })

  it("donne le prix, l'essai et le contenu du catalogue en vigueur", () => {
    expect(texte).toContain(`${FORMULES.complet.prix} € HT par mois`)
    expect(texte).toContain(`${MOIS_ESSAI} mois d'essai`)
    for (const ligne of [...GRATUIT.inclus, ...FORMULES.complet.inclus]) expect(texte).toContain(ligne)
    expect(texte).not.toMatch(/undefined|null|NaN/)
  })

  it("mène à la section de la page qui dit comment connecter une application", () => {
    const page = renderToStaticMarkup(createElement(PageAssistant))
    // Même ancre pour qui ouvre l'adresse /mcp dans un navigateur.
    expect(texte).toContain("(https://gleba.fr/assistant-ia-agricole#connecter-une-application)")
    expect(page.split('id="connecter-une-application"')).toHaveLength(2)
    for (const source of [texte, page]) expect(source).toContain("https://gleba.fr/mcp")
  })

  it("ne promet pas la gratuité à vie du service hébergé", () => {
    expect(texte).not.toMatch(/pour toujours|à vie|sans limite de durée/i)
  })
})

describe("mesure d'audience", () => {
  it("couvre chaque page de la vitrine, et rien des écrans privés", () => {
    for (const { href } of PAGES) expect(estPageMesuree(href), href).toBe(true)
    expect(estPageMesuree("/maraichage")).toBe(false)
    expect(estPageMesuree("/comptabilite")).toBe(false)
  })
})
