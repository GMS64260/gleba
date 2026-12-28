import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'

/** Taille d'une sauvegarde une fois décompressée : au-delà, sa lecture épuiserait la mémoire du serveur. */
export const SAUVEGARDE_MAX = 50 * 1024 * 1024

export class SauvegardeTropGrosse extends Error {}

/** Texte d'une sauvegarde envoyée telle quelle ou compressée par l'écran (`allegerSauvegarde`). */
export async function lireTexteSauvegarde(fichier: Blob): Promise<string> {
  if (fichier.size > SAUVEGARDE_MAX) throw new SauvegardeTropGrosse()
  const octets = Buffer.from(await fichier.arrayBuffer())
  if (octets[0] !== 0x1f || octets[1] !== 0x8b) return new TextDecoder().decode(octets)
  try {
    return new TextDecoder().decode(await promisify(gunzip)(octets, { maxOutputLength: SAUVEGARDE_MAX }))
  } catch (e) {
    // Une archive de quelques kilo-octets peut se déplier en gigaoctets.
    if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new SauvegardeTropGrosse()
    return ''
  }
}
