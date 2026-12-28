// @vitest-environment jsdom
/** Un libellé sans `htmlFor` nomme le champ qui le suit (signalement du 2026-12-27). */
import { createElement as h, useState, type ReactNode } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
import { Input } from "./input"
import { Label } from "./label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select"

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const montrer = (...enfants: ReactNode[]) => render(h("div", null, ...enfants))
const lie = () => document.querySelector("label")!.htmlFor

describe("le champ qui suit", () => {
  it("prend le nom du libellé, unité comprise, et le reçoit au toucher", () => {
    montrer(h(Label, null, "Couvaison (j)"), h(Input, { placeholder: "21" }))
    const champ = screen.getByRole("textbox", { name: "Couvaison (j)" }) as HTMLInputElement
    expect((document.querySelector("label") as HTMLLabelElement).control).toBe(champ)
  })

  it("liste déroulante : c'est le bouton visible qui est nommé, pas son double caché", () => {
    render(h("form", null, h(Label, null, "Filière"), h(Select, { name: "filiere" }, h(SelectTrigger, null, h(SelectValue, { placeholder: "Choisir" })), h(SelectContent, null, h(SelectItem, { value: "lait" }, "Lait")))))
    expect(screen.getByRole("combobox", { name: "Filière" }).tagName).toBe("BUTTON")
  })

  it("une précision ou une aide entre les deux ne coupe pas le lien", () => {
    montrer(
      h("div", { key: "ligne" }, h(Label, null, "Acompte"), h("button", { type: "button", "aria-label": "Aide : acompte" }, "?")),
      h("p", { key: "note" }, "Non remboursable"), h(Input, { key: "champ" }),
    )
    expect(screen.getByRole("textbox", { name: "Acompte" })).toBeTruthy()
  })

  it("valeur et unité dans le même bloc : le libellé nomme la valeur", () => {
    montrer(h(Label, null, "Poids adulte"), h("div", null, h(Input, { type: "number" }), h("select", { "aria-label": "Unité" }, h("option", null, "kg"))))
    expect(screen.getByRole("spinbutton", { name: "Poids adulte" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Unité" })).toBeTruthy()
  })

  it("le lien suit le champ quand un choix en montre un autre", () => {
    const Bascule = () => {
      const [libre, setLibre] = useState(false)
      return h("div", null, h(Label, null, "Race"), libre ? h("textarea", null) : h(Input), h("button", { type: "button", onClick: () => setLibre(true) }, "Autre"))
    }
    render(h(Bascule))
    expect(screen.getByLabelText("Race").tagName).toBe("INPUT")
    fireEvent.click(screen.getByRole("button", { name: "Autre" }))
    expect(screen.getByLabelText("Race").tagName).toBe("TEXTAREA")
  })
})

describe("rien n'est relié à tort", () => {
  it("un `htmlFor` ou un `id` écrits restent tels quels", () => {
    montrer(h(Label, { htmlFor: "loin" }, "Client"), h(Input, { id: "pres" }), h(Input, { id: "loin" }))
    expect(lie()).toBe("loin")
    cleanup()
    montrer(h(Label, null, "Client"), h(Input, { id: "pres" }))
    expect(lie()).toBe("pres")
  })

  it("titre d'un groupe de cases : le toucher ne coche pas la première", () => {
    const cocher = vi.fn()
    montrer(h(Label, null, "Modules ouverts"), h("div", null, ...["Verger", "Élevage"].map((n) => h("input", { key: n, type: "checkbox", "aria-label": n, onChange: cocher }))))
    fireEvent.click(screen.getByText("Modules ouverts"))
    expect(cocher).not.toHaveBeenCalled()
    expect(lie()).toBe("")
  })

  it("titre de section, puis des champs qui ont leur propre libellé", () => {
    render(h("div", null,
      h("div", null, h(Label, null, "Filiation"), h("p", null, "Facultatif")),
      h("div", null, h("div", null, h(Label, null, "Mère"), h(Input)), h("div", null, h(Label, null, "Père"), h(Input))),
    ))
    expect(document.querySelectorAll("label")[0].htmlFor).toBe("")
    expect(screen.getByLabelText("Mère")).not.toBe(screen.getByLabelText("Père"))
  })

  it("deux libellés de suite : le second nomme le champ", () => {
    montrer(h(Label, { key: 1 }, "Rang"), h(Label, { key: 2 }, "Place"), h(Input, { key: 3 }))
    expect(screen.queryByLabelText("Rang")).toBeNull()
    expect(screen.getByLabelText("Place")).toBeTruthy()
  })

  it("un groupe de boutons n'est pas un champ, et le champ d'après n'est pas le sien", () => {
    render(h("div", null, h("div", null, h(Label, null, "Cible"), h("div", null, h("button", { type: "button" }, "Animal"), h("button", { type: "button" }, "Lot"))), h(Input, { "aria-label": "Volume" })))
    expect(lie()).toBe("")
  })

  it("une case posée dans le libellé garde son lien naturel", () => {
    montrer(h(Label, null, h("input", { type: "checkbox" }), "Actif"), h(Input))
    expect(lie()).toBe("")
    expect(screen.getByRole("checkbox", { name: "Actif" })).toBeTruthy()
  })
})
