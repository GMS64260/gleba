import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CORPS_MAX } from '@/lib/api/corps-coupe'
import { allegerSauvegarde } from './alleger-sauvegarde'
import { lireTexteSauvegarde, SAUVEGARDE_MAX, SauvegardeTropGrosse } from './lire-sauvegarde.server'

const lignes = (n: number) => JSON.stringify({ format: '2.0', data: { Recolte: Array.from({ length: n }, (_, i) => ({ id: i, notes: `Récolte ${i} : carottes fanes, étal du marché`, quantite: i / 7 })) } }, null, 2)
afterEach(() => vi.unstubAllGlobals())

describe('sauvegarde de plus de 10 Mo', () => {
  it('part compressée, sous la limite d’une requête, et se relit à l’identique', async () => {
    const texte = lignes(150_000)
    const fichier = new File([texte], 'sauvegarde.json', { type: 'application/json' })
    expect(fichier.size).toBeGreaterThan(CORPS_MAX)
    const envoi = await allegerSauvegarde(fichier)
    expect(envoi.size).toBeLessThan(CORPS_MAX / 2)
    expect(envoi.name).toBe('sauvegarde.json.gz')
    expect(await lireTexteSauvegarde(envoi) === texte).toBe(true)
  })
  it('petite, ou sans compression dans le navigateur : part telle quelle', async () => {
    const petite = new File(['{"format":"2.0"}'], 'petite.json')
    expect(await allegerSauvegarde(petite)).toBe(petite)
    vi.stubGlobal('CompressionStream', undefined)
    const grosse = new File([new Uint8Array(5 * 1024 * 1024)], 'grosse.json')
    expect(await allegerSauvegarde(grosse)).toBe(grosse)
  })
  it('une archive qui se déplie au-delà de la limite est refusée sans remplir la mémoire', async () => {
    const bombe = new Blob([gzipSync(Buffer.alloc(SAUVEGARDE_MAX + 1))])
    expect(bombe.size).toBeLessThan(100_000)
    await expect(lireTexteSauvegarde(bombe)).rejects.toBeInstanceOf(SauvegardeTropGrosse)
  })
  it('une archive abîmée ne donne pas de texte, un fichier avec marque d’ordre se lit', async () => {
    const abimee = gzipSync('{"a":1}').subarray(0, 12)
    expect(await lireTexteSauvegarde(new Blob([abimee]))).toBe('')
    expect(JSON.parse(await lireTexteSauvegarde(new Blob(['\ufeff{"a":1}'])))).toEqual({ a: 1 })
  })
})
