// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { createElement, useState, type ChangeEvent } from "react"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { ChampDecimal, ChampNombre } from "./champ-decimal"

afterEach(cleanup)

/** Formulaire témoin : l'état garde une chaîne, comme les écrans convertis. */
function Temoin(props: { initiale?: string; recu: (v: string) => void; entier?: boolean; min?: string; max?: string; step?: string }) {
  const [valeur, setValeur] = useState(props.initiale ?? "")
  return createElement(ChampNombre, {
    "aria-label": "Quantité",
    value: valeur,
    entier: props.entier,
    min: props.min,
    max: props.max,
    step: props.step,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      props.recu(e.target.value)
      setValeur(e.target.value)
    },
  })
}

const champ = (c: HTMLElement) => c.querySelector("input") as HTMLInputElement

describe("ChampNombre : remplaçant d'un champ numérique natif", () => {
  it("est un champ texte à clavier décimal, jamais type=number", () => {
    const { container } = render(createElement(Temoin, { recu: vi.fn() }))
    expect(champ(container).type).toBe("text")
    expect(champ(container).getAttribute("inputmode")).toBe("decimal")
  })

  it("accepte la virgule : l'écran reçoit « 2.5 » et la saisie reste « 2,5 »", () => {
    const recu = vi.fn()
    const { container } = render(createElement(Temoin, { recu }))
    fireEvent.change(champ(container), { target: { value: "2," } })
    expect(recu).toHaveBeenLastCalledWith("2")
    expect(champ(container).value).toBe("2,")
    fireEvent.change(champ(container), { target: { value: "2,5" } })
    expect(recu).toHaveBeenLastCalledWith("2.5")
    expect(champ(container).value).toBe("2,5")
  })

  it("accepte aussi le point et rend vide une saisie illisible, comme un champ natif", () => {
    const recu = vi.fn()
    const { container } = render(createElement(Temoin, { recu }))
    fireEvent.change(champ(container), { target: { value: "43.2" } })
    expect(recu).toHaveBeenLastCalledWith("43.2")
    expect(champ(container).value).toBe("43.2")
    fireEvent.change(champ(container), { target: { value: "1,2,3" } })
    expect(recu).toHaveBeenLastCalledWith("")
    expect(champ(container).value).toBe("1,2,3")
    expect(champ(container).validity.valid).toBe(false)
  })

  it("arrête l'envoi d'une saisie illisible, même dans un formulaire en noValidate, et laisse passer le reste", () => {
    const envoye = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    const { container } = render(createElement("form", { noValidate: true, onSubmit: envoye },
      createElement(Temoin, { recu: vi.fn(), initiale: "48.2", max: "50" })))
    const formulaire = container.querySelector("form")!
    for (const [saisie, envois] of [["52,50.", 0], ["-", 0], ["12,5", 1], ["", 2], ["60", 3]] as const) {
      fireEvent.change(champ(container), { target: { value: saisie } })
      fireEvent.submit(formulaire)
      expect(envoye, saisie).toHaveBeenCalledTimes(envois)
    }
  })

  it("affiche la valeur de l'état et se réaligne quand elle change d'ailleurs", () => {
    const { container, rerender } = render(createElement(ChampNombre, { value: 7, onChange: vi.fn() }))
    expect(champ(container).value).toBe("7")
    rerender(createElement(ChampNombre, { value: 0, onChange: vi.fn() }))
    expect(champ(container).value).toBe("0")
    rerender(createElement(ChampNombre, { value: "", onChange: vi.fn() }))
    expect(champ(container).value).toBe("")
  })

  it("un nombre prérempli se lit avec la virgule, un nombre tapé reste comme il est tapé", () => {
    // « 9.715 » prérempli se lisait neuf mille sept cent quinze (vu le 2026-12-26).
    const { container } = render(createElement(Temoin, { recu: vi.fn(), initiale: "9.715" }))
    expect(champ(container).value).toBe("9,715")
    fireEvent.change(champ(container), { target: { value: "2.5" } })
    expect(champ(container).value).toBe("2.5")

    const Decimal = () => { const [v, setV] = useState("9.715"); return createElement(ChampDecimal, { value: v, onValeur: setV }) }
    cleanup()
    const decimal = render(createElement(Decimal)).container
    expect(champ(decimal).value).toBe("9,715")
    fireEvent.change(champ(decimal), { target: { value: "2.5" } })
    expect(champ(decimal).value).toBe("2.5")
  })

  it("un champ entier garde la virgule tapée et refuse la valeur, sans la changer en silence", () => {
    const recu = vi.fn()
    const { container } = render(createElement(Temoin, { recu, entier: true }))
    expect(champ(container).getAttribute("inputmode")).toBe("numeric")
    fireEvent.change(champ(container), { target: { value: "1,5" } })
    expect(champ(container).value).toBe("1,5")
    expect(recu).toHaveBeenLastCalledWith("1.5")
    expect(champ(container).validationMessage).toBe("Indiquez un nombre entier.")
    fireEvent.change(champ(container), { target: { value: "15" } })
    expect(champ(container).validity.valid).toBe(true)
  })

  it.each(["27,5", "27.5"])("« %s » collé dans un champ entier garde son refus, même si l'écran en a gardé 27 (FB-H5C4XZ)", (colle) => {
    /** Comme la densité d'une culture : l'état reçoit `parseInt`. */
    function Tronque() {
      const [valeur, setValeur] = useState<number | null>(28)
      return createElement(ChampNombre, { entier: true, value: valeur ?? "", onChange: (e: ChangeEvent<HTMLInputElement>) => setValeur(e.target.value ? parseInt(e.target.value) : null) })
    }
    const { container } = render(createElement(Tronque))
    fireEvent.change(champ(container), { target: { value: colle } })
    expect(champ(container).value).toBe(colle)
    expect(champ(container).validationMessage).toBe("Indiquez un nombre entier.")
    fireEvent.change(champ(container), { target: { value: "30" } })
    expect(champ(container).value).toBe("30")
    expect(champ(container).validity.valid).toBe(true)
  })

  it("champ entier dont l'état passe de 27,5 à 27 d'ailleurs (autre fiche chargée) : il montre 27", () => {
    const rendu = (value: number) => createElement(ChampNombre, { entier: true, value, onChange: () => {} })
    const { container, rerender } = render(rendu(27.5))
    expect(champ(container).value).toBe("27,5")
    rerender(rendu(27))
    expect(champ(container).value).toBe("27")
    expect(champ(container).validity.valid).toBe(true)
  })

  it("sans min, le pas ne bloque pas une valeur déjà enregistrée plus fine que lui", () => {
    const { container } = render(createElement(Temoin, { recu: vi.fn(), initiale: "0.075", step: "0.01" }))
    expect(champ(container).validity.valid).toBe(true)
  })

  it("une valeur négative légitime ouvre le clavier complet", () => {
    const { container } = render(createElement(ChampNombre, { negatif: true, value: "-0.37", onChange: vi.fn() }))
    expect(champ(container).getAttribute("inputmode")).toBe("text")
    expect(champ(container).value).toBe("-0,37")
  })

  it("garde les bornes : un formulaire refuse une valeur hors bornes, avec un message en français", () => {
    const { container } = render(createElement(Temoin, { recu: vi.fn(), min: "0", max: "10", step: "0.1" }))
    fireEvent.change(champ(container), { target: { value: "-2" } })
    expect(champ(container).validationMessage).toBe("La valeur doit être supérieure ou égale à 0.")
    expect(champ(container).getAttribute("aria-invalid")).toBe("true")
    fireEvent.change(champ(container), { target: { value: "2,5" } })
    expect(champ(container).validity.valid).toBe(true)
    expect(champ(container).getAttribute("aria-invalid")).toBeNull()
  })

  it("transmet le nom du champ et un type « number » aux gestionnaires génériques", () => {
    const recu = vi.fn()
    const { container } = render(createElement(ChampNombre, {
      name: "planWidth", value: "", onChange: (e: ChangeEvent<HTMLInputElement>) => recu(e.target.name, e.target.type, e.target.value),
    }))
    fireEvent.change(champ(container), { target: { value: "50,5" } })
    expect(recu).toHaveBeenCalledWith("planWidth", "number", "50.5")
  })
})
