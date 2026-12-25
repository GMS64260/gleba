// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { alertDialog, confirmDialog } from "@/lib/global-dialog"
import { GlobalDialogHost } from "./global-dialog-host"

/**
 * Revue du 2026-12-21 : « OK » réglait la demande affichée puis, à la fermeture
 * de la fenêtre, faisait disparaître la suivante sans la montrer ni lui
 * répondre. Une alerte sanitaire sur deux restait donc invisible.
 */
beforeEach(() => { render(createElement(GlobalDialogHost)) })
afterEach(cleanup)

const cliquer = async (bouton: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: bouton })) }) }

describe("dialogues globaux", () => {
  it("affiche chaque demande d'une file, dans l'ordre, et répond à chacune", async () => {
    const reponses: string[] = []
    act(() => {
      for (const n of [1, 2, 3, 4]) void alertDialog(`Alerte ${n}`).then(() => reponses.push(`alerte ${n}`))
      void confirmDialog("Question 5", { confirmLabel: "Oui" }).then((r) => reponses.push(`question 5 : ${r}`))
    })
    for (const n of [1, 2, 3, 4]) {
      expect(await screen.findByText(`Alerte ${n}`)).toBeTruthy()
      await cliquer("OK")
    }
    expect(await screen.findByText("Question 5")).toBeTruthy()
    await cliquer("Oui")
    await waitFor(() => expect(reponses).toEqual(["alerte 1", "alerte 2", "alerte 3", "alerte 4", "question 5 : true"]))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("annuler répond non, puis montre la demande suivante", async () => {
    const reponses: boolean[] = []
    act(() => {
      void confirmDialog("Supprimer ?").then((r) => reponses.push(r))
      void confirmDialog("Continuer ?", { confirmLabel: "Continuer" }).then((r) => reponses.push(r))
    })
    expect(await screen.findByText("Supprimer ?")).toBeTruthy()
    await cliquer("Annuler")
    expect(await screen.findByText("Continuer ?")).toBeTruthy()
    await cliquer("Continuer")
    await waitFor(() => expect(reponses).toEqual([false, true]))
  })
})
