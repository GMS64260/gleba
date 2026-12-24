import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ReactElement } from "react"

const simulation = vi.hoisted(() => ({
  chemin: "/tarifs",
  status: "unauthenticated",
  etats: [] as unknown[],
  index: 0,
  effets: [] as Array<() => unknown>,
}))
vi.mock("next/navigation", () => ({ usePathname: () => simulation.chemin }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: simulation.status }) }))
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useEffect: (effet: () => unknown) => { simulation.effets.push(effet) },
  useRef: (initial: unknown) => {
    const index = simulation.index++
    simulation.etats[index] ??= { current: initial }
    return simulation.etats[index]
  },
  useState: (initial: unknown) => {
    const index = simulation.index++
    if (!(index in simulation.etats)) simulation.etats[index] = initial
    return [simulation.etats[index], (valeur: unknown) => { simulation.etats[index] = valeur }]
  },
}))
vi.mock("@/components/ui/button", () => ({ Button: "button" }))
vi.mock("lucide-react", () => ({ Cookie: "svg", X: "svg" }))

import { MesureAudience } from "./MesureAudience"
import { OppositionMesureAudience } from "./OppositionMesureAudience"
import { CookieBanner } from "@/components/CookieBanner"
import { ACCORD_MESURE, CLE_CHOIX_COOKIES, CLE_VISITEUR_MESURE, DUREE_CHOIX_MS } from "@/lib/consentement-cookies"
import { estPageMesuree } from "@/lib/mesure-audience/pages"

function rendre<T>(composant: () => T): T {
  simulation.index = 0
  simulation.effets = []
  const resultat = composant()
  for (const effet of simulation.effets) effet()
  return resultat
}

type Element = ReactElement<{ children?: unknown; onClick?: () => Promise<void> | void }>
function trouverBouton(arbre: unknown, libelle: string): Element | undefined {
  if (Array.isArray(arbre)) {
    for (const enfant of arbre) {
      const bouton = trouverBouton(enfant, libelle)
      if (bouton) return bouton
    }
  } else if (arbre && typeof arbre === "object" && "props" in arbre) {
    const element = arbre as Element
    if (element.type === "button" && element.props.children === libelle) return element
    return trouverBouton(element.props.children, libelle)
  }
}

const requete = vi.fn<typeof fetch>()
const envoi = (appel = 0) => JSON.parse(String(requete.mock.calls[appel][1]?.body))
let stockage: Map<string, string>
beforeEach(() => {
  simulation.chemin = "/tarifs"
  simulation.status = "unauthenticated"
  simulation.etats = []
  stockage = new Map()
  vi.stubGlobal("localStorage", {
    getItem: (cle: string) => stockage.get(cle) ?? null,
    setItem: (cle: string, valeur: string) => { stockage.set(cle, valeur) },
    removeItem: (cle: string) => { stockage.delete(cle) },
  })
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    location: { origin: "https://gleba.example", search: "?token=secret", hash: "#secret" },
  }))
  vi.stubGlobal("navigator", { doNotTrack: "0", language: "fr-FR" })
  vi.stubGlobal("document", { referrer: "", title: "Titre privé à ne pas transmettre" })
  vi.stubGlobal("fetch", requete)
  requete.mockReset().mockResolvedValue({} as Response)
  vi.stubEnv("NEXT_PUBLIC_SYNALYSE_URL", "https://mesure.example/statistiques/")
  vi.stubEnv("NEXT_PUBLIC_SYNALYSE_CLE", "0123456789abcdef01234567")
  vi.stubEnv("NEXT_PUBLIC_SYNALYSE_CLE_ACCORD", "76543210fedcba9876543210")
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("mesure des seules pages publiques sans session", () => {
  it.each(["authenticated", "loading"])("aucun appel si la session est %s, même sur /confidentialite", (status) => {
    simulation.status = status
    for (const chemin of ["/", "/tarifs", "/aujourdhui", "/confidentialite"]) {
      simulation.chemin = chemin
      rendre(MesureAudience)
    }
    expect(requete).not.toHaveBeenCalled()
  })

  it.each([
    "/reset-password", "/reset-password/jeton", "/desabonnement", "/desabonnement/jeton",
    "/feedback", "/feedback/jeton", "/impersonation", "/impersonation/consume",
    "/aujourdhui", "/boutique/ferme/suivi/numero-prive",
  ])("aucun appel sur %s sans session", (chemin) => {
    simulation.chemin = chemin
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it("envoie une seule page vue sans cookie, paramètres, fragment, titre privé ou référent interne", () => {
    vi.stubGlobal("document", { referrer: "https://gleba.example/reset-password?token=secret" })
    rendre(MesureAudience)
    rendre(MesureAudience) // Réexécution d'effet, notamment en StrictMode.
    expect(requete).toHaveBeenCalledTimes(1)
    const [url, options] = requete.mock.calls[0]
    expect(url).toBe("https://mesure.example/statistiques/i")
    expect(options).toMatchObject({ method: "POST", credentials: "omit", mode: "no-cors", referrerPolicy: "no-referrer" })
    // Une chaîne, sans en-tête : text/plain, donc aucune requête préalable.
    expect(typeof options?.body).toBe("string")
    expect(options?.headers).toBeUndefined()
    expect(envoi()).toEqual({
      k: "0123456789abcdef01234567", l: "fr-FR",
      e: [{ t: "pageview", u: "https://gleba.example/tarifs" }],
    })
  })

  it("compte une nouvelle visite après un passage par une page exclue", () => {
    rendre(MesureAudience)
    simulation.chemin = "/feedback/jeton"
    rendre(MesureAudience)
    simulation.chemin = "/tarifs"
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(2)
  })

  it("ne transmet que l'origine du référent externe", () => {
    vi.stubGlobal("document", { referrer: "https://recherche.example/prive?token=secret#fragment" })
    rendre(MesureAudience)
    expect(envoi().e[0].r).toBe("https://recherche.example")
    expect(String(requete.mock.calls[0][1]?.body)).not.toMatch(/secret|prive/)
  })

  it("cesse les appels après connexion et pendant la résolution de session", () => {
    rendre(MesureAudience)
    simulation.status = "loading"
    simulation.chemin = "/login"
    rendre(MesureAudience)
    simulation.status = "authenticated"
    rendre(MesureAudience)
    simulation.chemin = "/confidentialite"
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
  })

  it.each(["/boutique/ferme", "/boutique/ferme/produit/12", "/tarifs", "/videos/un-matin-a-la-ferme", "/"])("conserve la page publique %s", (chemin) => {
    expect(estPageMesuree(chemin)).toBe(true)
  })

  it.each(["1", "yes"])("respecte Ne pas me pister (%s)", (doNotTrack) => {
    vi.stubGlobal("navigator", { doNotTrack })
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it("respecte Global Privacy Control", () => {
    vi.stubGlobal("navigator", { globalPrivacyControl: true })
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it.each(["", "http://mesure.example/", "invalide", "https://login:secret@mesure.example/", "https://mesure.example/?token=secret"])("aucun appel avec URL absente ou invalide : %s", (adresse) => {
    vi.stubEnv("NEXT_PUBLIC_SYNALYSE_URL", adresse)
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it.each(["", "7", "clé du site", "0123456789abcdef/../"])("aucun appel avec clé de site absente ou invalide : %s", (cle) => {
    vi.stubEnv("NEXT_PUBLIC_SYNALYSE_CLE", cle)
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it("accepte une installation sans barre finale", () => {
    vi.stubEnv("NEXT_PUBLIC_SYNALYSE_URL", "https://mesure.example/statistiques")
    rendre(MesureAudience)
    expect(requete.mock.calls[0][0]).toBe("https://mesure.example/statistiques/i")
  })

  it("ne bloque pas la navigation si Synalyse est indisponible", async () => {
    requete.mockRejectedValue(new Error("Réseau indisponible"))
    expect(() => rendre(MesureAudience)).not.toThrow()
    await Promise.resolve()
  })
})

describe("opposition depuis les commandes réellement affichées", () => {
  it("un refus mémorisé interdit tout appel après rechargement", () => {
    stockage.set(CLE_CHOIX_COOKIES, JSON.stringify({ analytics: false }))
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it.each(["Tout refuser", "Enregistrer mes choix"])("%s bloque immédiatement, même si l'enregistrement serveur attend", async (libelle) => {
    rendre(CookieBanner)
    let arbre = rendre(CookieBanner)
    if (libelle === "Enregistrer mes choix") {
      trouverBouton(arbre, "Personnaliser")!.props.onClick!()
      arbre = rendre(CookieBanner)
    }
    let terminer!: (response: Response) => void
    requete.mockImplementation(() => new Promise((resolve) => { terminer = resolve }))
    const enregistrement = trouverBouton(arbre, libelle)!.props.onClick!()
    expect(JSON.parse(stockage.get(CLE_CHOIX_COOKIES)!)).toMatchObject({ analytics: false })
    simulation.etats = [] // Le tracker possède ses propres hooks.
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    expect(requete.mock.calls[0][0]).toBe("/api/cookie-consent")
    terminer({} as Response)
    await enregistrement
    simulation.etats = [] // Rechargement avec choix local conservé.
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
  })

  it("le bouton de confidentialité refuse sans requête de mesure et conserve les autres choix", () => {
    stockage.set(CLE_CHOIX_COOKIES, JSON.stringify({ marketing: false, personnalisation: true }))
    rendre(OppositionMesureAudience)
    const arbre = rendre(OppositionMesureAudience)
    trouverBouton(arbre, "M’opposer à la mesure d’audience")!.props.onClick!()
    expect(JSON.parse(stockage.get(CLE_CHOIX_COOKIES)!)).toEqual({ analytics: false, marketing: false, personnalisation: true })
    simulation.etats = []
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it("ne contourne pas un stockage inaccessible ou illisible", () => {
    stockage.set(CLE_CHOIX_COOKIES, "illisible")
    rendre(MesureAudience)
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("Stockage inaccessible") } })
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })
})

describe("mesure détaillée, seulement après accord", () => {
  const DETAIL = "76543210fedcba9876543210"
  const details = () => requete.mock.calls
    .filter(([url]) => String(url).endsWith("/i"))
    .map(([, options]) => JSON.parse(String(options?.body)))
    .filter((corps) => corps.k === DETAIL)
  const accepter = (date = new Date(), mesure: string | null = ACCORD_MESURE) =>
    stockage.set(CLE_CHOIX_COOKIES, JSON.stringify({ analytics: true, mesure, date: date.toISOString() }))

  it("sans choix, rien n'est envoyé en détail ni écrit dans le navigateur", () => {
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    expect(envoi()).not.toHaveProperty("d")
    expect(stockage.size).toBe(0)
  })

  it("un accord donné pour la mesure anonyme n'ouvre qu'elle, sans faire revenir le bandeau", () => {
    accepter(new Date(), null)
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    expect(envoi()).not.toHaveProperty("d")
    expect(details()).toEqual([])
    expect(stockage.has(CLE_VISITEUR_MESURE)).toBe(false)
    simulation.etats = []
    rendre(CookieBanner)
    expect(rendre(CookieBanner)).toBeNull()
  })

  it("passé trois ans, le bandeau redemande un choix ; pas avant", () => {
    accepter(new Date(Date.now() - 1094 * 86_400_000), null)
    rendre(CookieBanner)
    expect(rendre(CookieBanner)).toBeNull()
    accepter(new Date(Date.now() - 1096 * 86_400_000), null)
    simulation.etats = []
    rendre(CookieBanner)
    expect(rendre(CookieBanner)).not.toBeNull()
  })

  it("un accord en cours ne fait pas revenir le bandeau ; périmé, il ne vaut plus rien", () => {
    accepter()
    rendre(CookieBanner)
    expect(rendre(CookieBanner)).toBeNull()
    accepter(new Date(Date.now() - DUREE_CHOIX_MS - 60_000))
    stockage.set(CLE_VISITEUR_MESURE, "ancien-numero")
    simulation.etats = []
    rendre(MesureAudience)
    expect(details()).toEqual([])
  })

  it("« Tout accepter » envoie aussitôt la page d'arrivée, avec sa campagne et rien d'autre de l'adresse", async () => {
    window.location.search = "?token=secret&utm_source=lettre&utm_campaign=noel&email=ana%40exemple.test"
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    simulation.etats = []
    rendre(CookieBanner)
    await trouverBouton(rendre(CookieBanner), "Tout accepter")!.props.onClick!()
    const [corps, ...autres] = details()
    expect(autres).toEqual([])
    expect(corps).toEqual({
      k: DETAIL, d: stockage.get(CLE_VISITEUR_MESURE), l: "fr-FR",
      e: [{ t: "pageview", u: "https://gleba.example/tarifs?utm_source=lettre&utm_campaign=noel" }],
    })
    expect(corps.d).toMatch(/^[0-9a-f-]{36}$/)
    expect(JSON.stringify(requete.mock.calls)).not.toMatch(/secret|ana%40|ana@/)
  })

  it("garde le même numéro d'une page à l'autre, à côté de la mesure anonyme", () => {
    accepter()
    rendre(MesureAudience)
    rendre(MesureAudience)
    simulation.chemin = "/"
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(4)
    expect(new Set(details().map((corps) => corps.d)).size).toBe(1)
  })

  it.each(["Tout refuser", "M’opposer à la mesure d’audience"])("%s efface le numéro et arrête les deux mesures", async (libelle) => {
    accepter()
    rendre(MesureAudience)
    expect(stockage.has(CLE_VISITEUR_MESURE)).toBe(true)
    if (libelle === "Tout refuser") stockage.delete(CLE_CHOIX_COOKIES)
    const composant = libelle === "Tout refuser" ? CookieBanner : OppositionMesureAudience
    simulation.etats = []
    rendre<unknown>(composant)
    await trouverBouton(rendre<unknown>(composant), libelle)!.props.onClick!()
    expect(stockage.has(CLE_VISITEUR_MESURE)).toBe(false)
    requete.mockClear()
    simulation.etats = []
    simulation.chemin = "/"
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })

  it("lever l'opposition ne rend que la mesure anonyme", () => {
    stockage.set(CLE_CHOIX_COOKIES, JSON.stringify({ analytics: false, marketing: true }))
    rendre(OppositionMesureAudience)
    trouverBouton(rendre(OppositionMesureAudience), "Autoriser la mesure sans cookie")!.props.onClick!()
    expect(JSON.parse(stockage.get(CLE_CHOIX_COOKIES)!)).toEqual({ marketing: true })
    simulation.etats = []
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    expect(details()).toEqual([])
  })

  it("sans seconde clé, l'accord n'écrit rien et n'envoie que la mesure anonyme", () => {
    vi.stubEnv("NEXT_PUBLIC_SYNALYSE_CLE_ACCORD", "")
    accepter()
    rendre(MesureAudience)
    expect(requete).toHaveBeenCalledTimes(1)
    expect(stockage.has(CLE_VISITEUR_MESURE)).toBe(false)
  })

  it("aucun détail une fois connecté, ni avec Ne pas me pister", () => {
    accepter()
    simulation.status = "authenticated"
    rendre(MesureAudience)
    simulation.status = "unauthenticated"
    vi.stubGlobal("navigator", { doNotTrack: "1" })
    rendre(MesureAudience)
    expect(requete).not.toHaveBeenCalled()
  })
})
