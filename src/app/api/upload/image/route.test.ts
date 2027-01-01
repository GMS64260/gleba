/** Le multipart et le décodage sont réels. Seules les écritures temporaires sont autorisées. */
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const m = vi.hoisted(() => ({ auth: vi.fn(), quota: vi.fn(), dossier: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: m.auth }))
vi.mock('@/lib/upload-garde', () => ({ refusEnvoiFichier: m.quota, dossierEnvoi: m.dossier }))

function envoi(image?: Blob) {
  const body = new FormData()
  if (image) body.set('file', image, 'photo.jpg')
  return new NextRequest('http://localhost/api/upload/image', { method: 'POST', body })
}

describe('photos de la ferme', () => {
  let dossier: string
  beforeEach(async () => {
    dossier = await mkdtemp(join(tmpdir(), 'gleba-photo-'))
    m.auth.mockReset().mockResolvedValue({ session: { user: { id: 'ferme' } } })
    m.quota.mockReset().mockResolvedValue(null)
    m.dossier.mockReset().mockReturnValue(dossier)
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(dossier, { recursive: true, force: true })
  })

  it('refuse la requête anonyme et le corps tronqué avant de lire le fichier', async () => {
    const r = envoi()
    const lecture = vi.spyOn(r, 'formData')
    m.auth.mockResolvedValueOnce({ error: new Response(null, { status: 401 }) })
    expect((await POST(r)).status).toBe(401)
    r.headers.set('content-length', String(10 * 1024 * 1024 + 1))
    expect((await POST(r)).status).toBe(413)
    expect(lecture).not.toHaveBeenCalled()
    expect(m.quota).not.toHaveBeenCalled()
  })

  it('vérifie présence, type et limite avant le quota et toute écriture', async () => {
    expect((await POST(envoi())).status).toBe(400)
    expect((await POST(envoi(new Blob(['texte'], { type: 'text/plain' })))).status).toBe(415)
    const tropGros = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/jpeg' })
    expect((await POST(envoi(tropGros))).status).toBe(413)
    expect(m.quota).not.toHaveBeenCalled()
    expect(await readdir(dossier)).toEqual([])
  })

  it('applique le quota à la ferme connectée et rejette une fausse image JPEG', async () => {
    const contenu = new Blob(['image illisible'], { type: 'image/jpeg' })
    m.quota.mockResolvedValueOnce(new Response(null, { status: 403 }))
    expect((await POST(envoi(contenu))).status).toBe(403)
    expect(m.quota).toHaveBeenCalledWith('image', 'ferme', contenu.size)
    expect(m.dossier).not.toHaveBeenCalled()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(envoi(contenu))).status).toBe(422)
    expect(await readdir(dossier)).toEqual([])
  })

  it('renvoie les deux fichiers effectivement écrits dans le dossier de la ferme', async () => {
    const jpeg = await sharp({ create: { width: 1400, height: 900, channels: 3, background: '#455d02' } })
      .jpeg().withMetadata().toBuffer()
    expect((await sharp(jpeg).metadata()).exif).toBeDefined()
    const r = await POST(envoi(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' })))
    expect(r.status).toBe(200)
    expect(m.dossier).toHaveBeenCalledWith('image', 'ferme')
    const { url, thumbnailUrl, sizeBytes } = await r.json()
    expect(url).toMatch(/^\/uploads\/ferme\/[a-f0-9-]+-1200\.jpg$/)
    expect(thumbnailUrl).toBe(url.replace('-1200.jpg', '-300.jpg'))
    expect((await readdir(dossier)).sort()).toEqual([basename(url), basename(thumbnailUrl)].sort())
    expect((await stat(join(dossier, basename(url)))).size).toBe(sizeBytes)
    for (const [lien, largeur] of [[url, 1200], [thumbnailUrl, 300]] as const) {
      const photo = await sharp(join(dossier, basename(lien))).metadata()
      expect(photo.width).toBe(largeur)
      expect(photo.exif).toBeUndefined()
    }
  })
})
