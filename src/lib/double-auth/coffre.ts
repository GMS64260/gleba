/**
 * Ce que la base garde de la double authentification : la clé de l'application
 * est chiffrée (il faut la relire pour calculer un code), les codes de secours
 * ne sont conservés que sous forme d'empreinte.
 *
 * La clé de chiffrement vient de `DOUBLE_AUTH_ENCRYPTION_KEY`, sinon du secret
 * de session. Changer ce secret rend les clés illisibles : la connexion est
 * alors refusée, jamais ouverte sans code, et un administrateur retire la
 * double authentification du compte.
 *
 * Module PUR, sur Web Crypto (atteignable depuis le middleware par `auth.ts`).
 */

const texteVersOctets = (texte: string) => new TextEncoder().encode(texte)
const versHexa = (octets: Uint8Array) => Array.from(octets, (o) => o.toString(16).padStart(2, "0")).join("")
const depuisHexa = (hexa: string) => Uint8Array.from(hexa.match(/../g) ?? [], (paire) => parseInt(paire, 16))

export class ErreurCoffre extends Error {}

function secretServeur(): string {
  const secret = process.env.DOUBLE_AUTH_ENCRYPTION_KEY || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new ErreurCoffre("Double authentification : secret du serveur absent ou trop court (32 caractères au moins)")
  }
  return secret
}

async function derive(usage: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", texteVersOctets(`gleba:double-auth:${usage}:v1\0${secretServeur()}`))
}

/** `compteId` est lié au contenu : une ligne recopiée sur un autre compte ne se déchiffre pas. */
export async function chiffrerCle(cle: string, compteId: string): Promise<string> {
  const aes = await crypto.subtle.importKey("raw", await derive("cle"), "AES-GCM", false, ["encrypt"])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const contenu = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: texteVersOctets(compteId) },
    aes,
    texteVersOctets(cle),
  )
  return `v1:${versHexa(iv)}:${versHexa(new Uint8Array(contenu))}`
}

export async function dechiffrerCle(chiffre: string, compteId: string): Promise<string> {
  const lu = /^v1:([0-9a-f]{24}):((?:[0-9a-f]{2})+)$/.exec(chiffre)
  if (!lu) throw new ErreurCoffre("Double authentification : clé enregistrée illisible")
  const aes = await crypto.subtle.importKey("raw", await derive("cle"), "AES-GCM", false, ["decrypt"])
  try {
    const contenu = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: depuisHexa(lu[1]), additionalData: texteVersOctets(compteId) },
      aes,
      depuisHexa(lu[2]),
    )
    return new TextDecoder().decode(contenu)
  } catch {
    throw new ErreurCoffre("Double authentification : clé enregistrée illisible")
  }
}

export const NOMBRE_CODES_SECOURS = 8
/** Sans 0, 1, I, L, O ni U : un code recopié à la main se relit sans hésiter. 30 signes. */
const SIGNES = "23456789ABCDEFGHJKMNPQRSTVWXYZ"

/** Huit codes « XXXXX-XXXXX » (49 bits chacun), montrés une seule fois. */
export function genererCodesSecours(): string[] {
  const codes = new Set<string>()
  while (codes.size < NOMBRE_CODES_SECOURS) {
    let code = ""
    while (code.length < 10) {
      const [octet] = crypto.getRandomValues(new Uint8Array(1))
      // 240 = 8 × 30 : au-delà, le reste de la division favoriserait des signes.
      if (octet < 240) code += SIGNES[octet % SIGNES.length]
    }
    codes.add(`${code.slice(0, 5)}-${code.slice(5)}`)
  }
  return [...codes]
}

/** Forme comparable d'un code de secours, ou `null` si ce n'en est pas un. */
export function lireCodeSecours(saisie: string): string | null {
  const code = saisie.toUpperCase().replace(/[\s-]/g, "")
  return code.length === 10 && [...code].every((signe) => SIGNES.includes(signe)) ? code : null
}

export async function empreinteCodeSecours(code: string, compteId: string): Promise<string> {
  const hmac = await crypto.subtle.importKey("raw", await derive("secours"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const lu = lireCodeSecours(code) ?? code
  return versHexa(new Uint8Array(await crypto.subtle.sign("HMAC", hmac, texteVersOctets(`${compteId}\0${lu}`))))
}
