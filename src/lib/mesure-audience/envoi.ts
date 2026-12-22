import { mesureAudienceRefusee } from "@/lib/consentement-cookies"
import { estPageMesuree } from "./pages"

/** Point de collecte et clé publique du site ; null si la mesure n'est pas réglée. */
function configuration() {
  const adresse = process.env.NEXT_PUBLIC_SYNALYSE_URL
  const cle = process.env.NEXT_PUBLIC_SYNALYSE_CLE
  if (!adresse || !cle || !/^[0-9a-z]{8,64}$/i.test(cle)) return null
  try {
    const url = new URL(adresse)
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null
    if (!url.pathname.endsWith("/")) url.pathname += "/"
    return { endpoint: new URL("i", url).href, cle }
  } catch {
    return null
  }
}

/** Site d'où vient le visiteur, réduit à son origine ; rien pour un accès direct ou une page de Gleba. */
function origineExterne(): string | undefined {
  try {
    const { origin, protocol } = new URL(document.referrer)
    // Le chemin d'un référent, ou un référent interne, peut contenir une donnée privée.
    return origin !== window.location.origin && ["http:", "https:"].includes(protocol) ? origin : undefined
  } catch {
    return undefined
  }
}

/**
 * Une page vue pour Synalyse : aucune bibliothèque, aucun cookie, rien d'écrit
 * dans le navigateur, aucun identifiant de visiteur. Synalyse n'enregistre pas
 * l'adresse IP. Format des envois : https://github.com/GMS64260/synalyse
 */
export function envoyerPageVue(chemin: string): boolean {
  if (!estPageMesuree(chemin) || mesureAudienceRefusee()) return false
  const navigateur = navigator as Navigator & { globalPrivacyControl?: boolean }
  if (["1", "yes"].includes(navigateur.doNotTrack || "") || navigateur.globalPrivacyControl) return false
  const config = configuration()
  if (!config) return false

  // Une chaîne part en text/plain : aucune requête préalable, aucune réponse à lire.
  void fetch(config.endpoint, {
    method: "POST",
    body: JSON.stringify({
      k: config.cle,
      l: navigateur.language,
      // Ni titre, ni paramètres, ni fragment : ils peuvent contenir une donnée privée.
      e: [{ t: "pageview", u: `${window.location.origin}${chemin}`, r: origineExterne() }],
    }),
    mode: "no-cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => { /* Une panne de mesure ne bloque jamais la navigation. */ })
  return true
}
