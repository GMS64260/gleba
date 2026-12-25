/**
 * Retour du lien reçu par courriel sur la page de connexion : chaque message
 * doit mener à un geste possible.
 */
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const adresse = vi.hoisted(() => ({ requete: "" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(adresse.requete),
}))
vi.mock("next-auth/react", () => ({ signIn: vi.fn() }))

import { LoginForm } from "./LoginForm"

const page = (requete: string) => {
  adresse.requete = requete
  return renderToStaticMarkup(createElement(LoginForm)).replace(/&#x27;/g, "'")
}

describe("page de connexion après un lien de vérification", () => {
  // Se réinscrire est refusé (« Un compte avec cet email existe déjà »). Le
  // nouveau lien se demande après une connexion refusée pour adresse non vérifiée.
  it("lien expiré : invite à se connecter pour recevoir un nouveau lien, pas à se réinscrire", () => {
    const html = page("verify=expired")
    expect(html).toContain("a expiré")
    expect(html).toContain("Connectez-vous avec votre mot de passe")
    expect(html).toContain("nouveau lien")
    expect(html).not.toContain("Inscrivez-vous à nouveau")
  })

  // Le jeton est effacé dès la vérification : un second clic arrive ici aussi.
  it("lien déjà utilisé ou remplacé : dit d'essayer de se connecter", () => {
    const html = page("verify=invalid")
    expect(html).toContain("déjà servi")
    expect(html).toContain("Connectez-vous")
  })
})
