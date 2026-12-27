/**
 * Codes à usage unique des applications d'authentification (TOTP, RFC 6238) :
 * SHA-1, six chiffres, une période de trente secondes. Ce sont les seuls
 * réglages que toutes les applications courantes lisent sans les ignorer.
 *
 * Module PUR, sur Web Crypto : `auth.ts` y mène, donc le middleware aussi (Edge).
 */

export const PERIODE_SECONDES = 30
export const CHIFFRES = 6
/** Une période avant, une après : une horloge de téléphone dérive un peu. */
const TOLERANCE = 1

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function encoderBase32(octets: Uint8Array): string {
  let tampon = 0
  let bits = 0
  let texte = ""
  for (const octet of octets) {
    tampon = (tampon << 8) | octet
    bits += 8
    while (bits >= 5) {
      bits -= 5
      texte += ALPHABET[(tampon >> bits) & 31]
    }
    tampon &= (1 << bits) - 1
  }
  if (bits > 0) texte += ALPHABET[(tampon << (5 - bits)) & 31]
  return texte
}

export function decoderBase32(texte: string): Uint8Array<ArrayBuffer> {
  const propre = texte.toUpperCase().replace(/[\s=-]/g, "")
  const octets = new Uint8Array(Math.floor((propre.length * 5) / 8))
  let tampon = 0
  let bits = 0
  let i = 0
  for (const lettre of propre) {
    const valeur = ALPHABET.indexOf(lettre)
    if (valeur < 0) throw new Error("Clé base32 illisible")
    tampon = (tampon << 5) | valeur
    bits += 5
    if (bits >= 8) {
      bits -= 8
      octets[i++] = (tampon >> bits) & 255
      tampon &= (1 << bits) - 1
    }
  }
  return octets
}

/** Clé partagée avec l'application : 160 bits, la taille conseillée par la RFC 4226. */
export function genererCle(): string {
  return encoderBase32(crypto.getRandomValues(new Uint8Array(20)))
}

/** Numéro de la période en cours. */
export function periodeDe(maintenantMs: number): number {
  return Math.floor(maintenantMs / 1000 / PERIODE_SECONDES)
}

export async function codePour(cle: string, periode: number): Promise<string> {
  const message = new DataView(new ArrayBuffer(8))
  message.setUint32(0, Math.floor(periode / 2 ** 32))
  message.setUint32(4, periode >>> 0)
  const hmac = await crypto.subtle.importKey("raw", decoderBase32(cle), { name: "HMAC", hash: "SHA-1" }, false, ["sign"])
  const empreinte = new DataView(await crypto.subtle.sign("HMAC", hmac, message))
  const depart = empreinte.getUint8(empreinte.byteLength - 1) & 15
  const nombre = (empreinte.getUint32(depart) & 0x7fffffff) % 10 ** CHIFFRES
  return String(nombre).padStart(CHIFFRES, "0")
}

/** Six chiffres, espaces tolérés (« 123 456 »), sinon `null`. */
export function lireCodeApplication(saisie: string): string | null {
  const code = saisie.replace(/\s/g, "")
  return /^\d{6}$/.test(code) ? code : null
}

/**
 * Période à laquelle `code` correspond, ou `null`. Une période déjà acceptée
 * (`dernierePeriode`) ne l'est pas deux fois : un code vu par-dessus l'épaule
 * ne rejoue pas.
 */
export async function periodeDuCode(
  cle: string,
  code: string,
  dernierePeriode: number,
  maintenantMs: number = Date.now(),
): Promise<number | null> {
  const courante = periodeDe(maintenantMs)
  let trouvee: number | null = null
  for (let periode = courante - TOLERANCE; periode <= courante + TOLERANCE; periode++) {
    if ((await codePour(cle, periode)) === code && periode > dernierePeriode) trouvee = periode
  }
  return trouvee
}

/** Adresse que l'application lit dans le QR code. */
export function adresseConfiguration(cle: string, compte: string): string {
  const etiquette = `Gleba:${encodeURIComponent(compte)}`
  return `otpauth://totp/${etiquette}?secret=${cle}&issuer=Gleba&algorithm=SHA1&digits=${CHIFFRES}&period=${PERIODE_SECONDES}`
}
