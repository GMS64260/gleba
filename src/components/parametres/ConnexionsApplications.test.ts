// @vitest-environment jsdom
/** Paramètres > Connexions : ce que l'écran promet, ce que le serveur refuse, et le jeton montré une seule fois. */
import { createElement, Fragment } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GlobalDialogHost } from "@/components/ui/global-dialog-host"
import { ConnexionsApplications } from "./ConnexionsApplications"

const ADRESSE = "https://gleba.test/mcp"
const CLAUDE = {
  id: "a1", genre: "accord", nom: "Claude", hote: "claude.ai", hoteRetour: "claude.ai", ecriture: true,
  jetonApercu: null, connecteeLe: "2026-12-25T10:00:00.000Z", derniereUtilisation: null,
}
const SAISIE = { id: "s1", application: "Claude", resume: "3 kg de tomates en S4", reussie: true, le: "2026-12-25T10:05:00.000Z", annulee: false, annulable: true, avertissement: null, obstacle: null }

let etat: Record<string, unknown>
let repondre: (methode: string, chemin: string) => Response | undefined
let envois: Array<[methode: string, chemin: string, corps?: unknown]>

const refus = (error: string, status: number) => Response.json({ error }, { status })
const bouton = (name: string | RegExp) => screen.findByRole("button", { name })
/** Répond dans la vraie fenêtre de confirmation. */
const choisir = async (name: string) => fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name }))
const ouvrir = () => render(createElement(Fragment, null, createElement(ConnexionsApplications), createElement(GlobalDialogHost)))

beforeEach(() => {
  etat = { adresse: ADRESSE, comprise: true, peutSaisir: true, applications: [CLAUDE], actions: [] }
  repondre = () => undefined
  envois = []
  vi.stubGlobal("fetch", vi.fn(async (chemin: string, init: RequestInit = {}) => {
    const methode = init.method ?? "GET"
    if (methode !== "GET") envois.push(init.body ? [methode, chemin, JSON.parse(String(init.body))] : [methode, chemin])
    return repondre(methode, chemin) ?? Response.json(etat)
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("lecture", () => {
  it("instance installée chez soi (404) : elle dit où la connexion existe, sans rien proposer", async () => {
    repondre = () => new Response("Page introuvable", { status: 404 })
    ouvrir()
    expect(await screen.findByText(/existe sur gleba\.fr/)).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("lecture impossible : « Réessayer » relit", async () => {
    repondre = () => refus("Panne", 500)
    ouvrir()
    const reessayer = await bouton("Réessayer")
    repondre = () => undefined
    fireEvent.click(reessayer)
    expect(await screen.findByText(ADRESSE)).toBeTruthy()
  })

  it("formule qui ne comprend pas la connexion : pas d’adresse ni de jeton, mais on peut encore déconnecter", async () => {
    etat = { ...etat, comprise: false }
    ouvrir()
    expect((await screen.findByRole("link", { name: "Voir mon abonnement" })).getAttribute("href")).toBe("/parametres?rubrique=abonnement")
    expect(screen.queryByText(ADRESSE)).toBeNull()
    expect(screen.queryByText("Jeton personnel")).toBeNull()
    expect(screen.getByRole("button", { name: "Déconnecter « Claude »" })).toBeTruthy()
  })
})

describe("membre en consultation", () => {
  it("aucun droit de saisie n’est proposé, ni pour une application ni pour un jeton", async () => {
    etat = { ...etat, peutSaisir: false }
    ouvrir()
    expect(await screen.findByText("Lecture seule")).toBeTruthy()
    expect(screen.queryByRole("switch")).toBeNull()
    fireEvent.click(await bouton("Créer le jeton"))
    await waitFor(() => expect(envois).toEqual([["POST", "/api/user/applications", { nom: "", ecriture: false }]]))
  })
})

describe("connecter une application", () => {
  it("copie refusée par le navigateur : le texte est sélectionné", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: () => Promise.reject(new Error("refusé")) } })
    ouvrir()
    fireEvent.click(await screen.findByRole("radio", { name: "Claude Code" }))
    fireEvent.click(await bouton("Copier la commande"))
    expect(await screen.findByText(/Copie impossible/)).toBeTruthy()
    expect(window.getSelection()?.toString()).toBe(`claude mcp add --transport http gleba ${ADRESSE}`)
  })
})

describe("applications connectées", () => {
  it("droit refusé par le serveur (démonstration) : son message tel quel, et l’interrupteur ne bouge pas", async () => {
    repondre = (methode) => (methode === "PATCH" ? refus("Refus de la démonstration.", 403) : undefined)
    ouvrir()
    const interrupteur = await screen.findByRole("switch", { name: "« Claude » peut saisir" })
    fireEvent.click(interrupteur)
    expect((await screen.findByRole("alert")).textContent).toBe("Refus de la démonstration.")
    expect(envois).toEqual([["PATCH", "/api/user/applications/a1", { ecriture: false }]])
    expect(interrupteur.getAttribute("aria-checked")).toBe("true")
  })

  it("déconnexion : renoncer n’envoie rien et rend le focus, confirmer retire l’application et le dit, à chaque fois", async () => {
    etat = { ...etat, applications: [CLAUDE, { ...CLAUDE, id: "a2" }] }
    ouvrir()
    const [premiere] = await screen.findAllByRole("button", { name: "Déconnecter « Claude »" })
    fireEvent.click(premiere)
    await choisir("La garder")
    await waitFor(() => expect(document.activeElement).toBe(premiere))
    expect(envois).toEqual([])

    for (const [id, restantes] of [["a1", [{ ...CLAUDE, id: "a2" }]], ["a2", []]] as const) {
      fireEvent.click(screen.getAllByRole("button", { name: "Déconnecter « Claude »" })[0])
      etat = { ...etat, applications: restantes }
      await choisir("Déconnecter")
      await waitFor(() => expect(document.activeElement?.textContent).toBe("« Claude » n’a plus accès à votre ferme."))
      expect(envois.at(-1)).toEqual(["DELETE", `/api/user/applications/${id}`])
      expect(screen.queryAllByRole("switch")).toHaveLength(restantes.length)
      ;(document.activeElement as HTMLElement).blur()
    }
    expect(envois).toHaveLength(2)
  })
})

describe("ce qu’elles ont noté", () => {
  it("annulation : la réponse du serveur est montrée, puis la saisie n’est plus à annuler", async () => {
    etat = { ...etat, actions: [SAISIE, { ...SAISIE, id: "s2", resume: "Vente refusée", reussie: false, annulable: false }] }
    repondre = (methode) => (methode === "DELETE" ? Response.json({ message: "Saisie annulée : 3 kg de tomates en S4" }) : undefined)
    ouvrir()
    const annuler = await screen.findAllByRole("button", { name: /^Annuler/ })
    expect(annuler).toHaveLength(1)
    fireEvent.click(annuler[0])
    etat = { ...etat, actions: [{ ...SAISIE, annulee: true, annulable: false }] }
    await choisir("Annuler la saisie")
    expect(await screen.findByText("Saisie annulée : 3 kg de tomates en S4")).toBeTruthy()
    expect(envois).toEqual([["DELETE", "/api/user/applications/saisies/s1", { avertissement: null }]])
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Annuler/ })).toBeNull())
  })

  it("corrigée depuis, la fiche le dit avant l’accord", async () => {
    etat = { ...etat, actions: [{ ...SAISIE, avertissement: "Elle a été corrigée depuis dans Gleba : 4 kg au lieu de 3 kg." }] }
    ouvrir()
    fireEvent.click(await screen.findByRole("button", { name: /^Annuler/ }))
    expect((await screen.findByRole("dialog")).textContent).toContain("4 kg au lieu de 3 kg")
    await choisir("La garder")
    expect(envois).toEqual([])
    // L'accord part avec ce qui a été lu : le serveur refuse s'il ne dit plus la même chose.
    fireEvent.click(await screen.findByRole("button", { name: /^Annuler/ }))
    await choisir("Annuler la saisie")
    await waitFor(() => expect(envois).toEqual([["DELETE", "/api/user/applications/saisies/s1", { avertissement: "Elle a été corrigée depuis dans Gleba : 4 kg au lieu de 3 kg." }]]))
  })

  it("retenue par une facture : la raison à la place du bouton", async () => {
    etat = { ...etat, actions: [{ ...SAISIE, annulable: false, obstacle: "Cette vente a été facturée depuis." }] }
    ouvrir()
    expect(await screen.findByText("Cette vente a été facturée depuis.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Annuler/ })).toBeNull()
  })

  it("annulation refusée : la raison du serveur, et on peut recommencer", async () => {
    etat = { ...etat, actions: [SAISIE] }
    repondre = (methode) => (methode === "DELETE" ? refus("Cette récolte est déjà vendue.", 409) : undefined)
    ouvrir()
    fireEvent.click(await bouton(/^Annuler/))
    await choisir("Annuler la saisie")
    expect((await screen.findByRole("alert")).textContent).toBe("Cette récolte est déjà vendue.")
    expect(await bouton(/^Annuler/)).toBeTruthy()
    // La fiche a pu changer depuis l'ouverture de la page : la liste est relue.
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([, init]) => !init?.method)).toHaveLength(2))
  })
})

describe("jeton personnel", () => {
  const JETON = "glb_jeton-d-essai"

  it("lecture seule d’avance ; montré une fois avec sa commande, puis retiré de la page", async () => {
    repondre = (methode) => (methode === "POST" ? Response.json({ id: "j1", jeton: JETON }, { status: 201 }) : undefined)
    ouvrir()
    fireEvent.change(await screen.findByLabelText("Nom, pour le reconnaître"), { target: { value: "Bureau" } })
    fireEvent.click(await bouton("Créer le jeton"))
    expect(await screen.findByText(JETON)).toBeTruthy()
    expect(envois).toEqual([["POST", "/api/user/applications", { nom: "Bureau", ecriture: false }]])
    expect(screen.getByText(`claude mcp add --transport http gleba ${ADRESSE} --header "Authorization: Bearer ${JETON}"`)).toBeTruthy()

    fireEvent.click(await bouton("J’ai copié le jeton"))
    expect(document.body.innerHTML).not.toContain(JETON)
    expect(await bouton("Créer le jeton")).toBeTruthy()
  })

  it("création refusée (démonstration) : le message du serveur, aucun jeton annoncé", async () => {
    repondre = (methode) => (methode === "POST" ? refus("Refus de la démonstration.", 403) : undefined)
    ouvrir()
    fireEvent.click(await bouton("Créer le jeton"))
    expect((await screen.findByRole("alert")).textContent).toBe("Refus de la démonstration.")
    expect(screen.queryByText(/Copiez ce jeton/)).toBeNull()
  })
})
