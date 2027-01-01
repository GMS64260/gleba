/**
 * La page peut disparaître entre la pesée et sa confirmation. Ne conserver
 * qu'une clé aléatoire datée, sous une portée opaque personne/ferme/culture.
 * Le contenu de la saisie et la comparaison restent côté serveur.
 */
const PREFIXE = 'gleba:pesee:v1:'
export const DUREE_REPRISE_MS = 24 * 60 * 60 * 1000

export type ClePesee = { cle: string; expiration: number }

function lire(stockage: Storage, nom: string): ClePesee | undefined {
  const valeur = stockage.getItem(nom)
  if (valeur === null) return
  const [cle, fin] = valeur.split(':')
  const expiration = Number(fin)
  const restant = expiration - Date.now()
  if (/^[0-9a-f-]{36}$/i.test(cle) && restant > 0 && restant <= DUREE_REPRISE_MS) return { cle, expiration }
  stockage.removeItem(nom)
}

export function commencerPesee(portee: string): ClePesee {
  const nouvelle = { cle: crypto.randomUUID(), expiration: Date.now() + DUREE_REPRISE_MS }
  try {
    const stockage = window.localStorage
    // Les pesées jamais reprises ne doivent pas s'accumuler sur un appareil partagé.
    for (let i = stockage.length - 1; i >= 0; i--) {
      const nom = stockage.key(i)
      if (nom?.startsWith(PREFIXE)) lire(stockage, nom)
    }
    const nom = PREFIXE + portee
    const precedente = lire(stockage, nom)
    if (precedente) return precedente
    stockage.setItem(nom, `${nouvelle.cle}:${nouvelle.expiration}`)
  } catch {
    // Stockage inaccessible ou plein. La page conserve sa clé en mémoire.
  }
  return nouvelle
}

export function terminerPesee(portee: string, cle: string) {
  try {
    const nom = PREFIXE + portee
    // Un autre onglet a entre-temps pu commencer une nouvelle cagette.
    if (lire(window.localStorage, nom)?.cle === cle) window.localStorage.removeItem(nom)
  } catch {
    // Un stockage bloqué ne doit pas masquer une confirmation reçue.
  }
}
