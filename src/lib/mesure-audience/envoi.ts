import { mesureAudienceRefusee, visiteurMesure } from "@/lib/consentement-cookies"
import { estPageMesuree } from "./pages"

/** Point de collecte et clé publique d'un site ; null si cette mesure n'est pas réglée. */
function configuration(cle: string | undefined) {
  const adresse = process.env.NEXT_PUBLIC_SYNALYSE_URL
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

const CAMPAGNE = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]

/** Campagne portée par l'adresse. Tout autre paramètre peut contenir une donnée privée : il est laissé. */
function campagne(): string {
  const recus = new URLSearchParams(window.location.search)
  const gardes = new URLSearchParams()
  for (const nom of CAMPAGNE) {
    const valeur = recus.get(nom)
    if (valeur) gardes.set(nom, valeur)
  }
  const texte = gardes.toString()
  return texte && `?${texte}`
}

function mesurable(chemin: string): boolean {
  if (!estPageMesuree(chemin) || mesureAudienceRefusee()) return false
  const navigateur = navigator as Navigator & { globalPrivacyControl?: boolean }
  return !["1", "yes"].includes(navigateur.doNotTrack || "") && !navigateur.globalPrivacyControl
}

function envoyer({ endpoint, cle }: { endpoint: string; cle: string }, adresse: string, visiteur?: string): true {
  // Une chaîne part en text/plain : aucune requête préalable, aucune réponse à lire.
  void fetch(endpoint, {
    method: "POST",
    body: JSON.stringify({
      k: cle,
      d: visiteur,
      l: navigator.language,
      // Ni titre, ni fragment : ils peuvent contenir une donnée privée.
      e: [{ t: "pageview", u: adresse, r: origineExterne() }],
    }),
    mode: "no-cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => { /* Une panne de mesure ne bloque jamais la navigation. */ })
  return true
}

/**
 * Une page vue pour Synalyse : aucune bibliothèque, aucun cookie, rien d'écrit
 * dans le navigateur, aucun identifiant de visiteur. Synalyse n'enregistre pas
 * l'adresse IP. Format des envois : https://github.com/GMS64260/synalyse
 */
export function envoyerPageVue(chemin: string): boolean {
  const config = mesurable(chemin) ? configuration(process.env.NEXT_PUBLIC_SYNALYSE_CLE) : null
  return config ? envoyer(config, `${window.location.origin}${chemin}`) : false
}

/**
 * La même page pour la mesure détaillée, un second site de Synalyse. Seulement
 * après l'accord donné dans le bandeau : elle porte un numéro gardé dans le
 * navigateur, et la campagne qui a amené le visiteur.
 */
export function envoyerPageDetaillee(chemin: string): boolean {
  const config = mesurable(chemin) ? configuration(process.env.NEXT_PUBLIC_SYNALYSE_CLE_ACCORD) : null
  const visiteur = config && visiteurMesure()
  return config && visiteur ? envoyer(config, `${window.location.origin}${chemin}${campagne()}`, visiteur) : false
}
